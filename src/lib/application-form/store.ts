import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db';
import { applicationAnswers, applicationForms, cvs, jobOffers, users } from '@/db/schema';
import { getCvAccess, lockCvUser } from '@/lib/cv-access';
import { baseCvForAiColumns, currentMatchScore } from '@/lib/job-offer-queries';
import { crmIds } from '@/lib/crm-service';
import { DISCOVERY_MAX_OFFERS } from '@/lib/offer-discovery/types';
import type { PlanDb } from '@/lib/plan-store';
import { prepareRows } from './prepare';
import {
  canRemember, cleanAnswer, compatibleAnswer, manualOnly, memoryKeys, questionKey, sanitizeQuestions,
  type AnswerInput, type FormQuestion, type MemoryEntry, type PreparedForm, type StoredQuestion,
} from './questions';

const memoryColumns = {
  id: applicationAnswers.id, question: applicationAnswers.question, answer: applicationAnswers.answer,
  revision: applicationAnswers.revision,
};
const pageSize = 10;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

/** Recheck ownership, status and current scores even if the search or selection is old.
 * The queue contains no answers, CVs or descriptions. Read one form only as it is opened. */
export async function listPreparationOffers(userId: string, ids: string[]) {
  const selected = crmIds(ids);
  return db.select({
    id: jobOffers.id, title: jobOffers.title, company: jobOffers.company, url: jobOffers.url, score: currentMatchScore,
  }).from(jobOffers).where(and(
    eq(jobOffers.userId, userId), inArray(jobOffers.id, selected), eq(jobOffers.status, 'interested'),
    sql`${jobOffers.livenessStatus} is distinct from 'expired'`,
  )).orderBy(sql`${currentMatchScore} desc nulls last`, desc(jobOffers.updatedAt), desc(jobOffers.id)).limit(DISCOVERY_MAX_OFFERS);
}

export async function ownedFormOffer(userId: string, offerId: string, executor: PlanDb = db) {
  if (typeof offerId !== 'string' || !uuid.test(offerId)) throw new Error('OFFER_NOT_FOUND');
  const [offer] = await executor.select({ id: jobOffers.id, url: jobOffers.url }).from(jobOffers)
    .where(and(eq(jobOffers.userId, userId), eq(jobOffers.id, offerId))).limit(1);
  if (!offer) throw new Error('OFFER_NOT_FOUND');
  return offer;
}

export async function formCandidate(userId: string, executor: PlanDb = db) {
  const { baseCvId } = await getCvAccess(userId, executor);
  const [user] = await executor.select({ profile: users.careerProfile }).from(users).where(eq(users.id, userId)).limit(1);
  const [cv] = baseCvId ? await executor.select(baseCvForAiColumns).from(cvs)
    .where(and(eq(cvs.userId, userId), eq(cvs.id, baseCvId))).orderBy(desc(cvs.isBase), desc(cvs.isPrincipal)).limit(1) : [];
  return { cv: cv?.content ?? '', profile: user?.profile };
}

async function memoriesFor(userId: string, questions: FormQuestion[], executor: PlanDb = db) {
  const keys = Array.from(new Set(questions.filter(item => canRemember(item.question)).flatMap(item => memoryKeys(item.question))));
  if (!keys.length) return [];
  return executor.select(memoryColumns).from(applicationAnswers)
    .where(and(eq(applicationAnswers.userId, userId), inArray(applicationAnswers.questionKey, keys))).limit(keys.length);
}

/** Reading suggestions never persists a form, edits the CV or spends any AI allowance. */
export async function prepareApplicationForm(userId: string, offerId: string, incoming?: FormQuestion[], expectedUrl?: string): Promise<PreparedForm> {
  const extra = incoming === undefined ? [] : sanitizeQuestions(incoming);
  const offer = await ownedFormOffer(userId, offerId);
  if (expectedUrl !== undefined && expectedUrl !== offer.url) throw new Error('FORM_CHANGED');
  const [form] = await db.select({ revision: applicationForms.revision, questions: applicationForms.questions })
    .from(applicationForms).where(and(eq(applicationForms.userId, userId), eq(applicationForms.offerId, offerId))).limit(1);
  const questions = incoming === undefined ? form?.questions ?? [] : extra;
  if (!questions.length) return { rows: [], revision: form?.revision ?? 0 };
  // Saved rows are snapshots or references to confirmed answers. Only new questions need CV evidence.
  const [memories, context] = await Promise.all([memoriesFor(userId, questions),
    incoming === undefined ? { cv: '', profile: null } : formCandidate(userId)]);
  return { rows: prepareRows(questions, memories, context), revision: form?.revision ?? 0 };
}

