import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { AiUsageHttpError } from '@/lib/ai-usage-http';
import type { PlanDb } from '@/lib/plan-store';
import { inspectOffer } from './liveness';
import type { LiveCheck } from './types';

export type CheckedLink = { id: string; url: string | null; check: LiveCheck };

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
  return new Set(result.rows.map(row => String(row.id)));
}

export const liveColumns = { id: jobOffers.id, url: jobOffers.url, status: jobOffers.livenessStatus,
  checkedAt: jobOffers.livenessCheckedAt, reason: jobOffers.livenessReason };

export function expiredOfferError() {
  return new AiUsageHttpError(409, 'OFFER_EXPIRED', 'La oferta ya no está disponible. No se ha gastado ninguna acción.');
}

export async function checkBeforeOptimization(userId: string, offer: { jobOfferId?: string; url: string | null },
  inspect = inspectOffer): Promise<{ url: string | null; check?: LiveCheck }> {
  const [stored] = offer.jobOfferId ? await db.select(liveColumns).from(jobOffers)
    .where(and(eq(jobOffers.userId, userId), eq(jobOffers.id, offer.jobOfferId))).limit(1) : [];
  if (offer.jobOfferId && !stored) throw new AiUsageHttpError(404, 'OFFER_NOT_FOUND', 'La candidatura no está disponible.');
  // A client cannot bypass a stored closure by removing or replacing its URL in the request.
  const url = stored ? stored.url : offer.url?.trim() || null;
  if (stored?.status === 'expired') throw expiredOfferError();
  if (!url) return { url };
  if (stored?.status === 'active' && stored.checkedAt && Date.now() - stored.checkedAt.getTime() < 15 * 60_000) return { url };
  const { check } = await inspect(url, { timeoutMs: 5000 });
  if (stored) await publishChecks(db, userId, [{ id: stored.id, url, check }]);
  if (check.status === 'expired') throw expiredOfferError();
  if (check.reason === 'unsafe') throw new AiUsageHttpError(400, 'OFFER_URL_INVALID', 'El enlace no es una oferta pública.');
  return { url, check };
}
