import { usableOfferDescription } from '@/lib/offer-import/types';

export const MAX_JOB_TEXT = 30_000;
export const MAX_TERMS = 12;
const commonTerms = [
  'Zendesk', 'Jira', 'CRM', 'Salesforce', 'SAP', 'Excel', 'SQL', 'Power BI', 'Tableau', 'Python',
  'JavaScript', 'TypeScript', 'Java', 'C++', 'C#', '.NET', 'React', 'Angular', 'Node.js', 'Git',
  'Playwright', 'Cypress', 'Docker', 'AWS', 'Google Analytics', 'SEO', 'Figma', 'QA', 'Scrum',
  'soporte', 'atención al cliente', 'incidencias', 'regresión', 'facturación', 'informes', 'inglés',
  'turnos', 'remoto', 'híbrido', 'presencial', 'customer support', 'customer service', 'tickets',
  'regression', 'billing', 'reporting', 'English', 'shifts', 'remote', 'hybrid', 'on-site',
];

// Match complete terms, with accent-insensitive vowels but distinct ñ, C, C++, C# and .NET.
// No regular expression is built from visitor input.
const tokens = new RegExp(String.raw`\.net\b|[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*(?:\+\+|#)?`, 'gu');
function normalize(value: string) {
  return value.toLowerCase().normalize('NFC')
    .replace(/[áàäâ]/g, 'a').replace(/[éèëê]/g, 'e').replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o').replace(/[úùüû]/g, 'u');
}

function words(value: string) {
  return normalize(value).match(tokens)?.join(' ') || '';
}

export function validJobText(value: unknown): value is string {
  return usableOfferDescription(value) && value.length <= MAX_JOB_TEXT && !value.includes('\0')
    && !/^https?:\/\/\S+$/i.test(value.trim()) && words(value).split(' ').length >= 6;
}

export type Mention = { term: string; a: string | null; b: string | null };
export type ComparisonIssue = 'a' | 'b' | 'duplicate' | 'terms';
export type Comparison = { mentions: Mention[]; custom: boolean } | { error: ComparisonIssue };

function description(value: string) {
  return value.trim().split(/\n+|[.!?]\s+/).filter(Boolean).map(line => ({
    text: line.trim(), tokens: ' ' + words(line) + ' ',
  }));
}

function excerpt(lines: ReturnType<typeof description>, term: string) {
  const match = lines.find(line => line.tokens.includes(' ' + term + ' '));
  if (!match) return null;
  // The whole line stays available even if it is one long paragraph.
  return match.text;
}

export function compareJobs(a: string, b: string, terms: string): Comparison {
  if (!validJobText(a)) return { error: 'a' };
  if (!validJobText(b)) return { error: 'b' };
  if (words(a) === words(b)) return { error: 'duplicate' };
  const custom = Boolean(terms.trim());
  if (terms.length > 500 || /[<@>]|https?:\/\//i.test(terms)) return { error: 'terms' };
  const phrases = custom ? terms.split(/[,;\n]/).map(s => s.trim()).filter(Boolean) : commonTerms;
  const unique = new Map<string, string>();
  for (const phrase of phrases) {
    const key = words(phrase);
    if (!key || phrase.length > 45) return { error: 'terms' };
    if (!unique.has(key)) unique.set(key, phrase);
  }
  if (!unique.size || (custom && unique.size > MAX_TERMS)) return { error: 'terms' };

  const left = description(a), right = description(b);
  const mentions = Array.from(unique, ([key, term]) => ({ term, a: excerpt(left, key), b: excerpt(right, key) }))
    .filter(row => custom || row.a || row.b);
  return { custom, mentions };
}
