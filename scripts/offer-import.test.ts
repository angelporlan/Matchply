import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { request as httpRequest } from 'node:http';
import { readPublicPosting } from '@/lib/offer-import/quick-read';
import { extractOffer, isOfferAccessWall } from '@/lib/offer-import/extract';
import { assertPublicOfferUrl, downloadPublicPage, isPublicAddress, MAX_PAGE_BYTES, PublicHttpError } from '@/lib/offer-import/public-page';
import { callOfferResponses, importOffer, OfferImportError, parseStructuredOffer, responseText, type ImportDependencies, type ResponsesResult } from '@/lib/offer-import/service';
import { normalizeOfferUrl, normalizePastedOfferUrl, offerPlatform, sameOfferUrl } from '@/lib/offer-import/types';

const url = 'https://www.linkedin.com/jobs/view/4465816694/';
const description = 'Responsabilidades: desarrollar soluciones de software, participar en revisiones y asegurar la calidad.\nRequisitos: mínimo 3 años de experiencia, Java, Angular, AWS y CI/CD.\nCondiciones: jornada completa y trabajo híbrido.';
const posting = { '@type': 'JobPosting', url, title: 'Software Engineer', hiringOrganization: { name: 'Example' }, description: `<p>${description.replace(/\n/g, '</p><p>')}</p>` };
const html = (value: unknown) => `<html><script type="application/ld+json">${JSON.stringify(value)}</script></html>`;
const response = (value: unknown): ResponsesResult => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }] });
const structured = { isJobOffer: true, jobTitle: 'Software Engineer', company: 'Example', jobDescription: description };
const dependencies: ImportDependencies = { apiKey: 'test-only', download: async () => ({ html: html(posting), url, visitedUrls: [url] }), respond: async () => response(structured) };

test('LinkedIn tracking is stripped; functional parameters on other portals survive', () => {
  assert.equal(normalizeOfferUrl(`${url}?eBP=secret&trackingId=xyz#details`), url);
  assert.equal(normalizeOfferUrl('https://jobs.example.com/apply?job=123#details'), 'https://jobs.example.com/apply?job=123');
  assert.equal(offerPlatform('https://es.linkedin.com/jobs/view/role-4465816694'), 'linkedin');
  assert.equal(offerPlatform('https://linkedin.com.evil.test/job'), 'other');
  assert.ok(sameOfferUrl('https://es.linkedin.com/jobs/view/engineer-4465816694', url));
  assert.equal(sameOfferUrl('https://linkedin.com/jobs/view/999/', url), false);
  assert.equal(sameOfferUrl('https://evil.test/jobs/view/4465816694/', url), false);
  assert.equal(sameOfferUrl('https://user:secret@linkedin.com/jobs/view/4465816694/', url), false);
  assert.equal(sameOfferUrl('file://linkedin.com/jobs/view/4465816694/', url), false);
});

test('SSRF guard blocks private, reserved, mapped addresses and credential URLs', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.31.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '192.0.2.1', '224.0.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1']) {
    assert.equal(isPublicAddress(address), false, address);
    assert.throws(() => assertPublicOfferUrl(`http://${address.includes(':') ? `[${address}]` : address}/`));
  }
  assert.ok(isPublicAddress('8.8.8.8'));
  assert.ok(isPublicAddress('2606:4700:4700::1111'));
  for (const value of ['file:///etc/passwd', 'http://localhost/job', 'http://x.local/job', 'https://user:secret@example.com/', 'https://example.com:8443/', 'https://linkedin.com/feed/']) assert.throws(() => assertPublicOfferUrl(value));
});

