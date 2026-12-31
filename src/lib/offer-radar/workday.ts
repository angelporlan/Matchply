import type { WorkdayCountry } from '@/lib/offer-import/public-page';
import { asDate, clean, rows } from './posting';

const locales = ['en', 'es', 'fr', 'de', 'pt'].map(language => new Intl.DisplayNames([language], { type: 'region', fallback: 'none' }));

/** Tenants choose their own public country facet. Never treat a free text field,
 * a city or a region with a similar name as a Workday country ID. */
export function workdayCountry(facets: unknown, code: string): (WorkdayCountry & { count: number }) | undefined {
  if (!/^[A-Z]{2}$/.test(code) || code === 'ZZ') return;
  const labels = new Set(locales.map(locale => locale.of(code)?.toLowerCase()).filter(Boolean));
  const groups = rows(facets).flatMap(group => group.facetParameter === 'locationMainGroup' ? rows(group.values) : [group]);
  for (const group of groups) {
    const parameter = group.facetParameter;
    if (parameter !== 'Country' && parameter !== 'locationCountry') continue;
    const matches = rows(group.values).filter(item => labels.has(clean(item.descriptor).toLowerCase()));
    if (matches.length !== 1) continue;
    const { id, count } = matches[0];
    if (typeof id === 'string' && /^[a-f0-9]{32}$/i.test(id) && typeof count === 'number' && Number.isSafeInteger(count) && count > 0) {
      return { parameter, id, count };
    }
  }
}

export function workdayDate(raw: unknown, now = new Date()) {
  const value = clean(raw);
  if (!value) return null;
  const match = value.match(/^(?:Posted (\d{1,3}) days? ago|Publicad[oa] hace (\d{1,3}) d[ií]as?)$/i);
  const days = /^(?:Posted today|Publicad[oa] hoy)$/i.test(value) ? 0
    : /^(?:Posted yesterday|Publicad[oa] ayer)$/i.test(value) ? 1
    : match ? Number(match[1] ?? match[2]) : null;
  // "30+ days" is a lower bound, never label it with a made-up publication date.
  return days == null ? asDate(value) : asDate(now.getTime() - days * 86_400_000);
}
