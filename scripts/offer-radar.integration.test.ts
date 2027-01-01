import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Inspection } from '@/lib/offer-radar/liveness';
import type { RadarCard } from '@/lib/offer-radar/types';
import type { scanOffers } from '@/lib/offer-radar/scan';

const testUrl = process.env.RADAR_TEST_DATABASE_URL;
const description = 'Build reliable systems for managing customer orders. You will work with our product team and ship TypeScript APIs.';

test('public job search, checks and admission are durable and private', { skip: !testUrl }, async t => {
  const url = new URL(testUrl!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  process.env.DATABASE_URL = testUrl;
  const { db, pool } = await import('@/db');
  const { aiJobs, users, jobOffers, radarItems, cvs, companies, planConfigs, usagePeriods } = await import('@/db/schema');
  const { eq, inArray, and, count } = await import('drizzle-orm');
  const { defaultPlanConfig } = await import('@/lib/plan-config');
  await db.insert(planConfigs).values({ id: 1, version: 1, config: defaultPlanConfig() }).onConflictDoNothing();
  const { readRadar, writeRadar, radarPage, radarHistory, enqueueRadar } = await import('@/lib/offer-radar/store');
  const { processRadar } = await import('@/lib/offer-radar/worker');
  const { publishChecks } = await import('@/lib/offer-radar/application-checks');
  const { claimAiJobById, getAiJob, failAiJob } = await import('@/lib/ai-jobs/queue');
  const { getUsageAllowance, utcUsageMonth } = await import('@/lib/usage');
  const { posting } = await import('@/lib/offer-radar/posting');
  const { editCapturedOffer } = await import('@/lib/offer-import/capture');
  const { enqueueCvOptimization } = await import('@/lib/cv-optimization/service');
  const [owner, other] = [randomUUID(), randomUUID()];
  const company = `Radar ${owner}`;
  const card = (slug: string, title = 'Frontend Engineer') => posting({ title, company, location: 'Madrid', url: `https://jobs.example.com/${owner}/${slug}` })!;
  const inspect = async (url: string | null): Promise<Inspection> => {
    const checkedAt = new Date().toISOString();
    if (url?.endsWith('/gone')) return { check: { status: 'expired', reason: 'http404', checkedAt } };
    if (!url || url.endsWith('/uncertain')) return { check: { status: 'unknown', reason: 'ambiguous', checkedAt } };
    return { check: { status: 'active', reason: 'posting', checkedAt }, detail: { company, title: 'Frontend Engineer', description } };
  };
  const makeScan = (items: RadarCard[]): typeof scanOffers => async () => ({ items, found: items.length, filtered: 0,
    duplicates: 0, held: 0, sources: [{ name: 'Board', provider: 'Test', state: 'ok', count: items.length }], cursors: undefined });
  const first = card('first'), gone = card('gone', 'Backend'), unknown = card('uncertain', 'Support'), archive = card('archived', 'Design');
  const scan = makeScan([first, gone, unknown, archive]);
  const task = (action: string, data: object) => ({ action, ...data, requestId: randomUUID() });
  const search = () => task('search', { criteria: { role: 'frontend' } });
  const claim = async (id: string) => {
    const job = await claimAiJobById(id);
    assert.ok(job);
    return job;
  };
  const run = async (data: object, read = scan, inspectLink = inspect) => {
    const job = await enqueueRadar(owner, data);
    return processRadar(await claim(job.id), new AbortController().signal, { scan: read, inspect: inspectLink });
  };
  await db.insert(users).values([owner, other].map(id => ({ id, email: `radar-${id}@example.test` })));
  const [archived] = await db.insert(jobOffers).values({ userId: owner, title: 'Keep my title', company, url: archive.url + '?utm_source=saved',
    description: 'Existing private notes', status: 'archived:applied' }).returning();
  const [foreign] = await db.insert(jobOffers).values({ userId: other, title: 'Private', company, url: first.url }).returning();
  const ids = new Map<string, string>();
  let searchId = '', savedId = '';
  try {
    await t.test('coalesces jobs, rejects conflicts, only delivers compact pages to the owner', async () => {
      const request = search();
      const [a, b, c] = await Promise.all([enqueueRadar(owner, request), enqueueRadar(owner, request), enqueueRadar(owner, search())]);
      assert.equal(a.id, b.id); assert.equal(b.id, c.id);
      assert.equal((await radarHistory(owner)).active?.id, a.id);
      await assert.rejects(enqueueRadar(owner, { ...request, criteria: { location: 'Valencia' } }), /RADAR_CONFLICT/);
      await assert.rejects(enqueueRadar(owner, task('import', { links: [first.url] })), /RADAR_BUSY/);
      const job = await claim(a.id);
      assert.equal(job.usageOperationId, null);
      const result = await processRadar(job, new AbortController().signal, { scan, inspect });
      assert.equal(result.fresh, 3); assert.equal(result.active, 2); assert.equal(result.expired, 1); assert.equal(result.unknown, 1);
      searchId = job.id;
      const page = await radarPage(owner, searchId, new URLSearchParams('view=all'));
      for (const item of page.items) ids.set(item.url, item.id);
      assert.equal(page.items[3].offerId, archived.id);
      assert.equal(page.items[0].offerId, null);
      assert.equal((await radarPage(owner, searchId, new URLSearchParams())).total, 2);
      assert.equal((await radarPage(owner, searchId, new URLSearchParams('view=active'))).total, 1);
      assert.equal((await radarPage(owner, searchId, new URLSearchParams('view=expired'))).total, 1);
      assert.equal((await radarPage(owner, searchId, new URLSearchParams('query=%25'))).total, 0);
      assert.doesNotMatch(JSON.stringify(page), /description|orders|private notes|newIds|cursors|careerProfile|rawReport|coverLetter/);
      await assert.rejects(readRadar(other, new URLSearchParams({ jobId: job.id })), /RADAR_NOT_FOUND/);
      await assert.rejects(radarPage(other, job.id, new URLSearchParams()), /RADAR_NOT_FOUND/);
      await assert.rejects(enqueueRadar(other, task('save', { ids: [page.items[0].id] })), /RADAR_NOT_FOUND/);
      await assert.rejects(enqueueRadar(owner, task('checkApplications', { ids: [foreign.id] })), /RADAR_NOT_FOUND/);
      assert.equal((await getUsageAllowance(owner, 'discovery')).used, 0);
    });

    await t.test('supports saved filters, reversible dismissals, repeat and empty searches', async () => {
      const id = randomUUID();
      const pin = { action: 'pin', name: 'Spain', id, criteria: { role: 'Frontend', country: 'es' } };
      await writeRadar(owner, pin); await writeRadar(owner, pin);
      await writeRadar(other, { action: 'unpin', id });
      assert.equal((await radarHistory(owner)).searches.length, 1);
      assert.equal((await radarHistory(other)).searches.length, 0);
      await writeRadar(owner, { action: 'unpin', id });
      const firstId = ids.get(first.url)!;
      await assert.rejects(writeRadar(owner, { action: 'hide', ids: [firstId, randomUUID()] }), /RADAR_NOT_FOUND/);
      assert.equal((await radarPage(owner, searchId, new URLSearchParams('view=hidden'))).total, 0);
      await writeRadar(owner, { action: 'hide', ids: [firstId] });
      const repeated = await run(search());
      assert.equal(repeated.fresh, 0);
      const repeatId = (await radarHistory(owner)).recent[0].id;
      assert.equal((await radarPage(owner, repeatId, new URLSearchParams('view=new'))).total, 0);
      assert.equal((await radarPage(owner, repeatId, new URLSearchParams('view=hidden'))).total, 1);
      await writeRadar(owner, { action: 'restore', ids: [firstId] });
      const repost = await run(search(), makeScan([card('second')]));
      assert.equal(repost.reposts, 1); assert.equal(repost.fresh, 1);
      await run(search(), makeScan([]));
      const empty = (await radarHistory(owner)).recent[0];
      assert.deepEqual((await radarPage(owner, empty.id, new URLSearchParams())).items, []);
    });

    await t.test('a late open response cannot undo a more recent closure, expose a stale preview or cost a slot', async () => {
      const { previewResult } = await import('@/lib/offer-radar/preview');
      const input = search();
      const target = card('race', 'Support Engineer');
      await run(input, makeScan([target]));
      const page = await radarPage(owner, (await enqueueRadar(owner, input)).id, new URLSearchParams());
      const id = page.items[0].id;
      const late = async () => {
        const answer = await inspect(target.url);
        const closedAt = Date.now() - 10_000;
        answer.check.checkedAt = new Date(closedAt - 1000).toISOString();
        await db.update(radarItems).set({ checkStatus: 'expired', checkReason: 'http410',
          checkedAt: new Date(closedAt) }).where(eq(radarItems.id, id));
        return answer;
      };
      const saved = await run(task('save', { ids: [id] }), scan, late);
      assert.equal(saved.skipped, 1);
      assert.deepEqual(saved.saved, []);
      assert.equal((await getUsageAllowance(owner, 'discovery')).used, 0);
      const preview = await previewResult(owner, { action: 'preview', id }, new AbortController().signal, late);
      assert.equal(preview.check.status, 'expired');
      assert.equal(preview.check.reason, 'http410');
      assert.equal(preview.description, undefined);
      const again = await previewResult(owner, { action: 'preview', id }, new AbortController().signal, inspect);
      assert.equal(again.check.status, 'active');
      assert.equal(again.description, description);
    });

    await t.test('explicit save rechecks every link, preserves archives and consumes exactly one discovery slot', async () => {
      const request = task('save', { ids: Array.from(ids.values()) });
      const result = await run(request);
      assert.equal(result.saved?.length, 2); assert.equal(result.duplicates, 1); assert.equal(result.skipped, 2);
      savedId = result.saved!.find(row => row.created)!.offerId;
      const [saved] = await db.select().from(jobOffers).where(eq(jobOffers.id, savedId));
      assert.equal(saved.status, 'interested'); assert.equal(saved.description, description);
      assert.equal(saved.livenessStatus, 'active'); assert.ok(saved.livenessCheckedAt);
      assert.equal((await enqueueRadar(owner, request)).status, 'completed');
      assert.equal((await run(task('save', { ids: [ids.get(first.url)] }))).duplicates, 1);
      const [unchanged] = await db.select().from(jobOffers).where(eq(jobOffers.id, archived.id));
      assert.equal(unchanged.status, 'archived:applied'); assert.equal(unchanged.title, 'Keep my title');
      assert.equal((await getUsageAllowance(owner, 'discovery')).used, 1);
      assert.equal((await getUsageAllowance(owner, 'discovery')).reserved, 0);
      assert.equal((await getUsageAllowance(owner, 'general')).used, 0);
      assert.doesNotMatch(JSON.stringify((await radarHistory(owner)).recent), /orders|description|private notes/);
    });

    await t.test('CRM verification refreshes the linked search without changing application data or trusting a late reply', async () => {
      const { checkBeforeOptimization } = await import('@/lib/offer-radar/application-checks');
      const itemId = ids.get(first.url)!;
      const current = async () => (await db.select({ status: radarItems.checkStatus, labels: radarItems.publicSkills,
        card: radarItems.card, checkedAt: radarItems.checkedAt }).from(radarItems).where(eq(radarItems.id, itemId)))[0];
      const verify = (fetch: typeof inspect) => run(task('checkApplications', { ids: [savedId] }), scan, fetch);
      const initial = await current();
      const closed = await verify(async () => inspect(gone.url));
      assert.equal(closed.checks?.[0].reason, 'http404');
      assert.equal((await current()).status, 'expired');
      assert.equal((await current()).labels, null);
      const stale = await verify(async url => {
        const answer = await inspect(url);
        answer.check.checkedAt = initial.checkedAt!.toISOString();
        return answer;
      });
      assert.equal(stale.skipped, 1);
      assert.equal((await current()).status, 'expired');
      const open = await verify(async url => {
        const answer = await inspect(url);
        answer.detail!.description = description + ' Python';
        answer.detail!.validThrough = new Date(Date.now() + 60_000).toISOString();
        return answer;
      });
      assert.equal(open.checks?.[0].status, 'active');
      assert.doesNotMatch(JSON.stringify(open), /Python|customer orders|publicSkills|linked/);
      const refreshed = await current();
      assert.ok(refreshed.labels?.includes('Python'));
      assert.ok(refreshed.card.closingAt);
      const [application] = await db.select({ description: jobOffers.description, status: jobOffers.status })
        .from(jobOffers).where(eq(jobOffers.id, savedId));
      assert.deepEqual(application, { description, status: 'interested' });
      const passed = new Date(Date.now() - 10_000).toISOString();
      await db.update(radarItems).set({ card: { ...refreshed.card, closingAt: passed, closingDate: passed.slice(0, 10) } })
        .where(eq(radarItems.id, itemId));
      await assert.rejects(checkBeforeOptimization(owner, { jobOfferId: savedId, url: first.url },
        async () => assert.fail('known deadline must win over the 15 minute cache')), { code: 'OFFER_EXPIRED' });
      assert.equal((await verify(inspect)).checks?.[0].reason, 'deadline');
      assert.equal((await getUsageAllowance(owner, 'general')).used, 0);
    });

    await t.test('a changed URL loses its previous check and identity, stale responses cannot modify it', async () => {
      const input = { title: first.title, url: gone.url, company, description, platform: 'other' as const };
      await editCapturedOffer(owner, savedId, input);
      const [item] = await db.select({ offerId: radarItems.offerId }).from(radarItems).where(eq(radarItems.id, ids.get(first.url)!));
      assert.equal(item.offerId, null);
      const stale = await publishChecks(db, owner, [{ id: savedId, url: first.url, check: (await inspect(first.url)).check }]);
      assert.equal(stale.size, 0);
      const [unlinked] = await db.select({ status: radarItems.checkStatus }).from(radarItems).where(eq(radarItems.id, ids.get(first.url)!));
      assert.equal(unlinked.status, 'expired');
      const [changed] = await db.select().from(jobOffers).where(eq(jobOffers.id, savedId));
      assert.equal(changed.livenessStatus, 'unknown'); assert.equal(changed.livenessCheckedAt, null);
      const result = await run(task('checkApplications', { ids: [savedId] }));
      assert.equal(result.checks?.[0].status, 'expired');
      const [after] = await db.select().from(jobOffers).where(eq(jobOffers.id, savedId));
      assert.equal(after.status, 'interested'); assert.equal(after.updatedAt.getTime(), changed.updatedAt.getTime());
      assert.equal(after.livenessReason, 'http404');
      assert.equal((await publishChecks(db, owner, [{ id: savedId, url: gone.url, check: (await inspect(null)).check }])).size, 0);
      const simultaneous = { ...(await inspect(first.url)).check, checkedAt: after.livenessCheckedAt!.toISOString() };
      assert.equal((await publishChecks(db, owner, [{ id: savedId, url: gone.url, check: simultaneous }])).size, 0);
    });

    await t.test('rejects closed and edited links before creating any adapted CV or reserving AI', async () => {
      const [base] = await db.insert(cvs).values({ userId: owner, title: 'Base', content: '# Example\nDeveloper with experience building APIs.', isBase: true }).returning();
      const params = { requestId: randomUUID(), baseCvId: base.id, jobTitle: first.title, company, jobDescription: description,
        url: first.url, platform: 'other', addToApplications: false, jobOfferId: savedId };
      await assert.rejects(enqueueCvOptimization(owner, params, inspect), { code: 'OFFER_EXPIRED' });
      await assert.rejects(enqueueCvOptimization(owner, { ...params, jobOfferId: undefined, url: gone.url }, inspect), { code: 'OFFER_EXPIRED' });
      const draft = { title: first.title, url: first.url, company, description, platform: 'other' as const };
      await editCapturedOffer(owner, savedId, draft);
      await assert.rejects(enqueueCvOptimization(owner, params, async url => {
        await editCapturedOffer(owner, savedId, { ...draft, url: gone.url });
        return inspect(url);
      }), { code: 'OFFER_LINK_CHANGED' });
      assert.equal((await db.select({ id: cvs.id }).from(cvs).where(eq(cvs.userId, owner))).length, 1);
      const allowance = await getUsageAllowance(owner, 'general');
      assert.equal(allowance.used + allowance.reserved, 0);
      const [changed] = await db.select().from(jobOffers).where(eq(jobOffers.id, savedId));
      assert.equal(changed.livenessStatus, 'unknown');
    });

    await t.test('imports only confirmed postings, charges no quota when at the limit', async () => {
      const available = card('quota-available');
      const request = task('import', { links: [available.url, available.url + '?utm_source=test', gone.url, unknown.url] });
      const receipt = await run(request);
      assert.equal(receipt.results, 1); assert.equal(receipt.skipped, 2);
      const { limit } = await getUsageAllowance(owner, 'discovery');
      await db.update(usagePeriods).set({ used: limit }).where(and(eq(usagePeriods.userId, owner),
        eq(usagePeriods.bucket, 'discovery'), eq(usagePeriods.periodStart, utcUsageMonth())));
      const page = await radarPage(owner, (await enqueueRadar(owner, request)).id, new URLSearchParams('view=all'));
      assert.equal(page.items[0].check?.status, 'active');
      assert.deepEqual(page.importIssues?.map(item => [item.position, item.check.status]), [[2, 'expired'], [3, 'unknown']]);
      assert.doesNotMatch(JSON.stringify(page.importIssues), /https?:/);
      assert.doesNotMatch(JSON.stringify(await radarHistory(owner)), /importIssues/);
      const result = await run(task('save', { ids: page.items.map(item => item.id) }));
      assert.equal(result.quotaReached, true); assert.equal(result.saved?.length, 0);
      assert.equal((await getUsageAllowance(owner, 'discovery')).used, limit);
    });

    await t.test('a later search never rewrites another series attribution and a matching continuation needs no new slot', async () => {
      const { listingKey } = await import('@/lib/offer-radar/filter');
      const one = { ...card('origins-one'), provider: 'Test ATS' };
      const two = card('origins-two');
      const three = { ...card('origins-three'), source: 'map' as const };
      const criteria = { role: 'frontend', useMap: true };
      const input = task('search', { criteria });
      await run(input, async (...args) => ({ ...await makeScan([one, two, three])(...args),
        overlap: new Set([listingKey(two.url)]), cursors: { '0': 'more' } }));
      const original = (await enqueueRadar(owner, input)).id;
      const later = task('search', { criteria: { role: 'frontend', defaults: false, useMap: true } });
      await run(later, makeScan([{ ...one, provider: 'Other', source: 'map' }]));
      const another = (await enqueueRadar(owner, later)).id;
      const screen = (id: string, value: string) => radarPage(owner, id, new URLSearchParams(value));
      const direct = await screen(original, 'origin=direct&provider=Test%20ATS');
      assert.equal(direct.total, 1);
      assert.equal(direct.items[0].source, 'direct');
      assert.equal(direct.items[0].provider, 'Test ATS');
      assert.equal((await screen(original, 'origin=both')).total, 1);
      assert.equal((await screen(original, 'origin=map')).total, 1);
      assert.equal((await screen(another, 'origin=map&provider=Other')).total, 1);
      await assert.rejects(screen(original, 'origin=unsupported'), /RADAR_INVALID/);
      const more = task('search', { criteria, continueFrom: original });
      const appended = await run(more, makeScan([{ ...one, source: 'map' }]));
      assert.equal(appended.results, 3);
      assert.equal(appended.added, 0);
      const resumed = (await enqueueRadar(owner, more)).id;
      assert.equal((await screen(resumed, 'origin=both')).total, 2);
      assert.equal((await screen(resumed, 'origin=direct')).total, 0);
      assert.equal((await screen(another, 'origin=both')).total, 0);
    });

    await t.test('direct continuation requires the original user and filters and hides the provider cursor', async () => {
      const criteria = { role: 'frontend' };
      const request = task('search', { criteria });
      await run(request, async (...args) => ({ ...await scan(...args), cursors: { 'board-test': 'private-cursor' } }));
      const previous = await enqueueRadar(owner, request);
      assert.equal(previous.progress.hasMore, true);
      assert.doesNotMatch(JSON.stringify(previous), /private-cursor/);
      const next = task('search', { criteria, continueFrom: previous.id });
      await assert.rejects(enqueueRadar(other, next), /RADAR_CONFLICT/);
      await assert.rejects(enqueueRadar(owner, { ...next, criteria: { ...criteria, role: 'backend' } }), /RADAR_CONFLICT/);
      const appended = await run(next, async (criteria, options) => {
        assert.equal(options.cursors?.['board-test'], 'private-cursor');
        return makeScan([first, card('last')])(criteria, options);
      });
      assert.equal(appended.results, 5); assert.equal(appended.added, 1); assert.equal(appended.duplicates, 1);
      const latest = (await enqueueRadar(owner, next)).id;
      const page = await radarPage(owner, latest, new URLSearchParams('view=all'));
      assert.equal((await radarPage(owner, latest, new URLSearchParams('view=added'))).items[0].url, card('last').url);
      assert.equal(page.items.length, 5); assert.equal(page.items.at(-1)?.url, card('last').url);
      assert.equal((await radarPage(owner, previous.id, new URLSearchParams('view=all'))).total, 4);
      assert.equal((await radarHistory(owner)).recent.some(job => job.id === previous.id), false);
      await assert.rejects(enqueueRadar(owner, { ...next, requestId: randomUUID() }), /RADAR_CONFLICT/);
    });

    await t.test('company limits apply across pages and a repeat on page two does not consume another slot', async () => {
      const criteria = { role: 'frontend', useMap: true, perCompany: 2 };
      const input = task('search', { criteria });
      await run(input, async (...args) => ({ ...await makeScan([first])(...args), cursors: { '0': 'more' } }));
      const next = task('search', { criteria, continueFrom: (await enqueueRadar(owner, input)).id });
      const result = await run(next, makeScan([first, card('second'), card('third')]));
      assert.equal(result.duplicates, 1); assert.equal(result.held, 1);
      assert.equal(result.added, 1); assert.equal(result.results, 2);
    });

    await t.test('a 5,000-result search keeps bounded responses, distinct unchecked and unknown views, and stable pages', async () => {
      const input = search();
      const items = Array.from({ length: 5000 }, (_, i) => card('large-' + i, 'Developer ' + i));
      const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
      items[0].closingDate = day(-1);
      items[1].closingDate = day(7);
      items[2].closingDate = day(6);
      items[4999].closingDate = day(0);
      items[4999].annualMaxEur = 115_000;
      items[4998].annualMaxEur = 90_000;
      items[4997].annualMaxEur = 90_000;
      items[4997].publishedAt = day(-2);
      items[4998].publishedAt = day(-1);
      const result = await run(input, makeScan(items));
      const id = (await enqueueRadar(owner, input)).id;
      assert.equal(result.results, 5000);
      assert.equal(result.active, 11);
      assert.equal(result.expired, 1);
      assert.equal(result.hasMore, false);
      assert.ok(JSON.stringify(result).length < 1500);
      const screen = (value: string) => radarPage(owner, id, new URLSearchParams(value));
      const expired = await screen('view=expired');
      assert.equal(expired.total, 1);
      assert.equal(expired.items[0].title, 'Developer 0');
      assert.equal(expired.items[0].check?.reason, 'deadline');
      const last = await screen('view=all&page=200');
      assert.equal(last.items.length, 25);
      assert.equal(last.items[24].title, 'Developer 4999');
      assert.equal(last.nextChecks, undefined);
      assert.equal((await screen('view=unknown')).total, 0);
      const pending = await screen('view=unchecked');
      assert.equal(pending.total, 4988);
      assert.equal(pending.nextChecks?.length, 100);
      assert.equal(pending.items[0].title, 'Developer 12');
      assert.ok(JSON.stringify(pending).length < 30000);
      const closing = await screen('view=closing');
      assert.deepEqual(closing.items.map(card => card.title), ['Developer 4999', 'Developer 2']);
      const byPay = await screen('view=unchecked&sort=salary');
      assert.deepEqual(byPay.items.slice(0, 4).map(row => row.title), ['Developer 4999', 'Developer 4997', 'Developer 4998', 'Developer 12']);
      assert.deepEqual(byPay.nextChecks?.slice(0, 25), byPay.items.map(row => row.id));
      const next = await screen('view=unchecked&sort=salary&page=2');
      assert.deepEqual(byPay.nextChecks?.slice(25, 50), next.items.map(row => row.id));
      assert.equal((await screen('sort=newest')).items[0].title, 'Developer 4998');
      assert.equal((await screen('sort=verified')).items[0].check?.status, 'active');
      await assert.rejects(screen('sort=invalid'), /RADAR_INVALID/);
      assert.equal((await screen('view=unchecked&query=Developer%204999')).nextChecks?.length, 1);
      const completed = await run(task('verify', { ids: pending.nextChecks! }), scan, async () => inspect(null));
      assert.equal(completed.unknown, 100);
      assert.equal((await screen('view=unknown')).total, 100);
      assert.equal((await screen('view=unchecked')).items[0].title, 'Developer 112');
      await assert.rejects(radarPage(other, id, new URLSearchParams('view=unchecked')), /RADAR_NOT_FOUND/);
    });

    await t.test('a user-initiated preview verifies the stored URL, compares only the current base and returns no private excerpts', async () => {
      const { previewResult } = await import('@/lib/offer-radar/preview');
      const [base] = await db.select({ id: cvs.id }).from(cvs).where(eq(cvs.userId, owner));
      await db.update(cvs).set({ content: '# Never return my CV\n\nTypeScript, PostgreSQL and Docker' }).where(eq(cvs.id, base.id));
      const input = search();
      await run(input, makeScan([card('check-me'), gone]));
      const page = await radarPage(owner, (await enqueueRadar(owner, input)).id, new URLSearchParams('view=all'));
      const args = { action: 'preview', id: page.items[0].id };
      const before = await getUsageAllowance(owner, 'discovery');
      const signal = new AbortController().signal;
      const deadline = new Date(Date.now() + 2 * 86_400_000).toISOString();
      let hits = 0;
      const fetch = async (url: string | null) => {
        hits++;
        assert.equal(url, card('check-me').url);
        const checked = await inspect(url);
        checked.detail!.description = description + ' Python, Postgres and K8s. English B2 required.';
        checked.detail!.validThrough = deadline;
        checked.detail!.datePosted = '2026-04-04T16:30:00Z';
        return checked;
      };
      await assert.rejects(previewResult(other, args, signal, fetch), /RADAR_NOT_FOUND/);
      await assert.rejects(previewResult(owner, { ...args, url: 'https://other.example.test' }, signal, fetch), /RADAR_INVALID/);
      assert.equal(hits, 0);
      const result = await previewResult(owner, args, signal, fetch);
      assert.equal(hits, 1);
      assert.equal(result.check.status, 'active');
      assert.equal(result.closingDate, deadline.slice(0, 10));
      assert.equal(result.publishedAt, '2026-04-04');
      assert.deepEqual(result.keywords?.shared, ['TypeScript', 'Postgres']);
      assert.deepEqual(result.keywords?.other, ['Python', 'K8s']);
      assert.match(result.languages?.join(' ') ?? '', /English B2/);
      assert.doesNotMatch(JSON.stringify(result), /Never return|Docker|PostgreSQL/);
      const closed = await previewResult(owner, { ...args, id: page.items[1].id }, signal, inspect);
      assert.equal(closed.check.status, 'expired');
      assert.equal(closed.keywords, undefined);
      assert.equal(closed.description, undefined);
      assert.equal((await getUsageAllowance(owner, 'discovery')).remaining, before.remaining);
      const [stored] = await db.select({ card: radarItems.card, labels: radarItems.publicSkills,
        requirements: radarItems.requirements, firstActiveAt: radarItems.firstActiveAt }).from(radarItems).where(eq(radarItems.id, args.id));
      assert.equal(stored.requirements?.english, 'b2');
      assert.ok(stored.firstActiveAt);
      assert.equal(stored.card.publishedTime, '2026-04-04T16:30:00.000Z');
      assert.equal(stored.card.closingDate, result.closingDate);
      assert.equal(stored.card.publishedAt, result.publishedAt);
      assert.deepEqual(stored.labels, ['Python', 'Kubernetes', 'TypeScript', 'PostgreSQL']);
      assert.doesNotMatch(JSON.stringify(stored.card), /Python|PostgreSQL|TypeScript|Never return/);
      assert.doesNotMatch(JSON.stringify(stored), /Docker|Never return|customer orders/);
      const again = search();
      await run(again, makeScan([card('check-me')]));
      const repeated = await radarPage(owner, (await enqueueRadar(owner, again)).id, new URLSearchParams());
      assert.equal(repeated.items[0].publishedAt, result.publishedAt);
      assert.equal(repeated.items[0].publishedTime, stored.card.publishedTime);
      assert.equal(repeated.items[0].closingDate, result.closingDate);
    });

    await t.test('a deadline ends a cached positive check even within the same day and across repeated searches', async t => {
      const { previewResult } = await import('@/lib/offer-radar/preview');
      const user = randomUUID();
      await db.insert(users).values({ id: user, email: user + '@cutoff.example.test' });
      t.after(async () => { await db.delete(users).where(eq(users.id, user)); });
      await db.insert(cvs).values({ userId: user, title: 'Base', content: 'TypeScript', isBase: true });
      const signal = new AbortController().signal;
      const offer = card('cutoff');
      const submit = async (input: object) => {
        const job = await enqueueRadar(user, input);
        const result = await processRadar(await claim(job.id), signal, { scan: makeScan([offer]), inspect });
        return { result, id: job.id };
      };
      const first = await submit(search());
      const read = (view: string, id = first.id) => radarPage(user, id, new URLSearchParams({ view, sort: 'skills' }));
      const opened = await read('active');
      assert.equal(opened.skillRanking?.comparable, 1);
      const id = opened.items[0].id;
      const cutoff = new Date(Date.now() - 10_000);
      // Simulate time passing without sleeping or changing the system clock.
      await db.update(radarItems).set({ checkedAt: new Date(cutoff.getTime() - 5000),
        card: { ...offer, closingAt: cutoff.toISOString(), closingDate: cutoff.toISOString().slice(0, 10) },
      }).where(eq(radarItems.id, id));
      assert.equal((await read('active')).total, 0);
      assert.equal((await read('closing')).total, 0);
      assert.equal((await read('expired')).total, 1);
      const all = await read('all');
      assert.equal(all.items[0].check?.reason, 'deadline');
      assert.equal(all.items[0].sharedSkills, undefined);
      assert.equal(all.skillRanking?.comparable, 0);
      const repeat = await submit(search());
      assert.equal((await read('active', repeat.id)).total, 0);
      const before = await getUsageAllowance(user, 'discovery');
      assert.ok(before.remaining > 0);
      const save = await submit(task('save', { ids: [id] }));
      assert.deepEqual(save.result.saved, []);
      assert.equal(save.result.expired, 1);
      assert.equal(save.result.skipped, 1);
      assert.equal((await getUsageAllowance(user, 'discovery')).remaining, before.remaining);
      const args = { action: 'preview', id };
      assert.equal((await previewResult(user, args, signal, inspect)).check.reason, 'deadline');
      const future = new Date(Date.now() + 86_400_000).toISOString();
      const renewed = await previewResult(user, args, signal, async url => {
        const inspection = await inspect(url);
        inspection.check.checkedAt = new Date(Date.now() + 1000).toISOString();
        inspection.detail!.validThrough = future;
        return inspection;
      });
      assert.equal(renewed.closingAt, future);
      assert.equal((await read('active')).skillRanking?.comparable, 1);
    });

    await t.test('skill order uses the selected base at read time, keeps every row and never exposes private terms', async t => {
      const skillOwner = randomUUID();
      await db.insert(users).values({ id: skillOwner, email: skillOwner + '@skills.example.test' });
      t.after(async () => { await db.delete(users).where(eq(users.id, skillOwner)); });
      const { publishItemChecks } = await import('@/lib/offer-radar/publish');
      const postings = ['unconfirmed', 'other-stack', 'one-skill', 'two-skills', 'no-terms', 'closed'].map(id => card(id));
      const publicText = ['Python', 'Rust', 'Postgres', 'K8s Kubernetes PostgreSQL', 'No tools specified', 'Kubernetes'];
      const job = await enqueueRadar(skillOwner, search());
      const review = async (url: string | null): Promise<Inspection> => {
        const index = postings.findIndex(p => p.url === url);
        const checkedAt = new Date().toISOString();
        if (index === 0) return { check: { status: 'unknown', reason: 'ambiguous', checkedAt } };
        if (index === 5) return { check: { status: 'expired', reason: 'closed', checkedAt } };
        return { check: { status: 'active', reason: 'api', checkedAt },
          detail: { title: 'Engineer', description: 'Requirements\n' + publicText[index] + '\nPUBLIC_DESCRIPTION_SENTINEL' } };
      };
      const claimed = await claim(job.id);
      const published = await processRadar(claimed, new AbortController().signal, { scan: makeScan(postings), inspect: review });
      assert.equal(published.results, 6);
      const read = (params = 'sort=skills') => radarPage(skillOwner, job.id, new URLSearchParams('view=all&' + params));
      await db.insert(cvs).values({ userId: skillOwner, title: 'Draft', content: 'Rust', isBase: false });
      const missing = await read();
      assert.deepEqual(missing.skillRanking, { hasBase: false, hasSkills: false, comparable: 0 });
      assert.deepEqual(missing.items.map(row => row.url), postings.map(row => row.url));
      const [base] = await db.insert(cvs).values({ userId: skillOwner, title: 'Synthetic', isBase: true, isPrincipal: true,
        content: '# PRIVATE_CV_SENTINEL\n\nKubernetes PostgreSQL Docker' }).returning({ id: cvs.id });
      const ranked = await read();
      assert.deepEqual(ranked.skillRanking, { hasBase: true, hasSkills: true, comparable: 3 });
      assert.deepEqual(ranked.items.map(row => row.url), [3, 2, 1, 0, 4, 5].map(i => postings[i].url));
      assert.deepEqual(ranked.items.map(row => row.sharedSkills), [['Kubernetes', 'PostgreSQL'], ['PostgreSQL'], [], undefined, undefined, undefined]);
      assert.equal(ranked.total, missing.total);
      assert.doesNotMatch(JSON.stringify(ranked), /PRIVATE_CV_SENTINEL|Docker|Rust|PUBLIC_DESCRIPTION_SENTINEL|publicSkills|sort_key/);
      assert.doesNotMatch(JSON.stringify(await read('sort=position')), /sharedSkills|skillRanking|Kubernetes/);
      assert.equal((await read('sort=skills&query=missing')).total, 0);
      await assert.rejects(radarPage(owner, job.id, new URLSearchParams('sort=skills')), /RADAR_NOT_FOUND/);
      const [record] = await db.select({ payload: aiJobs.payload, result: aiJobs.result }).from(aiJobs).where(eq(aiJobs.id, job.id));
      assert.doesNotMatch(JSON.stringify(record), /PRIVATE_CV_SENTINEL|PUBLIC_DESCRIPTION_SENTINEL|Docker|Kubernetes|PostgreSQL|sharedSkills/);
      await db.update(cvs).set({ content: 'Rust' }).where(eq(cvs.id, base.id));
      const edited = await read();
      assert.equal(edited.items[0].url, postings[1].url);
      assert.deepEqual(edited.items[0].sharedSkills, ['Rust']);
      const item = edited.items[0];
      const publish = (inspection: Inspection) => db.transaction(tx => publishItemChecks(tx, skillOwner, [{ id: item.id, card: item, inspection }]));
      const closed = { status: 'expired', reason: 'closed', checkedAt: new Date(Date.now() + 1000).toISOString() } as const;
      assert.equal((await publish({ check: closed })).size, 1);
      assert.equal((await publish(await review(item.url))).size, 0);
      const latest = await read();
      assert.equal(latest.skillRanking?.comparable, 2);
      assert.equal(latest.items.find(row => row.id === item.id)?.sharedSkills, undefined);
      const [expired] = await db.select({ labels: radarItems.publicSkills, requirements: radarItems.requirements })
        .from(radarItems).where(eq(radarItems.id, item.id));
      assert.equal(expired.requirements, null);
      assert.equal(expired.labels, null);
      await db.update(cvs).set({ content: 'No recognized terms' }).where(eq(cvs.id, base.id));
      assert.deepEqual((await read()).skillRanking, { hasBase: true, hasSkills: false, comparable: 0 });
    });

    await t.test('manual and archived ATS aliases are reused without mistaking another tenant for the same job', async () => {
      const { existingOfferKeys, discoveryIdentity } = await import('@/lib/offer-import/identity');
      const prior = 'https://jobs.smartrecruiters.com/alfa/744000123456789-old-slug';
      const link = 'https://jobs.smartrecruiters.com/alfa/744000123456789';
      const otherTenant = link.replace('alfa', 'beta');
      const [archive] = await db.insert(jobOffers).values({ userId: owner, title: 'Archived', company, url: prior, status: 'archived:applied' }).returning();
      const keys = await existingOfferKeys(owner, [{ url: link }, { url: otherTenant }]);
      assert.equal(keys.get(discoveryIdentity(link)), archive.id);
      assert.equal(keys.has(discoveryIdentity(otherTenant)), false);
      const [legacy] = await db.insert(jobOffers).values({ userId: owner, title: 'Amazon', company,
        url: 'https://www.amazon.jobs/en/jobs/12345678/developer?utm_source=example', status: 'interested' }).returning();
      const permalink = 'https://atoz.amazon/en-us/jobs/job/12345678';
      assert.equal((await existingOfferKeys(owner, [{ url: permalink }])).get(discoveryIdentity(permalink)), legacy.id);
      const workday = 'https://acme.wd1.myworkdayjobs.com/External/job/Madrid/Engineer_R24561';
      const [localized] = await db.insert(jobOffers).values({ userId: owner, title: 'Archived Workday', company,
        url: workday.replace('/External/', '/es-ES/External/') + '/apply/?source=test', status: 'archived:applied' }).returning();
      const distinct = workday.replace('External', 'AnotherSite');
      const workdayKeys = await existingOfferKeys(owner, [{ url: workday }, { url: distinct }]);
      assert.equal(workdayKeys.get(discoveryIdentity(workday)), localized.id);
      assert.equal(workdayKeys.has(discoveryIdentity(distinct)), false);
    });

    await t.test('Spanish portal aliases reuse manually saved links including localized application forms', async () => {
      const { existingOfferKeys, discoveryIdentity } = await import('@/lib/offer-import/identity');
      const pairs = [
        ['https://acme.jobs.personio.de/job/1234567/apply?language=es', 'https://acme.jobs.personio.de/job/1234567'],
        ['https://acme.factorial.com/job_posting/engineer-1234567', 'https://acme.factorial.com/apply/engineer-1234567'],
        ['https://www.tecnoempleo.com/old/rf-1234567', 'https://www.tecnoempleo.com/new/sql/rf-1234567'],
      ];
      const archived = await db.insert(jobOffers).values(pairs.map(([url]) => ({
        userId: owner, title: 'Archived', company, url, status: 'archived:applied',
      }))).returning({ id: jobOffers.id, url: jobOffers.url });
      const otherTenant = 'https://other.jobs.personio.de/job/1234567';
      const keys = await existingOfferKeys(owner, [...pairs.map(([, url]) => ({ url })), { url: otherTenant }]);
      for (const [original, alias] of pairs) {
        assert.equal(keys.get(discoveryIdentity(alias)), archived.find(row => row.url === original)!.id);
      }
      assert.equal(keys.has(discoveryIdentity(otherTenant)), false);
    });

    await t.test('5,000 LinkedIn IDs still match localized manual captures and archives without a large regex', async () => {
      const { existingOfferKeys } = await import('@/lib/offer-import/identity');
      const links = Array.from({ length: 5000 }, (_, i) => ({ url: 'https://www.linkedin.com/jobs/view/' + (4100000000 + i) + '/' }));
      const [legacy] = await db.insert(jobOffers).values({ userId: owner, title: 'Archive', company, status: 'archived:applied',
        url: 'https://es.linkedin.com/comm/jobs/view/senior-developer-4100004999/?trk=notification' }).returning({ id: jobOffers.id });
      await db.insert(jobOffers).values({ userId: other, title: 'Foreign', company, url: links[0].url });
      await db.insert(jobOffers).values({ userId: owner, title: 'Lookalike', company, url: 'https://notlinkedin.com/jobs/view/4100000001' });
      const keys = await existingOfferKeys(owner, links);
      assert.equal(keys.get('linkedin:4100004999'), legacy.id);
      assert.equal(keys.has('linkedin:4100000000'), false);
      assert.equal(keys.has('linkedin:4100000001'), false);
    });

    await t.test('history pages remain stable for batches with the same timestamp and exclude large or private fields', async () => {
      const createdAt = new Date();
      const jobs = await db.insert(aiJobs).values(Array.from({ length: 13 }, () => ({
        userId: other, createdAt, kind: 'offer_radar', status: 'completed',
        payload: { action: 'import', requestId: randomUUID(), links: ['https://example.test/PRIVATE_LINK'] },
        result: { action: 'import', stage: 'completed', done: 1, total: 1, results: 0,
          sources: [{ name: 'LARGE_BOARD' }], importIssues: ['PRIVATE_LINK'], cursors: { 0: 'HIDDEN_CURSOR' } },
      }))).returning({ id: aiJobs.id });
      const one = await radarHistory(other);
      const two = await radarHistory(other, 2);
      assert.equal(one.page, 1);
      assert.equal(one.hasNextPage, true);
      assert.equal(one.recent.length, 12);
      assert.equal(two.page, 2);
      assert.equal(two.hasNextPage, false);
      assert.deepEqual([...one.recent, ...two.recent].map(job => job.id), jobs.map(job => job.id).sort().reverse());
      assert.doesNotMatch(JSON.stringify([one, two]), /PRIVATE_LINK|LARGE_BOARD|HIDDEN_CURSOR/);
      assert.ok((await radarHistory(owner)).recent.every(job => !jobs.some(row => row.id === job.id)));
      for (const page of [0, -1, 1.5, 10001, NaN]) await assert.rejects(radarHistory(other, page), /RADAR_INVALID/);
    });

    await t.test('the queue dispatches a CRM check without resolving a model or charging AI usage', async () => {
      const { processAiJob } = await import('@/lib/ai-jobs/process');
      const [manual] = await db.insert(jobOffers).values({ userId: other, title: 'No link', company, status: 'applied' })
        .returning({ id: jobOffers.id });
      const job = await claim((await enqueueRadar(other, task('checkApplications', { ids: [manual.id] }))).id);
      await processAiJob(job);
      const done = await getAiJob(job.id);
      assert.equal(done?.status, 'completed');
      assert.equal(done.usageOperationId, null);
      assert.equal(done.resolvedAiConfig, null);
      const [checked] = await db.select({ status: jobOffers.status, reason: jobOffers.livenessReason })
        .from(jobOffers).where(eq(jobOffers.id, manual.id));
      assert.deepEqual(checked, { status: 'applied', reason: 'no_link' });
    });

    await t.test('a worker that loses the lease never publishes or consumes quota', async () => {
      const size = async () => (await db.select({ size: count() }).from(radarItems).where(eq(radarItems.userId, owner)))[0].size;
      const before = await size();
      const job = await claim((await enqueueRadar(owner, search())).id);
      await assert.rejects(processRadar(job, new AbortController().signal, {
        scan: async (...args) => {
          await db.update(aiJobs).set({ attempt: 2 }).where(eq(aiJobs.id, job.id));
          return makeScan([card('lost')])(...args);
        }, inspect,
      }), /RADAR_LEASE_LOST/);
      assert.equal(await failAiJob(job, new Error('late failure')), undefined);
      const active = await getAiJob(job.id);
      assert.equal(active?.attempt, 2);
      assert.equal(active.status, 'running');
      assert.equal(active.lastError, null);
      assert.equal(await size(), before);
    });
  } finally {
    await db.delete(users).where(inArray(users.id, [owner, other]));
    await db.delete(companies).where(eq(companies.name, company));
    await pool.end();
  }
});