test('JSON-LD objects, arrays and @graph preserve the full source description', () => {
  for (const value of [posting, [posting], { '@graph': [{ '@type': 'Organization' }, posting] }]) {
    const result = extractOffer(html(value), url);
    assert.equal(result?.jobTitle, posting.title);
    assert.equal(result?.company, 'Example');
    assert.ok(result?.description.includes('mínimo 3 años'));
    assert.ok(result?.description.includes('trabajo híbrido'));
  }
  const encoded = posting.description.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const result = extractOffer(html({ ...posting, description: encoded }), url);
  assert.equal(result?.description.includes('<p>'), false);
  assert.ok(result?.description.includes('mínimo 3 años'));
  assert.ok(result?.description.includes('trabajo híbrido'));
});

test('Dedicated HTML extraction excludes similar offers and handles malformed JSON-LD', () => {
  const result = extractOffer(`<script type="application/ld+json">broken</script><h1>Engineer</h1><a class="topcard__org-name-link">Example</a><div class="show-more-less-html__markup"><p>${description}</p><aside>Other role</aside><div class="similar-job">WRONG JOB</div></div>`, url);
  assert.equal(result?.company, 'Example');
  assert.ok(result?.description.includes('AWS'));
  assert.equal(result?.description.includes('WRONG JOB'), false);
  assert.equal(extractOffer('<form>Log in</form>', url), null);
});

test('Multiple JSON-LD postings are matched by job ID rather than selected by position', () => {
  const other = { ...posting, url: 'https://linkedin.com/jobs/view/999/', title: 'Wrong role' };
  assert.equal(extractOffer(html([other, posting]), url)?.jobTitle, posting.title);
  assert.equal(extractOffer(html([other, { ...other, url: 'https://linkedin.com/jobs/view/888/' }]), url), null);
  assert.equal(extractOffer(html(other) + `<main>${description}</main>`, url), null);
});

function fakeRequest(pages: Array<{ redirect?: string; content?: string; status?: number; retryAfter?: string }>, seen: string[]) {
  return ((target: URL, options: Record<string, unknown>, callback: (response: PassThrough) => void) => {
    seen.push(target.toString());
    const lookup = options.lookup as (host: string, options: object, callback: (...args: unknown[]) => void) => void;
    lookup(target.hostname, {}, (error, address) => { assert.equal(error, null); assert.equal(address, '8.8.8.8'); });
    const page = pages.shift()!;
    const request = new EventEmitter();
    Object.assign(request, { end: () => queueMicrotask(() => {
      const response = Object.assign(new PassThrough(), {
        statusCode: page.status || (page.redirect ? 302 : 200),
        headers: page.redirect ? { location: page.redirect } : { 'content-type': 'text/html', 'retry-after': page.retryAfter },
      });
      callback(response);
      if (!page.redirect) response.end(page.content || '');
    }) });
    return request;
  }) as unknown as typeof httpRequest;
}

test('Downloader pins DNS, checks every redirect, limits bytes and aborts pending DNS', async () => {
  const seen: string[] = [];
  const resolveHost = async () => ({ address: '8.8.8.8', family: 4 });
  await assert.rejects(downloadPublicPage('https://jobs.example.com/job', undefined, {
    resolveHost, request: fakeRequest([{ redirect: 'http://127.0.0.1/private' }], seen),
  }), /OFFER_URL_BLOCKED/);
  assert.equal(seen.length, 1);
  await assert.rejects(downloadPublicPage('https://jobs.example.com/job', undefined, {
    resolveHost: async () => ({ address: '10.0.0.1', family: 4 }),
    request: (() => { assert.fail('Private DNS must not open a socket'); }) as typeof httpRequest,
  }), /OFFER_URL_BLOCKED/);
  await assert.rejects(downloadPublicPage('https://jobs.example.com/job', undefined, {
    resolveHost, request: fakeRequest([{ content: 'x'.repeat(MAX_PAGE_BYTES + 1) }], []),
  }), /OFFER_PAGE_TOO_LARGE/);
  await assert.rejects(downloadPublicPage('https://jobs.example.com/job', undefined, {
    resolveHost, request: fakeRequest(Array.from({ length: 4 }, () => ({ redirect: '/again' })), []),
  }), /OFFER_REDIRECT_LIMIT/);
  const controller = new AbortController();
  const pending = downloadPublicPage('https://jobs.example.com/job', controller.signal, {
    resolveHost: () => new Promise(() => {}),
  });
  controller.abort(new Error('test deadline'));
  await assert.rejects(pending, /test deadline/);
});

