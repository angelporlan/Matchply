import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers, users } from '@/db/schema';
import { AIService } from '@/lib/ai-service';
import { assertUsagePublication } from '@/lib/ai-cv-publication';
import { aiRequestId } from '@/lib/ai-usage-http';
import { withAiUsageContext } from '@/lib/ai-usage-context';
import type { PlanDb } from '@/lib/plan-store';
import { effectiveSubscriptionStatus } from '@/lib/subscription';
import { beginUsage, consumeUsage, releaseUsage, usageInputHash } from '@/lib/usage';
import { draftContext, parseSelections, renderDrafts, selectionPrompt, type Selection } from './drafts';
import { sanitizeQuestions, type FormQuestion } from './questions';
import { formCandidate } from './store';

async function inputFor(userId: string, offerId: string, questions: FormQuestion[], executor: PlanDb = db) {
  const [offer] = await executor.select({ title: jobOffers.title, company: jobOffers.company, description: jobOffers.description })
    .from(jobOffers).where(and(eq(jobOffers.userId, userId), eq(jobOffers.id, offerId))).limit(1);
  if (!offer) throw new Error('OFFER_NOT_FOUND');
  return draftContext(await formCandidate(userId, executor), offer, questions);
}

/** One interactive request for one form. No saved answers, personal preferences or contact fields are sent to the model. */
export async function suggestFormDrafts(userId: string, offerId: string, prompts: FormQuestion[], locale: 'es' | 'en',
  requestId: string, generate = AIService.callGenericText.bind(AIService)) {
  const questions = sanitizeQuestions(prompts);
  const input = await inputFor(userId, offerId, questions);
  if (!input.facts.length || !input.questions.length) throw new Error('FORM_NO_EVIDENCE');
  const language = locale === 'en' ? 'en' : 'es';
  const [owner] = await db.select({ subscriptionStatus: users.subscriptionStatus, proGrantedUntil: users.proGrantedUntil, isGuest: users.isGuest })
    .from(users).where(eq(users.id, userId)).limit(1);
  if (!owner) throw new Error('AUTH_REQUIRED');
  const operation = await beginUsage(userId, { bucket: 'general', action: 'application_form_draft',
    requestId: aiRequestId(null, requestId), input: { offerId, input, language } });
  if (operation.status === 'consumed') return renderDrafts(input, operation.result as Selection[], language);
  try {
    const text = await withAiUsageContext({ userId, requestId, functionKey: 'outreach' }, () => generate({
      functionKey: 'outreach', userSubscriptionStatus: effectiveSubscriptionStatus(owner),
      systemPrompt: selectionPrompt, userPrompt: JSON.stringify(input),
    }));
    const selections = parseSelections(text, input);
    if (!selections.length) throw new Error('FORM_NO_EVIDENCE');
    await db.transaction(async tx => {
      const currentOwner = await assertUsagePublication(tx, userId, operation.id);
      if (currentOwner !== userId || usageInputHash(input) !== usageInputHash(await inputFor(currentOwner, offerId, questions, tx))) {
        throw new Error('FORM_CHANGED');
      }
      await consumeUsage(tx, operation.id, selections);
    });
    return renderDrafts(input, selections, language);
  } catch (error) {
    await db.transaction(tx => releaseUsage(tx, operation.id));
    throw error;
  }
}
