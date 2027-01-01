import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { db } from '@/db';
import { aiJobs, jobOffers, radarItems, radarResults, type AiJob } from '@/db/schema';
import { ownedAttempt } from '@/lib/ai-jobs/queue';
import { findOrCreateCompany } from '@/lib/company-service';
import { discoveryIdentity, existingOfferKeys, externalIdentity } from '@/lib/offer-import/identity';
import { offerPlatform, usableOfferDescription } from '@/lib/offer-import/types';
import { consumeUsageItem, getUsageAllowance, releaseUsage, reserveUsage } from '@/lib/usage';
import { listingKey, signature } from './filter';
import { respectDeadline, type Inspection } from './liveness';
import { asDate, closingDates, publicationTime } from './posting';
import { publicRequirements } from './requirements';
import { publicSkills } from './skills';
import { RADAR_JOB, RadarError, type RadarCard, type RadarPayload, type StoredProgress } from './types';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type InspectedItem = { id: string; card: RadarCard; inspection: Inspection };

export async function publishResults(tx: Tx, job: AiJob, cards: RadarCard[], result: StoredProgress, overlap: Set<string>) {
  const { userId } = job;
  const task = job.payload as RadarPayload;
  if (task.action === 'search' && task.continueFrom) {
    // Exactly one continuation can append to a given cursor. Keep earlier job IDs readable.
    const [previous] = await tx.update(aiJobs).set({
      result: sql`(${aiJobs.result} - 'cursors') || jsonb_build_object('hasMore', false, 'continuedBy', ${job.id}::text)`,
    }).where(and(eq(aiJobs.userId, userId), eq(aiJobs.id, task.continueFrom), eq(aiJobs.kind, RADAR_JOB),
      eq(aiJobs.status, 'completed'), sql`${aiJobs.result}->>'hasMore' = 'true'`)).returning({ id: aiJobs.id });
    if (!previous) throw new RadarError('RADAR_CONFLICT', 409);
  }
  const seriesId = result.seriesId ?? job.id;
  // A later batch can find the same URL on the other source, even if it
  // adds zero rows. Publish this only after the continuation claim succeeds.
  if (seriesId !== job.id && overlap.size) {
    const shared = tx.select({ id: radarItems.id }).from(radarItems).where(and(eq(radarItems.userId, userId),
      inArray(radarItems.identity, Array.from(overlap))));
    await tx.update(radarResults).set({ origin: 'both' }).where(and(
      eq(radarResults.seriesId, seriesId), inArray(radarResults.itemId, shared)));
  }
  const offset = result.results ?? 0;
  result.fresh ??= 0;
  result.reposts ??= 0;
  result.results = offset + cards.length;
  if (task.action === 'search' && task.continueFrom) result.added = cards.length;
  if (!cards.length) return new Map<string, string>();
  const existing = await existingOfferKeys(userId, cards, tx);
  const items = cards.map(card => ({
    userId, card, identity: listingKey(card.url), signature: signature(card),
    offerId: existing.get(discoveryIdentity(card.url)) ?? null,
  }));
  const previous = await tx.select({ identity: radarItems.identity, signature: radarItems.signature })
    .from(radarItems).where(and(eq(radarItems.userId, userId), or(
      inArray(radarItems.identity, items.map(item => item.identity)),
      inArray(radarItems.signature, items.map(item => item.signature)),
    )));
  const seen = new Set(previous.map(item => item.identity));
  const similar = new Map<string, Set<string>>();
  for (const item of [...previous, ...items]) {
    const matches = similar.get(item.signature) ?? new Set<string>();
    matches.add(item.identity);
    similar.set(item.signature, matches);
  }
  const ids = new Map<string, string>();
  for (let start = 0; start < items.length; start += 250) {
    const batch = items.slice(start, start + 250);
    const saved = await tx.insert(radarItems).values(batch).onConflictDoUpdate({
      target: [radarItems.userId, radarItems.identity],
      // List feeds often omit dates visible only on the employer's detail page.
      set: { card: sql`excluded.card || jsonb_build_object(
          'publishedAt', coalesce(excluded.card->>'publishedAt', ${radarItems.card}->>'publishedAt'),
          'publishedTime', coalesce(excluded.card->>'publishedTime', ${radarItems.card}->>'publishedTime'),
          'closingDate', least(excluded.card->>'closingDate', ${radarItems.card}->>'closingDate'),
          'closingAt', least(excluded.card->>'closingAt', ${radarItems.card}->>'closingAt'))`,
        signature: sql`excluded.signature`, lastSeenAt: new Date(), offerId: sql`excluded."offerId"` },
    }).returning({ id: radarItems.id, identity: radarItems.identity });
    for (const row of saved) ids.set(row.identity, row.id);
    const members = batch.map((item, index) => ({
      seriesId, itemId: ids.get(item.identity)!, position: offset + start + index + 1,
      provider: item.card.provider, origin: overlap.has(item.identity) ? 'both' as const : item.card.source,
      fresh: !seen.has(item.identity) && !item.offerId, repost: similar.get(item.signature)!.size > 1,
    }));
    await tx.insert(radarResults).values(members);
    result.fresh += members.filter(item => item.fresh).length;
    result.reposts += members.filter(item => item.repost).length;
  }
  return ids;
}

export function verifiedDates({ check, detail }: Inspection) {
  if (check.status !== 'active' || !detail) return {};
  const publishedAt = asDate(detail.datePosted);
  const publishedTime = publicationTime(detail.datePosted);
  return { ...(publishedAt && { publishedAt }), ...(publishedTime && { publishedTime }), ...closingDates(detail.validThrough) };
}

