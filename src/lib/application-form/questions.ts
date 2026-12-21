export const MAX_QUESTIONS = 30;
export const MAX_LABEL = 400;
export const MAX_ANSWER = 3000;
export const MAX_PASTE = 16_000;

export type FormQuestion = { question: string; options?: string[] };
export type StoredQuestion = FormQuestion & { answer?: string; memoryId?: string };
export type AnswerInput = FormQuestion & {
  answer: string;
  remember: boolean;
  memory?: { id: string; revision: number };
};
export type AnswerRow = AnswerInput & {
  source: 'empty' | 'cv' | 'profile' | 'memory' | 'saved' | 'edited' | 'draft' | 'conflict' | 'manual';
  evidence?: string;
};
export type PreparedForm = { rows: AnswerRow[]; revision: number };
export type MemoryEntry = { id: string; question: string; answer: string; revision: number };

const GARBAGE = /^(?:sí|si|no|yes|select(?: an option)?|elige una opción|selecciona(?: una opción)?|required|obligatorio|siguiente|next|back|atrás|enviar(?: solicitud)?|submit(?: application)?|aplicar|apply(?: now)?|cancelar|cancel|continuar|continue|solicitud sencilla|preguntas (?:adicionales|de selección)|additional questions|datos (?:de contacto|personales)|contact information|indica una opción|escribe tu respuesta)$/i;
const BULLET = /^(?:[-*•·▪]\s*|(?:pregunta|question)?\s*\d{1,2}[.):]\s+)/i;
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

