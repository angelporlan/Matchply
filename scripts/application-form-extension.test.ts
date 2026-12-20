import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const requireExtension = createRequire(import.meta.url);
const { applicationIdentity } = requireExtension('../chrome-extension/application-form.js');

test('only the same individual job is eligible for the optional form helper', () => {
  const identity = applicationIdentity('https://www.linkedin.com/jobs/view/engineering-11223344/?trk=share');
  assert.equal(identity, 'linkedin:11223344');
  assert.equal(applicationIdentity('https://es.linkedin.com/jobs/search/?currentJobId=11223344'), identity);
  for (const raw of ['https://linkedin.com/jobs/search/', 'https://linkedin.com/jobs/view/11223344/?currentJobId=55',
    'https://linkedin.com/jobs/search/?currentJobId=11223344&currentJobId=55', 'https://linkedin.com/feed/?currentJobId=11223344',
    'https://jobs.example.test/jobs/', 'javascript:alert(1)', 'http://jobs.example.test/11223344', 'https://jobs.example.test/#/jobs/1',
    'https://user@jobs.example.test/11223344']) assert.equal(applicationIdentity(raw), null, raw);
  assert.notEqual(applicationIdentity('https://linkedin.com.example.test/jobs/view/11223344/'), identity);
  const external = applicationIdentity('https://jobs.example.test/role/55/');
  assert.equal(applicationIdentity('https://jobs.example.test/role/55/apply?utm_campaign=x'), external);
  assert.notEqual(applicationIdentity('https://jobs.example.test/role/56/apply'), external);
  assert.notEqual(applicationIdentity('https://other.example.test/role/55/apply'), external);
  assert.notEqual(applicationIdentity('https://jobs.example.test/job?id=1'), applicationIdentity('https://jobs.example.test/job?id=2'));
});

test('the form helper has no submit, navigation click, network, clipboard, or persistent answer storage path', () => {
  for (const file of ['application-form.js', 'form-panel.js']) {
    const source = readFileSync('chrome-extension/' + file, 'utf8');
    assert.doesNotMatch(source, /\.(?:submit|requestSubmit|click)\s*\(|\bfetch\s*\(|XMLHttpRequest|navigator\.clipboard|storage\.local\.set|localStorage|innerHTML\s*=/);
  }
});
