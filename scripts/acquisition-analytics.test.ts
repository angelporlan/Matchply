import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchUmamiSummary } from '@/lib/admin/umami-api';

test('small channels survive a busy event list and unavailable events are not presented as zero', async t => {
  const values = { UMAMI_API_URL: 'https://analytics.example.test', UMAMI_API_TOKEN: 'synthetic', UMAMI_WEBSITE_ID: 'test' };
  const saved = Object.keys(values).map(key => [key, process.env[key]] as const);
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  let fail = false;
  const small = { x: 'via_workshop_repeat_offer_submitted', y: 1 };
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/stats')) return Response.json({ visitors: 55 });
    if (url.searchParams.get('type') !== 'event') return Response.json([]);
    if (fail) return new Response('', { status: 503 });
    const data = [...Array.from({ length: 102 }, (_, i) => ({ x: 'other-' + i, y: 5 })), small,
      { x: 'via_unknown_cv_optimized', y: 1 }, { x: 'cv_optimized', y: 1 }];
    return Response.json(data.slice(0, Number(url.searchParams.get('limit'))));
  });
  const result = await fetchUmamiSummary();
  assert.ok(result.ok);
  assert.deepEqual(result.channels, [small]);
  assert.deepEqual(result.conversions, [{ x: 'cv_optimized', y: 1 }]);
  fail = true;
  const partial = await fetchUmamiSummary();
  assert.ok(partial.ok);
  assert.equal(partial.stats.visitors, 55);
  assert.equal(partial.channels, null);
});
