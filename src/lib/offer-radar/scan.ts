import { createHash } from 'node:crypto';
import { downloadAdpJobs, downloadBoardFeed, downloadPhenomJobs, downloadWorkdayPage, isWorkdayCountryField, type WorkdayCountry } from '@/lib/offer-import/public-page';
import { boardsFor, STARTER_SOURCES, type Board } from './boards';
import { parseFeed } from './feeds';
import { adpOrganization, oracleFeed } from './career-feeds';
import { shortlist } from './filter';
import { searchInfoJobs } from './infojobs';
import { searchJoppy } from './joppy';
import { MAP_PROVIDER, searchMap } from './map';
import { checkCancellation, failureState, paced, parallel } from './net';
import { workdayCountry } from './workday';
import { RadarError, type RadarCard, type RadarCriteria, type SourceReport } from './types';

export type BoardResult = { items: RadarCard[]; report: SourceReport; nextCursor?: string };
const publicCache = new Map<string, { until: number; data: BoardResult }>();
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24);
const MAX_BOARD_PAGES = 100;

// A resume point contains no URL or arbitrary query string. Rebuild each request
// using the same board parser as the first page, even after a worker upgrade.
function resumePoint(cursor?: string) {
  if (!cursor) return { page: 0, row: 0, total: 0, seen: 0, last: '' };
  const found = cursor.match(/^(\d{1,2}):(\d{1,6}):(\d{1,9}):(\d{1,7}):([a-f0-9]{24})(?::(\w{1,32}):([a-fA-F0-9]{32})(:local)?)?$/);
  if (!found || !Number(found[1]) || (found[6] && !isWorkdayCountryField(found[6]))) throw new RadarError('RADAR_CONFLICT', 409);
  const facet: WorkdayCountry | undefined = isWorkdayCountryField(found[6])
    ? { parameter: found[6], id: found[7] } : undefined;
  return { page: Number(found[1]), row: Number(found[2]), total: Number(found[3]), seen: Number(found[4]), last: found[5],
    facet, localOnly: Boolean(found[8]) };
}

type BoardReaders = {
  read?: typeof downloadBoardFeed;
  workday?: typeof downloadWorkdayPage;
  adp?: typeof downloadAdpJobs;
  phenom?: typeof downloadPhenomJobs;
};

