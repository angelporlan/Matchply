import { parseCefrLevel } from '@/lib/curation-constraints';
import {
  canRemember, compatibleAnswer, manualOnly, questionKey, shouldRemember,
  type AnswerRow, type MemoryEntry, type StoredQuestion,
} from './questions';

export type CandidateContext = { cv: string; profile: unknown };
type Suggestion = { answer: string; source: 'cv' | 'profile' | 'conflict'; evidence?: string };

function distinct(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function fact(values: string[], profile = ''): Suggestion | undefined {
  const unique = distinct([...values, profile]);
  if (unique.length > 1) return { answer: '', source: 'conflict' };
  if (!unique.length) return undefined;
  return { answer: unique[0], source: values.length ? 'cv' : 'profile', evidence: unique[0] };
}

/** Only explicit, unambiguous facts. Never estimate skill-specific tenure from a job date range. */
export function candidateFacts({ cv, profile }: CandidateContext): Record<string, Suggestion | undefined> {
  const data = (profile && typeof profile === 'object' ? profile : {}) as Record<string, unknown>;
  const lines = cv.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*+/g, '').trim().split(/\r?\n/);
  const header = lines.slice(0, 8).join('\n').split(/\n##\s/)[0].slice(0, 1500);
  const name = lines[0]?.match(/^#\s+([A-Za-zÀ-ÖØ-öø-ÿ.'’-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ.'’-]+){1,5})\s*$/)?.[1];
  const emails = header.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/ig) || [];
  const contacts = header.split(/[\n|·]/).map(s => s.trim());
  const labelledNames = (pattern: RegExp) => contacts.flatMap(s => {
    const value = s.match(pattern)?.[1]?.trim();
    return value && /^[A-Za-zÀ-ÖØ-öø-ÿ.'’-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ.'’-]+){0,4}$/.test(value) ? [value] : [];
  });
  const numbers = (items: string[]) => items.map(s => s.replace(/^(?:tel[eé]fono(?: m[oó]vil)?|phone|m[oó]vil|mobile(?: phone)?|tel)\.?[:\s]+/i, ''))
    .filter(s => /^\+?[\d(][\d.() -]{6,23}\d$/.test(s) && /^\d{9,15}$/.test(s.replace(/\D/g, '')));
  const english = lines.flatMap(line => {
    if (/\b(?:objetivo|objetivos|target|goal|requiere|requisito|requisitos|minimum|required|preparando|aspirando|deseado|estudiando|studying|aiming|se busca)\b/i.test(line)) return [];
    if (!/^(?:[-•]\s*)?(?:idiomas?\s*[:|·-]\s*|languages?\s*[:|·-]\s*)?(?:ingl[eé]s|english)\b/i.test(line.trim()) &&
        !/[,;|•·/]\s*(?:ingl[eé]s|english)\b/i.test(line)) return [];
    if (/[abc][12]\s*(?:[\/-]|a |to )\s*[abc][12]/i.test(line)) return [];
    const matches = Array.from(line.matchAll(/(?:^|[,;|•·/\s-])(?:ingl[eé]s|english)\s*[:(—-]?\s*(?:nivel\s+|level\s+)?([abc][12])\b/gi));
    return matches.map(m => m[1].toUpperCase());
  });
  const level = parseCefrLevel(data.englishLevel);
  const years = typeof data.experienceYears === 'number' ? data.experienceYears : Number.NaN;
  const links = cv.slice(0, 2600);
  const result: Record<string, Suggestion | undefined> = {
    'field:name': name && !/\b(resume|curriculum|currículum|cv|vitae|profile|perfil|developer|engineer|desarrollador[a]?)\b/i.test(name) ? fact([name.trim()]) : undefined,
    'field:email': fact(emails),
    'field:given-name': fact(labelledNames(/^(?:nombre de pila|first name|given name)\s*:\s*(.+)$/i)),
    'field:family-name': fact(labelledNames(/^(?:apellidos|family name|last name|surname)\s*:\s*(.+)$/i)),
    'field:phone': fact(numbers(contacts)),
    'field:mobile': fact(numbers(contacts.filter(s => /^(?:tel[eé]fono m[oó]vil|m[oó]vil|mobile)\b/i.test(s)))),
    'field:linkedin': fact(links.match(/https:\/\/(?:[\w-]+\.)?linkedin\.com\/in\/[\w%-]+\/?/ig) || []),
    'field:github': fact(links.match(/https:\/\/github\.com\/[\w-]+\/?(?=[\s)|]|$)/ig) || []),
    'field:english': fact(english, level ? level.toUpperCase() : ''),
    'field:years': Number.isFinite(years) && years >= 0 && years <= 80 ? fact([], String(years)) : undefined,
  };
  return result;
}

export function prepareRows(questions: StoredQuestion[], memories: MemoryEntry[], context: CandidateContext): AnswerRow[] {
  const saved = memories.map(item => ({ key: questionKey(item.question), item }));
  const facts = candidateFacts(context);
  return questions.map(({ question, options, answer, memoryId }): AnswerRow => {
    const base = { question, ...(options?.length && { options }), answer: '', remember: false };
    if (manualOnly(question)) return { ...base, source: 'manual' };
    const key = questionKey(question);
    const matches = canRemember(question) ? saved.filter(row => row.key === key).map(row => row.item) : [];
    const memory = memoryId ? matches.find(item => item.id === memoryId) : matches.length === 1 ? matches[0] : undefined;
    const ref = memory ? { id: memory.id, revision: memory.revision } : undefined;
    if (answer !== undefined) return { ...base, memory: ref, answer, source: answer ? 'saved' : 'empty' };
    // A forgotten answer must not silently reappear from a newer record or from the CV.
    if (memoryId && memory?.id !== memoryId) return { ...base, source: 'empty', memory: ref };
    if (!memoryId && matches.length > 1) return { ...base, source: 'conflict' };
    const suggestion = memory ? { answer: memory.answer, source: 'memory' as const } : facts[key];
    const compatible = suggestion && compatibleAnswer(suggestion.answer, options);
    if (suggestion && !compatible) return { ...base, source: 'conflict', memory: ref };
    return {
      ...base, ...suggestion, memory: ref, answer: compatible || '', source: suggestion?.source ?? 'empty',
      remember: Boolean(memory) || (!suggestion && shouldRemember(question)),
    };
  });
}
