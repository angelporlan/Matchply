import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const target = process.env.RADAR_TEST_DATABASE_URL;
test('For you uses fresh public evidence and first sends from this account only', { skip: !target }, async t => {
  const url = new URL(target!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  process.env.DATABASE_URL = target;
  const { db, pool } = await import('@/db');
  const { and, eq, inArray } = await import('drizzle-orm');
  const { users, cvs, cvExports, jobOffers, applicationEvents, planConfigs, radarItems } = await import('@/db/schema');
  const { defaultPlanConfig } = await import('@/lib/plan-config');
  const { saveFitPreferences, forYouPage, forYouSummary } = await import('@/lib/offer-radar/for-you');
  const { posting } = await import('@/lib/offer-radar/posting');
  const { detectRequirements } = await import('@/lib/offer-radar/requirements');
  const { listingKey, signature } = await import('@/lib/offer-radar/filter');
  const { requestRadar } = await import('@/lib/offer-radar/http');
  const [userId, other] = [randomUUID(), randomUUID()];
  const now = Date.now();
  const day = 86_400_000;
  const timestamp = (offset: number) => new Date(now + offset);
  const recent = timestamp(-3600_000).toISOString();
  const build = (key: string, skills: string[], desc = '', city = 'Vigo', posted = recent) => {
    const card = posting({ title: 'Engineer ' + key, company: 'Lab', url: 'https://jobs.example.com/job/' + key,
      location: city, publishedAt: posted })!;
    return { userId, card, identity: listingKey(card.url), signature: signature(card), publicSkills: skills,
      checkStatus: 'active', checkReason: 'posting', checkedAt: timestamp(-10000), requirements: detectRequirements(card.title, desc) };
  };
  await db.insert(planConfigs).values({ id: 1, version: 1, config: defaultPlanConfig() }).onConflictDoNothing();
  await db.insert(users).values([userId, other].map(id => ({ id, email: id + '@example.test',
    careerProfile: { experienceYears: 2, preferredLocations: 'Málaga, Murcia', bio: 'PRIVATE_PROFILE' } })));
  try {
    await t.test('missing CV leaves counts unknown, never substitutes a tailored CV or foreign results', async () => {
      await db.insert(cvs).values({ userId, title: 'Tailored', content: 'Python SQL Rust' });
      await db.insert(radarItems).values([build('local', ['TypeScript', 'Docker'], '', 'Malaga'),
        build('other', ['TypeScript'], '', 'Vigo', recent.slice(0, 10)), build('extra', ['TypeScript', 'Rust', 'SQL', 'SQL']),
        build('more', ['Docker', 'Rust', 'Excel'], '', 'Vigo', timestamp(-day - 1000).toISOString()),
        build('senior', ['TypeScript'], 'Mínimo de 4 años de experiencia'), build('English', ['Docker'], 'English C1'),
        build('Python', ['Docker', 'Python']), build('different', ['Power BI']), build('empty', []),
        { ...build('another-owner', ['TypeScript']), userId: other },
        { ...build('stale', ['TypeScript']), checkedAt: timestamp(-day) },
        { ...build('hidden', ['TypeScript']), dismissedAt: timestamp(-1) },
        { ...build('unknown', ['TypeScript']), checkStatus: 'unknown' },
        { ...build('expired', ['TypeScript']), checkStatus: 'expired' },
        { ...build('deadline', ['TypeScript']), card: { ...build('deadline', []).card, closingAt: timestamp(-1000).toISOString() } },
        { ...build('old-date', ['TypeScript']), card: { ...build('old-date', []).card, closingDate: '2000-01-01' } },
      ]);
      const empty = await forYouSummary(userId);
      assert.equal(empty.hasBase, false);
      assert.deepEqual([empty.compatible, empty.highAffinity, empty.published24h, empty.newCompatible], [null, null, null, null]);
      assert.deepEqual(empty.topMissing, []);
      assert.deepEqual(empty.performance, []);
      assert.equal(empty.checked, 9);
      assert.equal((await forYouSummary(other)).checked, 1);
    });

    await t.test('saved preferences, exact publication time, CV change and strict score threshold', async () => {
      const settings = { action: 'fitPreferences', maxEnglish: 'b2', strictStack: true, strictYears: true };
      await assert.rejects(saveFitPreferences(userId, { ...settings, maxEnglish: 'bad' }), /RADAR_INVALID/);
      await assert.rejects(requestRadar(new Request('http://localhost', { method: 'POST', body: JSON.stringify(settings) }), userId), /RADAR_INVALID/);
      const [rated] = await db.insert(jobOffers).values({ userId, title: 'Reviewed', company: 'Test',
        matchInputHash: 'still-valid' }).returning({ id: jobOffers.id });
      await saveFitPreferences(userId, settings);
      const [after] = await db.select({ hash: jobOffers.matchInputHash }).from(jobOffers).where(eq(jobOffers.id, rated.id));
      assert.equal(after.hash, 'still-valid', 'radar settings must not invalidate prior paid evaluations');
      const [base] = await db.insert(cvs).values({ userId, title: 'Base', isBase: true, isPrincipal: true,
        content: '# PRIVATE_CV\nTypeScript Docker' }).returning({ id: cvs.id });
      const data = await forYouPage(userId);
      assert.equal(data.years, 2);
      assert.equal(data.summary.excluded, 3);
      assert.equal(data.summary.compatible, 4);
      assert.equal(data.summary.highAffinity, 2);
      assert.equal(data.summary.published24h, 2);
      assert.deepEqual(data.summary.topMissing, [{ name: 'Rust', count: 2 }, { name: 'Excel', count: 1 }, { name: 'SQL', count: 1 }]);
      assert.equal((await forYouPage(userId, 'today')).total, 2);
      assert.equal((await forYouPage(userId, 'new')).total, 0);
      assert.equal((await forYouPage(userId, 'high')).total, 2);
      assert.equal(data.items[0].title, 'Engineer local');
      assert.equal(data.items[0].fit.score, 100);
      assert.equal(data.items[1].fit.score, 95);
      assert.doesNotMatch(JSON.stringify(data), /PRIVATE_|Tailored|Python|careerProfile|Power BI|another-owner/);
      await db.update(cvs).set({ content: 'Power BI' }).where(eq(cvs.id, base.id));
      assert.equal((await forYouPage(userId)).items[0].title, 'Engineer different');
      await saveFitPreferences(userId, { ...settings, maxEnglish: null, strictStack: false, strictYears: false });
      await db.update(cvs).set({ content: 'TypeScript Docker' }).where(eq(cvs.id, base.id));
      assert.equal((await forYouPage(userId)).summary.compatible, 7);
      const [profile] = await db.select({ profile: users.careerProfile }).from(users).where(eq(users.id, userId));
      assert.equal((profile.profile as { bio: string }).bio, 'PRIVATE_PROFILE');
    });

    await t.test('a score of exactly 85 does not count as high, reposts collapse and paged reads stay bounded', async () => {
      const shared = ['Docker', 'React', 'Python', 'FastAPI', 'Java', 'SQL', 'C#', 'Go', 'COBOL', 'Excel', 'PHP',
        'Node.js', 'TypeScript', 'Figma', 'Angular', 'Microsoft 365', 'PostgreSQL'];
      await db.insert(cvs).values({ userId: other, title: 'Base', isBase: true, isPrincipal: true, content: shared.join(', ') });
      const jobs = Array.from({ length: 14 }, (_, i) => ({ ...build('threshold-' + i, [...shared, 'Tableau', 'Tableau', 'Rust']), userId: other }));
      await db.insert(radarItems).values([...jobs, { ...jobs[0], identity: 'other-url', firstSeenAt: timestamp(9000) }]);
      const first = await forYouPage(other);
      assert.equal(first.items.length, 12);
      assert.equal(first.summary.highAffinity, 1);
      assert.equal(first.total, 15);
      const next = await forYouPage(other, 'all', 2);
      assert.equal(next.items.length, 3);
      assert.equal(next.items[0].fit.score, 85);
      assert.equal(new Set([...first.items, ...next.items].map(row => row.id)).size, 15);
      assert.equal((await forYouPage(userId)).summary.checked, 9);
    });

    await t.test('the first confirmed PDF and real channel count once, only subsequent outcomes and due open items count', async () => {
      const version = (userId: string) => ({ userId, hash: randomUUID(), filename: 'PRIVATE_FILENAME.pdf', byteSize: 91, pages: 1 });
      const [v1, v2, foreign] = await db.insert(cvExports).values([version(userId), version(userId), version(other)]).returning();
      const offer = (status: string, source = 'offer_radar') => ({ userId, title: 'Job', company: 'Test', status, source,
        nextFollowupDate: timestamp(-1000), sourceMetadata: { method: 'map' } });
      const [first, second, third, noDoc, pending, hidden] = await db.insert(jobOffers).values([
        offer('interview'), offer('rejected'), offer('applied', 'linkedin_extension'), offer('archived:applied'),
        { ...offer('applied'), nextFollowupDate: timestamp(day) }, { ...offer('applied'), userId: other },
      ]).returning({ id: jobOffers.id });
      let index = 0;
      const event = (offerId: string, kind: string, exportId?: string, to?: string) => ({
        userId, offerId, kind, exportId, commandId: randomUUID(), inputHash: 'hash', payload: { from: 'applied', to },
        createdAt: timestamp(-60000 + index++ * 1000),
      });
      await db.insert(applicationEvents).values([
        event(first.id, 'sent', v1.id), event(first.id, 'response'), event(first.id, 'response'),
        event(first.id, 'status_changed', undefined, 'interview'), event(first.id, 'sent', v2.id),
        event(second.id, 'response'), event(second.id, 'sent', v1.id),
        event(third.id, 'sent', v2.id), event(noDoc.id, 'sent'), event(noDoc.id, 'sent', v2.id),
        event(pending.id, 'sent', foreign.id), { ...event(hidden.id, 'sent', foreign.id), userId: other },
      ]);
      const result = await forYouSummary(userId);
      assert.equal(result.dueFollowUps, 2);
      assert.deepEqual(result.performance, [
        { version: v1.id.slice(0, 8), channel: 'map', sent: 2, responses: 1, advanced: 1 },
        { version: v2.id.slice(0, 8), channel: 'extension', sent: 1, responses: 0, advanced: 0 },
      ]);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE_|pdf|https:|Engineer|exportId/);
      const data = await forYouPage(userId);
      assert.equal(data.pending.length, 2);
      assert.equal(data.performance[0].exportId, v1.id);
      await db.delete(cvExports).where(and(eq(cvExports.id, v1.id), eq(cvExports.userId, userId)));
      assert.equal((await forYouSummary(userId)).performance.length, 1);
    });
  } finally {
    await db.delete(users).where(inArray(users.id, [userId, other]));
    await pool.end();
  }
});