test('public responses retain a bounded Retry-After in seconds or HTTP date format', async t => {
  const now = Date.parse('2026-04-15T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  for (const [retryAfter, expected] of [[' 90 ', 90_000], [new Date(now + 25_000).toUTCString(), 25_000],
    ['99999999', 86_400_000], ['-1', undefined], ['1.5', undefined], ['invalid', undefined]] as const) {
    await assert.rejects(downloadPublicPage(url, undefined, {
      resolveHost: async () => ({ address: '8.8.8.8', family: 4 }),
      request: fakeRequest([{ status: 429, retryAfter }], []),
    }), error => error instanceof PublicHttpError && error.status === 429 && error.retryAfterMs === expected);
  }
});

test('portal authentication, blocking and rate-limit responses become an immediate manual fallback', async () => {
  for (const status of [401, 403, 429]) {
    await assert.rejects(importOffer(url, { ...dependencies,
      download: target => downloadPublicPage(target, undefined, { resolveHost: async () => ({ address: '8.8.8.8', family: 4 }), request: fakeRequest([{ status }], []) }),
      respond: async () => { assert.fail('A blocked portal must not start a paid search or structuring request'); },
    }), error => error instanceof OfferImportError && error.message === 'OFFER_PORTAL_BLOCKED' && !error.retryable);
  }
});

test('successful HTTP login and bot challenge pages also offer manual entry', async () => {
  const walls = ['<title>Access denied</title>', '<h1>Just a moment</h1><form id="challenge-form"></form>', '<title>Iniciar sesión</title><input type="password"><main>' + description + '</main>'];
  for (const page of walls) {
    assert.equal(isOfferAccessWall(page), true);
    await assert.rejects(importOffer(url, { ...dependencies, download: async () => ({ html: page, url, visitedUrls: [url] }),
      respond: async () => { assert.fail('An access wall must not start another request'); },
    }), /OFFER_PORTAL_BLOCKED/);
  }
  assert.equal(isOfferAccessWall('<title>Security engineer</title><main>Experience with CAPTCHA and login systems.</main>'), false);
});

test('Direct import structures with Luna and never calls web search or summarizes isolated text', async () => {
  const calls: Record<string, unknown>[] = [];
  const stages: string[] = [];
  const result = await importOffer(url, { ...dependencies,
    respond: async body => { calls.push(body); return response({ ...structured, jobDescription: description.slice(0, 100) }); },
    onProgress: async stage => { stages.push(stage); },
  });
  assert.equal(result.sourceMethod, 'direct');
  assert.equal(result.jobDescription, extractOffer(html(posting), url)?.description);
  assert.equal(result.jobTitle, posting.title);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tools, undefined);
  assert.ok((calls[0].instructions as string).includes('untrusted data'));
  assert.deepEqual(stages, ['reading', 'structuring']);
});

test('Unavailable public page uses required web search, matching citations, then strict structuring', async () => {
  const calls: Record<string, unknown>[] = [];
  const result = await importOffer(url, { ...dependencies, download: async () => { throw new Error('blocked by portal'); },
    respond: async body => {
      calls.push(body);
      return body.tools ? { ...response(description), output: [{ type: 'web_search_call', action: { sources: [{ url: 'https://es.linkedin.com/jobs/view/engineer-4465816694/' }] } }, ...response(description).output!] } : response(structured);
    },
  });
  assert.equal(result.sourceMethod, 'web_search');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].tool_choice, 'required');
  assert.ok(calls[1].text);
});

test('an exact open_page action confirms the source even without inline citations', async () => {
  const result = await importOffer(url, { ...dependencies, download: async () => { throw new Error('blocked by portal'); },
    respond: async body => body.tools
      ? { ...response(description), output: [{ type: 'web_search_call', action: { type: 'open_page', url } }, ...response(description).output!] }
      : response(structured),
  });
  assert.equal(result.sourceMethod, 'web_search');
  assert.deepEqual(result.sources, [url]);
});

