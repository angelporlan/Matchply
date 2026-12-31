import { downloadMapDetails, downloadMapPage } from '@/lib/offer-import/public-page';
import { discoveryIdentity } from '@/lib/offer-import/identity';
import { alternatives } from './criteria';
import { terms } from './filter';
import { checkCancellation, failureState, paced } from './net';
import { clean, join, posting, record, rows, type Fields } from './posting';
import type { RadarCard, RadarCriteria, SourceReport } from './types';

export const MAP_PROVIDER = 'career-ops Map';
const LIMIT = 50;
const PAGE_BUDGET = 4;
const mapQueries = (criteria: RadarCriteria) => criteria.role ? alternatives(criteria.role) : criteria.employers ? [''] : [];

/** The Map receives only explicit public filters. Neither free-form exclusions nor board URLs leave Matchply. */
export function mapFilters(criteria: RadarCriteria, phrase: string, date: Date, cursor?: string): Fields {
  if (!criteria.useMap || !mapQueries(criteria).includes(phrase)) throw new Error('MAP_NOT_ENABLED');
  const query = [phrase, criteria.location].filter(Boolean).join(' ');
  return {
    ...(query && { query }),
    ...(criteria.employers && { employers: alternatives(criteria.employers) }),
    ...(criteria.country && (criteria.remoteRegions ? { candidate_country: criteria.country } : { countries: [criteria.country] })),
    ...(criteria.workplace !== 'any' && { workplace: [criteria.workplace] }),
    ...(criteria.contract !== 'any' && { employment_type: [criteria.contract] }),
    ...(criteria.postedDays && { posted_since: new Date(date.getTime() - criteria.postedDays * 86400000).toISOString().slice(0, 10) }),
    limit: LIMIT,
    ...(cursor && { cursor }),
  };
}

function contentOf(body: string) {
  const response = record(JSON.parse(body));
  const result = record(response.result);
  if (response.error || result.isError) throw new Error('MAP_UNAVAILABLE');
  let content = record(result.structuredContent);
  if (!result.structuredContent) for (const block of rows(result.content)) {
    if (typeof block.text !== 'string') continue;
    try { content = record(JSON.parse(block.text)); } catch { continue; }
    if (Array.isArray(content.results) || content.paused) break;
  }
  if (content.paused || !Array.isArray(content.results) || content.results.length > LIMIT) throw new Error('MAP_UNAVAILABLE');
  return content;
}

export function parseMap(body: string) {
  const content = contentOf(body);
  const extra = new Map<string, RadarCard>();
  const items = rows(content.results).flatMap(row => {
    if (row.listed === false || record(row.listing).state === 'not_listed') return [];
    const read = record(row.read);
    const locations = Array.isArray(row.locations) ? row.locations : [];
    const card = posting({
      title: row.title, company: record(row.employer).name, url: row.url,
      location: join(locations.length ? locations : Array.isArray(row.remote_regions) ? row.remote_regions : []),
      countries: [...(Array.isArray(row.countries) ? row.countries : []), ...rows(read.places).map(place => place.country)],
      workplace: row.workplace ?? read.workplace ?? (row.candidate_match === 'remote' ? 'remote' : null), contract: row.employment_type ?? read.employment_type,
      publishedAt: row.posted_on, source: 'map',
    });
    if (card && row.candidate_match === 'remote') card.remoteRegion = true;
    if (card && (row.more_locations || read.more_places || card.provider === 'Web') &&
        typeof row.id === 'string' && /^jc_[0-9a-f]{24}$/.test(row.id)) extra.set(row.id, card);
    return card ? [card] : [];
  });
  const cursor = typeof content.next_cursor === 'string' && content.next_cursor.length <= 2048 ? content.next_cursor : '';
  const total = Number.isSafeInteger(content.total) && Number(content.total) >= 0 ? Number(content.total) : undefined;
  const builtAt = clean(record(content.catalog).built_at, 40);
  const repeated = Number.isSafeInteger(content.repeated) && Number(content.repeated) > 0 ? Number(content.repeated) : 0;
  return { items, cursor, total, builtAt, extra, repeated, omitted: rows(content.results).length - items.length };
}

/** Search cards abbreviate multi-country locations. Resolve by ID and URL before local filtering.
 * The country the user asked for is never written into the card as evidence. */