export async function readBoard(board: Board & { cursor?: string; country?: string }, signal: AbortSignal, readers: BoardReaders = {}): Promise<BoardResult> {
  const { read = downloadBoardFeed, workday = downloadWorkdayPage, adp = downloadAdpJobs, phenom = downloadPhenomJobs } = readers;
  const { endpoint, name, provider } = board;
  const position = resumePoint(board.cursor);
  const host = new URL(endpoint).hostname;
  const country = provider === 'Workday' || provider === 'Phenom' ? board.country : undefined;
  const cacheKey = country ? endpoint + '#' + country : endpoint;
  const share = !board.cursor && (!country || country === 'ES') && !Object.keys(readers).length &&
    STARTER_SOURCES.some(source => source.name === name && new URL(source.url).href === board.url);
  const cached = share && publicCache.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.data;
  if (provider === 'Joppy') {
    const data = await searchJoppy(name, endpoint, signal, read);
    if (share && data.items.length && data.report.state === 'ok') publicCache.set(endpoint, { until: Date.now() + 15 * 60_000, data });
    return data;
  }
  const items: RadarCard[] = [];
  const report: SourceReport = { name, provider, count: 0, state: 'ok' };
  if (position.total) report.total = position.total;
  const pageSize = provider === 'Workday' ? 20 : ['ADP-MyJobs', 'OracleCloud'].includes(provider) ? 50 : 100;
  const maxPages = provider === 'Workday' ? 8 : 5;
  let startRow = position.row;
  let facet = position.facet;
  let localOnly = position.localOnly;
  let nextCursor: string | undefined;
  let checkpoint: string | undefined;
  const previous = new Set([position.last]);
  const end = Math.min(position.page + maxPages, MAX_BOARD_PAGES);
  try {
    const org = provider === 'ADP-MyJobs' ? adpOrganization((await paced(host, signal, () => read(endpoint, signal))).html,
      new URL(board.url).pathname.split('/')[1]).org : undefined;
    for (let page = position.page; page < end; page++) {
      const offset = pageSize * page;
      const target = provider === 'SmartRecruiters' ? `${endpoint}?limit=100&offset=${offset}&status=PUBLIC`
        : provider === 'Amazon Jobs' ? `${endpoint}&offset=${offset}`
        : provider === 'OracleCloud' ? oracleFeed(new URL(endpoint).origin, new URL(endpoint).pathname.split('/')[5], offset)
        : provider === 'Avature' && startRow ? `${endpoint}?jobOffset=${startRow}`
        : startRow ? `${endpoint}?startrow=${startRow}` : page ? `${endpoint}?page=${page + 1}` : endpoint;
      let response = await paced(host, signal, () => {
        if (org) return adp(org, { offset }, signal);
        if (provider === 'Workday') return workday(endpoint, offset, signal, {}, facet);
        if (provider === 'Phenom') return phenom(endpoint, offset, country, signal);
        return read(target, signal);
      });
      if (provider === 'Workday' && country && page === 0) {
        const selected = workdayCountry(JSON.parse(response.html)?.facets, country);
        if (selected) {
          try {
            const scoped = await paced(host, signal, () => workday(endpoint, 0, signal, {}, selected));
            // Some tenants publish stale facet counts. A narrower response can
            // still save pages, but then only the posting's own place is evidence.
            const total = JSON.parse(scoped.html)?.total;
            if (total === selected.count || (Number.isSafeInteger(total) && total > 0 && total < JSON.parse(response.html)?.total)) {
              response = scoped;
              facet = selected;
              localOnly = total !== selected.count;
            }
          } catch {
            checkCancellation(signal, 1);
            // Retain the original page for local filtering. Stop on a blocked or faulty endpoint.
            report.state = 'partial';
          }
        }
      }
      if (provider === 'Keka') {
        const key = response.html.match(/\/ats\/documents\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\/careerportal\//i)?.[1];
        if (!key) throw new Error('RADAR_FEED_FORMAT');
        response = await paced(host, signal, () => read(`${endpoint}/api/embedjobs/default/active/${key}`, signal));
      }
      if (provider === 'ApplicantPro') {
        const domain = response.html.match(/\bdomainId\s*:\s*(\d{1,10})\s*,\s*getParams\s*:/)?.[1];
        if (!domain) throw new Error('RADAR_FEED_FORMAT');
        const publicJobs = new URL('/core/jobs/' + domain + '?getParams=%7B%7D', endpoint);
        response = await paced(host, signal, () => read(publicJobs.href, signal));
      }
      const feed = parseFeed(board, response.html, page + 1);
      if (provider === 'Workday' && country && facet && !localOnly) for (const item of feed.items) item.countries = [country];
      report.provider = feed.provider;
      // Some Workday tenants only report the real total for offset zero.
      if (feed.total !== undefined && feed.total < 1_000_000_000) report.total = Math.max(report.total ?? 0, feed.total);
      const signature = fingerprint(feed.items.map(item => item.url).join('\n'));
      if (previous.has(signature)) { report.state = 'partial'; break; }
      previous.add(signature);
      items.push(...feed.items);
      if (report.state === 'partial') break;
      const apiPages = ['SmartRecruiters', 'Workday', 'ADP-MyJobs', 'OracleCloud', 'Amazon Jobs', 'Phenom'].includes(provider) && (report.total ?? 0) > offset + pageSize;
      const nextRow = feed.offsets?.filter(n => n > startRow && n <= startRow + 500).sort((a, b) => a - b)[0];
      const htmlPages = (feed.provider === 'Bizneo' && feed.next && new URL(endpoint).pathname === '/jobs') || !!nextRow;
      if (nextRow) startRow = nextRow;
      if ((!apiPages && !htmlPages) || !feed.items.length) {
        if ((report.total ?? 0) > position.seen + items.length || feed.next && !htmlPages) report.state = 'partial';
        break;
      }
      if (page + 1 === MAX_BOARD_PAGES) { report.state = 'partial'; break; }
      checkpoint = [page + 1, startRow, report.total ?? 0, position.seen + items.length, signature].join(':');
      if (facet) checkpoint += ':' + facet.parameter + ':' + facet.id + (localOnly ? ':local' : '');
      if (page + 1 === end) {
        report.state = 'more';
        nextCursor = checkpoint;
      }
    }
  } catch (error) {
    checkCancellation(signal, items.length);
    report.state = items.length ? 'partial' : failureState(error);
    if (failureState(error) === 'timeout') nextCursor = checkpoint;
  }
  report.count = items.length;
  const data = { items, report, ...(nextCursor && { nextCursor }) };
  if (share && items.length && (report.state === 'ok' || report.state === 'more')) publicCache.set(cacheKey, { until: Date.now() + 5 * 60_000, data });
  return data;
}

export type ScanOptions = {
  signal: AbortSignal;
  deadline?: AbortSignal;
  date?: Date;
  cursors?: Record<string, string>;
  board?: typeof readBoard;
  map?: typeof searchMap;
  infoJobs?: typeof searchInfoJobs;
  onProgress?: (done: number, total: number) => Promise<void>;
};

export async function scanOffers(criteria: RadarCriteria, options: ScanOptions) {
  // Reserve time within the worker's four minutes for link checks and publication.
  // Exhausting the source budget can yield partial results. Losing the job cannot.
  const { signal: parent, deadline = AbortSignal.timeout(150_000), date = new Date(), cursors, onProgress } = options;
  const signal = AbortSignal.any([parent, deadline]);
  const boards = boardsFor(criteria.boards, criteria.defaults, criteria.location, criteria.country);
  const tasks: Array<{ name: string; provider: string; key?: string; run: () => Promise<BoardResult> }> = [];
  let next: Record<string, string> | undefined;
  for (const board of boards) {
    const key = 'board-' + fingerprint(board.endpoint);
    if (cursors && !Object.hasOwn(cursors, key)) continue;
    tasks.push({ name: board.name, provider: board.provider, key, run: async () => {
      const result = await (options.board ?? readBoard)({ ...board, cursor: cursors?.[key], country: criteria.country }, signal);
      if (result.nextCursor) next = { ...next, [key]: result.nextCursor };
      return result;
    } });
  }
  const resumes = (pattern: RegExp) => !cursors || Object.keys(cursors).some(key => pattern.test(key));
  if (criteria.useInfoJobs && resumes(/^ij\d+$/)) tasks.unshift({ name: 'InfoJobs', provider: 'InfoJobs', run: async () => {
    const result = await (options.infoJobs ?? searchInfoJobs)(criteria, signal, cursors);
    next = { ...next, ...result.cursors };
    return result;
  } });
  if (criteria.useMap && resumes(/^\d+$/)) tasks.unshift({ name: MAP_PROVIDER, provider: MAP_PROVIDER, run: async () => {
    const result = await (options.map ?? searchMap)(criteria, signal, date, cursors);
    next = { ...next, ...result.cursors };
    return result;
  } });
  let done = 0;
  if (!tasks.length && cursors) throw new RadarError('RADAR_CONFLICT', 409);
  let saving = Promise.resolve();
  await onProgress?.(0, tasks.length);
  const results = await parallel(tasks, 4, parent, async ({ name, provider, key, run }) => {
    let result: BoardResult;
    try {
      signal.throwIfAborted();
      result = await run();
    } catch (error) {
      parent.throwIfAborted();
      if (error instanceof RadarError) throw error;
      const state = deadline.aborted && error === deadline.reason ? 'timeout' : failureState(error);
      // An empty cursor means "start at page one". Do not revisit completed or blocked hosts.
      if (key && deadline.aborted && state === 'timeout') next = { ...next, [key]: cursors?.[key] ?? '' };
      result = { items: [], report: { name, provider, count: 0, state } };
    }
    parent.throwIfAborted();
    const count = ++done;
    if (count % 3 === 0 || count === tasks.length) {
      saving = saving.then(() => onProgress?.(count, tasks.length));
      await saving;
    }
    return result;
  });
  parent.throwIfAborted();
  const cards = results.flatMap(result => result.items);
  // Later pages apply the company limit across all earlier pages after removing duplicates.
  const filters = cursors ? { ...criteria, perCompany: 0 } : criteria;
  return { ...shortlist(cards, filters, date), found: cards.length, sources: results.map(result => result.report), cursors: next };
}
