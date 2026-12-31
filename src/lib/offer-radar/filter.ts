import { createHash } from 'node:crypto';
import { discoveryIdentity } from '@/lib/offer-import/identity';
import { alternatives } from './criteria';
import { MAX_RESULTS, type RadarCard, type RadarCriteria } from './types';

const separators = new RegExp('[^\\p{L}\\d+#]+', 'gu');
export function terms(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\b(front|back)[ -]?end\b/g, '$1end').replace(/\bfull[ -]?stack\b/g, 'fullstack')
    .replace(/\bnode\.js\b/g, 'nodejs').replace(/(^|\s)\.net\b/g, '$1dotnet')
    .replace(separators, ' ').trim();
}

function phrases(input: string) {
  return alternatives(input).map(terms).filter(Boolean).map(phrase => phrase.split(' '));
}

function contains(tokens: Set<string>, groups: string[][]) {
  return groups.some(group => group.every(word => tokens.has(word)));
}

export function titleMatches(title: string, role: string) {
  const groups = phrases(role);
  return !groups.length || contains(new Set(terms(title).split(' ')), groups);
}

// Only stated places, including unambiguous Spanish cities. Never treat "remote" as a country.
const spain = /\b(?:espana|spain|madrid|barcelona|valencia|malaga|sevilla|seville|murcia|alicante|zaragoza|granada|bilbao|coruna|donostia|santander|valladolid|las palmas|palma de mallorca|oviedo|cadiz|vigo|tarragona|pamplona|salamanca)\b/;
const regionNames = ['es', 'en'].map(locale => new Intl.DisplayNames([locale], { type: 'region' }));
function countryMatches(card: RadarCard, country: string, place: string) {
  if (!country || card.countries.includes(country)) return true;
  if (card.countries.length) return false;
  const full = ` ${place} `;
  // Two-letter words such as “in”, “it” and “de” also occur in ordinary location names.
  return new RegExp(`(?:^|[,·(\\s/-])${country}(?:$|[,·)\\s/-])`).test(card.location ?? '')
    || regionNames.some(names => full.includes(` ${terms(names.of(country) || country)} `))
    || (country === 'ES' && spain.test(place) && !/\b(?:venezuela|colombia|usa|united states|argentina|mexico)\b/.test(place));
}

export function signature(card: RadarCard) {
  // A hint only. Different links are never collapsed based on wording.
  const title = terms(card.title).replace(/\b(?:m f d|h m d|m f|h m|f m d)\b/g, '').trim();
  return createHash('sha256').update(JSON.stringify([terms(card.company), title, terms(card.location ?? '')])).digest('hex');
}

export function listingKey(url: string) {
  return createHash('sha256').update(discoveryIdentity(url)).digest('hex');
}

export function shortlist(cards: RadarCard[], criteria: RadarCriteria, now = new Date()) {
  const role = phrases(criteria.role), employers = phrases(criteria.employers), exclude = phrases(criteria.exclude);
  const place = terms(criteria.location);
  const instant = now.toISOString();
  const today = instant.slice(0, 10);
  const since = new Date(now.getTime() - criteria.postedDays * 86400000).toISOString().slice(0, 10);
  const unique = new Map<string, RadarCard>();
  const overlap = new Set<string>();
  let duplicates = 0, filtered = 0;
  for (const card of cards) {
    const title = terms(card.title);
    const location = terms(card.location ?? '');
    const posted = card.publishedAt;
    if ((role.length && !contains(new Set(title.split(' ')), role) && !(criteria.mapSuggestions && card.source === 'map')) ||
        (employers.length && !contains(new Set(terms(card.company).split(' ')), employers)) ||
        (exclude.length && contains(new Set(`${title} ${terms(card.company)}`.split(' ')), exclude)) ||
        (place && !` ${location} `.includes(` ${place} `)) ||
        (!countryMatches(card, criteria.country, location) &&
          !(criteria.remoteRegions && card.source === 'map' && card.remoteRegion && card.workplace === 'remote')) ||
        (criteria.workplace !== 'any' && criteria.workplace !== card.workplace) ||
        (criteria.contract !== 'any' && criteria.contract !== card.contract) ||
        (posted && posted > today) || (card.closingDate && card.closingDate < today) || (card.closingAt && card.closingAt <= instant) ||
        (criteria.postedDays && (!posted || posted < since)) ||
        (criteria.salaryMin && (!card.annualMaxEur || card.annualMaxEur < criteria.salaryMin))) {
      filtered++;
      continue;
    }
    const key = listingKey(card.url);
    const previous = unique.get(key);
    if (previous) {
      duplicates++;
      if (previous.source !== card.source && previous.source !== 'file' && card.source !== 'file') overlap.add(key);
      if (previous.source === 'direct' || card.source !== 'direct') continue;
    }
    unique.set(key, card);
  }
  const sorted = Array.from(unique.values()).sort((a, b) =>
    (b.publishedAt || '').localeCompare(a.publishedAt || '') || a.title.localeCompare(b.title) || a.url.localeCompare(b.url));
  const companies = new Map<string, number>();
  const items = sorted.filter(card => {
    const key = terms(card.company);
    const count = companies.get(key) ?? 0;
    companies.set(key, count + 1);
    return !criteria.perCompany || count < criteria.perCompany;
  }).slice(0, MAX_RESULTS);
  return { items, duplicates, filtered, held: unique.size - items.length, ...(overlap.size ? { overlap } : {}) };
}
