import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import ipaddr from 'ipaddr.js';
import { normalizeOfferUrl } from './types';
import { hiBobTenant, isPhenomHost } from './hosted-boards';

export const MAX_PAGE_BYTES = 2 * 1024 * 1024;

export function isPublicAddress(address: string): boolean {
  try {
    const ip = ipaddr.process(address.replace(/^\[|\]$/g, ''));
    return ip.range() === 'unicast';
  } catch { return false; }
}

/** Validate any public HTTP(S) source, without applying offer-specific LinkedIn rules. */
export function assertPublicWebUrl(rawUrl: string): URL {
  if (typeof rawUrl !== 'string' || rawUrl.length > 8192) throw new Error('OFFER_URL_INVALID');
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new Error('OFFER_URL_INVALID'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && !['80', '443'].includes(url.port))) throw new Error('OFFER_URL_INVALID');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host === 'metadata.google.internal' || (ipaddr.isValid(host) && !isPublicAddress(host))) {
    throw new Error('OFFER_URL_BLOCKED');
  }
  url.hash = '';
  return url;
}

export function assertPublicOfferUrl(rawUrl: string): URL {
  if (typeof rawUrl !== 'string' || rawUrl.length > 8192) throw new Error('OFFER_URL_INVALID');
  return assertPublicWebUrl(normalizeOfferUrl(rawUrl));
}

export async function resolvePublicHost(hostname: string, resolveAll = (host: string) => lookup(host, { all: true })) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const records = ipaddr.isValid(host)
    ? [{ address: host, family: ipaddr.parse(host).kind() === 'ipv4' ? 4 : 6 }]
    : await resolveAll(host);
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error('OFFER_URL_BLOCKED');
  }
  return records[0];
}

export type PublicPage = { html: string; url: string; visitedUrls: string[] };

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}

export type DownloadDependencies = {
  resolveHost?: typeof resolvePublicHost;
  request?: typeof httpRequest;
};

export class PublicHttpError extends Error {
  constructor(readonly status: number, readonly redirected = false, readonly retryAfterMs?: number) {
    super([401, 403, 429].includes(status) ? 'OFFER_PORTAL_BLOCKED' : 'OFFER_PAGE_UNAVAILABLE');
    this.name = 'PublicHttpError';
  }
}

function retryAfter(header: string | undefined) {
  const value = header?.trim();
  if (!value) return;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000
    : /GMT$/i.test(value) ? Date.parse(value) - Date.now() : NaN;
  // Remote values cannot keep a host in the worker's memory indefinitely.
  return ms >= 0 ? Math.min(ms, 86_400_000) : undefined;
}

type DownloadPolicy = {
  kind: 'offer' | 'research' | 'board';
  timeoutMs: number;
  maxRedirects: number;
  maxBytes?: number;
  jsonBody?: string;
  mcp?: boolean;
  infoJobs?: boolean;
  adpOrganization?: string;
  hiBob?: string;
};

