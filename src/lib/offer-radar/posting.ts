import { normalizeCompanyName } from '@/lib/company-name';
import { hiBobTenant, isPhenomHost } from '@/lib/offer-import/hosted-boards';
import { discoveryUrl } from '@/lib/offer-import/identity';
import { acceptsWorkplace } from '@/lib/offer-discovery/criteria';
import { WORKPLACES, type Contract, type RadarCard, type Workplace } from './types';

export type Fields = Record<string, unknown>;
export function record(value: unknown): Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : {};
}
export function rows(value: unknown): Fields[] {
  return Array.isArray(value) ? value.slice(0, 10_000).map(record) : [];
}
export function clean(value: unknown, max = 500) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
export function join(values: unknown[], separator = ' · ') {
  return Array.from(new Set(values.map(value => clean(value)).filter(Boolean))).join(separator);
}
export function postingDate(raw: unknown): Date | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  let value = raw;
  // SuccessFactors also publishes validThrough using Java's UTC date format.
  if (typeof value === 'string') {
    const utc = value.match(/^([A-Z][a-z]{2}) ([A-Z][a-z]{2}) (\d{2}) (\d{2}:\d{2}:\d{2}) (?:UTC|GMT) (\d{4})$/);
    if (utc) {
      const standard = utc[1] + ', ' + utc[3] + ' ' + utc[2] + ' ' + utc[5] + ' ' + utc[4] + ' GMT';
      if (new Date(standard).toUTCString() !== standard) return null;
      value = standard;
    }
  }
  if (typeof value === 'string' && !/^(?:\d{4}-\d\d-\d\d(?:[T ]|$)|[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4})/.test(value)) return null;
  if (typeof value === 'string' && /^\d/.test(value)) {
    const day = value.slice(0, 10), date = new Date(day);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() > 1990 && date.getUTCFullYear() < 2200
    ? date : null;
}
export function asDate(raw: unknown): string | null {
  return postingDate(raw)?.toISOString().slice(0, 10) ?? null;
}
/** A calendar day or a local time with no zone cannot prove "published in the last 24h". */
export function publicationTime(raw: unknown) {
  if (typeof raw !== 'number' && (typeof raw !== 'string' ||
    !/\d{2}:\d{2}.*(?:Z|GMT|[+-]\d{2}:?\d{2})$/i.test(raw))) return null;
  return postingDate(raw)?.toISOString() ?? null;
}

export function recentPublication(instant: string | null | undefined, now: Date) {
  if (!instant) return false;
  const age = now.getTime() - Date.parse(instant);
  return age >= 0 && age < 86_400_000;
}

export function closingDates(raw: unknown) {
  const end = postingDate(raw);
  if (!end) return null;
  const closingDate = end.toISOString().slice(0, 10);
  // Date-only listings remain open to the end of the advertised UTC day.
  if (typeof raw === 'string' && raw.length === 10) end.setUTCDate(end.getUTCDate() + 1);
  return { closingDate, closingAt: end.toISOString() };
}
const months = [
  'jan january ene enero', 'feb february febrero', 'mar march marzo', 'apr april abr abril',
  'may mayo', 'jun june junio', 'jul july julio', 'aug august ago agosto',
  'sep sept september septiembre', 'oct october octubre', 'nov november noviembre', 'dec december dic diciembre',
].map(names => names.split(' '));

/** Match explicit English/Spanish month names without guessing the order of numeric dates. */
export function namedMonthDate(raw: unknown) {
  const value = clean(raw, 50).toLowerCase();
  const first = value.match(/^(\d{1,2}) ([a-z]+)\.? (\d{4})$/);
  const second = value.match(/^([a-z]+)\.? (\d{1,2}),? (\d{4})$/);
  const name = first?.[2] ?? second?.[1];
  if (!name) return asDate(raw);
  const month = months.findIndex(group => group.includes(name)) + 1;
  const day = first?.[1] ?? second?.[2];
  return month && day ? asDate([first?.[3] ?? second?.[3], String(month).padStart(2, '0'), day.padStart(2, '0')].join('-')) : null;
}

