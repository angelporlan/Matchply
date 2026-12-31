import { clean, join, namedMonthDate, record, type Fields } from './posting';

const search = 'https://www.amazon.jobs/en/search.json';
// This source has a fixed geographic scope. No free-text search terms leave Matchply.
export const AMAZON_ES_FEED = search + '?normalized_country_code%5B%5D=ESP&result_limit=100';
export const amazonJobQuery = (id: string) => search + '?base_query=' + id + '&result_limit=5';

function locationFields(input: unknown) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 100).flatMap(location => {
    try {
      const row = record(typeof location === 'string' ? JSON.parse(location) : location);
      const country = clean(row.countryIso2a).toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) return [];
      return [{ country, type: clean(row.type), label: join([row.city, row.normalizedStateName, country], ', ') }];
    } catch { return []; }
  });
}

/** A search by ID can return related roles. Match both public identifiers and
 * rebuild the A to Z permalink rather than following an arbitrary provider link. */
export function amazonPosting(row: Fields, expectedId?: string) {
  const id = String(row.id_icims ?? '');
  const path = clean(row.job_path, 2000);
  if (!/^\d{6,12}$/.test(id) || (expectedId && expectedId !== id) ||
      path.match(/^\/[a-z]{2}(?:-[a-z]{2})?\/jobs\/(\d+)(?:\/[\w.%-]+)?\/?$/i)?.[1] !== id) return null;
  const locations = locationFields(row.locations);
  const countries = locations.map(entry => entry.country);
  if (row.country_code === 'ESP' && !countries.includes('ES')) countries.push('ES');
  const mode = new Set(locations.map(entry => entry.type));
  const workplace = mode.size === 1 && mode.has('VIRTUAL') ? 'remote'
    : mode.size === 1 && mode.has('ONSITE') ? 'onsite' : undefined;
  return {
    url: 'https://atoz.amazon/en-us/jobs/job/' + id,
    title: clean(row.title), company: clean(row.company_name) || 'Amazon',
    countries, location: join([row.location, ...locations.map(entry => entry.label)]), workplace,
    contract: row.is_intern === true ? 'internship' : row.job_schedule_type,
    publishedAt: namedMonthDate(row.posted_date),
  };
}
