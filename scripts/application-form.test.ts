import test from 'node:test';
import assert from 'node:assert/strict';
import { canDraft, canRemember, manualOnly, mergeFormRows, parsePastedQuestions, questionKey, sanitizeQuestions } from '@/lib/application-form/questions';
import { extractPublicQuestions, readPublicQuestions } from '@/lib/application-form/extract';
import { prepareRows } from '@/lib/application-form/prepare';

const cv = '# Ana Vega\nana.vega@example.test | +34 666 111 222 | https://github.com/anavega\n## Experiencia\n2022 - 2026 Desarrollo con React\n## Idiomas\nEspañol nativo, Inglés B2';
const prepare = (text: string, profile: unknown = {}) => prepareRows(parsePastedQuestions(text), [], { cv, profile });

test('pasting questions removes bullets, required markers, duplicates and form buttons', () => {
  const rows = parsePastedQuestions('Preguntas adicionales\n• ¿Cuál es tu nivel de inglés? *\nNivel de inglés\n2. ¿Tienes experiencia en React?\nSí\nNo\nEnviar solicitud');
  assert.deepEqual(rows.map(row => row.question), ['¿Cuál es tu nivel de inglés?', '¿Tienes experiencia en React?']);
  assert.deepEqual(rows[1].options, ['Sí', 'No']);
  assert.throws(() => parsePastedQuestions(' \n Sí\nNo'), /FORM_EMPTY/);
  assert.throws(() => parsePastedQuestions('a'.repeat(401)), /FORM_LIMIT/);
  assert.throws(() => parsePastedQuestions('Question\n'.repeat(31)), /FORM_LIMIT/);
  assert.throws(() => sanitizeQuestions([{ question: 'Choose', options: ['ok', null] }]), /INVALID_INPUT/);
});

test('notice periods transfer across equivalent wording, but not different units, dates or availability', () => {
  const memory = { id: 'm', revision: 1, question: 'Plazo de preaviso', answer: '15 días' };
  for (const question of ['What is your notice period?', '¿Cuánto tiempo de preaviso necesitas?', 'Periodo de preaviso', 'Notice period']) {
    const [row] = prepareRows([{ question }], [memory], { cv, profile: null });
    assert.equal(row.answer, '15 días', question);
    assert.equal(row.source, 'memory');
  }
  for (const question of ['Notice period in weeks', 'Date you can start', 'Preaviso en días', '¿Puedes empezar ya?']) {
    assert.notEqual(questionKey(question), questionKey(memory.question));
  }
  assert.deepEqual(prepare('First name\nLast name\nMobile number').map(r => r.answer), ['', '', '']);
  const contacts = 'Nombre de pila: Ana María | Apellidos: Del Río | Móvil: +34 666 111 222';
  const fields = prepareRows(parsePastedQuestions('First name\nLast name\nMobile number'), [], { cv: contacts, profile: null });
  assert.deepEqual(fields.map(r => r.answer), ['Ana María', 'Del Río', '+34 666 111 222']);
});

test('a new portal label updates the existing row and incompatible choices require another review', () => {
  const rows = prepare('Email\nNivel de inglés');
  const prompts = prepareRows([{ question: 'Correo electrónico' }, { question: 'English level', options: ['A2','C1'] }], [], { cv, profile: null });
  const merged = mergeFormRows(rows, prompts);
  assert.equal(merged.rows.length, 2);
  assert.equal(merged.rows[0].answer, 'ana.vega@example.test');
  assert.equal(merged.rows[0].question, 'Correo electrónico');
  assert.equal(merged.rows[1].source, 'conflict');
  assert.equal(merged.rows[1].answer, '');
  assert.deepEqual(merged.rows[1].options, ['A2','C1']);
  assert.equal(mergeFormRows(merged.rows, prompts).first, -1);
  rows[1].source = 'edited';
  assert.throws(() => mergeFormRows(rows, prompts), /FORM_OPTION_CHANGED/);
  assert.equal(rows[1].answer, 'B2');
});

test('memory keys preserve meaningful differences and never carry contextual answers between companies', () => {
  assert.equal(questionKey('¿Qué nivel de inglés tienes?'), questionKey('English proficiency'));
  for (const [a,b] of [['Experiencia en C++','Experiencia en C'], ['Salary per year','Salary per month'], ['Expected salary (€)','Expected salary ($)'],
    ['Are you authorized in Spain?', 'Are you authorized in Canada?'], ['Are you available?', 'Are you not available?'],
    ['¿Qué nivel de inglés oral tienes?', 'Nivel de inglés'], ['Experiencia en Java', 'Experiencia en JavaScript']]) assert.notEqual(questionKey(a), questionKey(b));
  for (const item of ['¿Por qué esta empresa?', 'Why join us?', '¿Qué te motiva de esta oferta?', 'How did you find this job?']) assert.equal(canRemember(item), false);
});

