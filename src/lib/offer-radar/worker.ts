import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db';
import { aiJobs, radarItems, radarResults, type AiJob } from '@/db/schema';
import { saveAiJobProgress } from '@/lib/ai-jobs/queue';
import { requireUserFeature } from '@/lib/permissions';
import { usageInputHash } from '@/lib/usage';
import { applicationLinks, publishChecks } from './application-checks';
import { assertScheduled, completeSchedule } from './schedule';
import { parseCriteria, parseId, parseTask } from './criteria';
import { listingKey, terms } from './filter';
import { inspectOffer, respectDeadline, type Inspection } from './liveness';
import { parallel } from './net';
import { posting } from './posting';
import { publishItemChecks, publishRadar, publishResults, saveResults, type InspectedItem } from './publish';
import { scanOffers } from './scan';
import { MAX_RESULTS, RADAR_JOB, RadarError, type RadarCard, type RadarPayload, type StoredProgress } from './types';

const AUTO_CHECK = 12;
async function continuation(userId: string, task: Extract<RadarPayload, { action: 'search' }>, createdAt: Date) {
  if (!task.continueFrom) return { date: createdAt };
  const [previous] = await db.select({ result: aiJobs.result, payload: aiJobs.payload, createdAt: aiJobs.createdAt })
    .from(aiJobs).where(and(eq(aiJobs.userId, userId), eq(aiJobs.id, task.continueFrom),
      eq(aiJobs.kind, RADAR_JOB), eq(aiJobs.status, 'completed'))).limit(1);
  const old = previous?.payload as RadarPayload | undefined;
  const result = previous?.result as StoredProgress | undefined;
  if (old?.action !== 'search' || usageInputHash(parseCriteria(old.criteria)) !== usageInputHash(task.criteria)
    || !result?.hasMore || !result.cursors || !Object.keys(result.cursors).length) throw new RadarError('RADAR_CONFLICT', 409);
  return { cursors: result.cursors, date: result.searchDate ? new Date(result.searchDate) : previous.createdAt, prior: result };
}

async function extendSearch(userId: string, parentId: string, prior: StoredProgress, result: StoredProgress,
  cards: RadarCard[], perCompany: number, overlap: Set<string>) {
  const seriesId = prior.seriesId ?? parentId;
  const membership = and(eq(radarResults.seriesId, seriesId), eq(radarItems.userId, userId));
  const previous = cards.length ? await db.select({ identity: radarItems.identity, origin: radarResults.origin }).from(radarResults)
    .innerJoin(radarItems, eq(radarItems.id, radarResults.itemId)).where(and(membership,
      inArray(radarItems.identity, cards.map(item => listingKey(item.url))))) : [];
  const seen = new Map(previous.map(row => [row.identity, row.origin]));
  const companyCounts = new Map<string, number>();
  if (perCompany && cards.length) {
    const company = sql<string>`${radarItems.card}->>'company'`;
    const counts = await db.select({ company, count: sql<number>`count(*)::int` }).from(radarResults)
      .innerJoin(radarItems, eq(radarItems.id, radarResults.itemId)).where(membership).groupBy(company);
    for (const row of counts) {
      const key = terms(row.company);
      companyCounts.set(key, (companyCounts.get(key) ?? 0) + row.count);
    }
  }
  result.seriesId = seriesId;
  result.results = prior.results ?? 0;
  result.fresh = prior.fresh;
  result.reposts = prior.reposts;
  for (const field of ['found', 'duplicates', 'filtered', 'held'] as const) {
    result[field] = (result[field] ?? 0) + (prior[field] ?? 0);
  }
  const sources = [...(prior.sources ?? [])];
  for (const row of result.sources ?? []) {
    const idx = sources.findIndex(s => s.provider === row.provider && s.name === row.name);
    if (idx === -1) sources.push(row);
    else sources[idx] = { ...sources[idx], ...row, count: sources[idx].count + row.count,
      repeated: (sources[idx].repeated ?? 0) + (row.repeated ?? 0), omitted: (sources[idx].omitted ?? 0) + (row.omitted ?? 0) };
  }
  result.sources = sources;
  const added: RadarCard[] = [];
  for (const card of cards) {
    const identity = listingKey(card.url);
    if (seen.has(identity)) {
      const origin = seen.get(identity);
      if (origin && origin !== 'file' && origin !== 'both' && origin !== card.source) overlap.add(identity);
      result.duplicates!++;
      continue;
    }
    const key = terms(card.company);
    const count = companyCounts.get(key) ?? 0;
    if (added.length + result.results >= MAX_RESULTS || (perCompany && count >= perCompany)) { result.held!++; continue; }
    added.push(card);
    companyCounts.set(key, count + 1);
  }
  return added;
}

