import { setTimeout as delay } from 'node:timers/promises';
import { PublicHttpError } from '@/lib/offer-import/public-page';
import type { SourceReport } from './types';

export function failureState(error: unknown): SourceReport['state'] {
  if (error instanceof PublicHttpError && [401, 403, 429].includes(error.status)) return 'blocked';
  if (error instanceof Error && error.message === 'OFFER_PORTAL_BLOCKED') return 'blocked';
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) return 'timeout';
  return 'failed';
}

/** A source deadline may leave usable pages. A cancelled job must still stop. */
export function checkCancellation(signal: AbortSignal, completed: number) {
  if (!completed || signal.reason?.name !== 'TimeoutError') signal.throwIfAborted();
}

/** Workers share one lane per host. A queued task cannot bypass the pace of a previous scan. */
type Lane = { end: Promise<void>; next: number; paused?: { until: number; status: number } };
const lanes = new Map<string, Lane>();

function assertAvailable(lane: Lane) {
  if (!lane.paused) return;
  const remaining = lane.paused.until - Date.now();
  if (remaining > 0) throw new PublicHttpError(lane.paused.status, false, remaining);
  lane.paused = undefined;
}

function waitForHost(previous: Promise<void>, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void previous.then(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    });
  });
}

export async function paced<T>(host: string, signal: AbortSignal, read: () => Promise<T>, gap = 300): Promise<T> {
  signal.throwIfAborted();
  const lane: Lane = lanes.get(host) ?? { end: Promise.resolve(), next: 0 };
  assertAvailable(lane);
  const previous = lane.end;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  // Cancelling a waiter must not let its successor overtake an in-flight request.
  const mine = previous.then(() => gate);
  lane.end = mine;
  lanes.set(host, lane);
  try {
    await waitForHost(previous, signal);
    signal.throwIfAborted();
    assertAvailable(lane);
    if (lane.next > Date.now()) await delay(lane.next - Date.now(), undefined, { signal });
    signal.throwIfAborted();
    lane.next = Date.now() + gap;
    try {
      return await read();
    } catch (issue) {
      // Respect the server's backoff across searches and checks without spending
      // a worker slot waiting for a long Retry-After or extending it on each skip.
      if (issue instanceof PublicHttpError && (issue.status === 429 || (issue.status === 503 && issue.retryAfterMs))) {
        const until = Date.now() + (issue.retryAfterMs ?? 60_000);
        lane.paused = { until, status: issue.status };
        lane.next = Math.max(lane.next, until);
      }
      throw issue;
    }
  } finally {
    release();
    void mine.then(() => {
      if (lane.end !== mine) return;
      const clear = () => { if (lanes.get(host)?.end === mine) lanes.delete(host); };
      if (lane.next <= Date.now()) clear();
      else setTimeout(clear, lane.next - Date.now()).unref();
    });
  }
}

export async function parallel<T, U>(values: T[], width: number, signal: AbortSignal, run: (value: T, index: number) => Promise<U>) {
  const output: U[] = [];
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(width, values.length) }, async () => {
    while (index < values.length) {
      signal.throwIfAborted();
      const position = index++;
      output[position] = await run(values[position], position);
    }
  }));
  return output;
}
