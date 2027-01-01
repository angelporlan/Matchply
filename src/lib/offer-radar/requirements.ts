import { CEFR_RANK, detectOfferLanguageRequirements, normalizeLanguage, type CefrLevel } from '@/lib/curation-constraints';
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

const optional = /\b(?:nice[ -]to[ -]haves?|bonus|good to have|a plus|preferred|preferably|ideally|idealmente|desirable|optional(?:ly)?|not (?:strictly )?(?:required|require|necessary|essential|a must|a requirement)|no (?:es |se )?(?:necesita|obligatori[oa]|imprescindible|necesari[oa]|requerid[oa]|un requisito|requiere|exige)|deseables?|opcional(?:es)?|valorables?|se valora(?:ra)?n?|preferible(?:mente)?|un plus|sin experiencia)\b/;
const optionalHeading = /^(?:nice[ -]to[ -]haves?|preferred (?:qualifications|skills)|bonus(?: points)?|desirable|optional|(?:requisitos )?(?:deseables?|valorables?|opcional(?:es)?)|valoramos|se valorara|un plus)\s*[:?]?\s*$/;
const requiredHeading = /^(?:minimum qualifications|required qualifications|requirements|qualifications|must[ -]haves?|requisitos(?: minimos| obligatorios)?|imprescindible|que (?:buscamos|pedimos|necesitas))\b/;
const mandatory = /\b(?:mandatory|require[ds]?|must(?:[ -]have)?|essential|primary|main (?:language|stack)|obligatori[oa]|imprescindible|indispensable|principal|requerid[oa]|requerimos|requiere|exige|es necesari[oa]|requisito|debes? (?:tener|dominar|conocer|saber))\b/;
const alternatives = /\b(?:or|o|either|uno de|one of|such as|por ejemplo|e\.g|como(?! (?:lenguaje|tecnologia|stack) principal)|alternativ[ea]s?)\b/;
const experience = /\b(?:experience|experiencia|desarrollo|trabajando|desarrollando|programando|working|building|developing|programming|professional|hands.on|trayectoria)\b/;
const yearPattern = /(?<![\d.,])(\d{1,2})\s*\+?(?:\s*(?:-|–|—|to|a|y|and)\s*\d{1,2}\+?)?\s*(?:anos?|years?|yrs?)\b/g;

