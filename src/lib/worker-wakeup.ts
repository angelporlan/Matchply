import { log } from '@/lib/logger';

// Postgres owns the jobs. SQS only carries a wake-up signal after commit.
export async function wakeWorker<T>(result: T): Promise<T> {
  if (!process.env.MATCHPLY_WORKER_QUEUE_URL) return result;
  try {
    await scheduleWakeup(0);
  } catch (error) {
    // Don't report a failed transaction after admission. Scheduled recovery
    // also claims missed notifications and expired leases.
    log({ event: 'worker_wakeup_failed', level: 'error', error });
  }
  return result;
}

export async function scheduleWakeup(DelaySeconds: number) {
  const QueueUrl = process.env.MATCHPLY_WORKER_QUEUE_URL;
  if (!QueueUrl) throw new Error('Missing worker queue');
  const { SQSClient, SendMessageCommand } = await import('@aws-sdk/client-sqs');
  const client = new SQSClient({ maxAttempts: 2 });
  try {
    await client.send(new SendMessageCommand({ QueueUrl, MessageBody: 'work', DelaySeconds }), {
      abortSignal: AbortSignal.timeout(4000),
    });
  } finally { client.destroy(); }
}
