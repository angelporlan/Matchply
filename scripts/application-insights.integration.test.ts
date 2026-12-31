import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { emptyStory } from '@/lib/application-prep';
import { MATCH_PROMPT_VERSION } from '@/lib/matching/types';

const testUrl = process.env.RADAR_TEST_DATABASE_URL;
test('application outcomes use actual transitions, and private drafts resist concurrent edits', { skip: !testUrl }, async t => {
  const url = new URL(testUrl!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  process.env.DATABASE_URL = testUrl;
  const { db, pool } = await import('@/db');
  const { users, jobOffers, applicationEvents, planConfigs } = await import('@/db/schema');
  const { defaultPlanConfig } = await import('@/lib/plan-config');
  const { eq, inArray } = await import('drizzle-orm');
  const { applicationInsights } = await import('@/lib/application-insights');
  const { listInterviewStories, savePreparation } = await import('@/lib/application-prep-store');
  const [owner, other] = [randomUUID(), randomUUID()];
  const offer = (status: string) => ({ status, userId: owner, title: 'Engineer', company: 'Test' });
  const assessment = (statuses: string[]) => ({
    matchEvaluatedAt: new Date(), matchInputHash: 'key', scoreOverall: 70,
    matchEvidence: { version: MATCH_PROMPT_VERSION, inputHash: 'key', score: 70, adjustments: [],
      requirements: statuses.map(status => ({ name: 'SQL', kind: 'skill', status, importance: 'required',
        offerEvidence: { quote: 'Private requirement' }, candidateEvidence: [{ quote: 'Private CV' }] })) },
  });
  await db.insert(planConfigs).values({ id: 1, version: 1, config: defaultPlanConfig() }).onConflictDoNothing();
  await db.insert(users).values([owner, other].map(id => ({ id, email: 'outcomes-' + id + '@example.test' })));
  try {
    const empty = await applicationInsights(owner);
    assert.equal(empty.total.saved, 0);
    assert.equal(empty.total.sent, 0);
    assert.deepEqual(empty.bands, []);
    const [later, first, applied, answered, skipped, reopened, old, foreign] = await db.insert(jobOffers).values([
      { ...offer('archived:rejected'), source: 'offer_radar', sourceMetadata: { provider: 'Ashby', method: 'map' }, ...assessment(['partial', 'unknown']) },
      { ...offer('rejected'), source: 'linkedin_extension', url: 'https://www.linkedin.com/jobs/view/123', ...assessment(['missing']) },
      { ...offer('applied'), source: 'agent_api', ...assessment(['unknown']) },
      { ...offer('archived:applied'), source: 'openai_web_search', ...assessment(['met']) },
      offer('rejected'), offer('applied'),
      { ...offer('offer'), createdAt: new Date(Date.now() - 70 * 86400000), ...assessment(['missing']), matchInputHash: 'stale' },
      { ...offer('interview'), userId: other, ...assessment(['partial']) },
    ]).returning({ id: jobOffers.id });
    let eventIndex = 0;
    const transition = (offerId: string, from: string, to: string, kind = 'status_changed') => ({
      userId: owner, offerId, kind, commandId: randomUUID(), inputHash: 'hash', payload: { from, to },
      createdAt: new Date(Date.now() - 100000 + 1000 * eventIndex++),
    });
    await db.insert(applicationEvents).values([
      transition(later.id, 'interested', 'applied', 'sent'), transition(later.id, 'applied', 'interview'),
      transition(later.id, 'interview', 'applied'), transition(later.id, 'applied', 'interview'),
      transition(later.id, 'interview', 'rejected'), transition(later.id, 'rejected', 'archived:rejected'),
      transition(first.id, 'applied', 'rejected'), transition(answered.id, 'applied', 'applied', 'response'),
      transition(skipped.id, 'interested', 'rejected'), transition(reopened.id, 'interested', 'rejected'),
      transition(reopened.id, 'rejected', 'interested'), transition(reopened.id, 'interested', 'applied'),
    ]);
    await t.test('stage counts are per offer, ordered, time-bounded and scoped to the current account', async () => {
      const current = await applicationInsights(owner, 30);
      assert.deepEqual(current.total, { source: 'total', saved: 6, sent: 5, advanced: 1, offers: 0,
        rejected: 2, rejectedAfterInterview: 1, waiting: 2, evaluated: 4 });
      assert.equal(current.channels.find(c => c.source === 'map')?.rejectedAfterInterview, 1);
      assert.equal(current.portals.find(c => c.source === 'LinkedIn')?.rejectedAfterInterview, 0);
      assert.equal(current.portals.find(c => c.source === 'Ashby')?.advanced, 1);
      assert.equal(current.channels.reduce((sum, item) => sum + item.sent, 0), current.total.sent);
      assert.deepEqual(current.bands.map(b => [b.source, b.sent]), [['70–100', 4], ['unrated', 1]]);
      assert.equal((await applicationInsights(other)).total.saved, 1);
      const all = await applicationInsights(owner);
      assert.equal(all.total.saved, 7); assert.equal(all.total.evaluated, 4); assert.equal(all.total.offers, 1);
      assert.deepEqual(all.bands.map(b => [b.source, b.sent]), [['70–100', 4], ['unrated', 2]]);
      await assert.rejects(applicationInsights(owner, 91), /RADAR_INVALID/);
    });
    await t.test('requirements group by distinct job and include only current, evidenced requirements', async () => {
      const all = await applicationInsights(owner);
      assert.equal(all.gaps.length, 1);
      const { exampleId, ...gap } = all.gaps[0];
      assert.deepEqual(gap, { name: 'SQL', appearances: 4, missing: 1, unknown: 1, partial: 1 });
      assert.ok([first.id, later.id, applied.id].includes(exampleId));
      assert.doesNotMatch(JSON.stringify(all), /Private requirement|Private CV|coverLetter|interviewPractice/);
    });
    await t.test('a race or a different account cannot replace a letter or private STAR answers', async () => {
      const edit = { offerId: applied.id, expectedLetter: null, letter: 'Primera versión', practice: {
        revision: 0, stories: [{ ...emptyStory('Pregunta'), result: 'Private result' }],
      } };
      await assert.rejects(savePreparation(other, edit), /FORM_CHANGED/);
      const race = await Promise.allSettled([savePreparation(owner, edit), savePreparation(owner, edit)]);
      assert.equal(race.filter(row => row.status === 'fulfilled').length, 1);
      const value = { ...edit, expectedLetter: edit.letter, practice: { ...edit.practice, revision: 1 } };
      await db.update(jobOffers).set({ coverLetter: 'Later edit' }).where(eq(jobOffers.id, applied.id));
      await assert.rejects(savePreparation(owner, value), /FORM_CHANGED/);
      const updated = await savePreparation(owner, { ...value, expectedLetter: 'Later edit', letter: 'Versión final' });
      assert.equal(updated.interviewPractice?.revision, 2);
      assert.equal(updated.interviewPractice?.stories[0].result, 'Private result');
      assert.doesNotMatch(JSON.stringify(await applicationInsights(owner)), /Private result|Versión final/);
    });
    await t.test('reuse only returns non-empty answers on request, including archived ones and never from another account', async () => {
      const answers = Array.from({ length: 6 }, (_, index) => ({ ...emptyStory('Pregunta ' + index), action: 'Original ' + index }));
      await savePreparation(owner, { offerId: later.id, expectedLetter: null, letter: 'Private letter', practice: {
        revision: 0, stories: [...answers, emptyStory('Empty question')],
      } });
      await savePreparation(other, { offerId: foreign.id, expectedLetter: null, letter: '', practice: {
        revision: 0, stories: [{ ...emptyStory('Foreign question'), result: 'Foreign result' }],
      } });
      const page = await listInterviewStories(owner, applied.id, 1);
      assert.equal(page.hasMore, true);
      assert.deepEqual(page.rows.map(r => r.story), answers.slice(0, 5));
      assert.doesNotMatch(JSON.stringify(page), /Foreign result|Private result|Private letter|Empty question/);
      assert.deepEqual((await listInterviewStories(owner, applied.id, 2)).rows.map(r => r.story), answers.slice(5));
      assert.deepEqual((await listInterviewStories(owner, applied.id, 1, 'PREGUNTA 4')).rows.map(r => r.story), [answers[4]]);
      assert.equal((await listInterviewStories(owner, applied.id, 1, '%')).rows.length, 0);
      assert.equal((await listInterviewStories(other, applied.id, 1)).rows.length, 0);
      assert.equal((await listInterviewStories(owner, foreign.id, 1)).rows.length, 0);
      assert.equal((await listInterviewStories(other, foreign.id, 1)).rows.length, 0);
      await assert.rejects(listInterviewStories(owner, later.id, 0), /INVALID_PREPARATION/);
      await assert.rejects(listInterviewStories(owner, 'oops', 1), /INVALID_PREPARATION/);
      await assert.rejects(listInterviewStories(owner, applied.id, 1, 'x'.repeat(101)), /INVALID_PREPARATION/);
    });
    await t.test('bands reflect current score and group stale or inconsistent snapshots separately', async () => {
      const original = assessment(['met']);
      for (const [row, score] of [[applied, 40], [later, 39], [first, 69], [answered, 100]] as const) {
        await db.update(jobOffers).set({ scoreOverall: score, matchEvidence: { ...original.matchEvidence, score } }).where(eq(jobOffers.id, row.id));
      }
      await db.update(jobOffers).set({ ...original, scoreOverall: 99 }).where(eq(jobOffers.id, old.id));
      const data = await applicationInsights(owner);
      assert.deepEqual(data.bands.map(b => [b.source, b.sent]), [['70–100', 1], ['40–69', 2], ['0–39', 1], ['unrated', 2]]);
      for (const field of ['saved', 'sent', 'advanced', 'rejected', 'waiting', 'offers', 'evaluated'] as const) {
        assert.equal(data.bands.reduce((sum, b) => sum + b[field], 0), data.total[field]);
      }
    });
  } finally {
    await db.delete(users).where(inArray(users.id, [owner, other]));
    await pool.end();
  }
});
