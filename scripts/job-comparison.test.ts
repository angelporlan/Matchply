import test from 'node:test';
import assert from 'node:assert/strict';
import { compareJobs, MAX_JOB_TEXT } from '@/lib/job-comparison';
import { passComparison, takeComparison, keepNextJob, bindNextJob, readNextJob, forgetNextJob } from '@/lib/job-comparison-draft';

const a = 'Puesto: Soporte de producto\nResolverás incidencias en Zendesk. Se valora el inglés y el manejo de SQL, C++ y Power BI con el equipo técnico.';
const b = 'Puesto: Calidad\nBuscamos a alguien que documente incidencias y revise pruebas de regresión en Playwright. Usamos MySQL, JavaScript y C# con .NET.';

function tab() {
  const values = new Map<string, string>();
  return {
    values, getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test('job comparison keeps phrases, source excerpts and meaningful word boundaries', () => {
  const result = compareJobs(a, b, 'SQL, sql, INGLES, Inglés, C++, C#, C, Java, Power-BI, .NET, incidencias, R');
  assert.ok('mentions' in result && result.custom);
  assert.deepEqual(result.mentions.map(m => [m.term, !!m.a, !!m.b]), [
    ['SQL', true, false], ['INGLES', true, false], ['C++', true, false], ['C#', false, true],
    ['C', false, false], ['Java', false, false], ['Power-BI', true, false], ['.NET', false, true],
    ['incidencias', true, true], ['R', false, false],
  ]);
  assert.match(result.mentions[0].a!, /el inglés/);
  const automatic = compareJobs(a, b, '');
  assert.ok('mentions' in automatic && !automatic.custom);
  assert.ok(automatic.mentions.some(m => m.term === 'Zendesk' && !m.b));
  assert.ok(automatic.mentions.every(m => m.a || m.b));
});

test('rejects duplicate, invalid or excessively long inputs and never compiles typed patterns', () => {
  assert.deepEqual(compareJobs(a, a.toUpperCase(), ''), { error: 'duplicate' });
  assert.deepEqual(compareJobs('anuncio', b, ''), { error: 'a' });
  assert.deepEqual(compareJobs(a, 'https://example.org/' + 'a'.repeat(90), ''), { error: 'b' });
  assert.deepEqual(compareJobs(a, b + '\0', ''), { error: 'b' });
  assert.deepEqual(compareJobs(a.repeat(MAX_JOB_TEXT / 50), b, ''), { error: 'a' });
  for (const terms of ['person@example.org', 'x'.repeat(46), ', ;', '<p>text</p>', Array.from({length: 13}, (_, i) => i).join(',')]) {
    assert.deepEqual(compareJobs(a, b, terms), { error: 'terms' });
  }
  assert.ok('mentions' in compareJobs(a, b, '(a+)+, Ing[les'));
});

test('handoff to the trial is explicit, editable and consumed once, with the other job opt-in only', () => {
  const storage = tab();
  assert.ok(passComparison({ selected: a }, storage));
  assert.doesNotMatch(Array.from(storage.values.values())[0], /Playwright|MySQL/);
  const selection = takeComparison(storage);
  assert.equal(selection?.offer.jobTitle, 'Soporte de producto');
  assert.equal(selection?.offer.jobDescription, a);
  assert.equal(selection?.other, null);
  assert.equal(takeComparison(storage), null);
  assert.ok(passComparison({ selected: b, other: a }, storage));
  assert.equal(takeComparison(storage)?.other, a);
  assert.equal(storage.values.size, 0);
});

test('only the first adaptation can reopen the second job, even through signup and reload', () => {
  const storage = tab();
  assert.ok(keepNextJob('base-1', 'request', b, storage));
  bindNextJob('base-1', 'wrong-request', 'result', storage);
  assert.equal(readNextJob('base-1', 'result', storage), null);
  bindNextJob('base-1', 'request', 'result', storage);
  assert.equal(readNextJob('another-account', 'result', storage), null);
  assert.equal(readNextJob('base-1', 'other-result', storage), null);
  assert.equal(readNextJob('base-1', 'result', storage)?.jobDescription, b);
  assert.equal(readNextJob('base-1', 'result', storage)?.jobDescription, b);
  forgetNextJob(storage);
  assert.equal(readNextJob('base-1', 'result', storage), null);
  assert.ok(keepNextJob('base-1', 'request', b, storage));
  const key = Array.from(storage.values.keys())[0];
  const stale = JSON.parse(storage.getItem(key)!);
  storage.setItem(key, JSON.stringify({ ...stale, created: Date.now() - 31 * 60_000 }));
  bindNextJob('base-1', 'request', 'result', storage);
  assert.equal(readNextJob('base-1', 'result', storage), null);
  assert.equal(storage.values.size, 0);
});

test('blocked storage, expired, malformed and future values fail closed', () => {
  const storage = tab();
  const blocked = () => { throw new Error('unavailable'); };
  const denied = { getItem: blocked, setItem: blocked, removeItem: blocked };
  assert.equal(passComparison({ selected: a }, denied), false);
  assert.equal(takeComparison(denied), null);
  assert.equal(passComparison({ selected: 'short' }, storage), false);
  for (const value of ['not json', '{}', 'null', ...[-301_000, 30_000].map(ms => JSON.stringify({ created: Date.now() + ms, selected: a }))]) {
    passComparison({ selected: a }, storage);
    storage.setItem(Array.from(storage.values.keys())[0], value);
    assert.equal(takeComparison(storage), null);
    assert.equal(storage.values.size, 0);
  }
});