export function expandMapCards(body: string, cards: Map<string, RadarCard>, criteria: RadarCriteria) {
  const content = contentOf(body);
  const observations = new Map(rows(content.read).map(read => [read.id, read]));
  for (const full of rows(content.results)) {
    const card = typeof full.id === 'string' && cards.get(full.id);
    if (!card || typeof full.url !== 'string' || record(full.listing).state !== 'listed') continue;
    try { if (discoveryIdentity(full.url) !== discoveryIdentity(card.url)) continue; } catch { continue; }
    const places = rows(observations.get(full.id)?.places);
    const countries = [...(Array.isArray(full.countries) ? full.countries : []), ...places.map(place => place.country)]
      .map(value => clean(value).toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code));
    const locations = Array.isArray(full.locations) ? full.locations.map(value => clean(value, 120)).filter(Boolean) : [];
    card.countries = Array.from(new Set([...card.countries, ...countries])).slice(0, 100);
    const focus = places.filter(place => criteria.country && place.country === criteria.country).map(place => clean(place.city));
    const country = criteria.country && card.countries.includes(criteria.country)
      ? new Intl.DisplayNames('en', { type: 'region' }).of(criteria.country) : '';
    const matching = locations.filter(place => criteria.location && terms(place).includes(terms(criteria.location)));
    if (locations.length) {
      const visible = Array.from(new Set([...matching, ...focus, country, ...locations].filter(Boolean)));
      card.location = join(visible.slice(0, 5)).slice(0, 450) + (visible.length > 5 ? ` · +${visible.length - 5}` : '');
    }
    const provider = clean(record(full.source).ats);
    if (card.provider === 'Web' && /^[a-z][a-z0-9_-]{1,39}$/i.test(provider)) card.provider = provider[0].toUpperCase() + provider.slice(1);
  }
}

export async function searchMap(criteria: RadarCriteria, signal: AbortSignal, date: Date,
  previous?: Record<string, string>, read = downloadMapPage, details = downloadMapDetails) {
  const items: RadarCard[] = [];
  const report: SourceReport = { name: MAP_PROVIDER, provider: MAP_PROVIDER, state: 'ok', count: 0 };
  const queries = mapQueries(criteria);
  const pending = new Map(queries.map((_, i) => [String(i), previous?.[String(i)] || '']));
  if (previous) pending.forEach((_, key) => { if (!Object.hasOwn(previous, key)) pending.delete(key); });
  if (!criteria.useMap || !pending.size) throw new Error('MAP_NOT_ENABLED');
  let pages = 0;
  const seen = new Set<string>();
  const extra = new Map<string, RadarCard>();
  try {
    while (pending.size && pages < PAGE_BUDGET) {
      const [key, cursor] = pending.entries().next().value!;
      const filters = mapFilters(criteria, queries[Number(key)], date, cursor);
      const page = await paced('mcp.career-ops.org', signal, () => read(filters, signal), 1100);
      const result = parseMap(page.html);
      report.repeated = (report.repeated ?? 0) + result.repeated;
      report.omitted = (report.omitted ?? 0) + result.omitted;
      result.extra.forEach((card, id) => extra.set(id, card));
      pending.delete(key);
      pages++;
      if (queries.length === 1) report.total = result.total;
      if (result.builtAt) report.builtAt = result.builtAt;
      items.push(...result.items);
      // A cursor belongs to one query. Two role alternatives may use the same offset.
      const marker = key + ':' + result.cursor;
      if (result.cursor && !seen.has(marker) && cursor !== result.cursor) {
        seen.add(marker);
        pending.set(key, result.cursor);
      } else if (result.cursor) report.state = 'partial';
    }
    if (pending.size && report.state === 'ok') report.state = 'more';
    // At most two additional public reads for the entire search.
    const ids = Array.from(extra.keys()).slice(0, LIMIT * 2);
    for (let start = 0; start < ids.length; start += LIMIT) {
      const batch = ids.slice(start, start + LIMIT);
      const page = await paced('mcp.career-ops.org', signal, () => details(batch, signal), 1100);
      expandMapCards(page.html, extra, criteria);
    }
  } catch (error) {
    checkCancellation(signal, pages);
    report.state = pages ? 'partial' : failureState(error);
    if (!pages && !previous || failureState(error) === 'blocked') pending.clear();
  }
  report.count = items.length;
  // Empty cursors identify alternatives that had not started when a later page failed.
  return { items, report, cursors: Object.fromEntries(pending) };
}