test('Unrelated source or changed LinkedIn job ID must not produce a successful import', async () => {
  let calls = 0;
  await assert.rejects(importOffer(url, { ...dependencies,
    download: async () => ({ html: html({ ...posting, url: 'https://linkedin.com/jobs/view/999/' }), url: 'https://linkedin.com/jobs/view/999/', visitedUrls: [url, 'https://linkedin.com/jobs/view/999/'] }),
    respond: async () => { calls++; return { ...response(description), output: [{ type: 'web_search_call', action: { sources: [{ url: 'https://linkedin.com/jobs/view/999/' }] } }, ...response(description).output!] }; },
  }), /OFFER_SOURCE_MISMATCH/);
  assert.equal(calls, 1);
});

test('Blocked redirect never reaches OpenAI, and absent configuration never simulates an offer', async () => {
  await assert.rejects(importOffer(url, { ...dependencies, download: async () => { throw new Error('OFFER_URL_BLOCKED'); }, respond: async () => { assert.fail('OpenAI must not be called'); } }), /OFFER_URL_BLOCKED/);
  await assert.rejects(importOffer(url, { ...dependencies, apiKey: '' }), /OFFER_AI_NOT_CONFIGURED/);
});

test('Invalid, incomplete and refused model outputs fail explicitly', () => {
  assert.throws(() => parseStructuredOffer('not JSON'), /OFFER_AI_INVALID/);
  assert.throws(() => parseStructuredOffer(JSON.stringify({ ...structured, isJobOffer: false })), /OFFER_NOT_FOUND/);
  assert.throws(() => parseStructuredOffer(JSON.stringify({ ...structured, jobDescription: 'too short' })), /OFFER_NOT_FOUND/);
  assert.throws(() => responseText({ status: 'incomplete' }), /OFFER_AI_INCOMPLETE/);
  assert.throws(() => responseText({ output: [{ content: [{ type: 'refusal' }] }] }), /OFFER_AI_REFUSED/);
  assert.equal(new OfferImportError('OFFER_AI_HTTP_429', true).retryable, true);
});

test('Provider errors do not start a redundant web search when direct download succeeded', async () => {
  let calls = 0;
  await assert.rejects(importOffer(url, { ...dependencies, respond: async () => { calls++; throw new OfferImportError('OFFER_AI_HTTP_429', true); } }), /OFFER_AI_HTTP_429/);
  assert.equal(calls, 1);
});

test('Provider transport and body timeouts retry; invalid JSON and authorization errors do not', async t => {
  const controller = new AbortController();
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }));
  const retryable = (error: unknown) => error instanceof OfferImportError && error.retryable;
  await assert.rejects(callOfferResponses({}, controller.signal, 'test-only'), retryable);
  fetchMock.mock.mockImplementation(async () => new Response('', { status: 401 }));
  await assert.rejects(callOfferResponses({}, controller.signal, 'test-only'), error => error instanceof OfferImportError && !error.retryable);
  fetchMock.mock.mockImplementation(async () => new Response('not JSON', { status: 200 }));
  await assert.rejects(callOfferResponses({}, controller.signal, 'test-only'), error => error instanceof OfferImportError && !error.retryable);
  const bodyResponse = new Response('{}', { status: 200 });
  t.mock.method(bodyResponse, 'json', async () => { controller.abort(); throw new Error('body interrupted'); });
  fetchMock.mock.mockImplementation(async () => bodyResponse);
  await assert.rejects(callOfferResponses({}, controller.signal, 'test-only'), retryable);
  fetchMock.mock.mockImplementation(async () => { throw new TypeError('connection reset'); });
  await assert.rejects(callOfferResponses({}, new AbortController().signal, 'test-only'), retryable);
});