export function normalizeMode(raw: unknown): Workplace | null {
  const value = clean(raw).replace(/_/g, ' ');
  if (/^(telecommute|fully remote|fully remote work|remote work|teletrabajo\/remoto)$/i.test(value)) return 'remote';
  if (/\b(?:remote|remot[oa]|teletrabajo)\b/i.test(value)) {
    if (/\b(?:no|non|not|sin|except|never|nunca|ni)\b|\b0\s*%/i.test(value)) return null;
    if (/\b(?:partial(?:ly)?|parcial(?:mente)?)\b|\b[1-9]\d?\s*%/i.test(value)) return 'hybrid';
  }
  return WORKPLACES.find(workplace => acceptsWorkplace(value, { role: '', location: '', workplace })) ?? null;
}

// In a title, "Remote Sensing" or "Hybrid Cloud" can be the job itself.
// Only use modality tags, qualifiers and suffixes when the portal has no structured field.
function inferredWorkplace(title: string, location: string) {
  const tags = title.split(/[()[\]|·,;]|\s+[-–—]\s+/).filter(part =>
    /\b(?:remote|remot[oa]|hybrid|h[ií]brid[oa]|presencial|semipresencial|on[ -]?site|teletrabajo|wfh)\s*$/i.test(part)
    || /\b(?:fully remote|work from home|100\s*%\s*(?:remote|remot[oa])|teletrabajo|semipresencial)\b/i.test(part)
    || /^\s*(?:remote|remot[oa]|hybrid|h[ií]brid[oa])\s+(?:EU|EMEA|Spain|España|UK|US|LATAM)\s*$/i.test(part));
  return normalizeMode([...tags, location].join(' ').replace(/\b(?:office|oficina)\b/ig, ''));
}
export function normalizeContract(raw: unknown): Contract | null {
  const value = clean(raw).toLowerCase().replace(/[_ -]+/g, '');
  if (/internship|prácticas|practicas|trainee/.test(value)) return 'internship';
  if (/temporary|temporal/.test(value)) return 'temporary';
  if (/^(?:freelance|contractor|contract|autónomo)$/.test(value)) return 'contract';
  if (/^fulltime|jornadacompleta/.test(value)) return 'full_time';
  if (/^parttime|jornadaparcial|mediajornada/.test(value)) return 'part_time';
  return null;
}
export function salaryRange(lower: unknown, upper: unknown, rawCurrency: unknown, annual: boolean) {
  const min = Number(lower), max = Number(upper);
  const currency = clean(rawCurrency, 8).toUpperCase().replace(/^€$/, 'EUR');
  const positive = (n: number) => Number.isFinite(n) && n > 0 && n <= 1e9;
  if ((!positive(min) && !positive(max)) || !currency || (positive(min) && positive(max) && min > max)) return {};
  const range = positive(min) && positive(max) ? (min === max ? String(min) : `${min}–${max}`) : positive(min) ? `≥ ${min}` : `≤ ${max}`;
  return { salary: `${range} ${currency}${annual ? ' / año' : ''}`,
    annualMaxEur: annual && currency === 'EUR' ? positive(max) ? max : min : null };
}