export function plainLabel(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function cleanLabel(value: string) {
  return value.trim().replace(BULLET, '').replace(/\s*(?:\*+|\((?:required|obligatori[oa])\))\s*$/i, '')
    .replace(/\s+/g, ' ').trim();
}

// Earlier confirmations used the exact label as their database key. Keep all known spellings
// searchable through the same user/key index, without scanning or rewriting someone's memory.
const aliases: Record<string, string[]> = {
  'field:given-name': ['nombre de pila', 'first name', 'given name'],
  'field:family-name': ['apellidos', 'last name', 'family name', 'surname'],
  'field:phone': ['contact number'],
  'field:mobile': ['móvil', 'teléfono móvil', 'número de móvil', 'número de teléfono móvil', 'mobile',
    'mobile number', 'mobile phone', 'mobile phone number', 'cell phone', 'cell phone number'],
  'question:plazo de preaviso': [
    ...['', 'cuál es tu ', 'indica tu ', 'tu '].flatMap(prefix =>
      ['preaviso', 'plazo de preaviso', 'período de preaviso', 'tiempo de preaviso'].map(label => prefix + label)),
    'cuánto preaviso necesitas', 'cuánto tiempo de preaviso necesitas', 'cuánto preaviso tienes', 'cuánto tiempo de preaviso tienes',
    'notice period', 'your notice period', 'what is your notice period', "what's your notice period",
    'how much notice do you need', 'how much notice do you have to give',
  ],
};
const aliasKeys = new Map(Object.entries(aliases).flatMap(([key, labels]) => labels.map(label => [plainLabel(label), key] as const)));

export function memoryKeys(question: string) {
  const key = questionKey(question);
  const variants = aliases[key] ?? [];
  return Array.from(new Set([key, ...variants.flatMap(label => ['question:' + label, 'question:' + plainLabel(label)])]));
}

/** Only equivalent, unqualified prompts may share a key. Preserve units, negations, countries and skill names. */
export function questionKey(raw: string): string {
  const exact = cleanLabel(raw).normalize('NFC').toLowerCase().replace(/^¿\s*/, '').replace(/[?:\s]+$/, '');
  const plain = plainLabel(exact);
  const alias = aliasKeys.get(plain);
  if (alias) return alias;
  if (/^(?:nivel de ingles|(?:cual es tu |indica tu |que )nivel de ingles(?: tienes)?|english (?:level|proficiency(?: level)?)|what is your (?:level of english|english (?:level|proficiency)))$/.test(plain)) return 'field:english';
  if (/^(?:nombre (?:completo|y apellidos)|full name|your full name)$/.test(plain)) return 'field:name';
  if (/^(?:tu |your )?(?:e-?mail(?: address)?|correo(?: electronico)?|direccion de correo electronico)$/.test(plain)) return 'field:email';
  if (/^(?:telefono(?: de contacto)?|numero de telefono|phone(?: number)?)$/.test(plain)) return 'field:phone';
  if (/^(?:linkedin(?: profile)?(?: url)?|url de (?:tu )?(?:perfil de )?linkedin|perfil de linkedin)$/.test(plain)) return 'field:linkedin';
  if (/^(?:github(?: profile)?(?: url)?|url de (?:tu )?github|perfil de github)$/.test(plain)) return 'field:github';
  if (/^(?:anos de experiencia (?:profesional )?total(?:es)?|cuantos anos de experiencia (?:profesional )?tienes en total|total years of (?:professional )?experience)$/.test(plain)) return 'field:years';
  return 'question:' + exact;
}

/** Never collect credentials, payment details, consents or sensitive self-identification fields. */
export function manualOnly(label: string): boolean {
  const text = plainLabel(label);
  return /\b(password|passcode|otp|contrasena|captcha|codigo de (?:verificacion|seguridad)|verification code|dni|nie|ssn|passport|pasaporte|documento de identidad|national id|social security|seguridad social|iban|bank|banking|bancari[oa]s?|cuenta bancaria|credit card|tarjeta de credito|consent(?:imiento)?|privacidad|privacy|acepto|i agree|terminos y condiciones|terms and conditions|certifico|i certify|firma|signature|genero|gender|pronouns|pronombres|sexo|sex|identidad sexual|sexual orientation|orientacion sexual|raza|race|ethnic(?:ity)?|etnia|veteran|veterano|disability|discapacidad|medical|salud|health|religion|religious|political|afiliacion|birth(?:day)?|nacimiento|age|edad|estado civil|marital|nacionalidad|nationality|criminal|antecedentes penales|archivo adjunto|adjuntar|file upload|upload resume)\b/.test(text);
}

export function canRemember(label: string): boolean {
  const text = plainLabel(label);
  return !manualOnly(label) && !/\b(this|our|us|here|hoy|today|currently|current date|tu interes|esta (?:posicion|oferta|empresa|vacante|oportunidad)|este (?:puesto|trabajo)|nuestr[oa]s?|nosotros|aqui|motiva\w*|por que|why|carta de presentacion|cover letter|referido|referral|company|empresa|employer|compania)\b/.test(text);
}

export function shouldRemember(label: string) {
  return canRemember(label) && (questionKey(label).startsWith('field:') ||
    /\b(preaviso|notice period|plazo de incorporacion|disponibilidad de incorporacion|availability to start)\b/.test(plainLabel(label)));
}

/** A writing suggestion is appropriate for open-ended experience questions only. */
export function canDraft(label: string): boolean {
  const text = plainLabel(label);
  if (manualOnly(label) || questionKey(label).startsWith('field:') ||
      /\b(anos|years?|cuant\w+|how many|how much|salari\w*|sueldo|salary|pay|compensa\w*|remuner\w*|dinero|eur|usd|visa|work permit|permiso|autoriza\w*|authori[zs]\w*|sponsor\w*|patrocin\w*|resid\w*|legal\w*|eligible|elegible|fecha|date|disponib\w*|incorpor\w*|available|availability|start|relocat\w*|traslad\w*|viaja\w*|travel|nivel|level|ingles|languages?|proficiency|si o no|yes or no|certif\w*|declar\w*)\b/.test(text) ||
      /[€$£]/.test(label)) return false;
  return /\b(describe|explain|share|tell us|tell me|give an example|example of|experience with|background|why|motivation|cover letter|cuenta\w*|explica\w*|detalla\w*|menciona|ejemplo|proyecto|experiencia con|experiencia en|por que|motiva\w*|carta de presentacion|que aport\w*)\b/.test(text)
    && !/^(?:¿\s*)?(?:tienes|has |eres |puedes |do you|are you|can you|have you)/.test(text);
}

export function sanitizeQuestions(input: unknown): FormQuestion[] {
  if (!Array.isArray(input) || input.length > MAX_QUESTIONS) throw new Error('FORM_LIMIT');
  const seen = new Set<string>();
  const result: FormQuestion[] = [];
  for (const raw of input) {
    if (!raw || typeof raw.question !== 'string' || FORBIDDEN.test(raw.question) || raw.question.length > MAX_LABEL) throw new Error('INVALID_INPUT');
    const question = cleanLabel(raw.question);
    const key = questionKey(question);
    if (question.length < 2 || key === 'question:' || GARBAGE.test(question)) throw new Error('INVALID_INPUT');
    if (seen.has(key)) continue;
    seen.add(key);
    let options: string[] | undefined;
    if (raw.options !== undefined) {
      if (!Array.isArray(raw.options) || raw.options.length > 40 ||
          raw.options.some((s: unknown) => typeof s !== 'string' || s.length > 120 || !s.trim() || FORBIDDEN.test(s))) throw new Error('INVALID_INPUT');
      options = Array.from(new Set<string>(raw.options.map((s: string) => s.trim())));
    }
    result.push({ question, ...(options?.length && { options }) });
  }
  return result;
}

export function parsePastedQuestions(text: string) {
  if (typeof text !== 'string' || text.length > MAX_PASTE) throw new Error('FORM_LIMIT');
  const lines = text.split(/\r?\n/).map(cleanLabel).filter(s => s.length >= 2);
  const items: FormQuestion[] = [];
  for (let i = 0; i < lines.length; i++) {
    const question = lines[i];
    if (GARBAGE.test(question)) continue;
    if (question.length > MAX_LABEL) throw new Error('FORM_LIMIT');
    const pair = lines.slice(i + 1, i + 3);
    if (/^(?:(?:s[ií]|yes)\|no|no\|(?:s[ií]|yes))$/i.test(pair.join('|'))) {
      items.push({ question, options: pair });
      i += 2;
    } else items.push({ question });
  }
  const questions = sanitizeQuestions(items);
  if (!questions.length) throw new Error('FORM_EMPTY');
  return questions;
}

export function cleanAnswer(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_ANSWER || FORBIDDEN.test(value)) throw new Error('INVALID_INPUT');
  return value.trim();
}