export async function saveApplicationForm(userId: string, offerId: string, revision: number, inputs: AnswerInput[]): Promise<PreparedForm> {
  const questions = sanitizeQuestions(inputs);
  if (questions.length !== inputs.length || !Number.isSafeInteger(revision) || revision < 0) throw new Error('INVALID_INPUT');
  const rows = questions.map((item, index) => {
    const input = inputs[index];
    const answer = cleanAnswer(input.answer);
    if (typeof input.remember !== 'boolean' || (manualOnly(item.question) && answer) ||
        (input.remember && !canRemember(item.question)) || (answer && !compatibleAnswer(answer, item.options))) {
      throw new Error('INVALID_INPUT');
    }
    return { ...item, answer, remember: input.remember && Boolean(answer), memory: input.memory };
  });
  return db.transaction(async tx => {
    await lockCvUser(tx, userId);
    await ownedFormOffer(userId, offerId, tx);
    const owned = and(eq(applicationForms.offerId, offerId), eq(applicationForms.userId, userId));
    const [existing] = await tx.select({ revision: applicationForms.revision }).from(applicationForms).where(owned).limit(1).for('update');
    if ((existing?.revision ?? 0) !== revision) throw new Error('FORM_CHANGED');
    const memories = await memoriesFor(userId, rows, tx);
    const stored: StoredQuestion[] = [];
    for (const { answer, remember, memory, ...item } of rows) {
      if (manualOnly(item.question)) continue;
      if (!remember) {
        stored.push({ ...item, answer });
        continue;
      }
      const key = questionKey(item.question);
      const matches = memories.filter(m => questionKey(m.question) === key);
      const old = matches.find(m => m.id === memory?.id);
      if (matches.length && !old) throw new Error('FORM_CHANGED');
      if (old?.id !== memory?.id || old?.revision !== memory?.revision) throw new Error('FORM_CHANGED');
      let saved = old;
      if (old && old.answer !== answer) {
        [saved] = await tx.update(applicationAnswers).set({ answer, question: item.question, updatedAt: new Date(), revision: old.revision + 1 })
          .where(and(eq(applicationAnswers.id, old.id), eq(applicationAnswers.userId, userId), eq(applicationAnswers.revision, old.revision)))
          .returning(memoryColumns);
      } else if (!old) {
        [saved] = await tx.insert(applicationAnswers).values({ userId, question: item.question, questionKey: key, answer })
          .returning(memoryColumns);
      }
      if (!saved) throw new Error('FORM_CHANGED');
      stored.push({ ...item, memoryId: saved.id });
    }
    if (existing) {
      await tx.update(applicationForms).set({ questions: stored, revision: revision + 1, updatedAt: new Date() }).where(owned);
    } else {
      await tx.insert(applicationForms).values({ userId, offerId, questions: stored });
    }
    // All stored answers are confirmed. Returning their current references requires no CV read.
    const saved = await memoriesFor(userId, stored, tx);
    return { rows: prepareRows(stored, saved, { cv: '', profile: null }), revision: revision + 1 };
  });
}

export async function listAnswerMemory(userId: string, page: number) {
  if (!Number.isSafeInteger(page) || page < 0 || page > 10_000) throw new Error('INVALID_INPUT');
  const items = await db.select(memoryColumns).from(applicationAnswers).where(eq(applicationAnswers.userId, userId))
    .orderBy(desc(applicationAnswers.updatedAt), desc(applicationAnswers.id)).limit(pageSize + 1).offset(page * pageSize);
  return { items: items.slice(0, pageSize), more: items.length > pageSize };
}

export async function changeAnswerMemory(userId: string, id: string, revision: number, value: string | null): Promise<MemoryEntry | null> {
  if (typeof id !== 'string' || !uuid.test(id) || !Number.isSafeInteger(revision) || revision < 1) throw new Error('INVALID_INPUT');
  const answer = value === null ? null : cleanAnswer(value);
  if (answer === '') throw new Error('INVALID_INPUT');
  return db.transaction(async tx => {
    await lockCvUser(tx, userId);
    const owned = and(eq(applicationAnswers.id, id), eq(applicationAnswers.userId, userId), eq(applicationAnswers.revision, revision));
    if (answer === null) {
      const [deleted] = await tx.delete(applicationAnswers).where(owned).returning({ id: applicationAnswers.id });
      if (!deleted) throw new Error('FORM_CHANGED');
      return null;
    }
    const [changed] = await tx.update(applicationAnswers).set({
      answer, revision: sql`${applicationAnswers.revision} + 1`, updatedAt: new Date(),
    }).where(owned).returning(memoryColumns);
    if (!changed) throw new Error('FORM_CHANGED');
    return changed;
  });
}
