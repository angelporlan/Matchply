import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Inspection } from '@/lib/offer-radar/liveness';
import type { scanOffers } from '@/lib/offer-radar/scan';
import type { RadarCard } from '@/lib/offer-radar/types';

const target = process.env.RADAR_TEST_DATABASE_URL;
test('daily saved searches publish distinct, verified notices only with their owning job', { skip: !target }, async t => {
  const url = new URL(target!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  process.env.DATABASE_URL = target;
  const { db, pool } = await import('@/db');
  const { and, eq, inArray, sql } = await import('drizzle-orm');
  const { aiJobs, cvs, radarItems, radarResults, radarSearches, users, jobOffers, planConfigs } = await import('@/db/schema');
  const { defaultPlanConfig } = await import('@/lib/plan-config');
  const { forYouPage, forYouSummary } = await import('@/lib/offer-radar/for-you');
  const { enqueueDueSearch, setSchedule } = await import('@/lib/offer-radar/schedule');
  const { enqueueRadar, writeRadar } = await import('@/lib/offer-radar/store');
  const { requestRadar } = await import('@/lib/offer-radar/http');
  const { previewResult } = await import('@/lib/offer-radar/preview');
  const { processRadar } = await import('@/lib/offer-radar/worker');
  const { claimAiJobById, failAiJob } = await import('@/lib/ai-jobs/queue');
  const { posting } = await import('@/lib/offer-radar/posting');
  const owner = randomUUID(), guest = randomUUID(), other = randomUUID(), id = randomUUID();
  await db.insert(planConfigs).values({ id: 1, version: 1, config: defaultPlanConfig() }).onConflictDoNothing();
  await db.insert(users).values([owner, guest, other].map(userId => ({ id: userId, email: userId + '@example.test',
    isGuest: userId === guest, careerProfile: { bio: 'PRIVATE_SENTINEL' } })));
  const pin = (id: string) => writeRadar(owner, { id, action: 'pin', name: 'Frontend', criteria: { role: 'frontend' } });
  const enable = { action: 'schedule', id, enabled: true };
  const state = async () => (await db.select().from(radarSearches).where(eq(radarSearches.id, id)))[0];
  const due = () => db.update(radarSearches).set({ nextRunAt: new Date(0) }).where(eq(radarSearches.id, id));
  const claim = async (value?: string | null) => {
    const jobId = value || await enqueueDueSearch();
    assert.ok(jobId);
    const job = await claimAiJobById(jobId);
    assert.ok(job);
    assert.equal(job.usageOperationId, null);
    assert.doesNotMatch(JSON.stringify(job.payload), /PRIVATE_SENTINEL|careerProfile|publicSkills|cvId/);
    return job;
  };
  const card = (slug: string, title = 'Frontend ' + slug) => posting({ title, company: 'Test ' + owner,
    url: 'https://jobs.example.com/' + owner + '/' + slug, location: 'Madrid' })!;
  const inspect = async (url: string | null): Promise<Inspection> => {
    const checkedAt = new Date().toISOString();
    if (url?.endsWith('/unknown')) return { check: { status: 'unknown', reason: 'ambiguous', checkedAt } };
    if (url?.endsWith('/gone')) return { check: { status: 'expired', reason: 'closed', checkedAt } };
    return { check: { status: 'active', reason: 'posting', checkedAt },
      detail: { title: 'Frontend', description: 'Required: TypeScript, Docker. English B2.' } };
  };
  const scan = (items: RadarCard[]): typeof scanOffers => async () => ({ items, found: items.length, filtered: 0,
    duplicates: 0, held: 0, sources: [{ name: 'Board', provider: 'Test', state: 'ok', count: items.length }], cursors: undefined });
  const notices = async () => (await db.select({ title: sql<string>`${radarItems.card}->>'title'` })
    .from(radarResults).innerJoin(radarItems, eq(radarItems.id, radarResults.itemId))
    .where(and(eq(radarItems.userId, owner), eq(radarResults.announced, true)))).map(row => row.title).sort();
  const signal = new AbortController().signal;
  try {
    await db.insert(cvs).values({ userId: owner, title: 'Base', isBase: true, isPrincipal: true, content: 'TypeScript Docker' });
    await pin(id);
    assert.equal(await enqueueDueSearch(), null);
    const manual = await enqueueRadar(owner, { action: 'search', requestId: randomUUID(), criteria: { role: 'frontend' } });
    await processRadar(await claim(manual.id), signal, { scan: scan([card('old')]), inspect });
    await db.update(radarItems).set({ firstSeenAt: new Date(0) }).where(eq(radarItems.userId, owner));
    await db.insert(jobOffers).values({ userId: owner, title: 'Saved', company: 'Test', url: card('saved').url });

    await t.test('only the owner can explicitly enable a saved search, never an API key, guest or impersonation', async () => {
      await assert.rejects(setSchedule(guest, enable), /RADAR_INVALID/);
      await assert.rejects(setSchedule(other, enable), /RADAR_NOT_FOUND/);
      await assert.rejects(setSchedule(owner, { ...enable, enabled: 1 }), /RADAR_INVALID/);
      const req = () => new Request('http://localhost/api/offers/radar', { method: 'POST', body: JSON.stringify(enable) });
      await assert.rejects(requestRadar(req(), owner), /RADAR_INVALID/);
      await assert.rejects(requestRadar(req(), owner, other, false, previewResult), /RADAR_INVALID/);
      await assert.rejects(enqueueRadar(owner, { action: 'search', requestId: randomUUID(), criteria: {}, scheduleId: id }), /RADAR_INVALID/);
      await Promise.all([setSchedule(owner, enable), setSchedule(owner, enable)]);
      assert.ok((await state()).enabledAt);
      assert.equal((await forYouPage(owner)).searches[0].status, 'due');
    });

    await t.test('concurrent ticks enqueue once and an overlap never announces old, saved, reposted or uncertain items', async () => {
      const queued = (await Promise.all([enqueueDueSearch(), enqueueDueSearch(), enqueueDueSearch()])).filter(Boolean);
      assert.equal(queued.length, 1);
      assert.equal((await forYouPage(owner)).searches[0].status, 'queued');
      const job = await claim(queued[0]);
      assert.equal((await forYouPage(owner)).searches[0].status, 'running');
      const items = ['old', 'fresh', 'saved', 'gone', 'unknown'].map(name => card(name))
        .concat(card('second', 'Frontend copy'), card('third', 'Frontend copy'), card('old-copy', 'Frontend old'));
      await processRadar(job, signal, { scan: scan(items), inspect });
      assert.deepEqual(await notices(), ['Frontend fresh']);
      assert.equal((await state()).lastJobId, job.id);
      assert.equal((await forYouSummary(owner)).newCompatible, 1);
      assert.equal((await state()).pendingJobId, null);
      assert.equal(await enqueueDueSearch(), null);
      await assert.rejects(processRadar(job, signal, { scan: scan(items), inspect }), /RADAR_CONFLICT/);
      assert.deepEqual(await notices(), ['Frontend fresh']);
    });

    await t.test('abort and unavailable sources do not move the cursor, a later check can verify an earlier unknown', async () => {
      const before = await state();
      for (const aborted of [true, false]) {
        await due();
        const job = await claim();
        const timeout: typeof scanOffers = async () => ({ items: [], found: 0, filtered: 0, duplicates: 0, held: 0,
          sources: [{ name: 'Board', provider: 'Test', count: 0, state: 'timeout' }], cursors: undefined });
        await assert.rejects(processRadar(job, aborted ? AbortSignal.abort() : signal, { scan: timeout, inspect }));
        await failAiJob(job, new Error('test failure'));
        const current = await state();
        assert.equal(current.lastJobId, before.lastJobId);
        assert.deepEqual(current.lastCompletedAt, before.lastCompletedAt);
        assert.equal(await enqueueDueSearch(), null);
      }
      await db.update(radarItems).set({ checkedAt: new Date(0) }).where(eq(radarItems.userId, owner));
      await due();
      const next = await claim();
      await processRadar(next, signal, { scan: scan([card('fresh'), card('unknown'), card('later')]), inspect: () => inspect('now-open') });
      assert.deepEqual(await notices(), ['Frontend fresh', 'Frontend later', 'Frontend unknown']);
      assert.equal((await state()).lastJobId, next.id);
      assert.equal((await forYouSummary(owner)).newCompatible, 2);
    });

    await t.test('all link checks timing out preserve the previous results and schedule a retry', async () => {
      const before = await state();
      await due();
      const job = await claim();
      const run = processRadar(job, signal, { scan: scan([card('retry')]), inspect: async () => ({
        check: { status: 'unknown', reason: 'timeout', checkedAt: new Date().toISOString() },
      }) });
      await assert.rejects(run, /RADAR_UNAVAILABLE/);
      await failAiJob(job, new Error('test timeout'));
      const current = await state();
      assert.equal(current.lastJobId, before.lastJobId);
      assert.deepEqual(current.lastCompletedAt, before.lastCompletedAt);
      assert.ok(current.nextRunAt && current.nextRunAt.getTime() > Date.now());
      const { searches } = await forYouPage(owner);
      assert.equal(searches[0].status, 'retry');
      assert.doesNotMatch(JSON.stringify(searches), /test timeout|requestId|pendingJobId/);
      assert.equal(await enqueueDueSearch(), null);
      assert.equal((await forYouSummary(owner)).newCompatible, 2);
      assert.equal((await db.select({ id: radarResults.itemId }).from(radarResults).where(eq(radarResults.seriesId, job.id))).length, 0);
    });

    await t.test('an expired attempt cannot publish after another worker has reclaimed the same scheduled job', async () => {
      const before = await state();
      await due();
      const lost = await claim();
      await due();
      assert.equal(await enqueueDueSearch(), null, 'a due tick must not compete with the queue lease');
      await db.update(aiJobs).set({ leaseUntil: new Date(0) }).where(eq(aiJobs.id, lost.id));
      const recovered = await claim(lost.id);
      assert.equal(recovered.attempt, lost.attempt + 1);
      const inputs = { scan: scan([card('retry')]), inspect };
      await assert.rejects(processRadar(lost, signal, inputs), /RADAR_LEASE_LOST/);
      assert.equal((await state()).lastJobId, before.lastJobId);
      await failAiJob(lost, new Error('obsolete attempt'));
      await processRadar(recovered, signal, inputs);
      assert.equal((await state()).lastJobId, recovered.id);
      assert.equal((await forYouPage(owner)).searches[0].status, null);
      assert.equal((await forYouSummary(owner)).newCompatible, 1);
      assert.equal((await notices()).filter(name => name === 'Frontend retry').length, 1);
    });

    await t.test('overlapping saved searches share an announcement and preserve independent cursors', async () => {
      const second = randomUUID();
      const first = await state();
      await pin(second);
      await setSchedule(owner, { ...enable, id: second });
      const secondJob = await claim();
      await processRadar(secondJob, signal, { scan: scan([card('shared')]), inspect });
      assert.equal((await state()).lastJobId, first.lastJobId);
      assert.equal((await forYouSummary(owner)).newCompatible, 2);
      await due();
      await processRadar(await claim(), signal, { scan: scan([card('shared'), card('retry')]), inspect });
      const page = await forYouPage(owner, 'new');
      assert.deepEqual(page.items.map(row => row.title), ['Frontend shared']);
      assert.equal((await notices()).filter(name => name === 'Frontend shared').length, 1);
      assert.equal(page.searches.find(row => row.id === second)?.enabled, true);
      await setSchedule(owner, { ...enable, id: second, enabled: false });
      assert.equal((await forYouSummary(owner)).newCompatible, 0);
    });

    await t.test('a pause during a scan invalidates publication with no orphan results', async () => {
      await due();
      const job = await claim();
      await assert.rejects(processRadar(job, signal, { scan: scan([card('paused')]), inspect: async url => {
        await setSchedule(owner, { ...enable, enabled: false });
        return inspect(url);
      } }), /RADAR_CONFLICT/);
      await failAiJob(job, new Error('paused'));
      assert.equal((await state()).nextRunAt, null);
      assert.equal((await db.select().from(radarResults).where(eq(radarResults.seriesId, job.id))).length, 0);
      assert.equal(await enqueueDueSearch(), null);
    });

    await t.test('no more than three searches can be scheduled, including concurrent edits', async () => {
      const ids = Array.from({ length: 4 }, () => randomUUID());
      await Promise.all(ids.map(pin));
      const edits = await Promise.allSettled(ids.map(key => setSchedule(owner, { ...enable, id: key })));
      assert.equal(edits.filter(result => result.status === 'fulfilled').length, 3);
      assert.equal((await db.select().from(aiJobs).where(eq(aiJobs.userId, other))).length, 0);
    });
  } finally {
    await db.delete(users).where(inArray(users.id, [owner, guest, other]));
    await pool.end();
  }
});