const normalize = (raw: string) => raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[*_`]/g, '').replace(/^[\s#¿:-]+/, '').trim();

// Keep alternatives and lists together. Only separate a preference from a different
// subject, e.g. “English C1 required and Python is a plus”, in either order.
function clauses(text: string) {
  const sentences = text.split(/[\n;•]+|(?<=[.!?])\s+|\s+-\s+(?=[A-ZÁÉÍÓÚ])/i);
  return sentences.flatMap(raw => {
    if (!optional.test(normalize(raw))) return [raw];
    const split = raw.split(/,\s+|\s+(?:and|but|y|pero|\/)\s+/i);
    if (split.length < 2) return [raw];
    // “English C1, preferred” and “Python, Java or Go optional” remain optional lists.
    const parts = split.map(normalize);
    if (parts.some(line => optional.test(line) && !/[a-z0-9]/.test(line.replace(optional, '')))) return [raw];
    const distinct = parts.some(line => !optional.test(line) && (mandatory.test(line) ||
      (!optional.test(parts[0]) && (experience.test(line) || line.search(yearPattern) >= 0 || /\b(?:english|ingles|[abc][12])\b/.test(line)))));
    return distinct ? split : [raw];
  });
}

function languageRequirements(line: string) {
  const text = line.replace(/\b(?:react|cloud|mobile)[ -]native\b/g, '')
    .replace(/\b(?:written and spoken|spoken and written|hablado y escrito|escrito y hablado)\b/g, '')
    // Distinguish “written English C1” from “CV must be written in English”.
    .replace(/\b(?:written(?!\s+in\b)|escrit[oa]s?(?!\s+en\b))\b/g, '')
    // A shared level belongs to both languages in “English and Spanish C1”.
    .replace(/\b([a-z]+)\s+(?:and|y|e|&)\s+([a-z]+)\b/g, (pair, first, second) =>
      normalizeLanguage(first) && normalizeLanguage(second) && [first, second].some(word => normalizeLanguage(word) === 'en')
        ? 'english' : pair);
  // “Fluent in English, native in Spanish” qualifies two different languages.
  const clauses = text.split(',');
  const separated = clauses.length > 1 && clauses.every(part => part.split(/\W+/).some(word => normalizeLanguage(word) && word.length > 2));
  const english = separated ? clauses.filter(part => /\b(?:english|ingles)\b/.test(part)).join('\n') : text;
  const explicit = detectOfferLanguageRequirements(english);
  // Fluent has no exact CEFR mapping. Prefer an explicit level in the same English clause.
  return explicit.some(lang => lang.language === 'en' && lang.minimumLevel)
    ? explicit : detectOfferLanguageRequirements(english.replace(/\b(?:fluency|fluent(?:ly)?|fluid[oa]s?|fluidez)\b/g, 'c1'));
}

function minimumYears(line: string, required: boolean) {
  let min: number | null = null;
  for (const match of Array.from(line.matchAll(yearPattern))) {
    const years = Number(match[1]);
    const before = line.slice(Math.max(0, match.index! - 75), match.index);
    const after = line.slice(match.index! + match[0].length, match.index! + match[0].length + 60);
    // Match the context of this number, not an unrelated company age or perk elsewhere.
    if (!years || years > 50 || /^\s*(?:old|de edad|ago|of history|de historia|en el mercado|in business|operating)\b/.test(after)) continue;
    if (/\b(?:after|up to|at most|no more than|maximum(?: of)?|hasta|maximo(?: de)?|antiguedad|desde hace)\s*$/.test(before)) continue;
    if (/\b(?:company with|(?:our team|our company) has|we (?:have|are)|llevamos|empresa con|nuestra empresa tiene|fundada hace)\s*(?:(?:over|more than|mas de|casi|nearly)\s*)?$/.test(before)) continue;
    if (/\bwe have been [^,]*\bfor (?:over |more than )?$/.test(before)) continue;
    if (!before.includes(',') && /^(?:con |with )?(?:mas de |over |more than )?\d+\+? (?:anos? de experiencia|years? of experience)[^,]*,\s*(?:buscamos|somos|ofrecemos|ayudamos|we|our)\b/.test(line)) continue;
    if (!experience.test(before + ' ' + after) && !/^\s+(?:as|como)\s+/.test(after) &&
      !/\b(?:at least|minimum of|minimo(?: de)?|al menos|more than|mas de)\s*$/.test(before) &&
      !(/^\s+(?:in|with|en|con)\s+/.test(after) && (mandatory.test(line) || stackIn(after).length)) &&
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
  const lines = clauses(title + '\n' + extractRequirementsSection(description).text);
  for (const raw of lines) {
    const line = normalize(raw);
    if (!line) continue;
    if (requiredHeading.test(line)) { inRequired = true; inOptional = false; }
    if (optionalHeading.test(line)) { inOptional = true; inRequired = false; }
    if (inOptional || optional.test(line)) continue;
    if (/\b(?:english|ingles)\b/.test(line)) {
      for (const lang of languageRequirements(line)) {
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
  const role = normalize(title);
  const dominant = titleStacks.length === 1 && !optional.test(role) && !alternatives.test(role)
    && !/[\/|]/.test(role.replace(/(?:[ora]\/[oa]\b|\b[hmfw]\/[mf](?:\/d)?\b|java\s*\/\s*spring)/g, ''));
  return { english, englishRequired, minYears, primary: dominant ? titleStacks : Array.from(primary) };
}

export function publicRequirements({ check, detail }: Inspection) {
  return check.status === 'active' && detail?.description ? detectRequirements(detail.title, detail.description) : null;
}
