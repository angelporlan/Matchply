import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

test('private preview rejects absent and invalid authorization and strips valid credentials', async () => {
  const valid = 'Basic ' + Buffer.from('matchply:' + randomBytes(32).toString('hex')).toString('base64');
  const previous = process.env.MATCHPLY_GATE_DIGEST;
  const call = (authorization: string) => middleware(new NextRequest('https://localhost/dashboard', { headers: { authorization } }));
  try {
    process.env.MATCHPLY_GATE_DIGEST = 'locked';
    assert.equal((await call(valid)).status, 401);
    process.env.MATCHPLY_GATE_DIGEST = createHash('sha256').update(valid).digest('hex');
    assert.equal((await call('')).status, 401);
    assert.equal((await call('Basic invalid')).status, 401);
    const res = await call(valid);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-middleware-request-authorization'), null);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
  } finally {
    if (previous === undefined) delete process.env.MATCHPLY_GATE_DIGEST;
    else process.env.MATCHPLY_GATE_DIGEST = previous;
  }
});
