import { DiscoveryError, type DiscoveryCriteria } from './types';

export const blankCriteria: DiscoveryCriteria = { role: '', location: '', workplace: 'any' };

function searchText(value: unknown, max: number): string {
  if (value === undefined) return '';
  // Searches are public. Keep contact details, links and control characters out of queries.
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f@]|https?:\/\/|www\.|(?:\d[\s.()+-]*){9}/i.test(value)) {
    throw new DiscoveryError('DISCOVERY_INVALID_CRITERIA');
  }
  return value.trim().replace(/\s+/g, ' ');
}

/** Search preferences do not become statements in the candidate's CV or profile. */
export function parseDiscoveryCriteria(value: unknown): DiscoveryCriteria | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !['role', 'location', 'workplace'].includes(k))) {
    throw new DiscoveryError('DISCOVERY_INVALID_CRITERIA');
  }
  const input = value as Record<string, unknown>;
  const role = searchText(input.role, 120);
  const location = searchText(input.location, 80);
  const workplace = input.workplace === undefined ? 'any' : input.workplace;
  if (workplace !== 'any' && workplace !== 'remote' && workplace !== 'hybrid' && workplace !== 'onsite') {
    throw new DiscoveryError('DISCOVERY_INVALID_CRITERIA');
  }
  return role || location || workplace !== 'any' ? { role, location, workplace } : undefined;
}

/** Never silently include a hybrid, ambiguous or unknown mode in a remote-only search. */
export function acceptsWorkplace(value: string | null, criteria?: DiscoveryCriteria): boolean {
  const target = criteria?.workplace;
  if (!target || target === 'any') return true;
  if (!value) return false;
  const mode = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\b(no|non|not|sin|except|never|nunca|ni)\b/.test(mode)) return false;
  if (/\b(hybrid|hibrid[oa]|semipresencial|mixt[ao])\b/.test(mode)) return target === 'hybrid';
  const remote = /\b(remote|remot[oa]|teletrabajo|work from home|wfh)\b/.test(mode);
  const onsite = /\b(on[ -]?site|presencial|in[ -]?office|oficina|office)\b/.test(mode);
  if (remote && onsite) return false;
  return target === 'remote' ? remote : target === 'onsite' && onsite;
}
