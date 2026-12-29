import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { AgentApiError } from '@/lib/agent-api/errors';
import { agentErrorResponse } from '@/lib/agent-api/http';
import { agentApplicationCommandError, parseApplicationCommand, parseApplicationTimelinePage } from '@/lib/agent-api/continuity';
import { consumeAgentPdfRateLimit } from '@/lib/agent-api/cv-pdf';
import { deleteAgentCv } from '@/lib/agent-api/cvs';
import { requestsCvLayout } from '@/lib/agent-api/validate';
import { consumePdfRateLimit } from '@/lib/cv-pdf';
import { pdfExportResponse } from '@/lib/cv-export';
import { resetRateLimitBucketsForTests } from '@/lib/rate-limit';
import { POST as exportCv } from '@/app/api/v1/agent/cvs/[id]/export/route';
import { GET as downloadExport } from '@/app/api/v1/agent/exports/[id]/route';
import { DELETE as deleteCv } from '@/app/api/v1/agent/cvs/[id]/route';
import { POST as command } from '@/app/api/v1/agent/applications/[id]/command/route';
import { GET as timeline } from '@/app/api/v1/agent/applications/[id]/timeline/route';

const id = 'fd21f5f2-207b-4a46-9644-c73afe174001';

test('new routes authenticate before doing CV or application work', async () => {
  resetRateLimitBucketsForTests();
  for (const [handler, method, path] of [
    [exportCv, 'POST', `cvs/${id}/export`], [downloadExport, 'GET', `exports/${id}`],
    [deleteCv, 'DELETE', `cvs/${id}`], [command, 'POST', `applications/${id}/command`],
    [timeline, 'GET', `applications/${id}/timeline`],
  ] as const) {
    const response = await handler(new NextRequest(`http://localhost/api/v1/agent/${path}`, { method }), { params: Promise.resolve({ id }) });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'invalid_token');
  }
  await assert.rejects(deleteAgentCv(id, 'malformed'), (error: unknown) => error instanceof AgentApiError && error.status === 404);
});

test('CV layout is requested only by the explicit query or boolean body flag', () => {
  const empty = new URLSearchParams();
  assert.equal(requestsCvLayout(empty, {}), false);
  assert.equal(requestsCvLayout(empty, null), false);
  assert.equal(requestsCvLayout(empty, { includeLayout: 'true' }), false);
  assert.equal(requestsCvLayout(new URLSearchParams('includeLayout=true'), {}), false);
  assert.equal(requestsCvLayout(empty, { includeLayout: true }), true);
  assert.equal(requestsCvLayout(new URLSearchParams('includeLayout=1'), { includeLayout: false }), true);
});

test('Agent PDF work shares the web PDF quota and sends Retry-After', () => {
  resetRateLimitBucketsForTests();
  for (let index = 0; index < 60; index += 1) consumePdfRateLimit(id);
  assert.throws(() => consumeAgentPdfRateLimit(id), (error: unknown) => {
    const response = agentErrorResponse(error);
    return response.status === 429 && Number(response.headers.get('retry-after')) > 0;
  });
  assert.doesNotThrow(() => consumeAgentPdfRateLimit('other-owner'));
});

test('a PDF export response delivers exact bytes and a private UTF-8 attachment', async () => {
  const filename = "CV Lucía O'Neil.pdf";
  const buffer = Buffer.from('%PDF-1.4\nSynthetic bytes\n%%EOF');
  const response = pdfExportResponse({ filename, bytes: buffer.toString('base64') });
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('content-disposition'), "attachment; filename*=UTF-8''CV%20Luc%C3%ADa%20O%27Neil.pdf");
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), buffer);
});

test('command validation accepts supported actions and preserves explicit follow-up values', () => {
  for (const action of ['complete', 'postpone', 'schedule', 'sent', 'response', 'reviewed']) {
    assert.deepEqual(parseApplicationCommand({ action }), { action });
  }
  const iso = '2028-07-14T09:30:00.000Z';
  assert.deepEqual(parseApplicationCommand({ action: 'schedule', status: 'interview', version: 0, nextFollowupDate: iso, nextAction: '  Escribir  ', commandId: id, source: 'app' }), {
    action: 'schedule', status: 'interview', version: 0, nextFollowupDate: new Date(iso), nextAction: 'Escribir', commandId: id,
  });
  assert.deepEqual(parseApplicationCommand({ action: 'sent', exportId: id }), { action: 'sent', exportId: id });
  assert.deepEqual(parseApplicationCommand({ action: 'complete', nextFollowupDate: null, nextAction: null, exportId: null }), { action: 'complete', nextFollowupDate: null, nextAction: null, exportId: null });
});

test('invalid actions, versions, state, dates and IDs produce 400s', () => {
  for (const patch of [
    { action: 'send' }, { action: null }, { status: 'archived:applied' }, { version: -1 }, { version: 0.1 },
    { version: '0' }, { nextFollowupDate: 'invalid' }, { nextFollowupDate: 123 }, { nextAction: 'a'.repeat(1001) },
    { nextAction: 'a\0b' }, { commandId: '' }, { exportId: 'not-a-uuid' },
  ]) {
    assert.throws(() => parseApplicationCommand({ action: 'sent', ...patch }), (error: unknown) => error instanceof AgentApiError && error.status === 400);
  }
});

test('continuity errors preserve their reason and HTTP status', async () => {
  const expected = {
    INVALID_COMMAND: 400, INVALID_ID: 400, NOT_FOUND: 404, COMMAND_CONFLICT: 409, FOLLOWUP_CONFLICT: 409,
    FOLLOWUP_VERSION_REQUIRED: 400, ACTION_CLOSED: 409, DATE_REQUIRED: 400, NO_PENDING_ACTION: 409,
    INVALID_EXPORT_ACTION: 400, EXPORT_NOT_AVAILABLE: 404,
  };
  for (const [code, status] of Object.entries(expected)) {
    const response = agentErrorResponse(agentApplicationCommandError(new Error(code)));
    assert.equal(response.status, status, code);
    assert.equal((await response.json()).error.code, code.toLowerCase());
  }
  const unexpected = new Error('unexpected');
  assert.equal(agentApplicationCommandError(unexpected), unexpected);
});

test('timeline pages start at zero and reject invalid or unbounded offsets', () => {
  for (const [value, expected] of [[null, 0], ['0', 0], ['1', 1], ['10000', 10_000]] as const) {
    assert.equal(parseApplicationTimelinePage(value), expected);
  }
  for (const value of ['', '-1', '0.5', 'Infinity', '1e2', '10001']) {
    assert.throws(() => parseApplicationTimelinePage(value), (error: unknown) => error instanceof AgentApiError && error.status === 400);
  }
});
