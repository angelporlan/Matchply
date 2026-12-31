import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

// Keep live network reads opt-in. The default test claims its own jobs, so
// running a concurrent worker in that mode would race the controlled fixtures.
const args = process.argv.slice(2);
const live = args.length === 1 && args[0] === '--live';
if (args.length && !live) throw new Error('Usage: npm run test:radar:mcp [-- --live]');
const database = process.env.INTEGRATION_TEST_DATABASE_URL;
const target = URL.canParse(database) && new URL(database);
if (!target || !['postgres:', 'postgresql:'].includes(target.protocol) || target.hostname !== '127.0.0.1' ||
    target.search || target.hash || !/^\/matchply_(?:mcp|radar)_test$/.test(target.pathname)) {
  throw new Error('INTEGRATION_TEST_DATABASE_URL must point to a dedicated matchply_radar_test or matchply_mcp_test on 127.0.0.1');
}
const standalone = '.next/standalone';
if (!existsSync(standalone + '/server.js') || !existsSync(standalone + '/src/assets/employers/boards.json.gz') ||
    (live && !existsSync('mcp/dist/index.js'))) {
  throw new Error('Run npm run build and npm run mcp:build in a clean checkout before this test');
}
if (readdirSync(standalone).some(name => /^\.env(?:\.|$)/.test(name))) {
  throw new Error('Use a clean standalone build without environment files');
}
const db = new pg.Client({ connectionString: database, connectionTimeoutMillis: 5000 });
try {
  await db.connect();
  const { rows } = await db.query(`select exists(select 1 from "user") or exists(select 1 from ai_job)
    or exists(select 1 from job_offer) or exists(select 1 from cv) or exists(select "publicSkills" from radar_item) as occupied`);
  if (rows[0].occupied) throw new Error('The local radar test database must be empty');
} finally {
  await db.end();
}

const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const origin = 'http://127.0.0.1:' + port;
const env = {
  PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production',
  DATABASE_URL: database, NEXTAUTH_URL: origin, NEXTAUTH_SECRET: randomBytes(32).toString('hex'),
  AUTH_TRUST_HOST: 'true', NEXT_TELEMETRY_DISABLED: '1', UMAMI_ENABLED: 'false',
};
const children = [];
const stop = () => {
  for (const { child } of children) {
    if (child.exitCode === null && child.signalCode === null && !child.killed) child.kill('SIGTERM');
  }
};
function start(args, extra = {}) {
  const child = spawn(process.execPath, args, { env: { ...env, ...extra }, stdio: 'inherit' });
  const done = once(child, 'close').then(([code]) => code);
  children.push({ child, done });
  return { child, done };
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  const { child: web } = start([standalone + '/server.js'], { PORT: String(port), HOSTNAME: '127.0.0.1' });
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (web.exitCode !== null || web.signalCode || web.killed || Date.now() >= deadline) {
      throw new Error('Standalone startup failed. Check the build and local PostgreSQL migrations.');
    }
    const health = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (health?.ok && (await health.json()).ok) break;
    await delay(250);
  }
  if (live) start(['--import', 'tsx', 'scripts/ai-worker.ts'], {
    AI_WORKER_ENABLED: 'true', AI_GLOBAL_CONCURRENCY: '1', DATABASE_STATEMENT_TIMEOUT_MS: '180000',
  });
  const test = start(['--import', 'tsx', '--test', 'scripts/offer-radar-mcp-http.test.ts'], {
    RADAR_TEST_DATABASE_URL: database, RADAR_TEST_APP_URL: origin, MATCHPLY_RADAR_LIVE: live ? '1' : '0',
  });
  if (await test.done !== 0) throw new Error('Radar MCP test failed');
} finally {
  stop();
  await Promise.all(children.map(({ done }) => done));
}
