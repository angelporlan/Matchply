'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { PreparationEdit } from '@/lib/application-prep';
import { listInterviewStories, savePreparation } from '@/lib/application-prep-store';
import { readPublicQuestions } from '@/lib/application-form/extract';
import { type AnswerInput, type FormQuestion } from '@/lib/application-form/questions';
import { changeAnswerMemory, listAnswerMemory, listPreparationOffers, ownedFormOffer, prepareApplicationForm, saveApplicationForm } from '@/lib/application-form/store';
import { suggestFormDrafts } from '@/lib/application-form/suggest';
import { consumeProductIp, consumeProductSession, type ProductRatePolicy } from '@/lib/product-rate-limit';
import { publicErrorBody } from '@/lib/public-errors';
import { requireProductContext } from '@/lib/request-context';
import { log } from '@/lib/logger';

async function withApplicant<T>(work: (userId: string) => Promise<T>, policy: ProductRatePolicy = 'formAnswers') {
  try {
    consumeProductIp({ headers: headers() }, policy);
    const ctx = await requireProductContext({ allowGuest: true, feature: 'applications' });
    const owner = ctx.effectiveUser!.id;
    consumeProductSession(owner, policy);
    return { success: true as const, value: await work(owner) };
  } catch (error) {
    const failure = publicErrorBody(error);
    // Never log a question, answer, resume fragment, provider output or private URL.
    if (failure.code === 'UNEXPECTED_ERROR') log({ event: 'application_form_failed', level: 'error', policy });
    return { success: false as const, ...failure };
  }
}

export async function getPreparationOffers(ids: string[]) {
  return withApplicant(owner => listPreparationOffers(owner, ids));
}

export async function getInterviewStories(offerId: string, page: number, query: string) {
  return withApplicant(owner => listInterviewStories(owner, offerId, page, query));
}

export async function saveApplicationPreparation(edit: PreparationEdit) {
  return withApplicant(async owner => {
    const saved = await savePreparation(owner, edit);
    revalidatePath(`/dashboard/applications/offer/${edit.offerId}`);
    return saved;
  });
}

export async function getFormAnswers(offerId: string, questions?: FormQuestion[], expectedUrl?: string) {
  return withApplicant(owner => prepareApplicationForm(owner, offerId, questions, expectedUrl));
}

export async function getPublicFormQuestions(offerId: string, expectedUrl: string) {
  return withApplicant(async owner => {
    const offer = await ownedFormOffer(owner, offerId);
    if (!offer.url) throw new Error('FORM_NOT_PUBLIC');
    if (offer.url !== expectedUrl) throw new Error('FORM_CHANGED');
    const { questions, truncated } = await readPublicQuestions(offer.url);
    return { ...await prepareApplicationForm(owner, offerId, questions, offer.url), truncated };
  }, 'formRead');
}

export async function confirmFormAnswers(offerId: string, revision: number, inputs: AnswerInput[]) {
  return withApplicant(owner => saveApplicationForm(owner, offerId, revision, inputs));
}

export async function getRememberedAnswers(page: number) {
  return withApplicant(owner => listAnswerMemory(owner, page));
}

export async function editRememberedAnswer(id: string, revision: number, answer: string | null) {
  return withApplicant(owner => changeAnswerMemory(owner, id, revision, answer));
}

export async function draftFormAnswers(offerId: string, prompts: FormQuestion[], language: 'es' | 'en', requestId: string) {
  return withApplicant(owner => suggestFormDrafts(owner, offerId, prompts, language, requestId), 'formDraft');
}
