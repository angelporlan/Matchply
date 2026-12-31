import { setTimeout as delay } from 'node:timers/promises';
import { PublicHttpError } from '@/lib/offer-import/public-page';
import type { SourceReport } from './types';

export function failureState(error: unknown): SourceReport['state'] {
  if (error instanceof PublicHttpError && [401, 403, 429].includes(error.status)) return 'blocked';
  if (error instanceof Error && error.message === 'OFFER_PORTAL_BLOCKED') return 'blocked';
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) return 'timeout';
  return 'failed';
}

/** Workers share one lane per host. A queued task cannot bypass the pace of a previous scan. */
const lanes = new Map<string, { end: Promise<void>; next: number }>();
export async function paced<T>(host: string, signal: AbortSignal, read: () => Promise<T>, gap = 300): Promise<T> {
  const lane = lanes.get(host) ?? { end: Promise.resolve(), next: 0 };
  const previous = lane.end;
  let release!: () => void;
  const mine = new Promise<void>(resolve => { release = resolve; });
  lane.end = mine;
  lanes.set(host, lane);
  try {
    await previous;
    signal.throwIfAborted();
    if (lane.next > Date.now()) await delay(lane.next - Date.now(), undefined, { signal });
    signal.throwIfAborted();
    lane.next = Date.now() + gap;
    return await read();
  } finally {
    release();
    if (lane.end === mine) {
      const clear = () => { if (lanes.get(host)?.end === mine) lanes.delete(host); };
      if (lane.next <= Date.now()) clear();
      else setTimeout(clear, lane.next - Date.now()).unref();
    }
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