/** Resolve and validate every address, then pin the checked address to the socket. */
async function download(rawUrl: string, signal: AbortSignal | undefined, dependencies: DownloadDependencies, policy: DownloadPolicy): Promise<PublicPage> {
  const checkUrl = policy.kind === 'offer' ? assertPublicOfferUrl : assertPublicWebUrl;
  let url = checkUrl(rawUrl);
  const visitedUrls: string[] = [];
  const maxBytes = policy.maxBytes ?? MAX_PAGE_BYTES;
  const boundedSignal = AbortSignal.any([AbortSignal.timeout(policy.timeoutMs), ...(signal ? [signal] : [])]);
  for (let hop = 0; hop <= policy.maxRedirects; hop++) {
    boundedSignal.throwIfAborted();
    // Validate each redirect without replacing the actual URL with LinkedIn's canonical job URL.
    checkUrl(url.toString());
    if (policy.infoJobs && (url.origin !== 'https://api.infojobs.net' || hop !== 0)) throw new Error('OFFER_URL_BLOCKED');
    if (policy.adpOrganization && (url.origin !== 'https://myjobs.adp.com' || hop !== 0)) throw new Error('OFFER_URL_BLOCKED');
    const address = await abortable((dependencies.resolveHost || resolvePublicHost)(url.hostname), boundedSignal);
    if (!isPublicAddress(address.address)) throw new Error('OFFER_URL_BLOCKED');
    boundedSignal.throwIfAborted();
    visitedUrls.push(url.toString());
    const response = await new Promise<{ html: string; redirect?: string }>((resolve, reject) => {
      const request = (dependencies.request || (url.protocol === 'https:' ? httpsRequest : httpRequest))(url, {
        agent: false,
        signal: boundedSignal,
        method: policy.jsonBody ? 'POST' : 'GET',
        headers: { 'User-Agent': 'MatchplyResearchBot/1.0 (+https://matchply.com)', 'Accept-Encoding': 'identity',
          ...(policy.infoJobs && { Authorization: 'Basic ' + Buffer.from(process.env.INFOJOBS_CLIENT_ID + ':' + process.env.INFOJOBS_CLIENT_SECRET).toString('base64') }),
          ...(policy.jsonBody && { 'Content-Type': 'application/json' }),
          ...(policy.mcp && { 'MCP-Protocol-Version': '2025-06-18' }),
          ...(policy.adpOrganization && { orgoid: policy.adpOrganization, 'Accept-Language': 'en-US' }),
          ...(policy.hiBob && { companyidentifier: policy.hiBob }),
          Accept: policy.jsonBody ? 'application/json' : policy.kind === 'offer' ? 'text/html,application/xhtml+xml'
            : 'text/*,application/json,application/xhtml+xml,application/xml,application/rss+xml' },
        lookup: (_hostname, options, callback) => {
          if (options.all) callback(null, [address]);
          else callback(null, address.address, address.family);
        },
      }, res => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.destroy();
          resolve({ html: '', redirect: res.headers.location });
          return;
        }
        if (status < 200 || status >= 300) {
          res.destroy();
          reject(new PublicHttpError(status, hop > 0, retryAfter(res.headers['retry-after'])));
          return;
        }
        const mediaType = (res.headers['content-type'] || '').split(';', 1)[0].trim();
        const allowed = policy.kind === 'offer' ? /^(?:text\/html|application\/xhtml\+xml)$/i.test(mediaType)
          : /^(?:text\/[a-z0-9.+-]+|application\/(?:json|[a-z0-9.+-]+\+json|xhtml\+xml))$/i.test(mediaType)
            || (policy.kind === 'board' && /^application\/(?:xml|rss\+xml|atom\+xml)$/i.test(mediaType));
        const encoding = res.headers['content-encoding']?.trim().toLowerCase();
        if (!allowed || (encoding && encoding !== 'identity')) {
          res.destroy();
          reject(new Error('OFFER_PAGE_UNAVAILABLE'));
          return;
        }
        if (Number(res.headers['content-length']) > maxBytes) {
          res.destroy(); reject(new Error('OFFER_PAGE_TOO_LARGE')); return;
        }
        let bytes = 0;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > maxBytes) { res.destroy(new Error('OFFER_PAGE_TOO_LARGE')); return; }
          chunks.push(chunk);
        });
        res.on('aborted', () => reject(new Error('OFFER_PAGE_UNAVAILABLE')));
        res.on('error', reject);
        res.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      });
      request.on('error', reject);
      request.end(policy.jsonBody);
    });
    if (!response.redirect) return { html: response.html, url: url.toString(), visitedUrls };
    url = new URL(response.redirect, url);
  }
  throw new Error('OFFER_REDIRECT_LIMIT');
}

/** Offer imports allow up to three separately validated redirects and fifteen seconds total. */
export function downloadPublicPage(rawUrl: string, signal?: AbortSignal, dependencies: DownloadDependencies = {}): Promise<PublicPage> {
  return download(rawUrl, signal, dependencies, { kind: 'offer', timeoutMs: 15_000, maxRedirects: 3 });
}

/** Research sources keep their no-redirect policy and a twelve-second total deadline. */
export function downloadPublicText(rawUrl: string, signal?: AbortSignal, dependencies: DownloadDependencies = {}): Promise<PublicPage> {
  return download(rawUrl, signal, dependencies, { kind: 'research', timeoutMs: 12_000, maxRedirects: 0 });
}

/** Board payloads can contain every open position, including descriptions. Never follow a feed redirect. */
export function downloadBoardFeed(url: string, signal: AbortSignal, dependencies: DownloadDependencies = {}) {
  const target = assertPublicWebUrl(url);
  if (target.protocol !== 'https:') throw new Error('OFFER_URL_INVALID');
  const hiBob = target.pathname === '/api/job-ad' && !target.search ? hiBobTenant(target.host) : undefined;
  return download(url, signal, dependencies, { kind: 'board', timeoutMs: 15_000, maxRedirects: 0, maxBytes: 10 * 1024 * 1024, hiBob });
}

const countries = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
export function downloadPhenomJobs(url: string, offset: number, country: string | undefined, signal: AbortSignal,
  dependencies: DownloadDependencies = {}) {
  const target = assertPublicWebUrl(url);
  if (target.protocol !== 'https:' || !isPhenomHost(target.host) || target.pathname !== '/widgets' || target.search ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 9900 || offset % 100 || (country && !/^[A-Z]{2}$/.test(country))) {
    throw new Error('OFFER_URL_INVALID');
  }
  const region = country && countries.of(country);
  return download(target.href, signal, dependencies, { kind: 'board', timeoutMs: 10_000, maxRedirects: 0,
    jsonBody: JSON.stringify({
      siteType: 'external', pageName: 'search-results', ddoKey: 'refineSearch', lang: 'en_global', country: 'global',
      from: offset, size: 100, jobs: true, counts: true, keywords: '', global: true,
      selected_fields: region ? { country: [region] } : {}, all_fields: ['category', 'country', 'city'],
    }) });
}

