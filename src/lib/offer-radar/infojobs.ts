import { htmlText } from '@/lib/offer-import/extract';
import { downloadInfoJobs } from '@/lib/offer-import/public-page';
import { alternatives } from './criteria';
import type { PostingDetail } from './detail-api';
import { checkCancellation, failureState, paced } from './net';
import { clean, join, posting, record, rows, salaryRange, type Fields } from './posting';
import type { RadarCard, RadarCriteria, SourceReport } from './types';

export function infoJobsId(raw: unknown) {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (!['www.infojobs.net', 'infojobs.net'].includes(url.hostname)) return null;
    return url.pathname.match(/\/of-i([a-f0-9]{24,64})\/?$/i)?.[1].toLowerCase() ?? null;
  } catch { return null; }
}

const field = (data: unknown) => clean(record(data).value);
const place = (row: Fields) => join([row.city, field(row.province)]);
const matchesId = (row: Fields, id: string | null) => !!id && clean(row.id).toLowerCase() === id;
const amount = (data: unknown) => {
  const match = field(data).match(/^(\d{1,3}(?:\.\d{3})+|\d+)\s*(?:€|EUR)$/i);
  return match ? Number(match[1].replace(/\./g, '')) : null;
};

export function infoJobsPosting(row: Fields) {
  if (!matchesId(row, infoJobsId(row.link))) return null;
  const type = field(row.teleworking).toLowerCase();
  const mode = /h[íi]brid|combin|parcial/.test(type) ? 'hybrid' : /solo teletrabajo|100% remoto/.test(type) ? 'remote'
    : /presencial|sin teletrabajo/.test(type) ? 'onsite' : null;
  const annual = /bruto\/a[ñn]o|anual/i.test(field(row.salaryPeriod));
  const pay = annual ? salaryRange(amount(row.salaryMin), amount(row.salaryMax), 'EUR', true) : {};
  // The list endpoint is queried only with country=espana.
  return posting({ title: row.title, url: row.link, company: record(row.author).name, location: place(row),
    countries: ['ES'], provider: 'InfoJobs', salary: row.salaryDescription, ...pay, publishedAt: row.published,
    workplace: mode, contract: /^completa$/i.test(field(row.workDay)) ? 'full_time' : /^parcial/i.test(field(row.workDay)) ? 'part_time' : field(row.workDay) });
}

export function infoJobsDetail(id: string, row: Fields): PostingDetail | null {
  if (!matchesId(row, id) || typeof row.active !== 'boolean' || (row.link && infoJobsId(row.link) !== id)) return null;
  const description = [row.description, row.minRequirements, row.desiredRequirements]
    .map(value => typeof value === 'string' ? htmlText(value.slice(0, 100000)) : '').filter(Boolean).join('\n\n');
  return { title: clean(row.title), description, company: clean(record(row.profile).name), closed: !row.active,
    location: place(row), datePosted: row.creationDate };
}

/** Four public pages, round robin by title. The server alone controls pagination. */
export async function searchInfoJobs(criteria: RadarCriteria, signal: AbortSignal, previous?: Record<string, string>, read = downloadInfoJobs) {
  if (!criteria.useInfoJobs || !criteria.role || criteria.country && criteria.country !== 'ES') throw new Error('INFOJOBS_DISABLED');
  const roles = alternatives(criteria.role);
  const pending = new Map(roles.map((_, i) => ['ij' + i, previous ? Number(previous['ij' + i]) : 1] as const)
    .filter(([, page]) => Number.isInteger(page) && page >= 1 && page <= 100));
  const items: RadarCard[] = [];
  const report: SourceReport = { name: 'InfoJobs', provider: 'InfoJobs', state: 'ok', count: 0 };
  for (let n = 0; n < 4 && pending.size; n++) {
    const [key, page] = pending.entries().next().value!;
    const role = roles[Number(key.slice(2))];
    try {
      const result = await paced('api.infojobs.net', signal, () => read({ role, page }, signal), 700);
      const data = record(JSON.parse(result.html));
      if (!Array.isArray(data.offers) || data.offers.length > 50 || data.currentPage !== page) throw new Error('INFOJOBS_INVALID');
      pending.delete(key);
      if (roles.length === 1 && Number.isSafeInteger(data.totalResults)) report.total = Number(data.totalResults);
      for (const offer of rows(data.offers)) {
        const card = infoJobsPosting(offer);
        if (card) items.push(card);
      }
      if (data.offers.length && Number.isSafeInteger(data.totalPages) && Number(data.totalPages) > page) {
        if (page < 100) pending.set(key, page + 1);
        else report.state = 'partial';
      }
    } catch (error) {
      checkCancellation(signal, n);
      report.state = n ? 'partial' : failureState(error);
      if (report.state === 'blocked' || !n && !previous) pending.clear();
      break;
    }
  }
  report.count = items.length;
  if (pending.size && report.state === 'ok') report.state = 'more';
  return { items, report, cursors: Object.fromEntries(Array.from(pending, ([key, page]) => [key, String(page)])) };
}
