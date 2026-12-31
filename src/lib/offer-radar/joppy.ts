import { load } from 'cheerio';
import { downloadBoardFeed } from '@/lib/offer-import/public-page';
import { checkCancellation, failureState, paced } from './net';
import { clean, join, posting, record, rows } from './posting';
import type { BoardResult } from './scan';
import type { RadarCard } from './types';

const origin = 'https://www.joppy.me';
export const JOPPY_INDEX = origin + '/sitemap.directory.xml';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const slugPattern = /^[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*$/i;
const companyUrl = (slug: string) => origin + '/es/companies/' + slug;
const limit = 25;

export function joppyBoard(path: string) {
  const slug = path.match(/^\/(?:es\/)?companies\/([^/]+)\/?$/)?.[1];
  if (slug && slug.length <= 120 && slugPattern.test(slug)) return companyUrl(slug);
  if (/^\/(?:(?:es\/)?companies\/?)?$/.test(path)) return JOPPY_INDEX;
  return null;
}

// Only fetch employers with an actual posting in the public directory. Use
// the employer's current list even when the sitemap is slightly out of date.
export function joppyCompanies(xml: string) {
  const $ = load(xml, { xml: true });
  if (!$('urlset').length) throw new Error('RADAR_FEED_FORMAT');
  const companies = new Set<string>();
  $('url > loc').each((_, el) => {
    const match = $(el).text().trim().match(/^https:\/\/www\.joppy\.me\/(?:es\/)?companies\/([^/]+)\/([^/]+)\/?$/);
    if (match && match[1].length <= 120 && slugPattern.test(match[1]) && uuid.test(match[2])) companies.add(match[1]);
  });
  return Array.from(companies);
}

export function joppyJobs(html: string, slug: string): RadarCard[] {
  const json = load(html)('script#__NEXT_DATA__[type="application/json"]').text();
  const company = record(JSON.parse(json)?.props?.pageProps?.company);
  if (company.slug !== slug || !slugPattern.test(slug) || !clean(company.name) || !Array.isArray(company.jobs)) {
    throw new Error('RADAR_FEED_FORMAT');
  }
  return rows(company.jobs).flatMap(job => {
    if (typeof job.uid !== 'string' || !uuid.test(job.uid)) return [];
    const place = record(job.place);
    const cities = Array.isArray(place.cities) ? place.cities : [];
    const types = Array.isArray(job.employmentTypes) ? job.employmentTypes : [];
    const workplace = place.isHybrid === true ? 'hybrid' : place.isRemote === true ? 'remote' : place.isOffice === true ? 'onsite' : null;
    // The company page does not specify the salary period or currency.
    // Never use unpublished figures, personal contacts or the raw description.
    const card = posting({ provider: 'Joppy', company: company.name, title: job.title, url: companyUrl(slug) + '/' + job.uid,
      location: join([...cities, place.located]), workplace, contract: types.length === 1 ? types[0] : null,
      publishedAt: job.datePosted, closingDate: job.validThrough });
    return card ? [card] : [];
  });
}

export async function searchJoppy(name: string, endpoint: string, signal: AbortSignal, read = downloadBoardFeed): Promise<BoardResult> {
  const result: BoardResult = { items: [], report: { provider: 'Joppy', name, count: 0, state: 'ok' } };
  const { report, items } = result;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
  const get = (url: string) => paced('www.joppy.me', deadline, () => read(url, deadline), 600);
  try {
    const slugs = endpoint === JOPPY_INDEX ? joppyCompanies((await get(JOPPY_INDEX)).html) : [new URL(endpoint).pathname.split('/')[3]];
    if (slugs.length > limit) report.state = 'partial';
    let completed = 0;
    for (const slug of slugs.slice(0, limit)) {
      if (!slug || !slugPattern.test(slug)) throw new Error('RADAR_SOURCE');
      try {
        items.push(...joppyJobs((await get(companyUrl(slug))).html, slug));
        completed++;
      } catch (issue) {
        deadline.throwIfAborted();
        const state = failureState(issue);
        report.state = completed ? 'partial' : state;
        if (state === 'blocked' || state === 'timeout') break;
      }
    }
    if (completed && completed < slugs.length) report.state = 'partial';
  } catch (issue) {
    checkCancellation(signal, items.length);
    report.state = items.length ? 'partial' : failureState(issue);
  }
  report.count = items.length;
  return result;
}
