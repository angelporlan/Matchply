import { runResearch } from '@/lib/research/orchestrator';
import { failResearchRun, renewResearchLease, type ResearchRun } from '@/lib/research/worker-queue';
import { log } from '@/lib/logger';

export async function processRun(run: ResearchRun) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('RESEARCH_TIMEOUT')), 180_000);
  let renewing = false;
  const heartbeat = setInterval(() => {
    if (renewing) return; renewing = true;
    void renewResearchLease(run).then(active => { if (!active) controller.abort(new Error('RESEARCH_LEASE_LOST')); })
      .catch(error => log({ event: 'research_lease_renew_failed', level: 'warn', runId: run.id, error }))
      .finally(() => { renewing = false; });
  }, 30_000);
  try { await runResearch(run.id, { attempt: run.attempt, signal: controller.signal }); }
  catch (error) { log({ event: 'research_run_failed', level: 'error', errorSource: 'worker', requestId: run.id, error }); await failResearchRun(run, error); }
  finally { clearTimeout(timeout); clearInterval(heartbeat); }
}