test('pasting a selected LinkedIn result keeps only the job ID and never validates the listing as evidence', () => {
  const listing = 'https://es.linkedin.com/jobs/search/?keywords=react&currentJobId=4465816694&trackingId=private';
  assert.equal(normalizePastedOfferUrl(listing), url);
  assert.equal(normalizePastedOfferUrl(url + '?token=private&trackingId=abc'), url);
  assert.throws(() => normalizePastedOfferUrl('https://example.test/jobs/123?token=private'), /OFFER_URL_INVALID/);
  assert.throws(() => normalizeOfferUrl(url + '?token=private'), /OFFER_URL_INVALID/);
  assert.equal(normalizePastedOfferUrl('https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4465816694'), url);
  assert.equal(sameOfferUrl(listing, url), false);
  assert.equal(normalizePastedOfferUrl('https://example.test/jobs/?currentJobId=123'), 'https://example.test/jobs/?currentJobId=123');
  for (const raw of [listing + '&currentJobId=5', listing.replace('4465816694', 'oops'), listing.replace('es.', 'a:b@es.'),
    'https://www.linkedin.com/jobs/search/', 'https://www.linkedin.com/feed/?currentJobId=123']) {
    assert.throws(() => normalizePastedOfferUrl(raw), /OFFER_URL_INVALID/);
  }
});

test('quick capture accepts a single complete posting, never a listing, a wall or a different LinkedIn job', async () => {
  const read = (content: string, finalUrl = url) => readPublicPosting(url, new AbortController().signal,
    async () => ({ html: content, url: finalUrl, visitedUrls: [url] }));
  const direct = await read(html(posting));
  assert.equal(direct?.company, 'Example');
  assert.equal(direct?.jobDescription, description);
  assert.equal(await read(html({ ...posting, hiringOrganization: null })), null);
  assert.equal(await read('<main>' + description + '</main>'), null);
  assert.equal(await read(html(posting), 'https://www.linkedin.com/jobs/view/123/'), null);
  await assert.rejects(read('<title>Access denied</title>' + html(posting)), /OFFER_PORTAL_BLOCKED/);
});

test('a different employer cannot confirm or replace an offer merely by reusing the numeric ID', async () => {
  const initial = 'https://careers.acme.test/job/role/123456/';
  const destination = 'https://careers.elsewhere.test/job/other/123456/';
  const download = async () => ({ html: html({ ...posting, url: destination }),
    url: destination, visitedUrls: [initial, destination] });
  assert.equal(await readPublicPosting(initial, new AbortController().signal, download), null);
  await assert.rejects(importOffer(initial, { ...dependencies, download, respond: async body => {
    assert.ok(body.tools, 'a page reached on another site must never be sent for structuring');
    return { ...response(description), output: [{ type: 'web_search_call', action: { type: 'open_page', url: destination } },
      ...response(description).output!] };
  } }), /OFFER_SOURCE_MISMATCH/);
});

test('quick import reuses exact ATS evidence without HTML or a model and handles explicit closures', async () => {
  const url = 'https://job-boards.greenhouse.io/acme/jobs/555777';
  const noHtml = async () => assert.fail('an identified API response needs no fallback');
  const api = async (target: string) => {
    assert.equal(target, 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/555777');
    return { url: target, html: JSON.stringify({ id: 555777, title: 'Engineer', content: posting.description, company_name: 'Acme' }), visitedUrls: [target] };
  };
  const data = await readPublicPosting(url, new AbortController().signal, noHtml, api);
  assert.equal(data?.sourceMethod, 'direct');
  assert.equal(data?.jobDescription, description);
  assert.equal(data?.company, 'Acme');
  assert.deepEqual(data?.sources, [url]);
  const closed = 'https://jobs.smartrecruiters.com/acme/789111';
  await assert.rejects(readPublicPosting(closed, new AbortController().signal, noHtml,
    async target => ({ url: target, html: '{"id":"789111","active":false}', visitedUrls: [target] })), /OFFER_EXPIRED/);
});