export function infoJobsEnabled() {
  return Boolean(process.env.INFOJOBS_CLIENT_ID?.trim() && process.env.INFOJOBS_CLIENT_SECRET?.trim());
}

/** Only the fixed public career site API receives the public tenant ID. */
export function downloadAdpJobs(org: string, page: { offset: number } | { id: string }, signal: AbortSignal, dependencies: DownloadDependencies = {}) {
  if (!/^[\w-]{4,80}$/.test(org)) throw new Error('OFFER_URL_INVALID');
  const url = new URL('https://myjobs.adp.com/public/staffing/v1/job-requisitions?rb=CareerSite');
  if ('id' in page) {
    if (!/^[\w-]{1,80}$/.test(page.id)) throw new Error('OFFER_URL_INVALID');
    url.pathname += '/' + page.id;
    url.searchParams.set('lang', 'en_US');
  } else {
    if (!Number.isInteger(page.offset) || page.offset < 0 || page.offset > 250) throw new Error('OFFER_URL_INVALID');
    url.searchParams.set('$top', '50');
    url.searchParams.set('$skip', String(page.offset));
  }
  return download(url.href, signal, dependencies, { kind: 'board', timeoutMs: 9000, maxRedirects: 0, adpOrganization: org });
}

/** Developer credentials stay on the fixed public InfoJobs GET endpoints, with redirects disabled. */
export function downloadInfoJobs(request: { role: string; page: number } | { id: string }, signal: AbortSignal, dependencies: DownloadDependencies = {}) {
  if (!infoJobsEnabled()) throw new Error('INFOJOBS_DISABLED');
  const url = new URL('https://api.infojobs.net/api/9/offer');
  if ('id' in request) {
    if (!/^[a-f0-9]{24,64}$/i.test(request.id)) throw new Error('OFFER_URL_INVALID');
    url.pathname = '/api/7/offer/' + request.id;
  } else {
    if (!request.role || request.role.length > 120 || !Number.isInteger(request.page) || request.page < 1 || request.page > 100) {
      throw new Error('OFFER_URL_INVALID');
    }
    url.search = new URLSearchParams({ q: request.role, country: 'espana', maxResults: '50', page: String(request.page) }).toString();
  }
  return download(url.href, signal, dependencies, { kind: 'board', timeoutMs: 9000, maxRedirects: 0, infoJobs: true });
}

/** The two read-only POST APIs have fixed targets and cannot forward a body to a redirect. */
export function downloadMapPage(filters: Record<string, unknown>, signal: AbortSignal, dependencies: DownloadDependencies = {}) {
  const allowed = ['query', 'employers', 'countries', 'candidate_country', 'workplace', 'employment_type', 'posted_since', 'limit', 'cursor'];
  if (Object.keys(filters).some(key => !allowed.includes(key))) throw new Error('MAP_INVALID_FILTER');
  return readMap('search_postings', filters, signal, dependencies);
}

export function downloadMapDetails(ids: string[], signal: AbortSignal, dependencies: DownloadDependencies = {}) {
  if (!ids.length || ids.length > 50 || ids.some(id => !/^jc_[0-9a-f]{24}$/.test(id))) throw new Error('MAP_INVALID_ID');
  return readMap('get_postings', { ids }, signal, dependencies);
}

function readMap(method: 'search_postings' | 'get_postings', filters: Record<string, unknown>, signal: AbortSignal, dependencies: DownloadDependencies) {
  return download('https://mcp.career-ops.org/mcp', signal, dependencies, {
    kind: 'board', timeoutMs: 8_000, maxRedirects: 0, mcp: true,
    jsonBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: method, arguments: filters } }),
  });
}

const workdayCountryFields = ['Country', 'locationCountry', 'Location_Country', 'locationHierarchy1'] as const;
export type WorkdayCountry = { parameter: typeof workdayCountryFields[number]; id: string };
export function isWorkdayCountryField(value: unknown): value is WorkdayCountry['parameter'] {
  return workdayCountryFields.some(field => field === value);
}
export function downloadWorkdayPage(url: string, offset: number, signal: AbortSignal, dependencies: DownloadDependencies = {}, country?: WorkdayCountry) {
  const target = assertPublicWebUrl(url);
  if (target.protocol !== 'https:' || !/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(target.host) ||
      !/^\/wday\/cxs\/[\w-]+\/[\w-]+\/jobs$/.test(target.pathname) || target.search || !Number.isSafeInteger(offset) || offset < 0 ||
      (country && (!isWorkdayCountryField(country.parameter) || !/^[0-9a-f]{32}$/i.test(country.id)))) {
    throw new Error('OFFER_URL_INVALID');
  }
  const appliedFacets = country ? { [country.parameter]: [country.id] } : {};
  return download(target.href, signal, dependencies, { kind: 'board', timeoutMs: 10_000, maxRedirects: 0,
    jsonBody: JSON.stringify({ appliedFacets, limit: 20, offset, searchText: '' }) });
}
