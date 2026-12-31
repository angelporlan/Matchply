import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { ApplicationInsights } from '@/lib/application-insights';
import type { BoardLookup, RadarJobView, RadarPage } from '@/lib/offer-radar/types';

const database = process.env.RADAR_TEST_DATABASE_URL;
const origin = process.env.RADAR_TEST_APP_URL;
const live = process.env.MATCHPLY_RADAR_LIVE === '1';

// CI exercises the real stdio client, HTTP server and database, replacing only
// the external board reads. Live mode uses a compiled MCP and a separate worker.
test('MCP moves one verified listing from the directory into the CRM and insights', {
  skip: !database || !origin, timeout: live ? 180_000 : 30_000,
}, async t => {
  const local = (url: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  assert.ok(local(database!) && new URL(database!).pathname.includes('test'));
  assert.ok(local(origin!) && new URL(origin!).origin === origin);
  process.env.DATABASE_URL = database;
  const { db, pool } = await import('@/db');
  const { users, userApiTokens, companies } = await import('@/db/schema');
  const { generateApiToken } = await import('@/lib/api-key-auth');
  const { claimAiJobById } = await import('@/lib/ai-jobs/queue');
  const { processRadar } = await import('@/lib/offer-radar/worker');
  const { posting } = await import('@/lib/offer-radar/posting');
  const { eq } = await import('drizzle-orm');
  const userId = randomUUID();
  const { token, tokenHash, lastChars } = generateApiToken();
  const fixture = posting({ company: 'Synthetic ' + userId, title: 'Software Engineer',
    url: 'https://jobs.example.com/' + userId, location: 'Barcelona', provider: 'Greenhouse' })!;
  const client = new Client({ name: 'matchply-radar-regression', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: live ? ['mcp/dist/index.js'] : ['--import', 'tsx', 'mcp/src/index.ts'],
    env: { MATCHPLY_API_BASE: origin!, MATCHPLY_API_TOKEN: token, MATCHPLY_MCP_TRANSPORT: 'stdio' },
  });
  async function call<T>(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name: 'matchply_' + name, arguments: args });
    const block = Array.isArray(result.content) && result.content[0];
    assert.equal(block?.type, 'text', name);
    assert.ok(!block.text.includes(token));
    const body = JSON.parse(block.text);
    assert.ok(!result.isError, name + ' returned ' + body.code);
    return body.data as T;
  }
  async function complete(job: RadarJobView) {
    if (!live) {
      const claimed = await claimAiJobById(job.id);
      assert.ok(claimed && claimed.userId === userId);
      await processRadar(claimed, t.signal, {
        scan: async () => ({ items: [fixture], found: 1, duplicates: 0, held: 0, filtered: 0, sources: [], cursors: undefined }),
        inspect: async () => ({
          check: { status: 'active', reason: 'api', checkedAt: new Date().toISOString() },
          detail: { title: fixture.title, company: fixture.company,
            description: 'Build TypeScript services for customer teams. Maintain production systems, test changes and review code with other engineers.' },
        }),
      });
    }
    for (;;) {
      const current = await call<RadarJobView>('get_job_search', { jobId: job.id });
      if (current.status === 'completed') return current.progress;
      assert.ok(live && ['running', 'queued'].includes(current.status), job.progress.action + ' ' + current.status);
      await delay(1500, undefined, { signal: t.signal });
    }
  }
  try {
    await db.insert(users).values({ id: userId, email: 'mcp-' + userId + '@example.test', subscriptionStatus: 'active' });
    await db.insert(userApiTokens).values({ userId, tokenHash, lastChars, name: 'MCP test', scopes: ['applications:read', 'applications:write'] });
    await client.connect(transport);
    const directory = await call<BoardLookup>('find_employer_boards', { name: 'Wallapop' });
    const board = directory.boards.find(b => b.name === 'Wallapop' && b.provider === 'Greenhouse');
    assert.ok(board);
    const search = await call<RadarJobView>('search_jobs', {
      criteria: { defaults: false, boards: [{ name: board.name, url: board.url }] },
    });
    assert.equal(search.criteria?.useMap, false);
    const progress = await complete(search);
    const page = await call<RadarPage>('get_job_search', { searchId: search.id, view: 'active', origin: 'direct', sort: 'newest' });
    const first = page.items[0];
    assert.ok(first?.check?.status === 'active', 'No active vacancy returned');
    assert.equal(first.origin, 'direct');
    assert.equal((await call<RadarPage>('get_job_search', { searchId: search.id, origin: 'map' })).total, 0);
    assert.equal(first.offerId, null);
    const args = { ids: [first.id], requestId: randomUUID() };
    const job = await call<RadarJobView>('save_job_results', args);
    const saved = (await complete(job)).saved;
    assert.equal(saved?.length, 1);
    assert.ok(saved?.[0].created);
    const id = saved[0].offerId;
    assert.equal((await call<RadarJobView>('save_job_results', args)).id, job.id);
    const check = await complete(await call<RadarJobView>('check_job_links', { target: 'applications', ids: [id] }));
    assert.equal(check.checks?.[0].status, 'active');
    const crm = await call<{ status: string; title: string; livenessStatus: string }>('get_application', { id });
    assert.equal(crm.status, 'interested');
    assert.equal(crm.title, first.title);
    assert.equal(crm.livenessStatus, 'active');
    const result = await call<ApplicationInsights>('application_insights', { days: 30 });
    assert.equal(result.total.saved, 1);
    assert.equal(result.total.sent, 0);
    assert.equal(result.channels[0].source, 'direct');
    assert.equal(result.portals[0].source, first.provider);
    if (live) t.diagnostic(JSON.stringify({ board: board.name, found: progress.found, active: page.total,
      saved: result.total.saved, sent: result.total.sent, rechecked: check.checks[0].status }));
  } finally {
    await client.close();
    await db.delete(users).where(eq(users.id, userId));
    if (!live) await db.delete(companies).where(eq(companies.name, fixture.company));
    await pool.end();
  }
});
