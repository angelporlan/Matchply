import { processAiJob } from '@/lib/ai-jobs/process';
import { claimNextAiJob, failAiJob, getAiJob } from '@/lib/ai-jobs/queue';
import { log } from '@/lib/logger';

export async function processRun() {
  const job = await claimNextAiJob();
  if (!job) return false;

  log({ event: 'ai_job_claimed', jobId: job.id, kind: job.kind, attempt: job.attempt });
  try {
    await processAiJob(job);
  } catch (error) {
    const latest = await getAiJob(job.id);
    if (latest && latest.status === 'running') {
      await failAiJob(latest, error);
    }
    log({ event: 'ai_job_worker_error', level: 'error', jobId: job.id, error });
  }
  return true;
}
