import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { db } from '@/db';
import { aiJobs, radarItems, radarResults, radarSearches, users, type AiJob } from '@/db/schema';
import { infoJobsEnabled } from '@/lib/offer-import/public-page';
import { requireUserFeature } from '@/lib/permissions';
import { userPlanFeature } from '@/lib/plan-store';
import { onlyKeys, parseCriteria, parseId } from './criteria';
import { RADAR_JOB, RadarError } from './types';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const DAY = 86_400_000;
const RETRY = 30 * 60_000;
const running = inArray(aiJobs.status, ['queued', 'running']);

export async function setSchedule(userId: string, input: unknown) {
  onlyKeys(input, ['action', 'id', 'enabled']);
  const id = parseId(input.id), { enabled } = input;
  if (typeof enabled !== 'boolean') throw new RadarError('RADAR_INVALID');
  const user = await requireUserFeature(userId, 'applications');
  if (user.isGuest) throw new RadarError('RADAR_INVALID', 403);
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`radar:${userId}`}))`);
    const owned = and(eq(radarSearches.userId, userId), eq(radarSearches.id, id));
    const [row] = await tx.select({ enabledAt: radarSearches.enabledAt, last: radarSearches.lastCompletedAt,
      criteria: radarSearches.criteria }).from(radarSearches).where(owned).for('update').limit(1);
    if (!row) throw new RadarError('RADAR_NOT_FOUND', 404);
    if (!!row.enabledAt === enabled) return { id, enabled };
    if (enabled) {
      if (parseCriteria(row.criteria).useInfoJobs && !infoJobsEnabled()) throw new RadarError('RADAR_SOURCE');
      const [active] = await tx.select({ total: count() }).from(radarSearches)
        .where(and(eq(radarSearches.userId, userId), isNotNull(radarSearches.enabledAt)));
      if (active.total >= 3) throw new RadarError('RADAR_LIMIT', 409);
    }
    const now = new Date();
    await tx.update(radarSearches).set({ enabledAt: enabled ? now : null,
      nextRunAt: enabled ? new Date(Math.max(now.getTime(), (row.last?.getTime() ?? 0) + DAY)) : null,
      pendingJobId: null, lastJobId: null }).where(owned);
    return { id, enabled };
  });
}

/** One bounded claim per idle worker tick. Never hold a row lock during a network call. */
export async function enqueueDueSearch() {
  const now = new Date();
  return db.transaction(async tx => {
    const [row] = await tx.select({ id: radarSearches.id, userId: radarSearches.userId, criteria: radarSearches.criteria })
      .from(radarSearches).where(and(isNotNull(radarSearches.enabledAt), lte(radarSearches.nextRunAt, now)))
      .orderBy(asc(radarSearches.nextRunAt), asc(radarSearches.id)).limit(1).for('update', { skipLocked: true });
    if (!row) return null;
    const { userId, id } = row;
    const update = (delay: number, pendingJobId?: string | null) => tx.update(radarSearches)
      .set({ nextRunAt: new Date(now.getTime() + delay), pendingJobId }).where(eq(radarSearches.id, id));
    // Manual searches use the same per-owner lock. Never block a user trying to pause a schedule.
    const lock = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtext(${`radar:${userId}`})) as acquired`);
    if (!lock.rows[0].acquired || (await tx.select({ id: aiJobs.id }).from(aiJobs)
      .where(and(eq(aiJobs.userId, userId), eq(aiJobs.kind, RADAR_JOB), running)).limit(1)).length) {
      await update(60_000);
      return null;
    }
    const [user] = await tx.select({ id: users.id }).from(users)
      .where(and(eq(users.id, userId), eq(users.accountStatus, 'active'), eq(users.isGuest, false))).limit(1);
    if (!user || !await userPlanFeature(userId, 'applications', tx)) {
      await update(DAY, null);
      return null;
    }
    let criteria;
    try { criteria = parseCriteria(row.criteria); }
    catch (error) {
      if (!(error instanceof RadarError)) throw error;
      await update(DAY, null);
      return null;
    }
    if (criteria.useInfoJobs && !infoJobsEnabled()) {
      await update(DAY, null);
      return null;
    }
    // scheduleId is worker metadata. parseTask rejects it in a client request.
    const [job] = await tx.insert(aiJobs).values({ userId, initiatedByUserId: userId, kind: RADAR_JOB,
      payload: { action: 'search', requestId: randomUUID(), scheduleId: id, criteria },
      nextAttemptAt: now, result: { action: 'search', stage: 'queued', done: 0, total: 0 } }).returning({ id: aiJobs.id });
    // If the worker dies or times out, the lease/queue recovers first. A terminal failure
    // becomes eligible again at this deadline, without advancing the successful cursor.
    await update(RETRY, job.id);
    return job.id;
  });
}

function pending(job: AiJob, id: string) {
  return and(eq(radarSearches.id, id), eq(radarSearches.userId, job.userId),
    isNotNull(radarSearches.enabledAt), eq(radarSearches.pendingJobId, job.id));
}

export async function assertScheduled(job: AiJob, id: string) {
  const [row] = await db.select({ id: radarSearches.id }).from(radarSearches).where(pending(job, id)).limit(1);
  if (!row) throw new RadarError('RADAR_CONFLICT', 409);
}

/** Called inside the job lease transaction, after publishing fresh checks. */
export async function completeSchedule(tx: Tx, job: AiJob, id: string) {
  const [search] = await tx.select({ since: radarSearches.enabledAt, cursor: radarSearches.lastCompletedAt })
    .from(radarSearches).where(pending(job, id)).for('update').limit(1);
  if (!search?.since) throw new RadarError('RADAR_CONFLICT', 409);
  const now = new Date();
  const after = new Date(Math.max(search.since.getTime(), search.cursor?.getTime() ?? 0));
  // firstActiveAt also handles an item which was inconclusive on the previous scan.
  // Never count repeated URLs, similar re-postings, hidden or already saved jobs.
  await tx.execute(sql`
    update ${radarResults} as rr set announced = true
    from ${radarItems} as ri
    where rr."seriesId" = ${job.id}::uuid and ri.id = rr."itemId" and ri."userId" = ${job.userId}::uuid
      and not rr.repost and ri."dismissedAt" is null and ri."offerId" is null
      and ri."firstSeenAt" >= ${search.since.toISOString()}::timestamp
      and ri."firstActiveAt" >= ${after.toISOString()}::timestamp
      and ri."checkStatus" = 'active' and ri."checkedAt" <= ${now.toISOString()}::timestamp
      and ri."checkedAt" > ${new Date(now.getTime() - 15 * 60_000).toISOString()}::timestamp
      and (ri.card->>'closingDate' < ${now.toISOString().slice(0, 10)} or ri.card->>'closingAt' <= ${now.toISOString()}) is not true
      and not exists (select 1 from radar_result old where old."itemId" = ri.id and old.announced)
  `);
  await tx.update(radarSearches).set({ pendingJobId: null, lastJobId: job.id, lastCompletedAt: now,
    nextRunAt: new Date(now.getTime() + DAY) }).where(pending(job, id));
}
