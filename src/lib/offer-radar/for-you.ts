import { and, asc, count, desc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '@/db';
import { aiJobs, jobOffers, radarItems, radarSearches, users } from '@/db/schema';
import { versionPerformance } from '@/lib/application-insights';
import { CEFR_LEVELS, type CefrLevel } from '@/lib/curation-constraints';
import { requireUserFeature } from '@/lib/permissions';
import { radarBaseSkills } from './base';
import { onlyKeys } from './criteria';
import { assessFit, fitCandidate, fitOrder, frequentGaps, type FitResult } from './fit';
import { recentPublication } from './posting';
import type { PublicRequirements } from './requirements';
import { RADAR_JOB, RadarError, type LiveCheck, type RadarRow } from './types';

const WINDOW_MS = 24 * 60 * 60_000;
const LIMIT = 500;
const PAGE = 12;
export type ForYouFilter = 'all' | 'new' | 'high' | 'today';
export type Recommendation = RadarRow & {
  fit: FitResult;
  requirements: PublicRequirements | null;
  recent: boolean;
};

export async function saveFitPreferences(userId: string, input: unknown) {
  onlyKeys(input, ['action', 'strictStack', 'strictYears', 'maxEnglish']);
  const { maxEnglish, strictStack, strictYears } = input;
  if ((maxEnglish !== null && !CEFR_LEVELS.includes(maxEnglish as CefrLevel)) ||
    typeof strictStack !== 'boolean' || typeof strictYears !== 'boolean') throw new RadarError('RADAR_INVALID');
  await requireUserFeature(userId, 'applications');
  // careerProfile has a trigger that invalidates all paid matches on a profile change.
  await db.update(users).set({ radarPreferences: { maxEnglish: maxEnglish as CefrLevel | null, strictStack, strictYears } })
    .where(eq(users.id, userId));
  return { ok: true };
}

async function currentCandidate(userId: string) {
  const profile = users.careerProfile;
  const [base, [row]] = await Promise.all([radarBaseSkills(userId), db.select({
    radarPreferences: users.radarPreferences, experienceYears: sql`${profile}->'experienceYears'`,
    preferredLocations: sql`${profile}->>'preferredLocations'`, scoringPreferences: sql`${profile}->'scoringPreferences'`,
    curationCriteria: sql`${profile}->>'curationCriteria'`,
  }).from(users).where(eq(users.id, userId)).limit(1)]);
  return fitCandidate(row ?? {}, base);
}

function activeItems(userId: string, now: Date) {
  const card = radarItems.card;
  return and(eq(radarItems.userId, userId), eq(radarItems.checkStatus, 'active'), isNull(radarItems.dismissedAt),
    gt(radarItems.checkedAt, new Date(now.getTime() - WINDOW_MS)), lte(radarItems.checkedAt, now),
    sql`(${card}->>'closingDate' < ${now.toISOString().slice(0, 10)} or ${card}->>'closingAt' <= ${now.toISOString()}) is not true`,
    sql`(${radarItems.offerId} is null or exists (select 1 from job_offer j where j.id = ${radarItems.offerId}
      and j."userId" = ${userId}::uuid and j.status = 'interested'))`,
    // Keep the first URL for each company/title/place signature. A later repost must
    // not reintroduce a closed, dismissed or already applied-to job in this feed.
    sql`not exists (select 1 from radar_item prev where prev."userId" = ${userId}::uuid
      and prev.signature = ${radarItems.signature}
      and (prev."firstSeenAt", prev.id) < (${radarItems.firstSeenAt}, ${radarItems.id}))`);
}

function pendingFollowUps(userId: string, now: Date) {
  return and(eq(jobOffers.userId, userId), lte(jobOffers.nextFollowupDate, now),
    inArray(jobOffers.status, ['interested', 'applied', 'interview', 'offer']));
}

/** Ranking is calculated on read. No personalized job scores or private skill lists are queued or stored. */
async function snapshot(userId: string, now: Date) {
  await requireUserFeature(userId, 'applications');
  const [candidate, checked, [due], performance] = await Promise.all([
    currentCandidate(userId),
    db.select({ id: radarItems.id, requirements: radarItems.requirements, publicSkills: radarItems.publicSkills,
      location: sql<string | null>`${radarItems.card}->>'location'`,
      publishedAt: sql<string | null>`${radarItems.card}->>'publishedAt'`,
      publishedTime: sql<string | null>`${radarItems.card}->>'publishedTime'`,
      // Explicitly qualify the outer ID. Drizzle strips table qualifiers in single-table projections.
      isNew: sql<boolean>`${radarItems.offerId} is null and exists (
        select 1 from radar_result rr join radar_search rs on rs."lastJobId" = rr."seriesId"
        where rr.announced and rr."itemId" = radar_item.id
          and rs."userId" = ${userId}::uuid and rs."enabledAt" is not null)`,
    }).from(radarItems).where(activeItems(userId, now)).orderBy(desc(radarItems.checkedAt), desc(radarItems.id)).limit(LIMIT + 1),
    db.select({ count: count() }).from(jobOffers).where(pendingFollowUps(userId, now)),
    versionPerformance(userId),
  ]);
  const scored = checked.slice(0, LIMIT).map(row => ({
    id: row.id, fit: assessFit(candidate, row), isNew: row.isNew, requirements: row.requirements,
    recent: row.publishedTime?.slice(0, 10) === row.publishedAt && recentPublication(row.publishedTime, now),
  }));
  const eligible = scored.filter(row => !row.fit.excluded.length);
  const comparable = eligible.filter(row => row.fit.score !== null);
  const matches = comparable.filter(row => row.fit.shared.length > 0);
  // When there is no evidence, the user can still inspect live jobs without invented match metrics.
  const unscored = !candidate.labels.size || (eligible.length > 0 && !comparable.length);
  const ranked = (unscored ? eligible : matches).sort((a, b) => fitOrder(a.fit, b.fit));
  const summary = {
    asOf: now.toISOString(), verifiedHours: 24, checked: scored.length, truncated: checked.length > LIMIT,
    hasBase: candidate.hasBase, hasSkills: candidate.labels.size > 0, comparable: comparable.length,
    excluded: scored.length - eligible.length, compatible: unscored ? null : matches.length,
    newCompatible: unscored ? null : matches.filter(row => row.isNew).length,
    highAffinity: unscored ? null : matches.filter(row => row.fit.score! > 85).length,
    published24h: unscored ? null : matches.filter(row => row.recent).length, dueFollowUps: due.count,
    topMissing: frequentGaps(matches.map(row => row.fit)),
    performance: performance.map(({ exportId, channel, sent, responses, advanced }) =>
      ({ version: exportId.slice(0, 8), channel, sent, responses, advanced })),
  };
  return { summary, ranked, performance, preferences: candidate.preferences, years: candidate.experienceYears,
    hasLocations: !!candidate.locations.length };
}

export async function forYouSummary(userId: string) {
  return (await snapshot(userId, new Date())).summary;
}

export async function forYouPage(userId: string, view?: string, requestedPage = 1) {
  const now = new Date();
  const [{ ranked, ...data }, searches, pending] = await Promise.all([
    snapshot(userId, now),
    db.select({ id: radarSearches.id, name: radarSearches.name, enabledAt: radarSearches.enabledAt,
      scheduled: radarSearches.nextRunAt, completed: radarSearches.lastCompletedAt, attempt: aiJobs.status,
      map: sql<boolean>`${radarSearches.criteria}->>'useMap' = 'true'`,
      infoJobs: sql<boolean>`${radarSearches.criteria}->>'useInfoJobs' = 'true'`,
    }).from(radarSearches).leftJoin(aiJobs, and(eq(aiJobs.id, radarSearches.pendingJobId),
      eq(aiJobs.userId, userId), eq(aiJobs.kind, RADAR_JOB)))
      .where(eq(radarSearches.userId, userId)).orderBy(desc(radarSearches.createdAt)).limit(30),
    db.select({ id: jobOffers.id, title: jobOffers.title, company: jobOffers.company, due: jobOffers.nextFollowupDate })
      .from(jobOffers).where(pendingFollowUps(userId, now)).orderBy(asc(jobOffers.nextFollowupDate), asc(jobOffers.id)).limit(3),
  ]);
  const filter: ForYouFilter = data.summary.compatible !== null && (view === 'new' || view === 'high' || view === 'today') ? view : 'all';
  const results = ranked.filter(row => filter === 'all' || (filter === 'new' ? row.isNew :
    filter === 'high' ? (row.fit.score ?? 0) > 85 : row.recent));
  const pages = Math.max(1, Math.ceil(results.length / PAGE));
  const page = Math.min(pages, Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1);
  const slice = results.slice((page - 1) * PAGE, page * PAGE);
  const rows = slice.length ? await db.select({ id: radarItems.id, card: radarItems.card, first: radarItems.firstSeenAt,
    checkedAt: radarItems.checkedAt, reason: radarItems.checkReason, offerId: radarItems.offerId })
    .from(radarItems).where(and(activeItems(userId, now), inArray(radarItems.id, slice.map(row => row.id)))) : [];
  const byId = new Map(rows.map(row => [row.id, row]));
  const items: Recommendation[] = slice.flatMap(match => {
    const row = byId.get(match.id);
    if (!row?.checkedAt || !row.reason) return [];
    return [{ ...row.card, ...match, firstSeenAt: row.first.toISOString(), origin: row.card.source, offerId: row.offerId,
      dismissed: false, suggested: false, possibleRepost: false,
      check: { status: 'active', reason: row.reason as LiveCheck['reason'], checkedAt: row.checkedAt.toISOString() } }];
  });
  return { ...data, page, pages, total: results.length, filter, items,
    searches: searches.map(row => ({ id: row.id, name: row.name, enabled: !!row.enabledAt, map: row.map, infoJobs: row.infoJobs,
      // pendingJobId points at an attempt, not the last successful run. Never expose its payload or error.
      status: row.attempt === 'running' || row.attempt === 'queued' ? row.attempt :
        row.attempt === 'failed' ? 'retry' : row.scheduled && row.scheduled <= now ? 'due' : null,
      next: row.scheduled?.toISOString() ?? null, last: row.completed?.toISOString() ?? null })),
    pending: pending.map(row => ({ ...row, due: row.due!.toISOString() })) };
}

export type ForYouPage = Awaited<ReturnType<typeof forYouPage>>;
