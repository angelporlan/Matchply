import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers, radarItems } from '@/db/schema';
import { AiUsageHttpError } from '@/lib/ai-usage-http';
import { samePublicPosting } from '@/lib/offer-import/identity';
import type { PlanDb } from '@/lib/plan-store';
import { deadlinePassed, inspectOffer, type Inspection } from './liveness';
import { publishItemChecks, type InspectedItem } from './publish';
import type { LiveCheck } from './types';

export type CheckedLink = Inspection & { id: string; url: string | null; linked?: Pick<InspectedItem, 'id' | 'card'> };

export const liveColumns = { id: jobOffers.id, url: jobOffers.url, status: jobOffers.livenessStatus,
  checkedAt: jobOffers.livenessCheckedAt, reason: jobOffers.livenessReason };

/** Reuse the same verification on both surfaces, only while the user and
 * public posting still match. No application description or CV is needed. */
export async function applicationLinks(userId: string, ids: string[]) {
  const rows = await db.selectDistinctOn([jobOffers.id], { ...liveColumns,
    item: { id: radarItems.id, card: radarItems.card, status: radarItems.checkStatus, checkedAt: radarItems.checkedAt },
  }).from(jobOffers).leftJoin(radarItems, and(eq(radarItems.offerId, jobOffers.id), eq(radarItems.userId, userId)))
    .where(and(eq(jobOffers.userId, userId), inArray(jobOffers.id, ids)))
    .orderBy(jobOffers.id, sql`${radarItems.checkedAt} desc nulls last`, radarItems.id);
  return rows.map(({ item, ...offer }) => ({
    ...offer, linked: item && offer.url && samePublicPosting(item.card.url, offer.url) ? item : undefined,
  }));
}

/** A link may be edited in another tab during a fetch. No change to CRM status, follow-up, or recency. */
export async function publishChecks(tx: PlanDb, userId: string, links: CheckedLink[]) {
  if (!links.length) return new Set<string>();
  const input = links.map(({ id, url, check }) => ({ id, url, ...check }));
  const result = await tx.execute(sql`
    update job_offer as o set "livenessStatus" = c.status, "livenessCheckedAt" = c."checkedAt", "livenessReason" = c.reason
    from jsonb_to_recordset(${JSON.stringify(input)}::jsonb) as c(id uuid, url text, status text, reason text, "checkedAt" timestamp)
    where o.id = c.id and o."userId" = ${userId}::uuid and o.url is not distinct from c.url
      and (o."livenessCheckedAt" is null or o."livenessCheckedAt" <= c."checkedAt")
      and (o."livenessStatus" is distinct from 'expired' or c.status = 'expired'
        or (c.status = 'active' and (o."livenessCheckedAt" is null or o."livenessCheckedAt" < c."checkedAt")))
    returning o.id
  `);
  const applied = new Set(result.rows.map(row => String(row.id)));
  const related = links.flatMap(({ id, linked, check, detail }) => linked && applied.has(id)
    ? [{ id: linked.id, card: linked.card, inspection: { check, detail } }] : []);
  await publishItemChecks(tx, userId, related);
  return applied;
}

export function expiredOfferError() {
  return new AiUsageHttpError(409, 'OFFER_EXPIRED', 'La oferta ya no está disponible. No se ha gastado ninguna acción.');
}

export async function checkBeforeOptimization(userId: string, offer: { jobOfferId?: string; url: string | null },
  inspect = inspectOffer): Promise<{ url: string | null; check?: LiveCheck }> {
  const [stored] = offer.jobOfferId ? await applicationLinks(userId, [offer.jobOfferId]) : [];
  if (offer.jobOfferId && !stored) throw new AiUsageHttpError(404, 'OFFER_NOT_FOUND', 'La candidatura no está disponible.');
  // A client cannot bypass a stored closure by removing or replacing its URL in the request.
  const url = stored ? stored.url : offer.url?.trim() || null;
  const linked = stored?.linked;
  const now = new Date();
  if (stored?.status === 'expired' || linked?.status === 'expired' ||
    deadlinePassed(linked?.card.closingAt, now) || deadlinePassed(linked?.card.closingDate, now)) throw expiredOfferError();
  if (!url) return { url };
  if (stored?.status === 'active' && stored.checkedAt && Date.now() - stored.checkedAt.getTime() < 15 * 60_000) return { url };
  const inspection = await inspect(url, { timeoutMs: 5000 });
  if (stored) await db.transaction(tx => publishChecks(tx, userId, [{ id: stored.id, url, linked, ...inspection }]));
  const { check } = inspection;
  if (check.status === 'expired') throw expiredOfferError();
  if (check.reason === 'unsafe') throw new AiUsageHttpError(400, 'OFFER_URL_INVALID', 'El enlace no es una oferta pública.');
  return { url, check };
}
