import { CEFR_RANK, detectOfferLanguageRequirements, type CefrLevel } from '@/lib/curation-constraints';
import { jobTermLabels } from '@/lib/cv-optimization/facts';
import { extractRequirementsSection } from '@/lib/matching/offer-card';
import type { Inspection } from './liveness';

// Families are used for exclusions only. A related framework never counts as an exact CV match.
const families = {
  Java: ['Java', 'Spring Boot'],
  Go: ['Go'],
  '.NET': ['.NET', 'C#'],
  COBOL: ['COBOL'],
  Python: ['Python', 'Django', 'Flask', 'FastAPI'],
  'Node.js': ['Node.js', 'TypeScript', 'JavaScript', 'Next.js'],
  PHP: ['PHP', 'Laravel'],
} as const;
export type Stack = keyof typeof families;
export type PublicRequirements = {
  english: CefrLevel | null;
  englishRequired: boolean;
  minYears: number | null;
  primary: Stack[];
};

export function stacksFor(labels: ReadonlySet<string>) {
  return (Object.keys(families) as Stack[]).filter(stack => families[stack].some(term => labels.has(term)));
}

const optional = /\b(?:nice[ -]to[ -]have|bonus|good to have|a plus|preferred|preferably|desirable|optional|not (?:strictly )?(?:required|necessary|essential|a must)|no (?:es |se )?(?:necesita|obligatori[oa]|imprescindible|necesari[oa]|requerid[oa]|un requisito|requiere|exige)|deseable|opcional|valorable|se valora(?:ra)?|preferible(?:mente)?|seria un plus|sin experiencia)\b/;
const optionalHeading = /^(?:nice[ -]to[ -]haves?|preferred qualifications|bonus(?: points)?|desirable|optional|requisitos (?:deseables|valorables)|valoramos|se valorara|un plus)\s*[:?]?\s*$/;
const requiredHeading = /^(?:minimum qualifications|required qualifications|requirements|qualifications|must[ -]haves?|requisitos(?: minimos| obligatorios)?|imprescindible|que (?:buscamos|pedimos|necesitas))\b/;
const mandatory = /\b(?:mandatory|required|must(?:[ -]have)?|essential|primary|main (?:language|stack)|obligatori[oa]|imprescindible|indispensable|principal|requerid[oa]|requerimos|se requiere|requisito)\b/;
const alternatives = /\b(?:or|o|either|uno de|one of|such as|por ejemplo|e\.g|como(?! (?:lenguaje|tecnologia|stack) principal)|alternativ[ea]s?)\b/;
const experience = /\b(?:experience|experiencia|desarrollo|trabajando|desarrollando|programando|working|building|developing|programming|professional|hands.on|trayectoria)\b/;
const yearPattern = /(?<![\d.,])(\d{1,2})\s*\+?(?:\s*(?:-|–|—|to|a|y|and)\s*\d{1,2}\+?)?\s*(?:anos?|years?|yrs?)\b/g;

function minimumYears(line: string, required: boolean) {
  if (/\b(?:founded|our company|as a company|we have|we are|llevamos|empresa con|nuestra empresa|en el mercado|antiguedad|desde hace|benefits|beneficios|vacaciones|anniversary|after|up to|hasta)\b/.test(line)) return null;
  let min: number | null = null;
  for (const match of Array.from(line.matchAll(yearPattern))) {
    const years = Number(match[1]);
    const before = line.slice(Math.max(0, match.index! - 48), match.index);
    const after = line.slice(match.index! + match[0].length, match.index! + match[0].length + 60);
    if (!years || years > 50 || /\b(?:old|edad|history|historia|ago|fundada|operating)\b/.test(after)) continue;
    if (!experience.test(before + ' ' + after) && !/^\s+(?:as|como)\s+/.test(after) &&
      !/\b(?:at least|minimum of|minimo(?: de)?|al menos|more than|mas de)\s*$/.test(before) &&
      !(required && /\b(?:in|en|with|con|of|de)\b/.test(after))) continue;
    const value = years + (/\b(?:more than|mas de|over)\s*$/.test(before) ? 1 : 0);
    min = min !== null && /\b(?:or|o)\b/.test(before) ? Math.min(min, value) : Math.max(min ?? 0, value);
  }
  return min;
}

function stackIn(text: string) {
  return stacksFor(new Set(jobTermLabels(text)));
}

/** A conservative allow-list. No free text, URLs, profile or CV is persisted here. */
export function detectRequirements(title: string, description: string): PublicRequirements {
  let english: CefrLevel | null = null, minYears: number | null = null;
  let englishRequired = false, inOptional = false, inRequired = false;
  const titleStacks = stackIn(title);
  const primary = new Set<Stack>();
  const lines = (title + '\n' + extractRequirementsSection(description).text)
    .split(/[\n;•]+|(?<=[.!?])\s+|\s+-\s+(?=[A-ZÁÉÍÓÚ])|,\s*(?=[^,\n.]{0,42}\b(?:nice to have|optional|valorable|deseable|se valora|preferred|preferible|a plus|a bonus))/i);
  for (const raw of lines) {
    const line = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^[\s#*¿:-]+/, '').trim();
    if (!line) continue;
    if (requiredHeading.test(line)) { inRequired = true; inOptional = false; }
    if (optionalHeading.test(line)) { inOptional = true; inRequired = false; }
    if (inOptional || optional.test(line)) continue;
    if (/\b(?:english|ingles)\b/.test(line)) {
      // Fluent has no exact CEFR mapping. Prefer explicit levels and use C1 only as a fallback.
      const languageText = line.replace(/\b(?:react|cloud|mobile)[ -]native\b/g, '');
      const explicit = detectOfferLanguageRequirements(languageText);
      const languages = explicit.some(lang => lang.language === 'en' && lang.minimumLevel)
        ? explicit : detectOfferLanguageRequirements(languageText.replace(/\b(?:fluency|fluent(?:ly)?|fluid[oa]s?|fluidez)\b/g, 'c1'));
      for (const lang of languages) {
        if (lang.language !== 'en' || !lang.required) continue;
        englishRequired = true;
        if (lang.minimumLevel && (!english || CEFR_RANK[lang.minimumLevel] > CEFR_RANK[english])) english = lang.minimumLevel;
      }
    }
    const value = minimumYears(line, inRequired);
    if (value) minYears = Math.max(value, minYears ?? 0);
    if (raw === title || alternatives.test(line)) continue;
    if (mandatory.test(line) || (inRequired && (experience.test(line) || line.length < 50)) || value) {
      const stacks = stackIn(raw);
      // A list of tools is not sufficient evidence of a primary language.
      if (stacks.length === 1) primary.add(stacks[0]);
    }
  }
  const role = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const dominant = titleStacks.length === 1 && !optional.test(role) && !alternatives.test(role)
    && !/[\/|]/.test(role.replace(/(?:[oa]\/[oa]|java\s*\/\s*spring)/g, ''));
  return { english, englishRequired, minYears, primary: dominant ? titleStacks : Array.from(primary) };
}

export function publicRequirements({ check, detail }: Inspection) {
  return check.status === 'active' && detail?.description ? detectRequirements(detail.title, detail.description) : null;
}
