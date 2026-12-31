import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

const database = process.env.RADAR_TEST_DATABASE_URL, baseUrl = process.env.RADAR_TEST_APP_URL;
test('agent discovery requires scopes, never exposes another owner, imported URLs, private CV terms or cursors', { skip: !database || !baseUrl }, async () => {
  assert.ok([database!, baseUrl!].every(url => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) && new URL(database!).pathname.includes('test'));
  process.env.DATABASE_URL = database;
  const { db, pool } = await import('@/db');
  const { users, userApiTokens, aiJobs } = await import('@/db/schema');
  const { generateApiToken } = await import('@/lib/api-key-auth');
  const { inArray } = await import('drizzle-orm');
  const ids = [randomUUID(), randomUUID()];
  const url = new URL('/api/v1/agent/radar', baseUrl).href;
  const key = async (userId: string, scopes: string[]) => {
    const { token, tokenHash, lastChars } = generateApiToken();
    await db.insert(userApiTokens).values({ userId, tokenHash, lastChars, scopes, name: 'Isolated radar test' });
    return token;
  };
  const request = async (token: string, query = '', body?: unknown) => {
    const response = await fetch(url + query, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    const text = await response.text();
    assert.doesNotMatch(text, /HIDDEN_CURSOR|PRIVATE_LINK|PRIVATE_PROFILE|mp_live_/);
    return { status: response.status, json: JSON.parse(text) };
  };
  try {
    await db.insert(users).values(ids.map(id => ({ id, email: 'radar-http-' + id + '@example.test', role: 'admin',
      careerProfile: { summary: 'PRIVATE_PROFILE' } })));
    const read = await key(ids[0], ['applications:read']);
    const withCv = await key(ids[0], ['applications:read', 'cv:read']);
    const write = await key(ids[0], ['applications:write']);
    const full = await key(ids[0], ['applications:read', 'applications:write']);
    const other = await key(ids[1], ['applications:read', 'applications:write']);
    const [job] = await db.insert(aiJobs).values({ userId: ids[0], initiatedByUserId: ids[0], kind: 'offer_radar', status: 'completed',
      payload: { action: 'import', requestId: randomUUID(), links: ['https://jobs.example.test/PRIVATE_LINK'] },
      result: { action: 'import', stage: 'completed', done: 1, total: 1, results: 0, cursors: { 0: 'HIDDEN_CURSOR' } } }).returning();
    const search = { action: 'search', requestId: randomUUID(), criteria: { role: 'QA', country: 'ES' } };
    assert.equal((await request('')).status, 401);
    assert.equal((await request(write)).status, 403);
    assert.equal((await request(read, '', search)).status, 403);
    assert.equal((await request(write, '', search)).status, 403);
    assert.equal((await request(read)).json.data.recent[0].id, job.id);
    assert.equal((await request(read, '?page=0')).status, 400);
    const second = (await request(read, '?page=2')).json.data;
    assert.equal(second.page, 2);
    assert.equal(second.hasNextPage, false);
    assert.deepEqual(second.recent, []);
    assert.equal((await request(read, '?jobId=' + job.id)).json.data.progress.done, 1);
    assert.equal((await request(read, '?searchId=' + job.id)).json.data.total, 0);
    assert.equal((await request(read, '?searchId=' + job.id + '&sort=skills')).status, 403);
    assert.equal((await request(full, '?searchId=' + job.id + '&sort=skills')).status, 403);
    assert.equal((await request(withCv, '?searchId=' + job.id + '&sort=skills')).status, 200);
    assert.equal((await request(withCv, '?searchId=' + job.id + '&sort=other')).status, 400);
    assert.equal((await request(other, '?jobId=' + job.id)).status, 404);
    assert.equal((await request(other, '?searchId=' + job.id)).status, 404);
    assert.equal((await request(read, '?insights=90')).json.data.total.saved, 0);
    assert.equal((await request(read, '?insights=700')).status, 400);
    assert.equal((await request(read, '?directory=a')).status, 400);
    const directory = await request(read, '?directory=Vercel');
    assert.equal(directory.status, 200);
    assert.ok(directory.json.data.boards.some((entry: { name: string }) => entry.name === 'Vercel'));
    assert.equal((await request(full, '', null)).status, 400);
    assert.equal((await request(full, '', { action: 'preview', id: job.id })).status, 400);
    const { json, status } = await request(full, '', search);
    assert.equal(status, 200);
    assert.equal(json.data.status, 'queued');
    assert.equal(json.data.criteria.useMap, false);
    assert.equal((await request(full, '', search)).json.data.id, json.data.id);
    const conflict = await request(full, '', { ...search, criteria: { role: 'Marketing' } });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.error.code, 'RADAR_CONFLICT');
    assert.equal((await fetch(new URL('/api/offers/radar', baseUrl))).status, 401);
  } finally {
    await db.delete(users).where(inArray(users.id, ids));
    await pool.end();
  }
});
