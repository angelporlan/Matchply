import type { MatchEvidenceSnapshot } from './matching/types';

export const LETTER_LIMIT = 8000;
export const ANSWER_LIMIT = 1500;
export const QUESTION_LIMIT = 1000;
export const PRACTICE_LIMIT = 12;
export const STORY_FIELDS = ['situation', 'task', 'action', 'result', 'reflection'] as const;
export type StoryField = typeof STORY_FIELDS[number];
export type Story = Record<StoryField, string> & { question: string };
export type StoryPage = {
  page: number; hasMore: boolean; rows: Array<{ company: string; title: string; story: Story }>;
};
export type InterviewPractice = { revision: number; stories: Story[] };
export type PreparationEdit = { offerId: string; expectedLetter: string | null; letter: string; practice: InterviewPractice };

export function emptyStory(question: string): Story {
  return { question, situation: '', task: '', action: '', result: '', reflection: '' };
}

function checkedText(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw new Error('INVALID_PREPARATION');
  }
  return value.replace(/\r\n?/g, '\n').trim().normalize('NFC');
}

export function parsePractice(value: unknown): InterviewPractice {
  const practice = value as InterviewPractice;
  if (!practice || !Number.isSafeInteger(practice.revision) || practice.revision < 0 || practice.revision >= 2147483647 ||
    !Array.isArray(practice.stories) || practice.stories.length > PRACTICE_LIMIT) throw new Error('INVALID_PREPARATION');
  const keys = new Set<string>();
  const stories = practice.stories.map(item => {
    const story = emptyStory(checkedText(item?.question, QUESTION_LIMIT));
    const key = story.question.toLowerCase().replace(/\s+/g, ' ');
    if (!key || keys.has(key)) throw new Error('INVALID_PREPARATION');
    keys.add(key);
    for (const field of STORY_FIELDS) story[field] = checkedText(item[field], ANSWER_LIMIT);
    return story;
  });
  return { revision: practice.revision, stories };
}

export function validOfferId(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
}

export function parsePreparation(input: PreparationEdit) {
  if (!validOfferId(input?.offerId) ||
      (input.expectedLetter !== null && (typeof input.expectedLetter !== 'string' || input.expectedLetter.length > 64_000))) {
    throw new Error('INVALID_PREPARATION');
  }
  const practice = parsePractice(input.practice);
  return { offerId: input.offerId, expectedLetter: input.expectedLetter, letter: checkedText(input.letter, LETTER_LIMIT) || null, practice };
}

export type PracticePrompt = { question: string; tip: string; evidence?: string; quote?: string };

/** Use a current matching snapshot or an existing question. Never turn absent evidence into an achievement. */
export function practicePrompts(title: string, questions: unknown, match: MatchEvidenceSnapshot | null, es: boolean) {
  const prompts = new Map<string, PracticePrompt>();
  function add(prompt: PracticePrompt) {
    const question = prompt.question.trim().slice(0, QUESTION_LIMIT);
    const key = question.toLowerCase().replace(/\s+/g, ' ');
    if (question && !prompts.has(key)) prompts.set(key, { ...prompt, question });
  }
  if (Array.isArray(questions)) for (const item of questions.slice(0, 10)) {
    if (typeof item?.question === 'string') add({ question: item.question, tip: typeof item.tip === 'string' ? item.tip.slice(0, 2000) : '' });
  }
  for (const req of (match?.requirements ?? []).filter(r => r?.importance === 'required' && typeof r.name === 'string'
      && typeof r.offerEvidence?.quote === 'string' && r.offerEvidence.quote.trim()).slice(0, 8)) {
    const name = req.name.slice(0, 150);
    const hasEvidence = req.status === 'met' || req.status === 'partial';
    const evidence = hasEvidence && Array.isArray(req.candidateEvidence) ? req.candidateEvidence.find(c => typeof c?.quote === 'string')?.quote : undefined;
    add({
      question: hasEvidence
        ? (es ? '¿Cómo usaste ' + name + ' para resolver un problema concreto?' : 'How did you use ' + name + ' to solve a specific problem?')
        : (es ? '¿Cómo abordarías una tarea que requiere ' + name + '?' : 'How would you approach a task requiring ' + name + '?'),
      tip: hasEvidence
        ? (es ? 'Aclara tu aportación y qué cambió gracias a ella.' : 'Explain your own contribution and what changed because of it.')
        : (es ? 'Distingue tu experiencia real de lo que necesitarías aprender.' : 'Separate your actual experience from what you would need to learn.'),
      quote: req.offerEvidence.quote.slice(0, 600), evidence: evidence?.slice(0, 600),
    });
  }
  add({ question: es ? '¿Qué experiencia te ha preparado mejor para el puesto de ' + title.slice(0, 180) + '?'
    : 'Which experience best prepared you for the ' + title.slice(0, 180) + ' role?',
    tip: es ? 'Elige una responsabilidad de la oferta y un ejemplo real que puedas explicar.' : 'Choose a responsibility from the opening and a real example you can explain.' });
  add({ question: es ? 'Cuéntame una decisión difícil que tomaste con información incompleta.' : 'Tell me about a difficult decision you made with incomplete information.',
    tip: es ? 'Explica qué alternativas valoraste y cómo comprobaste el resultado.' : 'Explain the options you considered and how you checked the outcome.' });
  return Array.from(prompts.values());
}
