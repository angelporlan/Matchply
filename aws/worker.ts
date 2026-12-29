import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { processRun as processAi } from '@/workers/ai-run';
import { processRun as processResearch } from '@/workers/research-run';
import { claimNextResearchRun } from '@/lib/research/worker-queue';
import { reconcileUsage } from '@/lib/usage';
import { cleanupPdfExports } from '@/lib/cv-export';
import { cleanupProblemReports } from '@/lib/problem-reports';
import { cleanupOperationalErrors } from '@/lib/error-events';
import { scheduleWakeup } from '@/lib/worker-wakeup';

export async function handler(event: { source?: string }, context: { callbackWaitsForEmptyEventLoop: boolean }) {
  context.callbackWaitsForEmptyEventLoop = false;
  const ai = process.env.AI_WORKER_ENABLED !== 'false';
  const research = process.env.RESEARCH_PIPELINE_ENABLED === 'true';
  if (event.source === 'aws.events') {
    await reconcileUsage();
    await cleanupPdfExports();
    await cleanupOperationalErrors();
    await cleanupProblemReports();
  }
  // One pair at most per invocation. Postgres arbitrates concurrent claims.
  const run = research && await claimNextResearchRun();
  if (run) await processResearch(run);
  const worked = ai && await processAi();
  const { rows } = await db.execute(sql`
    SELECT EXISTS (
      SELECT 1 FROM ai_job WHERE ${ai} AND status = 'queued'
      UNION ALL SELECT 1 FROM job_research_run WHERE ${research} AND status = 'queued'
    ) AS pending`);
  if (rows[0]?.pending) await scheduleWakeup(worked || run ? 1 : 15);
  return { ai: Boolean(worked), research: Boolean(run) };
}