async function toCheck(userId: string, items: RadarCard[]) {
  if (!items.length) return [];
  const previous = await db.select({ identity: radarItems.identity, checkedAt: radarItems.checkedAt,
    dismissedAt: radarItems.dismissedAt, offerId: radarItems.offerId })
    .from(radarItems).where(and(eq(radarItems.userId, userId), inArray(radarItems.identity, items.map(item => listingKey(item.url)))));
  const byKey = new Map(previous.map(row => [row.identity, row]));
  // Do not spend the daily check budget on the same first page indefinitely.
  const cutoff = Date.now() - 15 * 60_000;
  return items.flatMap(item => {
    const row = byKey.get(listingKey(item.url));
    if (row?.dismissedAt || row?.offerId || (row?.checkedAt && row.checkedAt.getTime() >= cutoff)) return [];
    return [{ item, priority: row?.checkedAt?.getTime() ?? (row ? 0 : -1) }];
  }).sort((a, b) => a.priority - b.priority).slice(0, AUTO_CHECK).map(row => row.item);
}

export async function processRadar(job: AiJob, parent: AbortSignal, deps: {
  scan?: typeof scanOffers; inspect?: typeof inspectOffer;
} = {}) {
  if (job.kind !== RADAR_JOB) throw new RadarError('RADAR_INVALID');
  const { scheduleId: internal, ...raw } = job.payload as Record<string, unknown>;
  const task = parseTask(raw);
  const scheduleId = internal === undefined ? null : parseId(internal);
  if (scheduleId) {
    if (task.action !== 'search' || task.continueFrom) throw new RadarError('RADAR_INVALID');
    await assertScheduled(job, scheduleId);
  }
  const { userId } = job;
  await requireUserFeature(userId, 'applications');
  const controller = new AbortController();
  const signal = AbortSignal.any([parent, controller.signal, AbortSignal.timeout(240_000)]);
  const result: StoredProgress = { action: task.action, stage: 'queued', done: 0, total: 0 };
  const progress = async (stage: 'searching' | 'checking', done: number, total: number) => {
    signal.throwIfAborted();
    Object.assign(result, { stage, done, total });
    if (!await saveAiJobProgress(job, result)) {
      controller.abort();
      throw new RadarError('RADAR_LEASE_LOST', 409);
    }
  };
  const check = async (targets: { url: string | null; card?: RadarCard }[]) => {
    const blocked = new Set<string>();
    const total = targets.length;
    let done = 0;
    let saving = Promise.resolve();
    await progress('checking', done, total);
    const inspections = await parallel(targets, 4, signal, async ({ url, card }): Promise<Inspection> => {
      let host = '';
      try { if (url) host = new URL(url).hostname; } catch { /* Classified by inspectOffer. */ }
      const inspection: Inspection = host && blocked.has(host)
        ? { check: { status: 'unknown', reason: 'blocked', checkedAt: new Date().toISOString() } }
        : await (deps.inspect ?? inspectOffer)(url, { signal });
      if (host && inspection.check.reason === 'blocked') blocked.add(host);
      const count = ++done;
      if (count % 4 === 0 || count === total) {
        saving = saving.then(() => progress('checking', count, total));
        await saving;
      }
      return card ? respectDeadline(inspection, card) : inspection;
    });
    for (const status of ['active', 'expired', 'unknown'] as const) {
      result[status] = inspections.filter(row => row.check.status === status).length;
    }
    signal.throwIfAborted();
    return inspections;
  };

  try {
    await progress(task.action === 'search' ? 'searching' : 'checking', 0, 0);
    if (task.action === 'search' || task.action === 'import') {
      const byKey = new Map<string, Inspection>();
      const overlap = new Set<string>();
      let items: RadarCard[] = [];
      if (task.action === 'search') {
        const { prior, ...position } = await continuation(userId, task, job.createdAt);
        const scan = await (deps.scan ?? scanOffers)(task.criteria, {
          ...position, signal, onProgress: (done, total) => progress('searching', done, total),
        });
        if (scheduleId && !scan.sources.some(source => ['ok', 'more', 'partial'].includes(source.state))) {
          throw new RadarError('RADAR_UNAVAILABLE', 503);
        }
        Object.assign(result, { found: scan.found, filtered: scan.filtered, held: scan.held, duplicates: scan.duplicates,
          sources: scan.sources, cursors: scan.cursors, hasMore: Boolean(Object.keys(scan.cursors ?? {}).length),
          searchDate: position.date.toISOString() });
        scan.overlap?.forEach(key => overlap.add(key));
        items = prior && task.continueFrom
          ? await extendSearch(userId, task.continueFrom, prior, result, scan.items, task.criteria.perCompany, overlap) : scan.items;
        if ((result.results ?? 0) + items.length >= MAX_RESULTS) {
          result.hasMore = false;
          delete result.cursors;
        }
        const pending = await toCheck(userId, items);
        const inspections = await check(pending.map(card => ({ url: card.url, card })));
        if (scheduleId && inspections.length && inspections.every(row => row.check.reason === 'timeout')) {
          throw new RadarError('RADAR_UNAVAILABLE', 503);
        }
        pending.forEach((card, i) => byKey.set(listingKey(card.url), inspections[i]));
      } else {
        const inspections = await check(task.links.map(url => ({ url })));
        result.found = task.links.length;
        result.duplicates = 0;
        result.importIssues = [];
        for (let i = 0; i < inspections.length; i++) {
          const inspection = inspections[i];
          const data = inspection.detail;
          const card = data && inspection.check.status === 'active' && posting({ source: 'file', title: data.title, company: data.company, url: task.links[i],
            location: data.location, workplace: data.workplace, publishedAt: data.datePosted, closingDate: data.validThrough });
          if (!card) {
            result.importIssues.push({ position: i + 1, check: inspection.check });
            continue;
          }
          const key = listingKey(card.url);
          if (byKey.has(key)) { result.duplicates++; continue; }
          items.push(card);
          byKey.set(key, inspection);
        }
        result.skipped = task.links.length - items.length - result.duplicates;
      }
      return await db.transaction(tx => publishRadar(tx, job, result, async () => {
        signal.throwIfAborted();
        const ids = await publishResults(tx, job, items, result, overlap);
        const checked: InspectedItem[] = [];
        for (const card of items) {
          const key = listingKey(card.url);
          const inspection = byKey.get(key);
          if (inspection) checked.push({ id: ids.get(key)!, card, inspection });
        }
        await publishItemChecks(tx, userId, checked);
        if (scheduleId) await completeSchedule(tx, job, scheduleId);
        signal.throwIfAborted();
      }));
    }

    if (task.action === 'checkApplications') {
      const offers = await applicationLinks(userId, task.ids);
      const inspections = await check(offers.map(({ url, linked }) => ({ url, card: linked?.card })));
      const links = offers.map(({ id, url, linked }, i) => ({ id, url, linked, ...inspections[i] }));
      return await db.transaction(tx => publishRadar(tx, job, result, async () => {
        signal.throwIfAborted();
        const published = await publishChecks(tx, userId, links);
        result.checks = links.filter(link => published.has(link.id)).map(link => ({ id: link.id, ...link.check }));
        result.skipped = task.ids.length - published.size;
      }));
    }
    const selected = await db.select({ id: radarItems.id, card: radarItems.card }).from(radarItems)
      .where(and(eq(radarItems.userId, userId), inArray(radarItems.id, task.ids)));
    if (selected.length !== task.ids.length) throw new RadarError('RADAR_NOT_FOUND', 404);
    selected.sort((a, b) => task.ids.indexOf(a.id) - task.ids.indexOf(b.id));
    const inspections = await check(selected.map(({ card }) => ({ url: card.url, card })));
    const checked = selected.map((row, i) => ({ ...row, inspection: inspections[i] }));
    return await db.transaction(tx => publishRadar(tx, job, result, async () => {
      signal.throwIfAborted();
      // A newer preview in another tab can have confirmed closure during this request.
      const applied = await publishItemChecks(tx, userId, checked);
      if (task.action === 'save') await saveResults(tx, job, task, checked, applied, result);
    }));
  } finally { controller.abort(); }
}
