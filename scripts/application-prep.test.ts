import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { emptyStory, parsePreparation, parsePractice, practicePrompts } from '@/lib/application-prep';
import type { MatchEvidenceSnapshot } from '@/lib/matching/types';
import { generatePdfBuffer } from '@/lib/pdf-engine';
import { countPdfPages } from '@/lib/pdf-pages';

test('private interview stories have stable, bounded questions independent of generated prompts', () => {
  const story = { ...emptyStory('Cuéntame un reto'), action: '  Mi aportación\n', provider: 'untrusted' };
  const practice = { revision: 1, stories: [story] };
  const draft = { practice, letter: '  A Coruña\r\n', expectedLetter: null, offerId: randomUUID() };
  const data = parsePreparation(draft);
  assert.equal(data.letter, 'A Coruña');
  assert.equal(data.practice.stories[0].action, 'Mi aportación');
  assert.equal('provider' in data.practice.stories[0], false);
  assert.throws(() => parsePreparation({ ...draft, letter: 'x'.repeat(8001) }));
  assert.throws(() => parsePreparation({ ...draft, offerId: 'other' }));
  assert.throws(() => parsePractice({ revision: 0, stories: [story, emptyStory('cuéntame   un reto')] }));
  assert.throws(() => parsePractice({ revision: 0, stories: [{ ...story, task: 'x'.repeat(1501) }] }));
  assert.throws(() => parsePractice({ revision: 0, stories: [{ ...story, result: '\u0000' }] }));
  assert.throws(() => parsePractice({ revision: 0, stories: Array.from({ length: 13 }, (_, i) => emptyStory(String(i))) }));
  assert.throws(() => parsePractice({ revision: -1, stories: [] }));
  const prompts = practicePrompts('Backend Engineer', [story, { question: 'Cuéntame un reto', tip: 'ignored' }], {
    requirements: [{ name: 'SQL', importance: 'required', status: 'partial', offerEvidence: { quote: 'Required SQL' }, candidateEvidence: [{ quote: 'Usé SQL' }] },
      { name: 'C#', importance: 'required', status: 'unknown', offerEvidence: { quote: 'Required C#' }, candidateEvidence: [{ quote: 'Unconfirmed' }] }],
  } as unknown as MatchEvidenceSnapshot, true);
  assert.equal(prompts.filter(item => item.question === story.question).length, 1);
  assert.equal(prompts.find(item => item.quote === 'Required SQL')?.evidence, 'Usé SQL');
  assert.equal(prompts.find(item => item.quote === 'Required C#')?.evidence, undefined);
  assert.match(JSON.stringify(practicePrompts('Backend Engineer', null, null, false)), /Backend Engineer/);
});

test('cover letters flow as readable A4 pages, including accented text and a long final paragraph', async () => {
  const parse = require('pdf-parse/lib/pdf-parse.js');
  const normalize = (text: string) => text.replace(/\s+/g, '');
  for (const n of [3, 54]) {
    const letter = 'Estimado equipo de selección,\n\n' +
      'Diseñé, construí y validé herramientas de búsqueda · José Muñoz, Málaga. Un 28 % menos de errores. Gestión, ilusión y desarrollo.\n\n'.repeat(n)
      + 'Atentamente,\nÁngela Pérez';
    const { buffer } = await generatePdfBuffer(letter, { documentKind: 'cover-letter' });
    const parsed = await parse(new Uint8Array(buffer));
    assert.equal(countPdfPages(buffer), parsed.numpages);
    assert.equal(parsed.numpages === 1, n === 3);
    assert.equal(normalize(parsed.text), normalize(letter));
    const boxes = Array.from(buffer.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g));
    assert.equal(boxes.length, parsed.numpages);
    for (const [, width, height] of boxes) {
      assert.ok(Math.abs(Number(width) - 595.28) < 0.1);
      assert.ok(Math.abs(Number(height) - 841.89) < 0.1);
    }
  }
});
