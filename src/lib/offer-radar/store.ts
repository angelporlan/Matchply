import { and, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { aiJobs, jobOffers, radarItems, radarResults, radarSearches, type AiJob } from '@/db/schema';
import { infoJobsEnabled } from '@/lib/offer-import/public-page';
import { linkedInJobId } from '@/lib/offer-import/types';
import { escapeIlikePattern } from '@/lib/application-filter-bounds';
import { requireUserFeature } from '@/lib/permissions';
import { consumeProductSession } from '@/lib/product-rate-limit';
import { getUsageAllowance, usageInputHash } from '@/lib/usage';
import { onlyKeys, parseCriteria, parseId, parseIds, parseTask } from './criteria';
import { titleMatches } from './filter';
import { employerBoards } from './directory';
import { radarBaseSkills } from './base';
import {
  MAX_CHECK, ORIGINS, PAGE_SIZE, RADAR_JOB, RadarError, SORTS, VIEWS, type LiveCheck, type RadarHistory,
  type RadarJobView, type RadarOrigin, type RadarPage, type RadarPayload, type RadarSort, type RadarView, type StoredProgress,
} from './types';

const jobColumns = {
  id: aiJobs.id, status: aiJobs.status, payload: aiJobs.payload, result: aiJobs.result, createdAt: aiJobs.createdAt,
};
type Job = Pick<AiJob, keyof typeof jobColumns>;
const owned = (userId: string) => and(eq(aiJobs.userId, userId), eq(aiJobs.kind, RADAR_JOB));
const searching = sql`${aiJobs.payload}->>'action' in ('search', 'import')`;
const running = inArray(aiJobs.status, ['queued', 'running']);

export function jobView(job: Job): RadarJobView {
  const payload = job.payload as RadarPayload;
  const { seriesId, continuedBy, cursors, searchDate, importIssues, ...progress } = (job.result ?? {
    action: payload.action, stage: 'queued', done: 0, total: 0,
  }) as StoredProgress;
  return { id: job.id, status: job.status, progress, createdAt: job.createdAt.toISOString(),
    ...(payload.action === 'search' && { criteria: parseCriteria(payload.criteria) }) };
}

async function ownedJob(userId: string, jobId: string) {
  const [job] = await db.select(jobColumns).from(aiJobs).where(and(owned(userId), eq(aiJobs.id, parseId(jobId)))).limit(1);
  if (!job) throw new RadarError('RADAR_NOT_FOUND', 404);
  return job;
}

const historyColumns = {
  ...jobColumns,
  payload: sql<AiJob['payload']>`${aiJobs.payload} - 'links'`,
  result: sql<AiJob['result']>`${aiJobs.result} - array['sources', 'cursors', 'importIssues']::text[]`,
};

export async function radarHistory(userId: string, page = 1): Promise<RadarHistory> {
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new RadarError('RADAR_INVALID');
  const limit = 12;
  const [recent, searches, active, allowance] = await Promise.all([
    db.select(historyColumns).from(aiJobs).where(and(owned(userId), searching, sql`${aiJobs.result}->>'continuedBy' is null`))
      .orderBy(desc(aiJobs.createdAt), desc(aiJobs.id)).limit(limit + 1).offset((page - 1) * limit),
    db.select({ id: radarSearches.id, name: radarSearches.name, criteria: radarSearches.criteria })
      .from(radarSearches).where(eq(radarSearches.userId, userId)).orderBy(desc(radarSearches.createdAt)).limit(30),
    db.select(historyColumns).from(aiJobs).where(and(owned(userId), running)).orderBy(desc(aiJobs.createdAt)).limit(1),
    getUsageAllowance(userId, 'discovery'),
  ]);
  return { recent: recent.slice(0, limit).map(jobView), page, hasNextPage: recent.length > limit,
    searches: searches.map(row => ({ ...row, criteria: parseCriteria(row.criteria) })), active: active.length ? jobView(active[0]) : null,
    allowance: { remaining: allowance.remaining, limit: allowance.limit, unlimited: allowance.unlimited } };
}

export async function radarPage(userId: string, searchId: string, params: URLSearchParams, web = false): Promise<RadarPage> {
  const job = await ownedJob(userId, searchId);
  const { seriesId = job.id, results = 0, added = 0 } = (job.result ?? {}) as StoredProgress;
  const page = Number(params.get('page') ?? 1);
  const view = (params.get('view') ?? 'available') as RadarView;
  const sort = (params.get('sort') ?? (view === 'closing' ? 'closing' : 'position')) as RadarSort;
  const origin = (params.get('origin') ?? '') as RadarOrigin | '';
  const query = params.get('query')?.trim() || '';
  const provider = params.get('provider') || '';
  if (!['search', 'import'].includes((job.payload as RadarPayload).action) || !VIEWS.includes(view) || !SORTS.includes(sort) ||
      (origin && !ORIGINS.includes(origin)) || !Number.isSafeInteger(page) || page < 1 || page > 1000 ||
      query.length > 120 || provider.length > 80) throw new RadarError('RADAR_INVALID');
  const publicJob = jobView(job);
  // Keep the original URL list private, including on errors. Only the owner's
  // web view can reconstruct a public LinkedIn job link for manual review.
  const payload = job.payload as RadarPayload;
  const importIssues = payload.action === 'import' && job.status === 'completed' && page === 1 ?
    (job.result as StoredProgress)?.importIssues?.map(({ position, check }) => {
      const id = web && linkedInJobId(payload.links[position - 1] ?? '');
      return { position, check, ...(id && { linkedInUrl: `https://www.linkedin.com/jobs/view/${id}/` }) };
    }) : undefined;
  if (!results || job.status !== 'completed') return { items: [], total: 0, page, unfiltered: 0, providers: [], job: publicJob, importIssues };
  const membership = eq(radarItems.id, radarResults.itemId);
  const base = sort === 'skills' ? await radarBaseSkills(userId) : null;
  const now = Date.now();
  const utcDay = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  const closing = sql`${radarItems.card}->>'closingDate'`;
  // The instant and the date are normalized on ingestion. A previously open
  // posting can expire between two reads without another network request.
  const elapsed = sql`(${closing} < ${utcDay(0)} or ${radarItems.card}->>'closingAt' <= ${new Date(now).toISOString()})`;
  const pastDeadline = sql`${radarItems.checkStatus} = 'active' and ${elapsed}`;
  const status = sql<string>`case when ${pastDeadline} then 'expired' else ${radarItems.checkStatus} end`;
  const sortKeys: Record<RadarSort, SQL> = {
    position: sql`null::text`,
    // Neither the private CV nor a candidate-specific score is persisted. Matching
    // runs only on explicit request, using the terms from inspected public jobs.
    skills: base?.labels.size ? sql`case when ${status} = 'active'
      and ${radarItems.checkedAt} is not null and cardinality(${radarItems.publicSkills}) > 0
      then (select count(*)::int from unnest(${radarItems.publicSkills}) as job_skill(label)
        where label = any(${sql.param(Array.from(base.labels))}::text[])) end` : sql`null::int`,
    newest: sql`${radarItems.card}->>'publishedAt'`,
    closing: sql`case when ${elapsed} is not true then ${closing} end`,
    salary: sql`case when jsonb_typeof(${radarItems.card}->'annualMaxEur') = 'number'
      then (${radarItems.card}->>'annualMaxEur')::numeric end`,
    verified: sql`case when ${status} = 'active' then ${radarItems.checkedAt} end`,
  };
  // Nulls are listings without evidence. Break every tie using the series order
  // so later pages and "check the next 100" follow the same stable sequence.
  const order = sort === 'position' ? sql`position` :
    sort === 'closing' ? sql`sort_key asc nulls last, position` : sql`sort_key desc nulls last, position`;
  const filters: (SQL | undefined)[] = [];
  if (view === 'hidden') filters.push(isNotNull(radarItems.dismissedAt));
  else if (view === 'saved') filters.push(isNotNull(radarItems.offerId));
  else if (view !== 'all') {
    filters.push(isNull(radarItems.dismissedAt), isNull(radarItems.offerId));
    if (view === 'unchecked') filters.push(isNull(radarItems.checkedAt));
    else if (['active', 'unknown', 'expired'].includes(view)) filters.push(isNotNull(radarItems.checkedAt), eq(status, view));
    else filters.push(ne(status, 'expired'));
    if (view === 'new') filters.push(eq(radarResults.fresh, true));
    if (view === 'closing') filters.push(sql`${elapsed} is not true and ${closing} < ${utcDay(7)}`);
    if (view === 'reposts') filters.push(eq(radarResults.repost, true));
    if (view === 'added') filters.push(sql`${radarResults.position} > ${results - added}`);
  }
  // The card is refreshed on every search, while the origin belongs to this series.
  const matchedBy = sql`coalesce(${radarResults.origin}, ${radarItems.card}->>'source')`;
  const portal = sql`coalesce(${radarResults.provider}, ${radarItems.card}->>'provider')`;
  if (origin) filters.push(sql`${matchedBy} = ${origin}`);
  if (provider) filters.push(sql`${portal} = ${provider}`);
  if (query) filters.push(sql`concat_ws(' ', ${radarItems.card}->>'title', ${radarItems.card}->>'company', ${radarItems.card}->>'location') ilike ${`%${escapeIlikePattern(query)}%`}`);
  // A new series can contain thousands of rows before PostgreSQL has fresh statistics.
  // Compute membership once, using the item PK, then project only the requested 25 cards.
  // Filtering both tables on user/series before joining can produce a quadratic nested loop.
  const snapshot = await db.execute(sql`
    with members as materialized (
      select ${radarResults.position}, ${radarResults.fresh}, ${radarResults.repost}, ${radarItems.id},
        ${radarItems.userId} = ${userId}::uuid as owned, ${portal} as provider, ${matchedBy} as origin,
        ${sortKeys[sort]} as sort_key, (${and(...filters) ?? sql`true`}) as visible
      from ${radarResults} join ${radarItems} on ${membership}
      where ${radarResults.seriesId} = ${seriesId}::uuid and ${radarResults.position} <= ${results}
    ), matching as materialized (
      select position, id, fresh, repost, provider, origin, sort_key from members where owned and visible
    )
    select (select count(*)::int from matching) as total,
      ${base ? sql`(select count(sort_key)::int from matching)` : sql`null`} as comparable,
      array(select distinct provider from members where owned order by provider) as providers,
      (select jsonb_agg(entry order by ${order}) from
        (select * from matching order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}) entry) as entries,
      ${view === 'unchecked' ? sql`array(select id from matching order by ${order} limit ${MAX_CHECK})` : sql`null`} as pending
  `);
  const { entries, providers, total, pending, comparable } = snapshot.rows[0] as {
    entries: { id: string; fresh: boolean; repost: boolean; provider: string; origin: RadarOrigin }[] | null;
    total: number; providers: string[]; pending: string[] | null; comparable: number | null;
  };
  const rows = entries?.length ? await db.select({ id: radarItems.id, card: radarItems.card, first: radarItems.firstSeenAt, dismissed: radarItems.dismissedAt,
    ...(base && { publicSkills: radarItems.publicSkills }),
    checkedAt: radarItems.checkedAt, reason: sql<string>`case when ${pastDeadline} then 'deadline' else ${radarItems.checkReason} end`,
    status, offerId: radarItems.offerId })
    .from(radarItems).where(and(eq(radarItems.userId, userId), inArray(radarItems.id, entries.map(row => row.id)))) : [];
  const byId = new Map(rows.map(row => [row.id, row]));
  const list = (entries ?? []).flatMap(entry => {
    const row = byId.get(entry.id);
    return row ? [{ ...entry, ...row }] : [];
  });
  return { items: list.map(row => ({ ...row.card, origin: row.origin, source: row.origin === 'both' ? 'direct' as const : row.origin,
    ...(base?.labels.size && row.status === 'active' && row.checkedAt && row.publicSkills?.length
      ? { sharedSkills: row.publicSkills.filter(label => base.labels.has(label)) } : {}),
    provider: row.provider, id: row.id, firstSeenAt: row.first.toISOString(), dismissed: Boolean(row.dismissed),
    isNew: row.fresh, possibleRepost: row.repost, offerId: row.offerId,
    suggested: Boolean(publicJob.criteria?.mapSuggestions && !titleMatches(row.card.title, publicJob.criteria.role)),
    check: row.checkedAt && row.reason ? { status: row.status, reason: row.reason, checkedAt: row.checkedAt.toISOString() } as LiveCheck : null })),
    ...(base && { skillRanking: { hasBase: base.hasBase, hasSkills: base.labels.size > 0, comparable: comparable ?? 0 } }),
    page, total, unfiltered: results, providers, job: publicJob, importIssues, ...(pending && { nextChecks: pending }) };
}

export async function readRadar(userId: string, params: URLSearchParams, web = false) {
  await requireUserFeature(userId, 'applications');
  if (params.has('directory')) {
    consumeProductSession(userId, 'radarEdit');
    return employerBoards(params.get('directory')!, Number(params.get('page') ?? 1));
  }
  if (params.has('jobId')) return jobView(await ownedJob(userId, params.get('jobId')!));
  if (params.has('searchId')) return radarPage(userId, params.get('searchId')!, params, web);
  return radarHistory(userId, Number(params.get('page') ?? 1));
}

export async function enqueueRadar(userId: string, raw: unknown, initiatedByUserId = userId) {
  await requireUserFeature(userId, 'applications');
  const payload = parseTask(raw);
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`radar:${userId}`}))`);
    const [existing] = await tx.select(jobColumns).from(aiJobs)
      .where(and(owned(userId), sql`${aiJobs.payload}->>'requestId' = ${payload.requestId}`)).limit(1);
    if (existing) {
      if (usageInputHash(existing.payload) !== usageInputHash(payload)) throw new RadarError('RADAR_CONFLICT', 409);
      return jobView(existing);
    }
    if (payload.action === 'search' && payload.criteria.useInfoJobs && !infoJobsEnabled()) throw new RadarError('RADAR_SOURCE');
    const [active] = await tx.select(jobColumns).from(aiJobs).where(and(owned(userId), running)).limit(1);
    if (active) {
      const previous = active.payload as RadarPayload;
      if (usageInputHash({ ...previous, requestId: '' }) === usageInputHash({ ...payload, requestId: '' })) return jobView(active);
      throw new RadarError('RADAR_BUSY', 409);
    }
    if ('ids' in payload) {
      const table = payload.action === 'checkApplications' ? jobOffers : radarItems;
      const rows = await tx.select({ id: table.id }).from(table).where(and(eq(table.userId, userId), inArray(table.id, payload.ids)));
      if (rows.length !== payload.ids.length) throw new RadarError('RADAR_NOT_FOUND', 404);
    }
    if (payload.action === 'search' && payload.continueFrom) {
      const [previous] = await tx.select(jobColumns).from(aiJobs)
        .where(and(owned(userId), eq(aiJobs.id, payload.continueFrom), eq(aiJobs.status, 'completed'))).limit(1);
      const old = previous?.payload as RadarPayload | undefined;
      if (old?.action !== 'search' || usageInputHash(parseCriteria(old.criteria)) !== usageInputHash(payload.criteria) ||
          !(previous.result as StoredProgress).hasMore) throw new RadarError('RADAR_CONFLICT', 409);
    }
    const [job] = await tx.insert(aiJobs).values({ userId, initiatedByUserId, kind: RADAR_JOB, payload, nextAttemptAt: new Date(),
      result: { action: payload.action, stage: 'queued', done: 0, total: 0 } }).returning(jobColumns);
    return jobView(job);
  });
}

export async function writeRadar(userId: string, body: unknown, initiatedByUserId = userId) {
  const action = (body as { action?: string } | null)?.action;
  if (!['pin', 'unpin', 'hide', 'restore'].includes(action || '')) return enqueueRadar(userId, body, initiatedByUserId);
  await requireUserFeature(userId, 'applications');
  if (action === 'pin') {
    onlyKeys(body, ['action', 'id', 'name', 'criteria']);
    const id = parseId(body.id), criteria = parseCriteria(body.criteria);
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 64 || /[\u0000-\u001f]/.test(body.name)) throw new RadarError('RADAR_INVALID');
    const name = body.name.trim();
    return db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`radar:${userId}`}))`);
      const [previous] = await tx.select({ name: radarSearches.name, criteria: radarSearches.criteria })
        .from(radarSearches).where(and(eq(radarSearches.userId, userId), eq(radarSearches.id, id))).limit(1);
      if (previous) {
        if (previous.name !== name || usageInputHash(previous.criteria) !== usageInputHash(criteria)) throw new RadarError('RADAR_CONFLICT', 409);
        return { id };
      }
      const [count] = await tx.select({ size: sql<number>`count(*)::int` }).from(radarSearches).where(eq(radarSearches.userId, userId));
      if (count.size >= 30) throw new RadarError('RADAR_LIMIT');
      const [inserted] = await tx.insert(radarSearches).values({ id, userId, name, criteria }).onConflictDoNothing().returning({ id: radarSearches.id });
      if (!inserted) throw new RadarError('RADAR_CONFLICT', 409);
      return { id };
    });
  }
  if (action === 'unpin') {
    onlyKeys(body, ['action', 'id']);
    await db.delete(radarSearches).where(and(eq(radarSearches.userId, userId), eq(radarSearches.id, parseId(body.id))));
    return { ok: true };
  }
  onlyKeys(body, ['action', 'ids']);
  const ids = parseIds(body.ids, MAX_CHECK);
  return db.transaction(async tx => {
    const changed = await tx.update(radarItems).set({ dismissedAt: action === 'hide' ? new Date() : null })
      .where(and(eq(radarItems.userId, userId), inArray(radarItems.id, ids))).returning({ id: radarItems.id });
    if (changed.length !== ids.length) throw new RadarError('RADAR_NOT_FOUND', 404);
    return { ok: true };
  });
}
