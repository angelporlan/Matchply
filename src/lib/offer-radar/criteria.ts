import { parseDiscoveryCriteria } from '@/lib/offer-discovery/criteria';
import { discoveryUrl } from '@/lib/offer-import/identity';
import { parseBoard } from './boards';
import {
  CONTRACTS, defaultCriteria, MAX_BOARDS, MAX_CHECK, MAX_SAVE, RadarError,
  type BoardInput, type RadarCriteria, type RadarPayload,
} from './types';

const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const searchCharacter = new RegExp('[\\p{L}\\d]', 'u');
export function parseId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new RadarError('RADAR_INVALID');
  return value.toLowerCase();
}

export function onlyKeys(input: unknown, keys: string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !keys.includes(key))) throw new RadarError('RADAR_INVALID');
}

function integer(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new RadarError('RADAR_INVALID');
  return value;
}

function safeSearch(input: object) {
  try { return parseDiscoveryCriteria(input); }
  catch { throw new RadarError('RADAR_INVALID'); }
}

export function alternatives(input: string) {
  return Array.from(new Set(input.split(',').map(part => part.trim()).filter(Boolean)));
}

export function parseCriteria(input: unknown): RadarCriteria {
  onlyKeys(input, Object.keys(defaultCriteria));
  const options = { ...defaultCriteria, ...input };
  const search = safeSearch({ role: options.role, location: options.location, workplace: options.workplace });
  const role = search?.role ?? '', location = search?.location ?? '';
  const exclude = safeSearch({ role: options.exclude })?.role ?? '';
  const employers = safeSearch({ role: options.employers })?.role ?? '';
  if (typeof options.country !== 'string' || !/^(?:[a-zA-Z]{2})?$/.test(options.country) ||
      typeof options.defaults !== 'boolean' || typeof options.useMap !== 'boolean' || typeof options.useInfoJobs !== 'boolean' ||
      (options.useInfoJobs && (!role || options.country && options.country.toUpperCase() !== 'ES')) ||
      typeof options.remoteRegions !== 'boolean' || typeof options.mapSuggestions !== 'boolean' ||
      (options.mapSuggestions && (!options.useMap || !role)) ||
      (options.remoteRegions && (!options.useMap || !options.country || !['remote', 'any'].includes(options.workplace))) ||
      alternatives(employers).length > 10 || (employers && !searchCharacter.test(employers)) ||
      alternatives(employers).some(name => !searchCharacter.test(name) || name.length > 100) ||
      (options.contract !== 'any' && !CONTRACTS.includes(options.contract)) ||
      !Array.isArray(options.boards) || options.boards.length > MAX_BOARDS ||
      alternatives(role).length > 4 || (role && !searchCharacter.test(role)) || alternatives(exclude).length > 15 ||
      [role, exclude].some(text => alternatives(text).some(phrase => !searchCharacter.test(phrase))) ||
      (location && !searchCharacter.test(location))) {
    throw new RadarError('RADAR_INVALID');
  }
  const boards = options.boards.map(item => {
    onlyKeys(item, ['name', 'url']);
    const { name, url } = parseBoard(item as BoardInput);
    return { name, url };
  });
  if (!options.useMap && !options.useInfoJobs && !options.defaults && !boards.length) throw new RadarError('RADAR_SOURCE');
  if (options.useMap && ((!role && !employers) || (role ? alternatives(role) : ['']).some(phrase =>
    `${phrase} ${location}`.trim().length > 200 ||
      `${phrase} ${location}`.trim().split(/\s+/).length > 10))) {
    throw new RadarError('RADAR_MAP_QUERY');
  }
  return {
    role, employers, remoteRegions: options.remoteRegions, mapSuggestions: options.mapSuggestions,
    location, workplace: search?.workplace ?? 'any', exclude, country: options.country.toUpperCase(),
    contract: options.contract, postedDays: integer(options.postedDays, 365),
    salaryMin: integer(options.salaryMin, 2_000_000), perCompany: integer(options.perCompany, 100),
    defaults: options.defaults, useMap: options.useMap, useInfoJobs: options.useInfoJobs, boards,
  };
}

export function parseIds(value: unknown, limit: number) {
  if (!Array.isArray(value) || value.length < 1 || value.length > limit) throw new RadarError('RADAR_LIMIT');
  return Array.from(new Set(value.map(parseId)));
}

export function parseTask(input: unknown): RadarPayload {
  if (!input || typeof input !== 'object') throw new RadarError('RADAR_INVALID');
  const { action, requestId: rawId } = input as Record<string, unknown>;
  const requestId = parseId(rawId);
  if (action === 'search') {
    onlyKeys(input, ['action', 'requestId', 'criteria', 'continueFrom']);
    const criteria = parseCriteria(input.criteria);
    if (input.continueFrom !== undefined && !criteria.useMap && !criteria.useInfoJobs) throw new RadarError('RADAR_INVALID');
    return { action, requestId, criteria, ...(input.continueFrom !== undefined && { continueFrom: parseId(input.continueFrom) }) };
  }
  if (action === 'import') {
    onlyKeys(input, ['action', 'requestId', 'links']);
    if (!Array.isArray(input.links) || !input.links.length || input.links.length > MAX_CHECK) throw new RadarError('RADAR_LIMIT');
    const links = input.links.map(url => {
      if (typeof url !== 'string' || url.length > 2000) throw new RadarError('RADAR_INVALID');
      try { return discoveryUrl(url); } catch { throw new RadarError('RADAR_SOURCE'); }
    });
    return { action, requestId, links: Array.from(new Set(links)) };
  }
  if (action === 'verify' || action === 'checkApplications' || action === 'save') {
    onlyKeys(input, ['action', 'requestId', 'ids']);
    return { action, requestId, ids: parseIds(input.ids, action === 'save' ? MAX_SAVE : MAX_CHECK) };
  }
  throw new RadarError('RADAR_INVALID');
}
