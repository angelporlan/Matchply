"use server";
import { headers } from 'next/headers';
import { RateLimitError } from '@/lib/rate-limit';
import { consumeProductIp, consumeProductSession } from '@/lib/product-rate-limit';
import { captureOffer, editCapturedOffer, type OfferDraft } from '@/lib/offer-import/capture';
import { publicErrorBody } from '@/lib/public-errors';

import { db } from "@/db";
import { jobOffers, cvs } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { createAuditLog } from "@/lib/audit";
import { log } from "@/lib/logger";
import { jobOfferOwnershipColumns } from "@/lib/job-offer-queries";
import { auditActorFields, requireProductContext } from "@/lib/request-context";
import { enqueueMatchBatchJob } from '@/lib/ai-jobs/queue';
import { aiRequestId } from '@/lib/ai-usage-http';
import { applyApplicationCommand, applicationTimeline, deleteOwnedApplication, type ApplicationCommand } from '@/lib/application-continuity';

function revalidateApplicationPaths(...companyIds: Array<string | null | undefined>) {
  revalidatePath("/dashboard/applications");
  revalidatePath("/dashboard/applications/companies");
  for (const companyId of companyIds) {
    if (companyId) revalidatePath(`/dashboard/applications/companies/${companyId}`);
  }
}

async function requireApplicationContext() {
  return requireProductContext({ allowGuest: true, feature: "applications" });
}

export async function getOwnedJobOffer(offerId: string) {
  try {
    const ctx = await requireApplicationContext();
    const userId = ctx.effectiveUser!.id;

    const [offer] = await db
      .select()
      .from(jobOffers)
      .where(and(eq(jobOffers.id, offerId), eq(jobOffers.userId, userId)))
      .limit(1);

    if (!offer) {
      throw new Error("Offer not found");
    }

    if (offer.status.startsWith('archived:')) {
      offer.status = 'archived';
    }

    return { success: true as const, offer };
  } catch (error: any) {
    log({ event: 'product_action_failed', level: 'error', error });
    const failure = publicErrorBody(error);
    return { error: failure.error, code: failure.code, action: failure.action };
  }
}

export async function runApplicationCommand(offerId: string, command: ApplicationCommand) {
  try {
    const ctx = await requireApplicationContext();
    const result = await db.transaction(tx => applyApplicationCommand(tx, ctx.effectiveUser!.id, offerId, command));
    revalidateApplicationPaths();
    revalidatePath(`/dashboard/applications/offer/${offerId}`);
    void createAuditLog('job_offer_status_change', ctx.effectiveUser!.id, ctx.effectiveUser!.email || null, { offerId, newStatus: result.status }, auditActorFields(ctx));
    return { success: true as const, status: result.status, nextFollowupDate: result.nextFollowupDate, nextAction: result.nextAction, followupVersion: result.followupVersion };
  } catch (error) {
    log({ event: 'application_command_failed', level: 'warn', error });
    const failure = publicErrorBody(error);
    return { error: failure.error, code: failure.code, action: failure.action };
  }
}
export async function markApplicationSent(offerId: string, exportId?: string | null, commandId?: string) {
  return runApplicationCommand(offerId, { action: 'sent', exportId, commandId });
}
export async function updateJobOfferStatus(offerId: string, newStatus: string) {
  return runApplicationCommand(offerId, { status: newStatus });
}
export async function getApplicationTimeline(offerId: string, page = 0) {
  const ctx = await requireApplicationContext();
  return applicationTimeline(ctx.effectiveUser!.id, offerId, page);
}

export async function updateJobOfferCv(offerId: string, cvId: string | null) {
  try {
    const ctx = await requireApplicationContext();
    const userId = ctx.effectiveUser!.id;

    const [offer] = await db
      .select(jobOfferOwnershipColumns)
      .from(jobOffers)
      .where(eq(jobOffers.id, offerId))
      .limit(1);

    if (!offer || offer.userId !== userId) {
      throw new Error("Forbidden or Offer not found");
    }

    await db
      .update(jobOffers)
      .set({
        cvId: cvId || null,
        updatedAt: new Date()
      })
      .where(eq(jobOffers.id, offerId));

    revalidatePath("/dashboard/applications");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error: any) {
    log({ event: 'product_action_failed', level: 'error', error });
    const failure = publicErrorBody(error);
    return { error: failure.error, code: failure.code, action: failure.action };
  }
}


