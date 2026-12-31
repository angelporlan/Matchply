import { CEFR_RANK, getLanguageRequirementCap, parseCefrLevel, parseHardConstraints, type CefrLevel } from '@/lib/curation-constraints';
import { terms } from './filter';
import { stacksFor, type PublicRequirements } from './requirements';
import { record } from './posting';

export type FitPreferences = { maxEnglish: CefrLevel | null; strictStack: boolean; strictYears: boolean };
export type FitResult = {
  score: number | null;
  shared: string[];
  missing: string[];
  favorite: boolean;
  excluded: ('english' | 'stack' | 'experience')[];
};

export function fitCandidate(profile: Record<string, unknown>, base: { hasBase: boolean; labels: Set<string> }) {
  const settings = record(profile.radarPreferences);
  const preferences: FitPreferences = {
    maxEnglish: parseCefrLevel(settings.maxEnglish),
    strictStack: settings.strictStack !== false,
    strictYears: settings.strictYears !== false,
  };
  const locations = typeof profile.preferredLocations === 'string'
    ? profile.preferredLocations.slice(0, 1000).split(/[,;|\n/]+/).map(terms).filter(Boolean) : [];
  const years = profile.experienceYears;
  return { ...base, preferences, locations, stacks: new Set(stacksFor(base.labels)),
    experienceYears: typeof years === 'number' && years >= 0 && years <= 80 ? years : null,
    constraints: parseHardConstraints({ scoringPreferences: profile.scoringPreferences,
      curationCriteria: typeof profile.curationCriteria === 'string' ? profile.curationCriteria.slice(0, 10000) : '' }) };
}

/** Run only on an authenticated read. Missing evidence is never a failing requirement. */
export function assessFit(candidate: ReturnType<typeof fitCandidate>, item: {
  requirements: PublicRequirements | null; publicSkills: string[] | null; location: string | null;
}): FitResult {
  const { requirements: required, location } = item;
  const { preferences, labels, experienceYears } = candidate;
  const excluded: FitResult['excluded'] = [];
  const cap = required?.englishRequired ? getLanguageRequirementCap([
    { language: 'en', required: true, minimumLevel: required.english, evidence: '' },
  ], candidate.constraints) : null;
  if (cap?.mode === 'reject' || (required?.english && preferences.maxEnglish &&
    CEFR_RANK[required.english] > CEFR_RANK[preferences.maxEnglish])) excluded.push('english');
  if (preferences.strictYears && required?.minYears && experienceYears !== null && required.minYears > experienceYears) excluded.push('experience');
  if (preferences.strictStack && labels.size && required?.primary.length &&
    !required.primary.some(stack => candidate.stacks.has(stack))) excluded.push('stack');

  const place = ' ' + terms(location ?? '') + ' ';
  const favorite = candidate.locations.some(city => place.includes(' ' + city + ' '));
  const skills = Array.from(new Set(item.publicSkills));
  const shared = skills.filter(term => labels.has(term));
  const missing = labels.size ? skills.filter(term => !labels.has(term)) : [];
  // A coverage indicator, not an interview probability. A city alone cannot create a match.
  const score = skills.length && labels.size
    ? Math.min(cap?.maxScore ?? 100, Math.round(95 * shared.length / skills.length) + (favorite && shared.length ? 5 : 0)) : null;
  return { score, shared, missing, favorite, excluded };
}

export function fitOrder(a: FitResult, b: FitResult) {
  return (b.score ?? -1) - (a.score ?? -1) || b.shared.length - a.shared.length || Number(b.favorite) - Number(a.favorite);
}

export function frequentGaps(matches: Pick<FitResult, 'missing'>[]) {
  const counts = new Map<string, number>();
  for (const { missing } of matches) {
    for (const term of Array.from(new Set(missing))) counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en')).slice(0, 3);
}
