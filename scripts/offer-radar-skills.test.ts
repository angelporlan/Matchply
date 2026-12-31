import assert from 'node:assert/strict';
import test from 'node:test';
import { compareJobTerms, jobTermLabels } from '@/lib/cv-optimization/facts';
import type { Inspection } from '@/lib/offer-radar/liveness';
import { publicSkills } from '@/lib/offer-radar/skills';

const active: Inspection = {
  check: { status: 'active', reason: 'posting', checkedAt: '2026-04-04T12:00:00Z' },
  detail: { title: 'TypeScript engineer', description: 'Requirements\nK8s, Kubernetes and Postgres. Details at example.net. CONTACT_SENTINEL' },
};

test('public posting skills contain only recognized labels, with each alias counted once', () => {
  assert.deepEqual(publicSkills(active), ['Kubernetes', 'TypeScript', 'PostgreSQL']);
  assert.deepEqual(jobTermLabels('Google Analytics, GA4, MS Office 365, NIIF, IFRS, PowerBI').sort(),
    ['Google Analytics', 'IFRS', 'Microsoft 365', 'Power BI'].sort());
  assert.deepEqual(jobTermLabels('C++ .NET C#'), ['C++', 'C#', '.NET']);
  assert.deepEqual(jobTermLabels('example.net, reactivate, system, javascripted, HTML, SAFE_SENTINEL'), []);
});

test('an expired or uncertain check clears public skills even if the portal also sent a listing', () => {
  for (const status of ['unknown', 'expired'] as const) {
    assert.equal(publicSkills({ ...active, check: { ...active.check, status } }), null);
  }
  assert.equal(publicSkills({ check: active.check }), null);
  assert.deepEqual(publicSkills({ check: active.check, detail: { title: 'Cook', description: 'Prepare fresh meals.' } }), []);
});

test('preview returns only words the employer used, while ranking uses the same canonical aliases', () => {
  const text = 'K8s, Postgres and Rust';
  const base = 'Kubernetes, PostgreSQL, Terraform, PRIVATE_SENTINEL';
  assert.deepEqual(compareJobTerms(text, base), { hasBase: true, shared: ['K8s', 'Postgres'], other: ['Rust'] });
  const recognized = new Set(jobTermLabels(base));
  assert.deepEqual(jobTermLabels(text).filter(label => recognized.has(label)), ['Kubernetes', 'PostgreSQL']);
  assert.deepEqual(compareJobTerms(text, ''), { hasBase: false, shared: [], other: ['K8s', 'Postgres', 'Rust'] });
});