export async function deleteJobOffer(offerId: string) {
  try {
    const ctx = await requireApplicationContext();
    const userId = ctx.effectiveUser!.id;

    const [offer] = await db
      .select(jobOfferOwnershipColumns)
      .from(jobOffers)
      .where(eq(jobOffers.id, offerId))
      .limit(1);

    if (!offer || offer.userId !== userId) {
      throw new Error("Forbidden or Offer not found");
    }

    await deleteOwnedApplication(userId, offerId);

    void createAuditLog("job_offer_delete", userId, ctx.effectiveUser!.email || null, {
      offerId: offer.id,
      title: offer.title,
      company: offer.company
    }, auditActorFields(ctx));

    revalidateApplicationPaths(offer.companyId);
    if (offer.cvId) revalidatePath("/dashboard");
    return { success: true };
  } catch (error: any) {
    log({ event: 'product_action_failed', level: 'error', error });
    const failure = publicErrorBody(error);
    return { error: failure.error, code: failure.code, action: failure.action };
  }
}

export async function createJobOffer(offerData: OfferDraft, requestId: string, revalidate = true) {
  try {
    const ctx = await requireApplicationContext();
    const userId = ctx.effectiveUser!.id;
    const saved = await captureOffer(userId, offerData, requestId);
    if (saved.created) {
      void createAuditLog("job_offer_create", userId, ctx.effectiveUser!.email || null, {
        offerId: saved.id, title: offerData.title, company: offerData.company, platform: offerData.platform,
      }, auditActorFields(ctx));
      if (revalidate) revalidateApplicationPaths(saved.companyId);
    }
    return { success: true as const, id: saved.id, created: saved.created };
  } catch (error) {
    log({ event: 'offer_capture_failed', level: 'error' });
    return { success: false as const, ...publicErrorBody(error) };
  }
}

export async function updateJobOfferDetails(
  offerId: string,
  offerData: {
    title: string;
    company: string;
    url?: string | null;
    platform: string;
    description?: string | null;
  }
) {
  try {
    const ctx = await requireApplicationContext();
    const userId = ctx.effectiveUser!.id;

    const offer = await editCapturedOffer(userId, offerId, {
      title: offerData.title, company: offerData.company, url: offerData.url ?? '',
      platform: (offerData.platform || 'other') as OfferDraft['platform'], description: offerData.description ?? '',
    });
    void createAuditLog("job_offer_update", userId, ctx.effectiveUser!.email || null, {
      offerId, title: offerData.title, company: offerData.company, platform: offerData.platform,
    }, auditActorFields(ctx));
    revalidateApplicationPaths(offer.previousCompanyId, offer.companyId);
    if (offer.cvId) revalidatePath("/dashboard");
    return { success: true };
  } catch (error: any) {
    log({ event: 'product_action_failed', level: 'error', error });
    const failure = publicErrorBody(error);
    return { error: failure.error, code: failure.code, action: failure.action };
  }
}

export async function startOfferMatchAction(offerId: string, requestId: string) {
  try {
    const ctx = await requireApplicationContext();
    const userId = ctx.effectiveUser!.id;
    consumeProductIp({ headers: headers() }, 'singleMatch');
    consumeProductSession(userId, 'singleMatch');
    const [owned] = await db.select({ id: jobOffers.id }).from(jobOffers)
      .where(and(eq(jobOffers.id, offerId), eq(jobOffers.userId, userId))).limit(1);
    if (!owned) throw new Error('OFFER_NOT_FOUND');
    const job = await enqueueMatchBatchJob(userId, {
      offerIds: [offerId], targetThreshold: 65, kind: 'deep', requestId: aiRequestId(null, requestId),
    }, { initiatedByUserId: ctx.realUser?.id || userId });
    return { success: true as const, jobId: job.id };
  } catch (error) {
    if (!(error instanceof RateLimitError)) log({ event: 'offer_match_evaluate_failed', level: 'error' });
    return { success: false as const, ...publicErrorBody(error) };
  }
}
