import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const target = process.env.APPLICATION_FORM_TEST_DATABASE_URL;
test('application forms and answer memory stay private, editable and consistent through claim and deletion', { skip: !target }, async t => {
  const local = new URL(target!);
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(local.hostname) && local.pathname.includes('test'));
  process.env.DATABASE_URL = target;
  const { db, pool } = await import('@/db');
  const { users, jobOffers, cvs, applicationAnswers, applicationForms, usageOperations, planConfigs } = await import('@/db/schema');
  const { defaultPlanConfig } = await import('@/lib/plan-config');
  const { changeAnswerMemory, listAnswerMemory, listPreparationOffers, prepareApplicationForm, saveApplicationForm } = await import('@/lib/application-form/store');
  const { MATCH_PROMPT_VERSION } = await import('@/lib/matching/types');
  const { transferGuestCrm } = await import('@/lib/guest-crm-claim');
  const { eq, inArray } = await import('drizzle-orm');
  const [owner, other, guest, first, second, third, guestOffer] = Array.from({ length: 7 }, () => randomUUID());
  const ids = [owner, other, guest];
  const questions = [{ question: 'Nivel de inglés' }, { question: 'Plazo de preaviso' }, { question: '¿Por qué esta empresa?' }];
  const notice = { ...questions[1], answer: '15 días', remember: true };
  try {
    await db.insert(planConfigs).values({ id: 1, version: 1, config: defaultPlanConfig() }).onConflictDoNothing();
    await db.insert(users).values(ids.map(id => ({ id, email: id + '@example.test', isGuest: id === guest })));
    await db.insert(cvs).values({ userId: owner, title: 'Base', isBase: true, content: '# Ana Vega\n## Idiomas\nInglés B2' });
    await db.insert(jobOffers).values([first,second,third,guestOffer].map(id => ({
      id, userId: id === third ? other : id === guestOffer ? guest : owner, company: 'Test ' + id, title: 'Frontend',
    })));
    await t.test('review queues rank only current scores, skipping foreign, expired, archived and sent applications', async () => {
      const fixtureIds = Array.from({ length: 5 }, () => randomUUID());
      await db.insert(jobOffers).values(fixtureIds.map((id, i) => ({
        id, userId: owner, title: 'Job ' + i, company: 'Test', scoreOverall: [92, 83, 91, 100, 99][i],
        status: ['interested', 'interested', 'archived:interested', 'applied', 'interested'][i],
        livenessStatus: i === 4 ? 'expired' : 'active',
        matchInputHash: id, matchEvidence: { version: MATCH_PROMPT_VERSION, inputHash: id },
        description: 'SENTINEL_DESCRIPTION', rawReport: 'SENTINEL_REPORT',
      })));
      const selected = [third, ...fixtureIds.slice().reverse(), first, ...fixtureIds];
      const queue = await listPreparationOffers(owner, selected);
      assert.deepEqual(queue.map(row => row.id), [fixtureIds[0], fixtureIds[1], first]);
      assert.deepEqual(queue.map(row => row.score), [92, 83, null]);
      assert.doesNotMatch(JSON.stringify(queue), /SENTINEL|matchEvidence|description|rawReport/);
      assert.deepEqual(await listPreparationOffers(other, [first,second]), []);
      await assert.rejects(listPreparationOffers(owner, ['bad-id']), /INVALID_IDS/);
      await db.update(jobOffers).set({ matchInputHash: null }).where(eq(jobOffers.id, fixtureIds[0]));
      assert.deepEqual((await listPreparationOffers(owner, fixtureIds)).map(item => item.score), [83, null]);
      await db.delete(jobOffers).where(inArray(jobOffers.id, fixtureIds));
    });
    await t.test('reads only the owner CV and does not persist a preview or consume credits', async () => {
      const prepared = await prepareApplicationForm(owner, first, questions);
      assert.equal(prepared.rows[0].answer, 'B2');
      assert.equal(prepared.rows[1].source, 'empty');
      assert.deepEqual(await prepareApplicationForm(owner, first), { rows: [], revision: 0 });
      assert.equal((await listAnswerMemory(owner, 0)).items.length, 0);
      assert.equal((await db.select({ id: usageOperations.id }).from(usageOperations).where(eq(usageOperations.userId, owner))).length, 0);
      await assert.rejects(prepareApplicationForm(other, first, questions), /OFFER_NOT_FOUND/);
      await assert.rejects(saveApplicationForm(other, first, 0, [notice]), /OFFER_NOT_FOUND/);
      await assert.rejects(saveApplicationForm(owner, first, 0, [{ ...notice, question: 'Password' }]), /INVALID_INPUT/);
      await assert.rejects(saveApplicationForm(owner, first, 0, [{ ...notice, question: questions[2].question }]), /INVALID_INPUT/);
    });
    await t.test('old verbatim keys transfer across languages and ambiguous legacy answers stay pending', async () => {
      const [legacy] = await db.insert(applicationAnswers).values({ userId: other, questionKey: 'question:cuánto tiempo de preaviso necesitas',
        question: '¿Cuánto tiempo de preaviso necesitas?', answer: '2 semanas' }).returning();
      const incoming = [{ question: 'What is your notice period?' }];
      const known = await prepareApplicationForm(other, third, incoming);
      assert.equal(known.rows[0].answer, '2 semanas');
      assert.equal(known.rows[0].memory?.id, legacy.id);
      await saveApplicationForm(other, third, 0, known.rows);
      assert.equal((await listAnswerMemory(other, 0)).items.length, 1);
      await db.insert(applicationAnswers).values({ userId: other, questionKey: 'question:notice period',
        question: 'Notice period', answer: '30 días' });
      assert.equal((await prepareApplicationForm(other, third, incoming)).rows[0].source, 'conflict');
      assert.equal((await prepareApplicationForm(other, third)).rows[0].answer, '2 semanas');
      await db.delete(applicationAnswers).where(eq(applicationAnswers.userId, other));
      await db.delete(applicationForms).where(eq(applicationForms.userId, other));
    });
    await t.test('two tabs cannot overwrite one another and only confirmed reusable answers transfer', async () => {
      const inputs = [notice, { ...questions[2], answer: 'Mi respuesta para la primera empresa', remember: false }];
      const both = await Promise.allSettled([1,2].map(() => saveApplicationForm(owner, first, 0, inputs)));
      assert.equal(both.filter(r => r.status === 'fulfilled').length, 1);
      const snapshot = await prepareApplicationForm(owner, first);
      assert.equal(snapshot.revision, 1);
      assert.deepEqual(snapshot.rows.map(row => row.answer), ['15 días', inputs[1].answer]);
      const next = await prepareApplicationForm(owner, second, questions);
      assert.equal(next.rows[1].source, 'memory');
      assert.equal(next.rows[1].answer, '15 días');
      assert.equal(next.rows[2].answer, '');
      const [form] = await db.select({ questions: applicationForms.questions }).from(applicationForms).where(eq(applicationForms.offerId, first));
      assert.ok(form.questions[0].memoryId);
      assert.equal(form.questions[0].answer, undefined);
      assert.equal((await prepareApplicationForm(other, third, questions)).rows[1].answer, '');
      assert.equal((await listAnswerMemory(other, 0)).items.length, 0);
    });
    await t.test('edits propagate without duplicating personal data and stale forms cannot resurrect a forgotten answer', async () => {
      const old = await prepareApplicationForm(owner, first);
      const [item] = (await listAnswerMemory(owner, 0)).items;
      await assert.rejects(changeAnswerMemory(other, item.id, item.revision, null), /FORM_CHANGED/);
      const updated = await changeAnswerMemory(owner, item.id, item.revision, '30 días');
      assert.ok(updated);
      assert.equal((await prepareApplicationForm(owner, first)).rows[0].answer, '30 días');
      await assert.rejects(saveApplicationForm(owner, first, old.revision, old.rows), /FORM_CHANGED/);
      const opened = await prepareApplicationForm(owner, first);
      await changeAnswerMemory(owner, item.id, updated.revision, null);
      await assert.rejects(saveApplicationForm(owner, first, opened.revision, opened.rows), /FORM_CHANGED/);
      assert.equal((await prepareApplicationForm(owner, first)).rows[0].answer, '');
      assert.equal((await prepareApplicationForm(owner, second, questions)).rows[1].answer, '');
      assert.equal((await listAnswerMemory(owner, 0)).items.length, 0);
    });
    await t.test('drafting only spends an action for supported examples and retains no personal data in usage', async () => {
      const { suggestFormDrafts } = await import('@/lib/application-form/suggest');
      const setCv = async (value: string) => db.update(cvs).set({ content: value }).where(eq(cvs.userId, owner));
      const prompt = [{ question: 'Describe tu experiencia con React' }, { question: 'Email' }, { question: 'Salario esperado' }];
      const fact = 'Construí con React un editor accesible para una tienda online.';
      await setCv('# Ana Vega\nana.personal@example.test\n## Experiencia\n- ' + fact);
      const requestId = randomUUID();
      let calls = 0;
      const generate = async ({ userPrompt }: { userPrompt: string }) => {
        calls++;
        assert.doesNotMatch(userPrompt, /ana.personal|Ana Vega|Email|Salario|15 días/);
        return JSON.stringify({ selections: [{ question: 0, facts: [0], answer: 'I invented a PhD' }] });
      };
      const drafts = await suggestFormDrafts(owner, first, prompt, 'es', requestId, generate);
      assert.equal(drafts.length, 1);
      assert.equal(drafts[0].answer, fact);
      assert.deepEqual(await suggestFormDrafts(owner, first, prompt, 'es', requestId, generate), drafts);
      assert.equal(calls, 1);
      await assert.rejects(suggestFormDrafts(owner, third, prompt, 'es', randomUUID(), generate), /OFFER_NOT_FOUND/);
      await assert.rejects(suggestFormDrafts(owner, first, prompt.slice(1), 'es', randomUUID(), generate), /FORM_NO_EVIDENCE/);
      await assert.rejects(suggestFormDrafts(owner, first, prompt, 'es', randomUUID(), async () => '{"selections":[{"question":0,"facts":[888]}]}'), /FORM_NO_EVIDENCE/);
      await assert.rejects(suggestFormDrafts(owner, first, prompt, 'es', randomUUID(), async () => {
        await setCv('The CV changed while the suggestion was being drafted.');
        return '{"selections":[{"question":0,"facts":[0]}]}';
      }), /FORM_CHANGED/);
      const operations = await db.select({ result: usageOperations.result, status: usageOperations.status }).from(usageOperations)
        .where(eq(usageOperations.userId, owner));
      assert.equal(operations.filter(o => o.status === 'consumed').length, 1);
      assert.equal(operations.filter(o => o.status === 'released').length, 2);
      assert.doesNotMatch(JSON.stringify(operations), /React|Ana Vega|invented|ana.personal/);
    });
    await t.test('guest transfer preserves answers and never overwrites an existing account answer', async () => {
      await saveApplicationForm(owner, second, 0, [notice]);
      await saveApplicationForm(guest, guestOffer, 0, [{ ...notice, answer: 'Sin preaviso' }, { ...questions[0], answer: 'C2', remember: true }]);
      await db.transaction(tx => transferGuestCrm(tx, guest, owner));
      await db.delete(users).where(eq(users.id, guest));
      const saved = await prepareApplicationForm(owner, guestOffer);
      assert.equal(saved.rows[0].answer, '');
      assert.equal(saved.rows[1].answer, 'C2');
      const list = await listAnswerMemory(owner, 0);
      assert.equal(list.items.length, 2);
      assert.equal(list.items.find(a => a.question === notice.question)?.answer, '15 días');
      await db.delete(jobOffers).where(eq(jobOffers.id, guestOffer));
      assert.equal((await db.select({ id: applicationForms.offerId }).from(applicationForms).where(eq(applicationForms.offerId, guestOffer))).length, 0);
      assert.equal((await listAnswerMemory(owner, 0)).items.length, 2);
      await db.delete(users).where(eq(users.id, owner));
      assert.equal((await db.select({ id: applicationAnswers.id }).from(applicationAnswers).where(eq(applicationAnswers.userId, owner))).length, 0);
    });
  } finally {
    await db.delete(users).where(inArray(users.id, ids));
    await pool.end();
  }
});
