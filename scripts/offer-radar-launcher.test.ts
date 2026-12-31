import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('the MCP launcher refuses unsafe or ambiguous targets before opening a database connection', () => {
  const secret = 'fixture_password';
  const local = 'postgresql://test:' + secret + '@127.0.0.1:1/matchply_radar_test';
  for (const database of ['', 'invalid', local.replace('127.0.0.1', 'db.example.test'), local.replace('_test', ''),
    local.replace('matchply_radar_test', 'matchply_test'), local + '?host=db.example.test', local + '#fragment']) {
    const result = spawnSync(process.execPath, ['scripts/test-radar-mcp.mjs', '--live'], {
      encoding: 'utf8', env: { NODE_ENV: 'test', INTEGRATION_TEST_DATABASE_URL: database, DATABASE_URL: local }, timeout: 5000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /INTEGRATION_TEST_DATABASE_URL must point to a dedicated/);
    assert.ok(!result.stderr.includes(secret) && !result.stdout.includes(secret));
  }
});
