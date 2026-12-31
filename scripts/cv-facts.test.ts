import assert from 'node:assert/strict';
import test from 'node:test';
import { newFigures, reviewCvFacts } from '@/lib/cv-optimization/facts';
import { validateVariant } from '@/lib/cv-optimization/validation';
import type { CvAnalysis } from '@/lib/cv-optimization/types';

test('a contact change or a real percentage transplanted from another role needs review', () => {
  const source = '# María Sol\n**Email:** me@example.test\n## Experiencia\n### Analista\n**Norte** | *2021 – 2022*\n- Reduje defectos un 25 %.\n### Analista\n**Sur** | *2022 – 2024*\n- Mantuve sistemas Python.';
  const analysis = { keywords: [] } as unknown as CvAnalysis;
  assert.deepEqual(validateVariant(source, source, '', analysis), []);
  const moved = source.replace('Mantuve sistemas Python.', 'Reduje costes un 25%.');
  assert.ok(validateVariant(moved, source, '', analysis).includes('MOVED_METRIC'));
  assert.ok(reviewCvFacts(moved, source).some(row => row.kind === 'moved'));
  const changed = source.replace('me@example.test', 'wrong@example.test');
  assert.ok(validateVariant(changed, source, '', analysis).includes('CHANGED_CONTACT'));
  assert.deepEqual(validateVariant(source, source.replace('**Email:** ', ''), '', analysis), []);
  const differences = reviewCvFacts(changed + '\n- Docker, inglés C2, ahorro de 400€', source);
  assert.deepEqual(differences.map(row => row.kind), ['contact', 'metric', 'level', 'skill']);
  assert.doesNotMatch(JSON.stringify(differences), /example\.test/);
  assert.deepEqual(reviewCvFacts(source.replace('25 %', '25%'), source), []);
  assert.deepEqual(validateVariant(source.replace('25 %', '25%'), source, '', analysis), []);
});

test('cosmetic changes preserve figures while a new unit or an ambiguous separator needs evidence', () => {
  assert.deepEqual(newFigures('25% · €400 · 12.5% · 8 USD', '25 % · 400 EUR · 12,5 % · $8'), []);
  assert.deepEqual(newFigures('25% · €400 · $123 · 30x', '25 · 400 · 123 · 30'), ['25%', '400€', '123$', '30x']);
  assert.deepEqual(newFigures('1,500 €', '1.500 €'), ['1,500€']);
  const from = '# Jo\n## Experience\n### Engineer\n**East** | *2025*\n- Delivered 25 projects.';
  const draft = from.replace('25 projects', '25% cost savings');
  assert.ok(validateVariant(draft, from, '', { keywords: [] } as unknown as CvAnalysis).includes('UNSUPPORTED_NUMBER:25%'));
  assert.deepEqual(reviewCvFacts(draft, from), [{ kind: 'metric', value: '25%' }]);
});