test('only clearly stated personal data are prefilled and conflicting or incompatible answers are held back', () => {
  const rows = prepare('Nombre y apellidos\nEmail\nTeléfono\nGitHub\nNivel de inglés\n¿Cuántos años de React tienes?\nSalario esperado');
  assert.deepEqual(rows.map(row => row.answer), ['Ana Vega','ana.vega@example.test','+34 666 111 222','https://github.com/anavega','B2','','']);
  assert.equal(prepare('English level', { englishLevel: 'C1' })[0].source, 'conflict');
  assert.equal(prepare('Total years of experience', { experienceYears: 4 })[0].answer, '4');
  for (const fragment of ['Nivel objetivo de inglés C1', 'Requisitos: inglés C1', 'Inglés B1/B2', 'Inglés C1 (objetivo)']) {
    assert.equal(prepareRows([{ question: 'English level' }], [], { cv: fragment, profile: null })[0].answer, '');
  }
  assert.equal(prepareRows([{ question: 'Email' }], [], { cv: 'ana_maria@example.test', profile: null })[0].answer, 'ana_maria@example.test');
  const memory = { id: 'm', revision: 1, question: 'Nivel de inglés', answer: 'C1' };
  const [known] = prepareRows([{ question: 'English level' }], [memory], { cv, profile: null });
  assert.equal(known.source, 'memory');
  assert.equal(known.answer, 'C1');
  const [blocked] = prepareRows([{ question: 'English level', options: ['B2','C2'] }], [memory], { cv, profile: null });
  assert.equal(blocked.source, 'conflict');
  assert.equal(blocked.answer, '');
  assert.equal(prepareRows([{ question: 'English level', memoryId: 'old' }], [memory], { cv, profile: null })[0].answer, '');
});

test('identity, consent, pay, visas, personal decisions and dates are never drafted', () => {
  for (const question of ['Contraseña', 'DNI', 'Your SSN', 'Acepto la política de privacidad', 'Race / ethnicity', 'Fecha de nacimiento']) {
    assert.ok(manualOnly(question));
    assert.equal(canRemember(question), false);
  }
  for (const label of ['Tell us your expected salary', 'Tell us about your visa', 'Describe tu disponibilidad', '¿Cuántos años de experiencia en C++?',
    'Do you have experience with React?', 'Are you authorized to work?', 'Email', 'Explica tu nivel de inglés']) assert.equal(canDraft(label), false, label);
  assert.ok(canDraft('Cuéntanos un proyecto con TypeScript'));
  assert.ok(canDraft('Tell us about your most relevant project'));
});

test('public form extraction keeps labels and choices, never field values, login, search or hidden controls', async () => {
  const html = '<form class="search"><input aria-label="Buscar"></form><form id="job-application">' +
    '<input type="hidden" name="token" value="secret"><label for="a">Email *</label><input id="a" type="email" value="private@example.test">' +
    '<label>¿Cómo nos has conocido?<textarea>Private draft</textarea></label>' +
    '<input aria-label="Teléfono" hidden><div style="display:none"><input aria-label="Fake label"></div>' +
    '<label for="language">Nivel de inglés</label><select id="language"><option value="">Select</option><option>B2</option><option>C1</option></select>' +
    '<fieldset><legend>¿Disponibilidad para viajar?</legend><label><input name="travel" type="radio">Sí</label><label><input name="travel" type="radio">No</label></fieldset>' +
    '<input type="checkbox" aria-label="Acepto"><input aria-label="DNI"><button>Enviar</button></form>';
  const { questions } = extractPublicQuestions(html);
  assert.deepEqual(questions, [{ question: 'Email' }, { question: '¿Cómo nos has conocido?' },
    { question: 'Nivel de inglés', options: ['B2','C1'] }, { question: '¿Disponibilidad para viajar?', options: ['Sí','No'] }]);
  assert.doesNotMatch(JSON.stringify(questions), /secret|private|DNI|Fake/i);
  assert.deepEqual(extractPublicQuestions('<form id="apply"><input type=password><input aria-label="Name"></form>').questions, []);
  const url = 'https://www.linkedin.com/jobs/view/123/';
  await assert.rejects(readPublicQuestions(url, async () => ({ url: url.replace('123','124'), html, visitedUrls: [] })), /FORM_NOT_PUBLIC/);
  await assert.rejects(readPublicQuestions(url, async () => ({ url, html: '<title>Sign in</title><input type=password>', visitedUrls: [] })), /FORM_NOT_PUBLIC/);
});

test('one explicit same-vacancy apply link is followed without wandering to other jobs or submitting anything', async () => {
  const url = 'https://jobs.example.test/solar/frontend-42';
  const html = '<form id="job-application"><label>Notice period<input></label></form>';
  const seen: string[] = [];
  const result = await readPublicQuestions(url, async target => {
    seen.push(target);
    return { url: target, visitedUrls: [], html: target === url
      ? '<a href="/solar/other-42/apply">Apply now</a><a href="/solar/frontend-42/apply?utm_campaign=x">Solicitar empleo</a>'
      : html };
  });
  assert.deepEqual(result.questions, [{ question: 'Notice period' }]);
  assert.deepEqual(seen, [url, url + '/apply?utm_campaign=x']);
  for (const link of ['https://unrelated.test/solar/frontend-42/apply', '/apply', '/solar/frontend-42/apply?job=5',
    '/solar/frontend-43/apply', 'http://jobs.example.test/solar/frontend-42/apply', 'javascript:void(0)']) {
    let reads = 0;
    await assert.rejects(readPublicQuestions(url, async () => {
      reads++;
      return { url, html: '<a href="' + link + '">Apply</a>', visitedUrls: [] };
    }), /FORM_NOT_PUBLIC/);
    assert.equal(reads, 1, link);
  }
  await assert.rejects(readPublicQuestions(url, async () => ({ url: url.replace('42', '43'), html, visitedUrls: [] })), /FORM_NOT_PUBLIC/);
  await assert.rejects(readPublicQuestions(url, async target => target === url
    ? { url, html: '<a href="/solar/frontend-42/apply">Apply</a>', visitedUrls: [] }
    : { url: 'https://elsewhere.test/solar/frontend-42/apply', html, visitedUrls: [] }), /FORM_NOT_PUBLIC/);
});
