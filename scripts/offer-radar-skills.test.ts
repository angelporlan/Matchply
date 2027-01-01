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

test('public support and infrastructure jobs can be compared without confusing Office 365 or time windows', () => {
  // https://atoz.amazon/en-us/jobs/job/10613986
  const support = 'Experiencia relevante en el manejo de hardware y software, incluido Microsoft Office o Windows, en un puesto de TI.';
  // https://jobs.smartrecruiters.com/T-SystemsIberia/744000156259799
  const infrastructure = '6 years of professional experience in IT and securing Linux OS with a focus on modern cloud technologies.';
  const labels = (description: string) => publicSkills({ ...active, detail: { title: 'Engineer', description } });
  assert.deepEqual(labels(support)?.sort(), ['Microsoft Office', 'Windows']);
  assert.deepEqual(labels(infrastructure), ['Linux']);
  assert.deepEqual(compareJobTerms(support, 'MS Office, Windows 11').shared.sort(), ['Microsoft Office', 'Windows']);
  assert.deepEqual(jobTermLabels('Linux, GNU/Linux, linux, Windows Server, Windows 10').sort(), ['Linux', 'Windows']);
  assert.deepEqual(jobTermLabels('MS Office 365, Microsoft Office 365, maintenance windows').sort(), ['Microsoft 365']);
  assert.deepEqual(jobTermLabels('office hours, office space, time windows, service windows, contact@windows.example'), []);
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