export function inferProvider(raw: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { return 'Web'; }
  const host = url.hostname;
  if (isPhenomHost(host)) return 'Phenom';
  if (hiBobTenant(host)) return 'HiBob';
  for (const [domain, name] of [
    ['greenhouse.io', 'Greenhouse'], ['ashbyhq.com', 'Ashby'], ['lever.co', 'Lever'], ['smartrecruiters.com', 'SmartRecruiters'],
    ['personio.de', 'Personio'], ['personio.com', 'Personio'], ['myworkdayjobs.com', 'Workday'], ['workable.com', 'Workable'],
    ['recruitee.com', 'Recruitee'], ['teamtailor.com', 'Teamtailor'], ['bamboohr.com', 'BambooHR'], ['hire.trakstar.com', 'Trakstar'],
    ['getmanfred.com', 'Manfred'], ['larajobs.com', 'LaraJobs'], ['viterbit.site', 'Viterbit'], ['taleo.net', 'Taleo'],
    ['oraclecloud.com', 'OracleCloud'], ['linkedin.com', 'LinkedIn'], ['infojobs.net', 'InfoJobs'], ['tecnoempleo.com', 'Tecnoempleo'],
    ['myjobs.adp.com', 'ADP-MyJobs'], ['keka.com', 'Keka'], ['avature.net', 'Avature'], ['homerun.co', 'Homerun'],
    ['indeed.com', 'Indeed'], ['join.com', 'JOIN'], ['jobvite.com', 'Jobvite'], ['breezy.hr', 'Breezy'],
    ['applytojob.com', 'JazzHR'], ['joppy.me', 'Joppy'], ['welcometothejungle.com', 'Welcome to the Jungle'],
    ['amazon.jobs', 'Amazon Jobs'], ['atoz.amazon', 'Amazon Jobs'],
    ['paylocity.com', 'Paylocity'], ['applicantpro.com', 'ApplicantPro'], ['clearcompany.com', 'ClearCompany'],
    ['varbi.com', 'Varbi'], ['taleez.com', 'Taleez'], ['pageuppeople.com', 'PageUp'], ['pinpointhq.com', 'Pinpoint'],
  ]) if (host === domain || host.endsWith('.' + domain)) return name;
  if (/\.zohorecruit\.(com|ca|eu|in|com\.au|jp|sa|com\.cn)$/.test(host)) return 'Zoho-Recruit';
  if (/\.factorial(?:hr)?\./.test(host) && url.pathname.includes('/job_posting/')) return 'Factorial';
  if (/\/job\/[^/]+\/\d{5,}\/?$/.test(url.pathname)) return 'SuccessFactors';
  if (url.searchParams.has('gh_jid')) return 'Greenhouse';
  return 'Web';
}

export type RawPosting = {
  title: unknown; company: unknown; url: unknown; provider?: string; source?: RadarCard['source'];
  location?: unknown; countries?: unknown[]; workplace?: unknown; contract?: unknown;
  publishedAt?: unknown; closingDate?: unknown; salary?: unknown; annualMaxEur?: number | null;
};

/** Construct a public card by allow-list. A provider's unrecognised fields never enter the database. */
export function posting(raw: RawPosting): RadarCard | null {
  const title = clean(raw.title, 241), company = normalizeCompanyName(raw.company);
  if (!title || title.length > 240 || !company || typeof raw.url !== 'string' || raw.url.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(discoveryUrl(raw.url));
    if (url.href.length > 2000 || (/^\/(?:careers|jobs|jobs\/search|search|empleo|ofertas)?\/?$/i.test(url.pathname) && !url.search)
      || /\/jobs\/search(?:\/|$)/.test(url.pathname)) return null;
  } catch { return null; }
  const location = clean(raw.location, 500);
  const countries = Array.from(new Set((raw.countries ?? []).map(country => clean(country).toUpperCase())
    .filter(code => /^[A-Z]{2}$/.test(code)))).slice(0, 30);
  const workplace = clean(raw.workplace) ? normalizeMode(raw.workplace) : inferredWorkplace(title, location);
  const publishedTime = publicationTime(raw.publishedAt);
  return { title, company, url: url.href, location: location || null, countries, workplace,
    contract: normalizeContract(raw.contract), publishedAt: asDate(raw.publishedAt),
    ...(publishedTime && { publishedTime }),
    ...(closingDates(raw.closingDate) ?? { closingDate: null }),
    salary: clean(raw.salary, 180) || null, annualMaxEur: raw.annualMaxEur ?? null,
    provider: raw.provider || inferProvider(url.href), source: raw.source ?? 'direct' };
}
