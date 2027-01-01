import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requireMatchplyToken } from '../mcp/src/client.ts';
import { matchplyToolDefinitions, runMatchplyTool } from '../mcp/src/tools.ts';

const MATCHING_HOY = {
  entity: 'applications',
  name: 'Matching Hoy',
  config: {
    columns: ['score', 'title', 'company', 'status', 'createdAt', 'updatedAt'],
    filters: {
      status: 'interested',
      cv: 'all',
      date: 'custom',
      startDate: '2026-10-31',
      endDate: '2026-10-31',
      followup: 'all',
      excludedStatuses: [],
      columnFilters: [{ column: 'platform', operator: 'equals', value: 'linkedin' }],
    },
    sort: { key: 'updatedAt', direction: 'desc' },
    pageSize: 25,
    grouping: null,
    columnWidths: {},
    actionsIndex: null,
  },
};

function header(init: RequestInit | undefined, name: string) {
  const headers = init?.headers;
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  if (Array.isArray(headers)) return headers.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  const record = headers as Record<string, string>;
  return Object.entries(record).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
}

test('create view posts the Matching Hoy body and turns 409 into a tool error', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const result = await runMatchplyTool('matchply_create_view', MATCHING_HOY, {
    token: 'mp_live_testtoken',
    baseUrl: 'https://matchply.com',
    fetch: async (url, init) => {
      seen = { url: String(url), init: init || {} };
      return new Response(JSON.stringify({ error: { code: 'conflict', message: 'Ya existe una vista con ese nombre.' } }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(seen?.url, 'https://matchply.com/api/v1/agent/views');
  assert.equal(seen?.init.method, 'POST');
  assert.equal(header(seen?.init, 'authorization'), 'Bearer mp_live_testtoken');
  assert.deepEqual(JSON.parse(String(seen?.init.body)), MATCHING_HOY);
  assert.equal(result.isError, true);
  assert.deepEqual(JSON.parse(result.content[0].text), { code: 'conflict', message: 'Ya existe una vista con ese nombre.' });
  assert.equal(result.content[0].text.includes('mp_live_testtoken'), false);
});

test('research tools call the application research route', async () => {
  const offerId = '88d9fa60-677e-48d0-93be-5c2fdd88a468';
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    seen.push({ url: String(url), init: init || {} });
    return new Response(JSON.stringify({ data: { research: null } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const options = { token: 'mp_live_testtoken', baseUrl: 'https://matchply.com', fetch: fetchImpl };
  const triggered = await runMatchplyTool('matchply_trigger_research', { id: offerId, retry: true }, options);
  const loaded = await runMatchplyTool('matchply_get_research', { id: offerId }, options);
  assert.equal(triggered.isError, undefined);
  assert.equal(loaded.isError, undefined);
  assert.equal(seen[0]?.url, `https://matchply.com/api/v1/agent/applications/${offerId}/research`);
  assert.equal(seen[0]?.init.method, 'POST');
  assert.equal(header(seen[0]?.init, 'authorization'), 'Bearer mp_live_testtoken');
  assert.deepEqual(JSON.parse(String(seen[0]?.init.body)), { retry: true });
  assert.equal(seen[1]?.url, `https://matchply.com/api/v1/agent/applications/${offerId}/research`);
  assert.equal(seen[1]?.init.method, 'GET');
  assert.equal(seen[1]?.init.body, undefined);
  assert.equal(header(seen[1]?.init, 'authorization'), 'Bearer mp_live_testtoken');
});

test('a missing API token message does not include a token', () => {
  const result = requireMatchplyToken({} as NodeJS.ProcessEnv);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.message.includes('mp_live_'), false);
    assert.match(result.message, /MATCHPLY_API_TOKEN/);
  }
});

const cvId = 'c0d3fa60-677e-48d0-93be-5c2fdd88a468';
const exportId = 'f7d9fa60-677e-48d0-93be-5c2fdd88a468';
const pdf = Buffer.from('%PDF-1.4\nSynthetic CV export\n%%EOF');
const exported = { exportId, cvId, filename: 'CV.pdf', pageCount: 2, pageBreaks: [700], byteSize: pdf.length, downloadPath: `/api/v1/agent/exports/${exportId}` };

test('delete, command and timeline tools use the expected HTTP methods and annotations', async () => {
  const definitions = matchplyToolDefinitions();
  assert.equal(definitions.find(tool => tool.name === 'matchply_delete_cv')?.annotations.destructiveHint, true);
  assert.equal(definitions.find(tool => tool.name === 'matchply_get_application_timeline')?.annotations.readOnlyHint, true);

  const offerId = '88d9fa60-677e-48d0-93be-5c2fdd88a468';
  const command = { action: 'sent', exportId, commandId: 'aa83cf97-4736-4b68-a955-93d6d483ec72' };
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  const options = { token: 'mp_live_testtoken', baseUrl: 'https://matchply.com', fetch: (async (url, init) => {
    seen.push({ url: String(url), init });
    return Response.json({ data: {} });
  }) as typeof fetch };

  for (const [tool, args] of [
    ['matchply_delete_cv', { id: cvId }],
    ['matchply_application_command', { id: offerId, ...command }],
    ['matchply_get_application_timeline', { id: offerId, page: 0 }],
  ] as const) assert.equal((await runMatchplyTool(tool, args, options)).isError, undefined);

  assert.deepEqual(seen.map(({ url, init }) => [url, init?.method]), [
    [`https://matchply.com/api/v1/agent/cvs/${cvId}`, 'DELETE'],
    [`https://matchply.com/api/v1/agent/applications/${offerId}/command`, 'POST'],
    [`https://matchply.com/api/v1/agent/applications/${offerId}/timeline?page=0`, 'GET'],
  ]);
  assert.deepEqual(JSON.parse(String(seen[1].init?.body)), command);
  assert.ok(seen.every(({ init }) => header(init, 'authorization') === 'Bearer mp_live_testtoken'));
});

test('export without savePath returns metadata and skips the download', async () => {
  const fetchImpl: typeof fetch = async (url, init) => {
    assert.equal(String(url), `https://matchply.com/api/v1/agent/cvs/${cvId}/export`);
    assert.equal(init?.method, 'POST');
    return Response.json({ data: exported });
  };
  const result = await runMatchplyTool('matchply_export_cv_pdf', { id: cvId }, { fetch: fetchImpl, baseUrl: 'https://matchply.com' });
  assert.equal(result.isError, undefined);
  assert.deepEqual(JSON.parse(result.content[0].text), { data: exported });
});

test('export saves exact bytes locally and protects existing files and symlinks', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'matchply-mcp-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const savedPath = join(folder, 'my resume.pdf');
  const { downloadPath, ...metadata } = exported;
  const fetchImpl: typeof fetch = async (url, init) => {
    assert.equal(header(init, 'authorization'), 'Bearer mp_live_testtoken');
    if (init?.method === 'POST') return Response.json({ data: { ...exported, downloadPath: 'https://example.test/untrusted' } });
    assert.equal(String(url), `https://matchply.com${downloadPath}`);
    assert.equal(header(init, 'accept'), 'application/pdf');
    return new Response(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf' } });
  };
  const options = { fetch: fetchImpl, baseUrl: 'https://matchply.com', token: 'mp_live_testtoken' };
  const args = { id: cvId, savePath: savedPath };
  const results = await Promise.all([
    runMatchplyTool('matchply_export_cv_pdf', args, options),
    runMatchplyTool('matchply_export_cv_pdf', args, options),
  ]);
  const success = results.find(result => !result.isError);
  assert.ok(success);
  assert.deepEqual(JSON.parse(success.content[0].text), { ...metadata, savedPath });
  assert.deepEqual(await readFile(savedPath), pdf);
  assert.equal(JSON.parse(results.find(result => result.isError)!.content[0].text).code, 'file_exists');

  const protectedPath = join(folder, 'original.pdf');
  const symlinkPath = join(folder, 'link.pdf');
  await writeFile(protectedPath, 'original');
  await symlink(protectedPath, symlinkPath);
  const blocked = await runMatchplyTool('matchply_export_cv_pdf', { ...args, savePath: symlinkPath }, options);
  assert.equal(JSON.parse(blocked.content[0].text).code, 'file_exists');
  assert.equal(await readFile(protectedPath, 'utf8'), 'original');
  assert.deepEqual((await readdir(folder)).sort(), ['link.pdf', 'my resume.pdf', 'original.pdf']);
});

test('export rejects unsafe paths before requesting a PDF', async () => {
  const options = { fetch: (async () => assert.fail('Unexpected API request')) as typeof fetch };
  for (const savePath of ['relative/file.pdf', '~/../file.pdf', `${tmpdir()}/../file.pdf`, 'file:///tmp/file.pdf', '//server/share/file.pdf', '/tmp/odd\nfile.pdf', '']) {
    const result = await runMatchplyTool('matchply_export_cv_pdf', { id: cvId, savePath }, options);
    assert.equal(result.isError, true);
    assert.equal(JSON.parse(result.content[0].text).code, 'invalid_save_path', savePath);
  }
});

test('a failed or truncated download leaves the destination empty', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'matchply-mcp-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const responses = [
    [Response.json({ error: { code: 'not_found', message: 'Expired' } }, { status: 404 }), 'not_found'],
    [new Response('<html>Error</html>', { headers: { 'content-type': 'text/html' } }), 'invalid_pdf'],
    [new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf' } }), 'invalid_pdf'],
  ] as const;
  for (const [response, code] of responses) {
    const fetchImpl: typeof fetch = async (_url, init) => init?.method === 'POST' ? Response.json({ data: exported }) : response;
    const result = await runMatchplyTool('matchply_export_cv_pdf', { id: cvId, savePath: join(folder, 'new.pdf') }, { fetch: fetchImpl });
    assert.equal(result.isError, true);
    assert.equal(JSON.parse(result.content[0].text).code, code);
  }
  assert.deepEqual(await readdir(folder), []);
});

test('radar tools isolate reads from worker jobs and require a recognized check target', async () => {
  const calls: { url: URL; method: string; body: Record<string, unknown> }[] = [];
  const options = { token: 'mp_live_testtoken', baseUrl: 'https://matchply.com', fetch: (async (url, init) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body ?? '{}')) });
    return Response.json({ data: { ok: true } });
  }) as typeof fetch };
  for (const [tool, input] of [
    ['matchply_search_jobs', { criteria: { role: 'C++', defaults: true }, requestId: cvId }],
    ['matchply_get_job_search', { searchId: cvId, view: 'unchecked', page: 2, sort: 'salary', origin: 'both' }],
    ['matchply_import_job_links', { links: ['https://job.example.test/42'] }],
    ['matchply_check_job_links', { target: 'results', ids: [cvId] }],
    ['matchply_check_job_links', { target: 'applications', ids: [cvId] }],
    ['matchply_save_job_results', { ids: [cvId] }],
    ['matchply_application_insights', { days: 30 }],
    ['matchply_find_employer_boards', { name: 'Telefónica', page: 1 }],
    ['matchply_for_you', {}],
  ] as const) {
    assert.equal((await runMatchplyTool(tool, input, options)).isError, undefined);
    const definition = matchplyToolDefinitions().find(row => row.name === tool);
    assert.ok(definition);
    assert.equal(Boolean(definition.annotations.readOnlyHint), calls.at(-1)?.method === 'GET');
  }
  assert.equal((await runMatchplyTool('matchply_check_job_links', { target: 'other', ids: [cvId] }, options)).isError, true);
  assert.ok(calls.every(call => call.url.pathname === '/api/v1/agent/radar'));
  assert.deepEqual(calls.map(call => call.body.action ?? call.method), ['search', 'GET', 'import', 'verify', 'checkApplications', 'save', 'GET', 'GET', 'GET']);
  assert.deepEqual(calls[0].body, { action: 'search', requestId: cvId, criteria: { role: 'C++', defaults: true } });
  assert.equal(calls[1].url.searchParams.get('view'), 'unchecked');
  assert.equal(calls[1].url.searchParams.get('sort'), 'salary');
  assert.equal(calls[1].url.searchParams.get('origin'), 'both');
  assert.equal(calls[1].url.searchParams.get('page'), '2');
  assert.equal(calls[6].url.searchParams.get('insights'), '30');
  assert.equal(calls[7].url.searchParams.get('directory'), 'Telefónica');
  assert.equal(calls[8].url.searchParams.get('forYou'), '1');
  assert.ok(calls.filter(call => call.method === 'POST').every(call => typeof call.body.requestId === 'string'));
});
