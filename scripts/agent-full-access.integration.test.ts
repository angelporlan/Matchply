import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { eq, inArray, sql } from 'drizzle-orm';
import type { NextRequest } from 'next/server';

const url = process.env.AGENT_ACCESS_TEST_DATABASE_URL;

test('Agent API exports owned PDFs, guards CV deletion and records application continuity', { skip: !url }, async () => {
  const parsed = new URL(url!);
  assert.ok(['127.0.0.1', 'localhost'].includes(parsed.hostname) && parsed.pathname.includes('test'), 'Use an isolated local test database');
  process.env.DATABASE_URL = url;
  process.env.PDF_WORKER_POOL_SIZE = '0';
  Object.assign(globalThis, { AsyncLocalStorage });

  const { NextRequest } = await import('next/server');
  const { staticGenerationAsyncStorage } = await import('next/dist/client/components/static-generation-async-storage.external');
  const { db, pool } = await import('@/db');
  const { users, userApiTokens, cvs, cvExports, applicationEvents, auditLogs, jobOffers } = await import('@/db/schema');
  const { generateApiToken } = await import('@/lib/api-key-auth');
  const { countPdfPages } = await import('@/lib/pdf-pages');
  const { saveCvPhoto } = await import('@/lib/cv-photo');
  const { POST: createCv } = await import('@/app/api/v1/agent/cvs/route');
  const { PUT: updateCv, DELETE: deleteCv } = await import('@/app/api/v1/agent/cvs/[id]/route');
  const { POST: exportCv } = await import('@/app/api/v1/agent/cvs/[id]/export/route');
  const { GET: downloadExport } = await import('@/app/api/v1/agent/exports/[id]/route');
  const { POST: command } = await import('@/app/api/v1/agent/applications/[id]/command/route');
  const { GET: timeline } = await import('@/app/api/v1/agent/applications/[id]/timeline/route');

  const owner = randomUUID();
  const other = randomUUID();
  async function createToken(userId: string, scopes: string[]) {
    const { token, tokenHash, lastChars } = generateApiToken();
    await db.insert(userApiTokens).values({ userId, tokenHash, lastChars, scopes, name: 'Integration test' });
    return token;
  }

  type Handler = (req: NextRequest, context: { params: { id: string } }) => Promise<Response>;
  async function request(handler: Handler, method: string, path: string, id: string, token: string, body?: unknown) {
    const urlPathname = `/api/v1/agent/${path}`;
    const req = new NextRequest(`http://localhost${urlPathname}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // Revalidation requires the store Next supplies when calling a route handler.
    const incrementalCache = {} as NonNullable<Parameters<typeof staticGenerationAsyncStorage.run>[0]['incrementalCache']>;
    return staticGenerationAsyncStorage.run({ isStaticGeneration: false, prerenderState: null, incrementalCache, urlPathname }, () => handler(req, { params: { id } }));
  }

  async function expectError(response: Response, status: number, code: string) {
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    assert.equal(json.error.code, code);
  }

  try {
    await db.insert(users).values([
      { id: owner, email: `agent-owner-${owner}@example.test`, name: 'Lucía Prueba', role: 'admin' },
      { id: other, email: `agent-other-${other}@example.test`, role: 'admin' },
    ]);
    const [readToken, writeToken, otherToken] = await Promise.all([
      createToken(owner, ['cv:read', 'applications:read']),
      createToken(owner, ['cv:write', 'applications:write']),
      createToken(other, ['cv:read', 'cv:write', 'applications:read', 'applications:write']),
    ]);
    const [offer, otherOffer] = await db.insert(jobOffers).values([
      { userId: owner, title: 'Engineer', company: 'Synthetic' }, { userId: other, title: 'Other', company: 'Synthetic' },
    ]).returning({ id: jobOffers.id });

    const baseResponse = await request(createCv, 'POST', 'cvs', '', writeToken, { title: 'Base' });
    assert.equal(baseResponse.status, 200);
    const base = await baseResponse.json();
    assert.deepEqual(base, { created: true, data: { id: base.data.id, title: 'Base', isBase: true, isPrincipal: true } });
    const markdown = `# Candidate\n\n## Experience\n\n${'- Synthetic accomplishment with detailed responsibilities.\n'.repeat(100)}`;
    const created = await request(createCv, 'POST', 'cvs', '', writeToken, { title: 'Adapted', content: markdown, includeLayout: true });
    assert.equal(created.status, 200);
    const { data: cv } = await created.json();
    assert.ok(cv.pageCount > 1);
    const photo = readFileSync('scripts/fixtures/person-avatar.jpg').toString('base64');
    await saveCvPhoto(owner, cv.id, { mime: 'image/jpeg', data: photo });
    const cvPath = `cvs/${cv.id}`;
    const updated = await request(updateCv, 'PUT', cvPath, cv.id, writeToken, { title: 'Adapted résumé' });
    assert.deepEqual(await updated.json(), { data: { id: cv.id, title: 'Adapted résumé', isBase: false, isPrincipal: false } });
    const styled = await request(updateCv, 'PUT', `${cvPath}?includeLayout=1`, cv.id, writeToken, {
      isPrincipal: true, fontFamily: 'times', scale: 1.15, pageMargin: 58, accentColor: '#123456',
    });
    assert.equal(styled.status, 200);
    const { data: layout } = await styled.json();
    assert.equal(layout.isPrincipal, true);
    assert.ok(layout.pageCount > 1);
    assert.equal(layout.pageBreaks.length, layout.pageCount - 1);

    const exportPath = `${cvPath}/export`;
    await expectError(await request(exportCv, 'POST', exportPath, cv.id, writeToken), 403, 'insufficient_scope');
    await expectError(await request(exportCv, 'POST', exportPath, cv.id, otherToken), 404, 'not_found');
    const response = await request(exportCv, 'POST', exportPath, cv.id, readToken);
    assert.equal(response.status, 200);
    const { data: exported } = await response.json();
    const exportId = exported.exportId;
    const downloadPath = `exports/${exportId}`;
    assert.deepEqual(exported, {
      exportId, cvId: cv.id, filename: 'CV Lucía Prueba.pdf', pageCount: layout.pageCount, pageBreaks: layout.pageBreaks,
      byteSize: exported.byteSize, downloadPath: `/api/v1/agent/${downloadPath}`,
    });
    await db.update(users).set({ name: 'Modified Name' }).where(eq(users.id, owner));
    const repeated = await request(exportCv, 'POST', exportPath, cv.id, readToken);
    assert.deepEqual((await repeated.json()).data, exported);

    await expectError(await request(downloadExport, 'GET', downloadPath, exportId, otherToken), 404, 'not_found');
    await expectError(await request(downloadExport, 'GET', downloadPath, exportId, writeToken), 403, 'insufficient_scope');
    const downloaded = await request(downloadExport, 'GET', downloadPath, exportId, readToken);
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.headers.get('content-type'), 'application/pdf');
    assert.equal(downloaded.headers.get('content-disposition'), "attachment; filename*=UTF-8''CV%20Luc%C3%ADa%20Prueba.pdf");
    assert.equal(downloaded.headers.get('x-content-type-options'), 'nosniff');
    const buffer = Buffer.from(await downloaded.arrayBuffer());
    assert.equal(buffer.length, exported.byteSize);
    assert.equal(countPdfPages(buffer), exported.pageCount);
    assert.match(buffer.toString('latin1'), /\/Subtype \/Image/);
    await db.update(cvExports).set({ expiresAt: new Date(Date.now() - 5_000) }).where(eq(cvExports.id, exportId));
    await expectError(await request(downloadExport, 'GET', downloadPath, exportId, readToken), 404, 'not_found');

    const commandPath = `applications/${offer.id}/command`;
    const send = { action: 'sent', exportId, commandId: randomUUID() };
    await expectError(await request(command, 'POST', commandPath, offer.id, writeToken, send), 404, 'export_not_available');
    await db.update(cvExports).set({ expiresAt: new Date(Date.now() + 60_000) }).where(eq(cvExports.id, exportId));
    await expectError(await request(command, 'POST', commandPath, offer.id, readToken, send), 403, 'insufficient_scope');
    await expectError(await request(command, 'POST', commandPath, offer.id, otherToken, send), 404, 'not_found');
    await expectError(await request(command, 'POST', `applications/${otherOffer.id}/command`, otherOffer.id, otherToken, send), 404, 'export_not_available');
    const sent = await request(command, 'POST', commandPath, offer.id, writeToken, send);
    assert.equal(sent.status, 200);
    const { data: applied } = await sent.json();
    assert.equal(applied.status, 'applied');
    assert.ok(applied.nextFollowupDate);
    const replay = await request(command, 'POST', commandPath, offer.id, writeToken, send);
    assert.deepEqual((await replay.json()).data, applied);
    await expectError(await request(command, 'POST', commandPath, offer.id, writeToken, { ...send, status: 'interview' }), 409, 'command_conflict');

    const date = '2028-07-14T09:30:00.000Z';
    const postpone = { action: 'postpone', version: applied.followupVersion, nextFollowupDate: date, nextAction: 'Ask for an update' };
    const postponed = await request(command, 'POST', commandPath, offer.id, writeToken, postpone);
    assert.equal(postponed.status, 200);
    const { data: followup } = await postponed.json();
    assert.equal(followup.nextFollowupDate, date);
    await expectError(await request(command, 'POST', commandPath, offer.id, writeToken, { action: 'complete', version: applied.followupVersion }), 409, 'followup_conflict');
    const completed = await request(command, 'POST', commandPath, offer.id, writeToken, { action: 'complete', version: followup.followupVersion });
    assert.equal(completed.status, 200);
    assert.equal((await completed.json()).data.nextFollowupDate, null);
    await db.update(jobOffers).set({ status: 'archived:applied' }).where(eq(jobOffers.id, otherOffer.id));
    const archivedPath = `applications/${otherOffer.id}/command`;
    await expectError(await request(command, 'POST', archivedPath, otherOffer.id, otherToken, { action: 'schedule', version: 0, nextFollowupDate: date }), 409, 'action_closed');
    const reviewed = await request(command, 'POST', archivedPath, otherOffer.id, otherToken, { action: 'reviewed' });
    assert.equal((await reviewed.json()).data.status, 'archived');

    const timelinePath = `applications/${offer.id}/timeline`;
    await expectError(await request(timeline, 'GET', timelinePath, offer.id, otherToken), 404, 'not_found');
    await expectError(await request(timeline, 'GET', timelinePath, offer.id, writeToken), 403, 'insufficient_scope');
    await expectError(await request(timeline, 'GET', `${timelinePath}?page=-1`, offer.id, readToken), 400, 'validation');
    const events = (await (await request(timeline, 'GET', `${timelinePath}?page=0`, offer.id, readToken)).json()).data;
    assert.deepEqual(events.map((event: { kind: string }) => event.kind), ['followup_completed', 'followup_postponed', 'sent']);
    assert.equal(events[2].payload.source, 'agent_api');
    assert.equal(events[2].exportId, exportId);
    assert.equal(events[2].filename, exported.filename);

    await db.insert(applicationEvents).values(Array.from({ length: 19 }, () => ({
      userId: owner, offerId: offer.id, commandId: randomUUID(), inputHash: 'synthetic', kind: 'reviewed',
    })));
    const page = (await (await request(timeline, 'GET', `${timelinePath}?page=1`, offer.id, readToken)).json()).data;
    assert.deepEqual(page.map((event: { id: string }) => event.id), [events[1].id, events[2].id]);

    await expectError(await request(deleteCv, 'DELETE', cvPath, cv.id, readToken), 403, 'insufficient_scope');
    await expectError(await request(deleteCv, 'DELETE', cvPath, cv.id, otherToken), 404, 'not_found');
    await expectError(await request(deleteCv, 'DELETE', `cvs/${base.data.id}`, base.data.id, writeToken), 409, 'base_cv_protected');
    await db.update(cvs).set({ pendingUsageOperationId: randomUUID() }).where(eq(cvs.id, cv.id));
    await expectError(await request(deleteCv, 'DELETE', cvPath, cv.id, writeToken), 409, 'operation_in_progress');
    await db.update(cvs).set({ pendingUsageOperationId: null }).where(eq(cvs.id, cv.id));
    const [newest] = await db.insert(cvs).values({ userId: owner, title: 'Newest', content: '# Newest', createdAt: sql`localtimestamp + interval '1 second'` }).returning({ id: cvs.id });
    const deleted = await request(deleteCv, 'DELETE', cvPath, cv.id, writeToken);
    assert.equal(deleted.status, 200);
    assert.deepEqual(await deleted.json(), { data: { id: cv.id, deleted: true } });
    await expectError(await request(deleteCv, 'DELETE', cvPath, cv.id, writeToken), 404, 'not_found');
    const [principal] = await db.select({ isPrincipal: cvs.isPrincipal }).from(cvs).where(eq(cvs.id, newest.id));
    assert.equal(principal.isPrincipal, true);
    const retained = await request(downloadExport, 'GET', downloadPath, exportId, readToken);
    assert.deepEqual(Buffer.from(await retained.arrayBuffer()), buffer);

    // Audit inserts run in the background and can commit on a different pool connection.
    const expected = ['agent_cv_exported', 'agent_cv_deleted', 'agent_application_command'];
    const deadline = Date.now() + 3000;
    for (;;) {
      const audited = await db.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.userId, owner));
      const missing = expected.filter(action => !audited.some(entry => entry.action === action));
      if (!missing.length) break;
      if (Date.now() >= deadline) assert.fail('Missing audit events: ' + missing.join(', '));
      await delay(25);
    }
  } finally {
    await db.delete(auditLogs).where(inArray(auditLogs.userId, [owner, other]));
    await db.delete(users).where(inArray(users.id, [owner, other]));
    await pool.end();
  }
});