/** All items belong to the same user. Stale results never replace a newer check. */
export async function publishItemChecks(tx: Pick<Tx, 'execute'>, userId: string, rows: InspectedItem[]) {
  if (!rows.length) return new Set<string>();
  const checks = rows.map(({ id, inspection }) => ({ id, ...inspection.check, dates: verifiedDates(inspection),
    skills: publicSkills(inspection), requirements: publicRequirements(inspection) }));
  const updated = await tx.execute(sql`
    update radar_item as r set "checkStatus" = c.status, "checkedAt" = c."checkedAt", "checkReason" = c.reason,
      card = r.card || c.dates, "publicSkills" = c.skills, requirements = c.requirements,
      "firstActiveAt" = coalesce(r."firstActiveAt", case when c.status = 'active' then c."checkedAt" end)
    from jsonb_to_recordset(${JSON.stringify(checks)}::jsonb) as c(id uuid, status text, reason text, "checkedAt" timestamp, dates jsonb, skills text[], requirements jsonb)
    where r.id = c.id and r."userId" = ${userId}::uuid and (r."checkedAt" is null or r."checkedAt" <= c."checkedAt")
      and (r."checkStatus" <> 'expired' or c.status = 'expired'
        or (c.status = 'active' and c."checkedAt" > r."checkedAt"))
    returning r.id
  `);
  return new Set(updated.rows.map(row => String(row.id)));
}

/** Charge only for new, explicitly selected listings with a usable, just-verified description. */
export async function saveResults(tx: Tx, job: AiJob, task: RadarPayload, rows: InspectedItem[], applied: Set<string>, result: StoredProgress) {
  const { userId } = job;
  const existing = await existingOfferKeys(userId, rows.map(row => row.card), tx);
  const ready: InspectedItem[] = [];
  result.saved = [];
  result.duplicates = 0;
  result.skipped = 0;
  for (const row of rows) {
    const existingId = existing.get(discoveryIdentity(row.card.url));
    if (existingId) {
      result.saved.push({ itemId: row.id, offerId: existingId, created: false });
      result.duplicates++;
    } else if (applied.has(row.id) && respectDeadline(row.inspection, row.card).check.status === 'active' && row.inspection.detail &&
      usableOfferDescription(row.inspection.detail.description)) ready.push(row);
    else result.skipped++;
  }
  const allowance = await getUsageAllowance(userId, 'discovery', tx);
  const units = allowance.unlimited ? ready.length : Math.min(ready.length, allowance.remaining);
  if (units < ready.length) {
    result.quotaReached = true;
    result.skipped += ready.length - units;
  }
  if (units) {
    const operation = await reserveUsage(tx, userId, { bucket: 'discovery', requestId: task.requestId,
      action: 'radar_save', input: task, jobId: job.id, units });
    for (const { id, card, inspection } of ready.slice(0, units)) {
      const company = await findOrCreateCompany(userId, card.company, tx);
      const [created] = await tx.insert(jobOffers).values({
        userId, title: card.title, company: card.company, companyId: company?.id ?? null,
        url: card.url, platform: offerPlatform(card.url), description: inspection.detail!.description,
        status: 'interested', source: 'offer_radar', ...externalIdentity(card),
        livenessStatus: inspection.check.status, livenessCheckedAt: new Date(inspection.check.checkedAt),
        livenessReason: inspection.check.reason,
        sourceMetadata: { method: card.source, provider: card.provider, radarItemId: id, retrievedAt: inspection.check.checkedAt,
          location: card.location, workplace: card.workplace, salary: card.salary, contract: card.contract,
          publishedAt: card.publishedAt, closingDate: card.closingDate, closingAt: card.closingAt, ...verifiedDates(inspection) },
      }).onConflictDoNothing().returning({ id: jobOffers.id });
      if (!created) {
        const duplicate = (await existingOfferKeys(userId, [card], tx)).get(discoveryIdentity(card.url));
        if (duplicate) {
          result.saved.push({ itemId: id, offerId: duplicate, created: false });
          result.duplicates++;
        } else result.skipped++;
        continue;
      }
      result.saved.push({ itemId: id, offerId: created.id, created: true });
      await consumeUsageItem(tx, operation.id, created.id, { offerId: created.id });
    }
    await releaseUsage(tx, operation.id);
  }
  for (const saved of result.saved) {
    await tx.update(radarItems).set({ offerId: saved.offerId, dismissedAt: null })
      .where(and(eq(radarItems.id, saved.itemId), eq(radarItems.userId, userId)));
  }
}

export async function publishRadar(tx: Tx, job: AiJob, result: StoredProgress, deliver: () => Promise<void>) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`usage:${job.userId}`}))`);
  const [owner] = await tx.select({ id: aiJobs.id }).from(aiJobs)
    .where(and(ownedAttempt(job), eq(aiJobs.kind, RADAR_JOB))).for('update').limit(1);
  if (!owner) throw new RadarError('RADAR_LEASE_LOST', 409);
  await deliver();
  result.stage = 'completed';
  const now = new Date();
  const [done] = await tx.update(aiJobs).set({ status: 'completed', result, lastError: null,
    leaseUntil: null, completedAt: now, updatedAt: now }).where(ownedAttempt(job)).returning({ id: aiJobs.id });
  if (!done) throw new RadarError('RADAR_LEASE_LOST', 409);
  return result;
}
