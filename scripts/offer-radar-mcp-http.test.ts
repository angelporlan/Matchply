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
test('MCP checks public links, ranks by base skills and records one unsent opportunity in the CRM and insights', {
  skip: !database || !origin, timeout: live ? 180_000 : 30_000,
}, async t => {
  const local = (url: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  assert.ok(local(database!) && new URL(database!).pathname.includes('test'));
  assert.ok(local(origin!) && new URL(origin!).origin === origin);
  process.env.DATABASE_URL = database;
  const { db, pool } = await import('@/db');
  const { users, userApiTokens, companies, cvs, aiJobs } = await import('@/db/schema');
  const { generateApiToken } = await import('@/lib/api-key-auth');
  const { claimAiJobById } = await import('@/lib/ai-jobs/queue');
  const { processRadar } = await import('@/lib/offer-radar/worker');
  const { posting } = await import('@/lib/offer-radar/posting');
  const { eq } = await import('drizzle-orm');
  const userId = randomUUID();
  const { token, tokenHash, lastChars } = generateApiToken();
  const fixture = posting({ company: 'Synthetic ' + userId, title: 'Software Engineer',
    url: 'https://jobs.example.com/' + userId, location: 'Barcelona', provider: 'Greenhouse' })!;
  const otherStack = { ...fixture, url: fixture.url + '/other', title: 'Systems Engineer' };
  const sentinel = 'PRIVATE_BASE_' + userId;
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
    assert.ok(!block.text.includes(sentinel), 'A tool exposed the synthetic resume');
    const body = JSON.parse(block.text);
    assert.ok(!result.isError, name + ' returned ' + body.code);
    return body.data as T;
  }
  async function complete(job: RadarJobView) {
    if (!live) {
      const claimed = await claimAiJobById(job.id);
      assert.ok(claimed && claimed.userId === userId);
      await processRadar(claimed, t.signal, {
        scan: async () => ({ items: [otherStack, fixture], found: 2, duplicates: 0, held: 0, filtered: 0, sources: [], cursors: undefined }),
        inspect: async url => ({
          check: { status: 'active', reason: 'api', checkedAt: new Date().toISOString() },
          detail: { title: url === otherStack.url ? otherStack.title : fixture.title, company: fixture.company,
            description: 'Build ' + (url === otherStack.url ? 'Rust' : 'TypeScript') +
              ' services for customer teams. Maintain production systems, test changes and review code with other engineers.' },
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
    await db.insert(cvs).values({ userId, title: 'Synthetic base', isBase: true, isPrincipal: true,
      content: '# ' + sentinel + '\n\n## Skills\nTypeScript, Java, Kotlin, Swift, Python, SQL, AWS, Docker, Kubernetes, Excel, Figma' });
    await db.insert(userApiTokens).values({ userId, tokenHash, lastChars, name: 'MCP test', scopes: ['applications:read', 'applications:write', 'cv:read'] });
    await client.connect(transport);
    await assert.rejects(call('for_you'), /insufficient_scope/);
    await db.update(userApiTokens).set({ scopes: ['applications:read', 'profile:read'] }).where(eq(userApiTokens.userId, userId));
    await assert.rejects(call('for_you'), /insufficient_scope/);
    await db.update(userApiTokens).set({ scopes: ['applications:read', 'applications:write', 'cv:read', 'profile:read'] })
      .where(eq(userApiTokens.userId, userId));
    const directory = await call<BoardLookup>('find_employer_boards', { name: 'Wallapop' });
    const board = directory.boards.find(b => b.name === 'Wallapop' && b.provider === 'Greenhouse');
    assert.ok(board);
    const search = await call<RadarJobView>('search_jobs', {
      criteria: { country: 'ES', defaults: false, boards: [{ name: board.name, url: board.url }] },
    });
    assert.equal(search.criteria?.useMap, false);
    const progress = await complete(search);
    const query = { searchId: search.id, view: 'active', origin: 'direct' };
    const initial = await call<RadarPage>('get_job_search', query);
    assert.ok(initial.items.length, 'No public posting was confirmed open');
    assert.equal(initial.skillRanking, undefined);
    assert.ok(initial.items.every(item => !item.sharedSkills));
    const verified = await complete(await call<RadarJobView>('check_job_links', {
      target: 'results', ids: initial.items.slice(0, 2).map(item => item.id),
    }));
    assert.ok(verified.active && verified.active > 0, 'No selected link passed verification');
    const page = await call<RadarPage>('get_job_search', { ...query, sort: 'skills' });
    assert.ok(page.skillRanking?.hasBase && page.skillRanking.comparable > 0);
    const first = page.items[0];
    assert.ok(first?.check?.status === 'active', 'No active vacancy returned');
    assert.ok(first.sharedSkills?.length, 'No public skill matches the synthetic base');
    assert.ok(page.items.every(item => (item.sharedSkills?.length ?? 0) <= first.sharedSkills!.length));
    if (!live) {
      assert.equal(page.total, initial.total);
      assert.equal(initial.items[0].url, otherStack.url);
      assert.equal(first.url, fixture.url);
      assert.deepEqual(first.sharedSkills, ['TypeScript']);
    }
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
    const refreshed = await call<RadarPage>('get_job_search', { searchId: search.id, view: 'saved', sort: 'skills' });
    assert.equal(refreshed.total, 1);
    assert.equal(refreshed.items[0].offerId, id);
    assert.equal(refreshed.items[0].check?.checkedAt, check.checks[0].checkedAt);
    assert.ok(refreshed.items[0].sharedSkills?.length);
    const crm = await call<{ status: string; title: string; livenessStatus: string }>('get_application', { id });
    assert.equal(crm.status, 'interested');
    assert.equal(crm.title, first.title);
    assert.equal(crm.livenessStatus, 'active');
    const result = await call<ApplicationInsights>('application_insights', { days: 30 });
    assert.equal(result.total.saved, 1);
    assert.equal(result.total.sent, 0);
    assert.equal(result.channels[0].source, 'direct');
    assert.equal(result.portals[0].source, first.provider);
    const summary = await call<{ compatible: number; newCompatible: number; highAffinity: number; performance: unknown[] }>('for_you');
    assert.doesNotMatch(JSON.stringify(summary), /filename|publicSkills|careerProfile|preferences|https:/);
    assert.deepEqual(summary.performance, []);
    if (!live) assert.deepEqual([summary.compatible, summary.newCompatible, summary.highAffinity], [1, 0, 1]);
    const jobs = await db.select({ payload: aiJobs.payload, result: aiJobs.result, ai: aiJobs.resolvedAiConfig })
      .from(aiJobs).where(eq(aiJobs.userId, userId));
    assert.ok(jobs.length >= 4 && jobs.every(job => !job.ai));
    assert.ok(!JSON.stringify(jobs).includes(sentinel));
    if (live) t.diagnostic(JSON.stringify({ board: board.name, found: progress.found, active: page.total,
      verified: verified.active, comparable: page.skillRanking.comparable, shared: first.sharedSkills.length,
      saved: result.total.saved, sent: result.total.sent, rechecked: check.checks[0].status }));
  } finally {
    await client.close();
    await db.delete(users).where(eq(users.id, userId));
    if (!live) await db.delete(companies).where(eq(companies.name, fixture.company));
    await pool.end();
  }
});