/** Respect the current form's options even when the question text is identical. */
export function compatibleAnswer(value: string, options?: string[]): string {
  if (!options?.length) return value;
  return options.find(o => o.toLocaleLowerCase() === value.toLocaleLowerCase()) ?? '';
}

/** Reading the portal again can change a label or its choices without changing the question.
 * Preserve typed text and never silently replace a user's answer with a model or CV suggestion. */
export function mergeFormRows(rows: AnswerRow[], incoming: AnswerRow[]) {
  const next = [...rows];
  const positions = new Map(rows.map((row, i) => [questionKey(row.question), i]));
  let first = -1;
  for (const row of incoming) {
    const index = positions.get(questionKey(row.question));
    if (index === undefined) {
      if (first < 0) first = next.length;
      next.push(row);
      continue;
    }
    const previous = next[index];
    const options = row.options ?? previous.options;
    if (previous.question === row.question && JSON.stringify(previous.options) === JSON.stringify(options)) continue;
    if (first < 0) first = index;
    const answer = compatibleAnswer(previous.answer, options);
    if (previous.answer && !answer && (previous.source === 'edited' || previous.source === 'draft')) throw new Error('FORM_OPTION_CHANGED');
    next[index] = {
      ...previous, question: row.question, options, answer,
      ...(previous.answer && !answer && { source: 'conflict' as const, evidence: undefined, remember: false }),
    };
  }
  if (next.length > MAX_QUESTIONS) throw new Error('FORM_LIMIT');
  return { rows: next, first };
}
