import { AI_PUBLIC_ERROR, publicAiFailure, publicAiJobResult } from '@/lib/ai-provider-errors';
import { log } from '@/lib/logger';
import { NextRequest, NextResponse } from 'next/server';
import { getActor } from '@/lib/actor';
import { getAiJobForUser } from '@/lib/ai-jobs/queue';
import { readCurrentMatchBatchResult } from '@/lib/ai-jobs/match-batch-progress';
import { requireUserFeature } from '@/lib/permissions';
import { RADAR_JOB } from '@/lib/offer-radar/types';
import { jobView } from '@/lib/offer-radar/store';
import { readOptimizationProgress } from '@/lib/cv-optimization/service';
import type { OptimizeJobPayload, OptimizeProgress } from '@/lib/cv-optimization/types';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const actor = await getActor({ allowGuest: true });
    if (!actor) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const job = await getAiJobForUser(actor.userId, params.id);
    if (!job) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 });
    }

    if (job.kind === 'match_batch' || job.kind === 'networking' || job.kind === 'discover_offers' || job.kind === RADAR_JOB) {
      try { await requireUserFeature(actor.userId, job.kind === 'networking' ? 'networking' : 'applications'); }
      catch { return NextResponse.json({ error: 'Forbidden' }, { status: 403 }); }
    }

    if (job.kind === RADAR_JOB) return NextResponse.json({ id: job.id, kind: job.kind, status: job.status,
      result: jobView(job).progress, createdAt: job.createdAt, completedAt: job.completedAt },
    { headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json({
      id: job.id,
      kind: job.kind,
      status: job.status,
      result: publicAiJobResult(job.kind === 'optimize_cv_variants' && ['queued','running'].includes(job.status) ? await readOptimizationProgress((job.payload as OptimizeJobPayload).optimizationId, (job.result as OptimizeProgress | null)?.stage || 'queued', { modes: (job.payload as OptimizeJobPayload).modes, attempt: job.attempt }) : job.kind === 'match_batch' ? await readCurrentMatchBatchResult(job) : job.result),
      lastError: job.lastError ? AI_PUBLIC_ERROR : null,
      ...(job.kind === 'import_offer' && job.status === 'failed' ? { errorCode: ['OFFER_PORTAL_BLOCKED', 'OFFER_EXPIRED'].includes(job.lastError || '') ? job.lastError : 'OFFER_IMPORT_FAILED' } : {}),
      createdAt: job.createdAt,
      completedAt: job.completedAt,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    log({ event: 'ai_job_read_failed', level: 'error', error });
    return NextResponse.json(publicAiFailure(), { status: 500 });
  }
}
