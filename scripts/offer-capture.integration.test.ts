import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const target = process.env.CAPTURE_TEST_DATABASE_URL;
test('direct capture protects existing applications, separates owners and resumes one pending match', { skip: !target }, async () => {
  const local = new URL(target!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(local.hostname) && local.pathname.includes('test'));
  process.env.DATABASE_URL = target;
  const { db, pool } = await import('@/db');
  const { users, jobOffers, companies, usageOperations } = await import('@/db/schema');
  const { captureOffer, editCapturedOffer, validateOfferDraft } = await import('@/lib/offer-import/capture');
  const { existingOfferKeys } = await import('@/lib/offer-import/identity');
  const { enqueueMatchBatchJob, offerMatchJobId } = await import('@/lib/ai-jobs/queue');
  const { eq, inArray } = await import('drizzle-orm');
  const [owner, other] = [randomUUID(), randomUUID()];
  const draft = { title: 'Frontend', company: 'Capture ' + owner, platform: 'linkedin' as const,
    description: 'A frontend job', url: 'https://jobs.example.test/apply?id=17&utm_source=tracking' };
  try {
    await db.insert(users).values([owner, other].map(id => ({ id, email: id + '@example.test' })));
    assert.throws(() => validateOfferDraft({ ...draft, url: 'javascript:alert(1)' }));
    assert.throws(() => validateOfferDraft({ ...draft, url: 'http://127.0.0.1/x' }));
    assert.throws(() => validateOfferDraft({ ...draft, title: ' ' }));
    const saved = await Promise.all([draft, draft].map(input => captureOffer(owner, input, randomUUID())));
    assert.equal(saved[0].id, saved[1].id);
    assert.equal(saved.filter(s => s.created).length, 1);
    const id = saved[0].id;
    await db.update(jobOffers).set({ status: 'archived:applied' }).where(eq(jobOffers.id, id));
    const repeated = await captureOffer(owner, { ...draft, title: 'Do not change', url: 'https://jobs.example.test/apply?id=17' }, randomUUID());
    assert.equal(repeated.id, id);
    const [row] = await db.select({ title: jobOffers.title, status: jobOffers.status, platform: jobOffers.platform }).from(jobOffers).where(eq(jobOffers.id, id));
    assert.deepEqual(row, { title: draft.title, status: 'archived:applied', platform: 'other' });
    assert.equal((await existingOfferKeys(other, [draft])).size, 0);
    assert.notEqual((await captureOffer(other, draft, randomUUID())).id, id);
    assert.notEqual((await captureOffer(owner, { ...draft, url: 'https://jobs.example.test/apply?id=18' }, randomUUID())).id, id);
    const linkedin = await captureOffer(owner, { ...draft, url: 'https://linkedin.com/jobs/search/?currentJobId=12345678' }, randomUUID());
    assert.equal((await captureOffer(owner, { ...draft, url: 'https://www.linkedin.com/jobs/view/engineering-12345678/' }, randomUUID())).id, linkedin.id);
    const textId = randomUUID();
    await captureOffer(owner, { ...draft, url: '' }, textId);
    assert.equal((await captureOffer(owner, { ...draft, url: '' }, textId)).created, false);
    await assert.rejects(captureOffer(owner, { ...draft, url: '', title: 'Different' }, textId), /OFFER_REQUEST_CONFLICT/);
    await assert.rejects(editCapturedOffer(other, textId, draft), /OFFER_NOT_FOUND/);
    await assert.rejects(editCapturedOffer(owner, textId, draft), /DUPLICATE_OFFER/);
    await db.update(jobOffers).set({ matchInputHash: 'test-hash' }).where(eq(jobOffers.id, textId));
    await editCapturedOffer(owner, textId, { ...draft, url: '' });
    const readEdited = () => db.select({ hash: jobOffers.matchInputHash, external: jobOffers.externalId, platform: jobOffers.platform })
      .from(jobOffers).where(eq(jobOffers.id, textId));
    assert.equal((await readEdited())[0].hash, 'test-hash');
    await editCapturedOffer(owner, textId, { ...draft, url: 'https://linkedin.com/jobs/search/?currentJobId=00220' });
    assert.deepEqual((await readEdited())[0], { hash: null, external: '00220', platform: 'linkedin' });
    await editCapturedOffer(owner, textId, { ...draft, url: 'https://jobs.example.test/apply?id=19' });
    assert.deepEqual((await readEdited())[0], { hash: null, external: null, platform: 'other' });
    const jobs = await Promise.all([1, 2].map(() => enqueueMatchBatchJob(owner, {
      offerIds: [linkedin.id], requestId: randomUUID(), targetThreshold: 65, kind: 'deep',
    })));
    assert.equal(jobs[0].id, jobs[1].id);
    assert.equal(await offerMatchJobId(owner, linkedin.id), jobs[0].id);
    assert.equal(await offerMatchJobId(other, linkedin.id, jobs[0].id), null);
    assert.equal(await offerMatchJobId(owner, id, jobs[0].id), null);
    assert.equal((await db.select({ id: usageOperations.id }).from(usageOperations).where(eq(usageOperations.userId, owner))).length, 1);
  } finally {
    await db.delete(users).where(inArray(users.id, [owner, other]));
    await db.delete(companies).where(eq(companies.name, draft.company));
    await pool.end();
  }
});
