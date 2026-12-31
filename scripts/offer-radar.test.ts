import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { request as httpRequest } from 'node:http';
import { PassThrough } from 'node:stream';
import { discoveryIdentity, discoveryUrl } from '@/lib/offer-import/identity';
import { downloadInfoJobs, downloadMapDetails, downloadMapPage, downloadWorkdayPage, PublicHttpError } from '@/lib/offer-import/public-page';
import { boardsFor, parseBoard, STARTER_SOURCES } from '@/lib/offer-radar/boards';
import { parseCriteria, parseTask } from '@/lib/offer-radar/criteria';
import { detailEndpoint } from '@/lib/offer-radar/detail-api';
import { parseFeed } from '@/lib/offer-radar/feeds';
import { listingKey, shortlist, signature, titleMatches } from '@/lib/offer-radar/filter';
import { infoJobsDetail, infoJobsId, infoJobsPosting, searchInfoJobs } from '@/lib/offer-radar/infojobs';
import { JOPPY_INDEX, joppyCompanies, joppyJobs } from '@/lib/offer-radar/joppy';
import { deadlinePassed, inspectOffer, inspectPage } from '@/lib/offer-radar/liveness';
import { expandMapCards, mapFilters, parseMap, searchMap } from '@/lib/offer-radar/map';
import { paced } from '@/lib/offer-radar/net';
import { asDate, posting, salaryRange } from '@/lib/offer-radar/posting';
import { linkedInAlertLinks, receiptBatches, receiptLinks } from '@/lib/offer-radar/receipt';
import { readBoard, scanOffers } from '@/lib/offer-radar/scan';
import { tecnoFeed, tecnoPosting } from '@/lib/offer-radar/tecnoempleo';
import { defaultCriteria, MAX_RESULTS, type RadarCard } from '@/lib/offer-radar/types';
import { workAuthorizationQuotes } from '@/lib/offer-radar/work-authorization';
import { workdayCountry, workdayDate } from '@/lib/offer-radar/workday';

const date = new Date('2026-04-15T12:00:00Z');
test('cancelling a queued check returns immediately without letting the next request overtake the current one', async () => {
  const host = 'slow.example.test';
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const first = paced(host, signal, async () => { events.push('first'); await gate; events.push('done'); }, 0);
  const controller = new AbortController();
  const cancelled = paced(host, controller.signal, async () => { events.push('cancelled'); }, 0);
  const next = paced(host, signal, async () => { events.push('last'); }, 0);
  controller.abort();
  try {
    await assert.rejects(cancelled, { name: 'AbortError' });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['first']);
  } finally { release(); }
  await Promise.all([first, next]);
  assert.deepEqual(events, ['first', 'done', 'last']);
});
const signal = new AbortController().signal;
test('rate limits pause only the affected portal, including already queued reads, until its original deadline', async t => {
  let now = date.getTime();
  t.mock.method(Date, 'now', () => now);
  for (const [status, after, duration] of [[429, 120_000, 120_000], [429, undefined, 60_000], [503, 8000, 8000]] as const) {
    const host = 'limited-' + duration + '.test';
    let calls = 0;
    const read = async () => ++calls;
    const limited = paced(host, signal, async () => { throw new PublicHttpError(status, false, after); });
    const queued = paced(host, signal, read);
    await Promise.all([assert.rejects(limited, { status }), assert.rejects(queued, { status })]);
    assert.equal(await paced('other-' + duration + '.test', signal, read), 1);
    now += duration - 1;
    await assert.rejects(paced(host, signal, read), { status, retryAfterMs: 1 });
    assert.equal(calls, 1);
    now++;
    assert.equal(await paced(host, signal, read), 2);
  }
});
const base = 'https://jobs.example.test/vacancies/456';
const page = (html: string, url = base) => ({ url, html, visitedUrls: [url] });
const desc = 'Build accessible websites in TypeScript. Coordinate product delivery and work with the engineering team every week.';
const title = 'Software Engineer';
const company = 'Acme';
const raw = { title, company, url: base, location: 'Málaga' };
const card = (extra: Partial<RadarCard> = {}) => ({ ...posting(raw)!, ...extra });
const board = (url: string) => parseBoard({ name: company, url });
const match = (items: RadarCard[], criteria: object) => shortlist(items, parseCriteria(criteria), date).items;
const asMcp = (body: object) => JSON.stringify({ result: { structuredContent: body } });
const uid = 'jc_' + '1'.repeat(24);
const offer = { id: uid, title, employer: { name: company }, url: base, locations: ['Berlin'], countries: ['DE'], more_locations: true };
const ij = '8e55718e6d4282979b59a20017186d';
const ijUrl = 'https://www.infojobs.net/madrid/programador/of-i' + ij;
const ijRow = { title, id: ij, link: ijUrl, city: 'Madrid', author: { name: company }, workDay: { value: 'Completa' },
  teleworking: { value: 'Solo teletrabajo' }, salaryMin: { value: '30.000 €' }, salaryMax: { value: '55.000 €' },
  salaryPeriod: { value: 'Bruto/año' }, published: '2026-04-10' };

test('only explicit public search fields are accepted and a real source is required', () => {
  assert.deepEqual(parseCriteria({}), defaultCriteria);
  assert.equal(parseCriteria({ role: '  C#   .NET ', country: 'es' }).role, 'C# .NET');
  for (const data of [null, [], { cv: 'private' }, { role: 'a@b.test' }, { role: ', ,' }, { role: 'a, b, c, d, e' },
    { useMap: true }, { mapSuggestions: true, role: 'foo' }, { remoteRegions: true, country: 'ES' },
    { useMap: true, role: 'qa', remoteRegions: true, country: 'ES', workplace: 'hybrid' },
    { country: 'ESP' }, { employers: 'https://example.test' }, { location: '123-123-123' },
    { salaryMin: -1 }, { contract: 'volunteer' }, { perCompany: 1.2 }, { defaults: false },
    { useInfoJobs: true, role: 'qa', country: 'FR' }, { useInfoJobs: true }]) {
    assert.throws(() => parseCriteria(data), /RADAR_/);
  }
  assert.throws(() => parseTask({ action: 'save', requestId: randomUUID(), ids: Array(11).fill(randomUUID()) }), /RADAR_LIMIT/);
  assert.throws(() => parseTask({ action: 'search', requestId: randomUUID(), criteria: {}, continueFrom: 'not-an-id' }), /RADAR_INVALID/);
  assert.throws(() => parseTask(null), /RADAR_INVALID/);
});

test('LinkedIn alert extraction retains only public canonical job IDs, never email content or trackers', () => {
  const input = 'Hello private@example.test\n<a href=3D"https://www.linkedin.com/comm/jobs/vi=\r\new/123456789?token=3Dabc">job</a>\\n' +
    'https://es.linkedin.com/jobs/view/developer-123456789/ https://linkedin.com/jobs/view/987654321?trk=alert ' +
    'https://linkedin.com.example.test/jobs/view/55555555 https://tracking.test/go?url=https://linkedin.com/jobs/view/7777777 ' +
    'https://www.linkedin.com/in/me/ https://user:pass@linkedin.com/jobs/view/6666666';
  assert.deepEqual(linkedInAlertLinks(input), ['https://www.linkedin.com/jobs/view/123456789/', 'https://www.linkedin.com/jobs/view/987654321/']);
  assert.deepEqual(linkedInAlertLinks('https://www.linkedin.com/feed/ https://evil.test/jobs/view/12345678'), []);
  assert.throws(() => linkedInAlertLinks(Array.from({ length: 101 }, (_, i) => 'https://www.linkedin.com/jobs/view/' + (1234567 + i)).join('\n')), /RADAR_LIMIT/);
});

test('scan receipts are parsed locally, stripped of private data and checked again at the server boundary', () => {
  const links = receiptLinks(JSON.stringify({ version: 'careerops.scan.receipt@1', added_urls: [base, base + '#apply'], private: 'do not copy' }));
  assert.deepEqual(links, [base]);
  assert.deepEqual(receiptLinks(base + '\n' + base), links);
  assert.throws(() => receiptLinks('{"added_urls":[]}'), /RADAR_INVALID/);
  assert.throws(() => receiptLinks('x'.repeat(2 * 1024 * 1024 + 1)), /RADAR_FILE_LIMIT/);
  assert.throws(() => receiptLinks('é'.repeat(1024 * 1024 + 1)), /RADAR_FILE_LIMIT/);
  for (const link of ['javascript:evil', 'https://a:b@jobs.test/1', base + '?accessToken=1', base + '?%74oken=1',
    base + '?X-Amz-Signature=a', base + '?api_key=123', base + '?PASSword=abc']) {
    assert.throws(() => receiptLinks(link), /RADAR_SOURCE/);
    assert.throws(() => parseTask({ action: 'import', requestId: randomUUID(), links: [link] }), /RADAR_SOURCE/);
    assert.equal(posting({ ...raw, url: link }), null);
  }
  assert.throws(() => parseTask({ action: 'import', requestId: randomUUID(), links: ['http://127.0.0.1/job/1'] }), /RADAR_SOURCE/);
  assert.equal(discoveryUrl(base + '?id=4&utm_source=x#apply'), base + '?id=4');
});

test('large receipts are split locally after deduplication and the worker still admits at most 100 URLs', () => {
  const many = Array.from({ length: 205 }, (_, i) => base + '?id=' + i);
  const batches = receiptBatches(JSON.stringify({ version: 'careerops.scan.receipt@1',
    added_urls: [many[0] + '&utm_source=private', ...many, many[0] + '#same'], email: 'private@example.test' }));
  assert.deepEqual(batches.map(batch => batch.length), [100, 100, 5]);
  assert.deepEqual(batches.flat(), many);
  assert.doesNotMatch(JSON.stringify(batches), /private/);
  assert.throws(() => parseTask({ action: 'import', requestId: randomUUID(), links: many }), /RADAR_LIMIT/);
  assert.throws(() => receiptLinks('[]'), /RADAR_EMPTY_FILE/);
  assert.throws(() => receiptLinks(Array.from({ length: 5001 }, (_, i) => base + '/' + i).join('\n')), /RADAR_FILE_LIMIT/);
  assert.deepEqual(receiptLinks(['https://job-boards.greenhouse.io/acme/jobs/789123',
    'https://boards.greenhouse.io/acme/jobs/789123?gh_src=tracking'].join('\n')), ['https://job-boards.greenhouse.io/acme/jobs/789123']);
});

test('public boards are normalized onto fixed endpoints with no arbitrary method or query', () => {
  assert.equal(boardsFor(STARTER_SOURCES, true).length, STARTER_SOURCES.length);
  assert.equal(board('https://boards.eu.greenhouse.io/acme').endpoint, 'https://boards-api.greenhouse.io/v1/boards/acme/jobs');
  assert.equal(board('https://jobs.eu.lever.co/Acme').endpoint, 'https://api.eu.lever.co/v0/postings/Acme?mode=json');
  assert.equal(board('https://acme.wd3.myworkdayjobs.com/en-US/Careers').endpoint, 'https://acme.wd3.myworkdayjobs.com/wday/cxs/acme/Careers/jobs');
  for (const url of ['http://careers.test/', 'https://127.0.0.1', 'https://foo.local/', 'https://example.test/path?x=5',
    'https://example.test/account', 'https://example.test/careers#test', 'https://user:pass@example.test/jobs']) {
    assert.throws(() => board(url), /RADAR_SOURCE/);
  }
  assert.throws(() => downloadWorkdayPage('https://example.test/wday/cxs/acme/Site/jobs', 0, signal));
  assert.throws(() => downloadMapPage({ cv: 'never' }, signal), /MAP_INVALID_FILTER/);
  assert.throws(() => downloadMapDetails(['wrong'], signal), /MAP_INVALID_ID/);
});

test('regional boards follow the country selection and remain individually searchable', () => {
  const cisco = STARTER_SOURCES.find(source => source.name === 'Cisco')!;
  const spanish = boardsFor([], true, '', 'ES');
  const other = boardsFor([], true, '', 'PT');
  assert.ok(spanish.some(b => b.name === 'Cisco'));
  assert.ok(!other.some(b => b.name === 'Cisco'));
  assert.equal(boardsFor([cisco], true, '', 'ES').length, spanish.length);
  assert.equal(boardsFor([cisco], false, '', 'PT').length, 1);
  assert.equal(boardsFor([], false, '', 'ES').length, 0);
});

test('posting keys recognize supported alternate URLs without collapsing different tenants or functional parameters', () => {
  for (const [left, right] of [
    ['https://boards.greenhouse.io/acme/jobs/587211', 'https://job-boards.greenhouse.io/acme/jobs/587211?gh_jid=587211&gh_src=tracking'],
    ['https://jobs.elastic.co/jobs?gh_jid=9123456&gh_jid=9123456', 'https://job-boards.greenhouse.io/elastic/jobs/9123456'],
    ['https://apply.workable.com/j/1234ABCD', 'https://apply.workable.com/acme/j/1234ABCD/apply/'],
    ['https://jobs.smartrecruiters.com/A/1234567-test', 'https://jobs.smartrecruiters.com/A/1234567'],
    ['https://join.com/companies/acme/1234567-a', 'https://join.com/companies/acme/1234567'],
    [ijUrl, 'https://www.infojobs.net/other/of-i' + ij],
  ]) assert.equal(discoveryIdentity(left), discoveryIdentity(right));
  assert.notEqual(discoveryIdentity(base + '?id=2'), discoveryIdentity(base + '?id=3'));
  assert.notEqual(discoveryIdentity('https://boards.greenhouse.io/acme/jobs/1234'), discoveryIdentity('https://boards.greenhouse.io/foo/jobs/1234'));
  assert.notEqual(discoveryIdentity('https://jobs.elastic.co/jobs?gh_jid=1&gh_jid=2'), discoveryIdentity('https://jobs.elastic.co/jobs?gh_jid=1'));
});

test('Personio, Factorial and Tecnoempleo deduplicate equivalent Map and direct links only', () => {
  for (const [direct, alias] of [
    ['https://acme.jobs.personio.de/job/1234567', 'https://acme.jobs.personio.de/job/1234567/apply?language=es'],
    ['https://acme.factorial.com/job_posting/engineer-1234567', 'https://acme.factorial.com/apply/engineer-1234567'],
    ['https://www.tecnoempleo.com/qa/sql/rf-1234567', 'https://tecnoempleo.com/other/rf-1234567/'],
  ]) {
    const variant = alias.replace('1234567', '1234568');
    const merged = shortlist([card({ url: alias, source: 'map' }), card({ url: direct }), card({ url: variant })],
      parseCriteria({ role: 'software' }), date);
    assert.deepEqual(merged.items.map(row => row.url).sort(), [direct, variant].sort());
    assert.equal(merged.duplicates, 1);
    assert.deepEqual(merged.overlap, new Set([listingKey(direct)]));
    assert.equal(receiptLinks([direct, alias, variant].join('\n')).length, 2);
    assert.notEqual(discoveryIdentity(alias + (alias.includes('?') ? '&' : '?') + 'id=4'), discoveryIdentity(direct));
    if (alias.includes('acme')) assert.notEqual(discoveryIdentity(alias.replace('acme', 'other')), discoveryIdentity(direct));
  }
  const personio = 'https://acme.jobs.personio.de/job/1234567';
  assert.notEqual(discoveryIdentity(personio + '?language=es&language=de'), discoveryIdentity(personio));
});

test('Workday locale and application URLs identify one posting, without merging sites or requisition variants', () => {
  const root = 'https://acme.wd1.myworkdayjobs.com';
  const path = '/External/job/Madrid/Engineer_R0155';
  const detail = root + path;
  const apply = root + '/es-ES' + path + '/apply/?source=linkedin';
  assert.equal(discoveryIdentity(detail), discoveryIdentity(apply));
  assert.equal(receiptLinks(detail + '\n' + apply).length, 1);
  for (const other of [detail.replace('External', 'Other'), detail.replace('Madrid', 'Rome'),
    detail.replace('acme', 'different'), detail + '-1', detail + '?id=42']) {
    assert.notEqual(discoveryIdentity(other), discoveryIdentity(apply));
  }
  const api = detailEndpoint(new URL(apply));
  assert.equal(api?.url, root + '/wday/cxs/acme' + path);
  assert.equal(api?.parse({ jobPostingInfo: { jobReqId: 'R0155', title, canApply: true } })?.title, title);
  assert.equal(api?.parse({ jobPostingInfo: { jobReqId: 'R0155', title } }), null);
  assert.equal(api?.parse({ jobPostingInfo: { jobReqId: 'R015', title, canApply: true } }), null);
  assert.equal(detailEndpoint(new URL(detail.replace('Engineer', '%2fEngineer'))), null);
});

test('Workday validates the exact posting URL before trusting canApply for a numbered copy', async () => {
  const url = 'https://acme.wd1.myworkdayjobs.com/External/job/Madrid/Engineer_2026-1168-2';
  const job = { title, jobDescription: desc, jobReqId: '2026-1168', externalUrl: url, canApply: true };
  const check = (fields: object) => inspectOffer(url, { now: date,
    api: async () => page(JSON.stringify({ jobPostingInfo: { ...job, ...fields } })),
    page: async () => page(jobHtml(), url) });
  assert.equal((await check({})).check.reason, 'api');
  assert.equal((await check({ canApply: false })).check.status, 'expired');
  assert.equal((await check({ canApply: 'false' })).check.status, 'unknown');
  for (const fields of [{ jobReqId: '2026' }, { externalUrl: undefined },
    { externalUrl: url.slice(0, -1) + '1' }, { externalUrl: url.replace('Madrid', 'Lisbon') },
    { externalUrl: url.replace('acme', 'another'), canApply: false }]) {
    assert.equal((await check(fields)).check.status, 'unknown');
  }
});

test('title, employer, exclusion, geography and remote matching use only stated evidence', () => {
  assert.equal(titleMatches('Sr. Back-end Developer · Node.js', 'nodejs backend'), true);
  assert.equal(titleMatches('C# Engineer', 'C++'), false);
  assert.equal(titleMatches('JavaScript', 'java'), false);
  const items = [card({ company: 'Ácme Data' })];
  assert.equal(match(items, { employers: 'Acme, Other', location: 'malaga', country: 'ES' }).length, 1);
  assert.equal(match(items, { employers: 'Ac' }).length, 0);
  assert.equal(match(items, { exclude: 'data' }).length, 0);
  assert.equal(match(items, { workplace: 'remote' }).length, 0);
  assert.equal(match([card({ location: 'Santiago de Compostela' })], { country: 'DE' }).length, 0);
  assert.equal(match([card({ location: 'Valencia, Venezuela' })], { country: 'ES' }).length, 0);
  const broad = { role: 'programador', useMap: true, mapSuggestions: true, country: 'ES', remoteRegions: true };
  const remote = card({ source: 'map', countries: ['DE'], remoteRegion: true, workplace: 'remote' });
  assert.equal(match([remote], broad).length, 1);
  for (const change of [{ remoteRegions: false }, { mapSuggestions: false }, { exclude: 'engineer' }, { employers: 'other' }]) {
    assert.equal(match([remote], { ...broad, ...change }).length, 0);
  }
  assert.equal(match([{ ...remote, source: 'direct' }], broad).length, 0);
});

test('workplace filters separate role names, partial telework and explicit modality tags', () => {
  for (const title of ['Remote Sensing Engineer', 'Remote Control Technician', 'Hybrid Cloud Architect',
    'Office Manager', 'Jefe de oficina', 'QA - No remote', 'Técnico de soporte remoto a clientes']) {
    assert.equal(posting({ ...raw, title })?.workplace, null, title);
  }
  for (const title of ['QA (Remote, EMEA)', 'QA · 100% remoto', 'QA [Remote]', 'QA – Remote Spain', 'QA en remoto']) {
    assert.equal(posting({ ...raw, title })?.workplace, 'remote', title);
  }
  assert.equal(posting({ ...raw, title: 'Hybrid Cloud Architect', location: 'Remote, Spain' })?.workplace, 'remote');
  assert.equal(posting({ ...raw, title: 'QA (Remote)', workplace: 'on-site' })?.workplace, 'onsite');
  assert.equal(posting({ ...raw, title: 'QA (Híbrido)' })?.workplace, 'hybrid');
  for (const workplace of ['Partially remote', '50 % de teletrabajo', 'Remoto 30%', 'teletrabajo parcial']) {
    const item = posting({ ...raw, workplace })!;
    assert.equal(item.workplace, 'hybrid');
    assert.deepEqual(match([item], { workplace: 'remote' }), []);
  }
  assert.equal(posting({ ...raw, workplace: '0% remote' })?.workplace, null);
});

test('hard dates, currency, duplicates, reposts and per-company caps apply before publication', () => {
  const old = card({ publishedAt: '2026-04-08' });
  const recent = card({ url: base + '/new', publishedAt: '2026-04-14', annualMaxEur: 60000 });
  assert.equal(asDate('2026-02-31'), null);
  assert.equal(asDate('yesterday'), null);
  assert.equal(salaryRange(10, 55, 'USD', true).annualMaxEur, null);
  assert.equal(salaryRange(10, 55, 'EUR', false).annualMaxEur, null);
  assert.deepEqual(match([old, recent, card()], { salaryMin: 55000, postedDays: 3 }), [recent]);
  assert.equal(match([card({ closingDate: '2026-04-14' })], {}).length, 0);
  const atNoon = posting({ ...raw, closingDate: '2026-04-15T14:00:00+02:00' })!;
  assert.equal(atNoon.closingAt, date.toISOString());
  assert.equal(match([atNoon], {}).length, 0);
  assert.equal(match([posting({ ...raw, closingDate: '2026-04-15' })!], {}).length, 1);
  assert.equal(signature(old), signature(recent));
  const result = shortlist([{ ...old, source: 'map' }, old, recent], parseCriteria({ perCompany: 1 }), date);
  assert.deepEqual(result.items, [recent]);
  assert.equal(result.duplicates, 1);
  assert.equal(result.held, 1);
  assert.equal(match([{ ...old, source: 'map' }, old], {})[0].source, 'direct');
  assert.deepEqual(shortlist([old, { ...old, source: 'map' }], defaultCriteria, date).overlap, new Set([listingKey(old.url)]));
  assert.equal(shortlist([old, old], defaultCriteria, date).overlap, undefined);
  const batch = Array.from({ length: MAX_RESULTS + 3 }, (_, n) => ({ ...old, url: base + '/' + n }));
  assert.equal(shortlist(batch, defaultCriteria, date).held, 3);
});

test('native APIs map only public cards, including money, location and contract', () => {
  const ashby = parseFeed(board('https://jobs.ashbyhq.com/acme'), JSON.stringify({ jobs: [
    { title, jobUrl: base, isListed: false },
    { title, jobUrl: base, descriptionPlain: 'NEVER IN LIST', workplaceType: 'Hybrid', employmentType: 'FullTime',
      address: { postalAddress: { addressCountry: 'ES' } }, compensation: { summaryComponents: [
        { compensationType: 'Salary', interval: '1 YEAR', minValue: 35000, maxValue: 65000, currencyCode: 'EUR' },
      ] } },
  ] }));
  assert.equal(ashby.items.length, 1);
  assert.equal(ashby.items[0].annualMaxEur, 65000);
  assert.equal(ashby.items[0].contract, 'full_time');
  assert.equal(ashby.items[0].workplace, 'hybrid');
  assert.deepEqual(ashby.items[0].countries, ['ES']);
  assert.doesNotMatch(JSON.stringify(ashby), /NEVER IN LIST/);
  const cases: Array<[string, string, unknown]> = [
    ['Greenhouse', 'job-boards.greenhouse.io/acme', { jobs: [{ title, absolute_url: base }] }],
    ['Lever', 'jobs.lever.co/acme', [{ text: title, hostedUrl: base }]],
    ['Recruitee', 'acme.recruitee.com', { offers: [{ title, careers_url: base, status: 'published' }, { title, careers_url: base, status: 'draft' }] }],
    ['Workable', 'apply.workable.com/acme', { jobs: [{ title, shortlink: base }] }],
    ['SmartRecruiters', 'careers.smartrecruiters.com/acme', { content: [{ name: title, id: '123456' }, { name: title, id: '23456', visibility: 'INTERNAL' }] }],
    ['BambooHR', 'acme.bamboohr.com', { result: [{ jobOpeningName: title, id: 123 }] }],
    ['Workday', 'acme.wd1.myworkdayjobs.com/External', { jobPostings: [{ title, externalPath: '/job/Engineer_R0155' }, { title, externalPath: '/other' }] }],
    ['Manfred', 'www.getmanfred.com', [{ position: title, company: { name: company }, status: 'ACTIVE', id: 1, slug: 'developer' }]],
    ['Pinpoint', 'jobs.example.test/en/postings.json', { data: [{ title, url: base }, { title, url: 'https://other.example.test/job' }] }],
  ];
  for (const [provider, path, data] of cases) {
    const feed = parseFeed(board('https://' + path), JSON.stringify(data));
    assert.deepEqual(feed.items.map(item => [item.title, item.provider]), [[title, provider]], provider);
  }
  assert.throws(() => parseFeed(board('https://jobs.ashbyhq.com/acme'), '{"unavailable":true}'), /RADAR_FEED_FORMAT/);
});

test('Spanish and international careers pages stay on the employer host and preserve location', () => {
  const cases = [
    ['Factorial', 'acme.factorial.com', '<div data-job-postings-url="/job_posting/12" data-location-key="city:Madrid"><span><div>QA</div></span></div>'],
    ['Viterbit', 'acme.viterbit.site', '<div class="kt-widget4__info"><a href="/qa-1" class="vb-job-title">QA</a><p><i class="la-map-marker"></i>Madrid</p></div>'],
    ['Bizneo', 'jobs.acme.test/jobs', '<a class="job-card" href="/jobs/qa"><b class="title">QA</b><div class="details"><span class="aggregation">IT</span><span>Madrid</span><span>Híbrido</span></div></a>'],
    ['Jobvite', 'jobs.jobvite.com/acme', '<table><tr><td class="jv-job-list-name"><a href="/acme/job/foo">QA</a></td><td class="jv-job-list-location">Madrid</td></tr></table>'],
    ['JazzHR', 'acme.applytojob.com/apply', '<div><div><a class="resumator-job-title-link" href="/apply/x/QA">QA</a></div><p><b class="resumator-job-location">Location:</b> Madrid</p></div>'],
    ['SuccessFactors', 'work.example.test/search/', '<table><tr class="data-row"><td><a href="/job/qa/12345" class="jobTitle-link">QA</a><a href="/job/qa/12345" class="jobTitle-link">QA</a><span class="jobLocation">Madrid</span></td></tr></table>'],
    ['Trakstar', 'acme.hire.trakstar.com', '<div class="js-careers-page-job-list-item" data-href="/jobs/qa"><a class="js-job-list-opening-name">QA</a><p class="js-job-list-opening-loc">Madrid</p></div>'],
    ['JobPosting', 'work.example.test/careers', '<script type="application/ld+json">[{"@type":"JobPosting","title":"QA","url":"/job/qa","jobLocation":{"address":{"addressLocality":"Madrid"}}},{"@type":"JobPosting","title":"Fake","url":"https://external.test/jobs/101"}]</script>'],
  ];
  for (const [provider, path, body] of cases) {
    const feed = parseFeed(board('https://' + path), body);
    assert.deepEqual(feed.items.map(item => [item.title, item.provider, item.location]), [['QA', provider, 'Madrid']], provider);
  }
  assert.throws(() => parseFeed(board('https://jobs.acme.test/'), '<title>Access Denied</title>'), /OFFER_PORTAL_BLOCKED/);
  const personio = parseFeed(board('https://acme.jobs.personio.de/'), '<workzag-jobs><position><name>Developer</name><id>1735</id><office>Madrid</office><schedule>full-time</schedule></position></workzag-jobs>');
  assert.equal(personio.items[0].contract, 'full_time');
  const tt = parseFeed(board('https://acme.teamtailor.com/jobs.rss'), '<rss><channel><item><title>QA</title><link>https://jobs.test/jobs/33</link><remoteStatus>fully</remoteStatus><tt:location><tt:city>Madrid</tt:city></tt:location></item></channel></rss>');
  assert.equal(tt.items[0].location, 'Madrid');
  assert.equal(tt.items[0].workplace, 'remote');
});

test('Tecnoempleo selects a known province code and never guesses a currency or period', () => {
  const feed = tecnoFeed('madrid');
  assert.equal(new URL(feed).searchParams.get('pr'), ',263,');
  assert.equal(tecnoFeed('non-public free text'), tecnoFeed(''));
  const link = 'https://www.tecnoempleo.com/qa/rf-123abc';
  const text = '<b>Empresa:</b> Acme<br><b>Provincia:</b> Teletrabajo/Remoto<br><b>Salario:</b> 30000 € - 45000 € Bruto/año';
  const result = tecnoPosting(feed, title, link, 'Wed, 15 Apr 2026 10:00:00 GMT', text)!;
  assert.equal(result.annualMaxEur, 45000);
  assert.equal(result.location, 'Madrid');
  assert.equal(result.publishedAt, '2026-04-15');
  assert.equal(result.workplace, 'remote');
  assert.equal(tecnoPosting(feed, title, link, '', text.replace('/año', '/mes'))?.annualMaxEur, null);
  assert.equal(tecnoPosting(feed, title, base, '', text), null);
});

test('Amazon Spain keeps verified country, dates and job identity across pages and both official domains', async () => {
  const source = board('https://www.amazon.jobs/es/search');
  const job = { title, company_name: 'Amazon Spain', id_icims: '12345678', job_path: '/en/jobs/12345678/engineer',
    posted_date: 'April  4, 2026', job_schedule_type: 'full-time', description: '<p>' + desc + '</p>',
    basic_qualifications: '<ul><li>Python</li></ul>', url_next_step: 'https://other.example.test',
    locations: ['malformed', JSON.stringify({ city: 'Madrid', countryIso2a: 'ES', type: 'VIRTUAL' })] };
  const second = { ...job, id_icims: 12345679, job_path: '/en/jobs/12345679/manager', posted_date: 'February 31, 2026',
    locations: [...job.locations, { city: 'Paris', countryIso2a: 'FR', type: 'ONSITE' }] };
  const offsets: string[] = [];
  const result = await readBoard(source, signal, { read: async raw => {
    const url = new URL(raw);
    assert.equal(url.origin, 'https://www.amazon.jobs');
    assert.equal(url.searchParams.get('normalized_country_code[]'), 'ESP');
    offsets.push(url.searchParams.get('offset')!);
    return page(JSON.stringify({ hits: 101, jobs: offsets.length === 1 ? [job] : [second] }));
  } });
  assert.deepEqual(offsets, ['0', '100']);
  const [first, mixed] = result.items;
  assert.equal(first.publishedAt, '2026-04-04');
  assert.equal(first.contract, 'full_time');
  assert.equal(first.workplace, 'remote');
  assert.equal(mixed.publishedAt, null);
  assert.equal(mixed.workplace, null);
  assert.deepEqual(mixed.countries, ['ES', 'FR']);
  assert.equal(first.url, 'https://atoz.amazon/en-us/jobs/job/12345678');
  assert.doesNotMatch(JSON.stringify(first), /other.example|Python|qualifications/);
  assert.equal(discoveryIdentity(first.url), discoveryIdentity('https://www.amazon.jobs' + job.job_path));
  assert.notEqual(discoveryIdentity(first.url), discoveryIdentity('https://amazon.jobs.example.test' + job.job_path));
  const api = detailEndpoint(new URL(first.url))!;
  assert.equal(new URL(api.url).searchParams.get('base_query'), job.id_icims);
  assert.equal(api.parse({ jobs: [second, { ...job, job_path: second.job_path }] }), null);
  assert.match(api.parse({ jobs: [second, job] })!.description, /Python/);
  assert.equal(parseFeed(source, JSON.stringify({ jobs: [
    { ...job, locations: [], country_code: 'USA' }, { ...job, job_path: '//elsewhere.test/jobs/12345678' },
  ] })).items.length, 0);
  assert.throws(() => parseFeed(source, '{"jobs":[],"error":"Invalid request"}'), /RADAR_FEED_FORMAT/);
});

test('SuccessFactors matches the requisition on a Spanish application button and parses localized listing dates', () => {
  const source = board('https://jobs.telefonica.com/search/');
  const html = '<table><tr class="data-row"><td><a href="/job/Madrid-Engineer/123456/" class="jobTitle-link">Engineer</a>' +
    '<span class="jobLocation">Madrid, ES</span><span class="jobDate">3 abr 2026</span></td></tr></table>';
  const [item] = parseFeed(source, html).items;
  assert.deepEqual(item.countries, ['ES']);
  assert.equal(item.publishedAt, '2026-04-03');
  const detail = '<div class="jobDisplayShell" itemtype="http://schema.org/JobPosting">' +
    '<h1 itemprop="title">Engineer</h1><meta itemprop="hiringOrganization" content="Telefónica">' +
    '<a class="dialogApplyBtn" href="/talentcommunity/apply/123456/?locale=es_ES">Enviar candidatura ahora »</a>' +
    '<span itemprop="description">' + desc + '</span></div>';
  const check = (text: string) => inspectPage(page(text, item.url), item.url, date);
  assert.equal(check(detail).check.status, 'active');
  assert.equal(check(detail).detail?.company, 'Telefónica');
  const withDeadline = (time: string) => check(detail + '<meta itemprop="validThrough" content="' + time + '">');
  assert.equal(withDeadline('Wed Apr 15 11:59:59 UTC 2026').check.reason, 'deadline');
  assert.equal(withDeadline('Wed Apr 15 12:00:01 UTC 2026').check.status, 'active');
  assert.equal(asDate('Thu Jan 21 23:00:00 UTC 2027'), '2027-01-21');
  assert.equal(asDate('Tue Feb 31 12:00:00 UTC 2026'), null);
  assert.equal(check(detail.replace('123456', '123457')).check.status, 'unknown');
  assert.equal(check(detail.replace('/talentcommunity', 'https://elsewhere.test/talentcommunity')).check.status, 'unknown');
  assert.equal(check(detail.replace('class="dialogApplyBtn"', 'aria-disabled="true" class="dialogApplyBtn"')).check.status, 'unknown');
});

test('Joppy accepts only public job URLs, groups employers and keeps private posting fields out of cards', () => {
  const id = randomUUID();
  const portal = 'https://www.joppy.me/es/companies/';
  const url = portal + 'demo/' + id;
  const xml = '<urlset>' + [url, url.replace('/es/', '/'), portal + 'demo', portal + '../' + id,
    portal + 'other/wrong', url.replace('www.joppy.me', 'www.joppy.me.example.test'), url + '?tracking=123']
    .map(link => '<url><loc>' + link + '</loc></url>').join('') + '</urlset>';
  assert.deepEqual(joppyCompanies(xml), ['demo']);
  assert.throws(() => joppyCompanies('<html>Error</html>'), /RADAR_FEED_FORMAT/);
  assert.equal(board(portal).endpoint, JOPPY_INDEX);
  assert.equal(board('https://joppy.me/companies/demo').endpoint, portal + 'demo');
  assert.throws(() => board(url), /RADAR_SOURCE/);
  assert.equal(discoveryIdentity(url), discoveryIdentity(url.replace('/es/', '/')));
  assert.notEqual(discoveryIdentity(url), discoveryIdentity(url.replace('demo', 'another')));
  const job = { uid: id, title, employmentTypes: ['FULL_TIME'], isSalaryPublic: false, salaryMin: 71999,
    salaryMax: 85345, description: 'PRIVATE_NOT_FOR_LIST', datePosted: '2026-04-04T10:00:00Z',
    validThrough: '2026-04-30T10:00:00Z', place: { cities: ['Madrid', 'Málaga'], located: 'España', isHybrid: true, isRemote: true } };
  const employer = { slug: 'demo', name: company, team: ['PRIVATE_TEAM'], jobs: [job, { ...job, uid: '../other' }] };
  const html = '<script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({ props: { pageProps: { company: employer } } }) + '</script>';
  assert.throws(() => joppyJobs(html, 'another'), /RADAR_FEED_FORMAT/);
  const items = joppyJobs(html, 'demo');
  assert.equal(items.length, 1);
  assert.equal(items[0].url, url);
  assert.equal(items[0].workplace, 'hybrid');
  assert.equal(items[0].contract, 'full_time');
  assert.equal(items[0].location, 'Madrid · Málaga · España');
  assert.equal(items[0].closingDate, '2026-04-30');
  assert.equal(items[0].annualMaxEur, null);
  assert.doesNotMatch(JSON.stringify(items), /PRIVATE_|71999|85345/);
  assert.equal(inspectPage(page(jobHtml({ url: url.replace('/es/', '/') }), url), url, date).check.status, 'active');
});

test('Joppy retains completed employers, stops at a block and never follows an external sitemap URL', async () => {
  const source = board('https://www.joppy.me/es/companies');
  const id = randomUUID();
  const root = 'https://www.joppy.me/es/companies/';
  const fetched: string[] = [];
  const result = await readBoard(source, signal, { read: async url => {
    fetched.push(url);
    if (url === JOPPY_INDEX) return page('<urlset>' + ['demo', 'demo', 'blocked', 'later']
      .map(slug => '<url><loc>' + root + slug + '/' + id + '</loc></url>').join('') + '</urlset>', url);
    if (url !== root + 'demo') throw new PublicHttpError(429);
    const data = { props: { pageProps: { company: { name: company, slug: 'demo', jobs: [{ title, uid: id }] } } } };
    return page('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(data) + '</script>', url);
  } });
  assert.deepEqual(fetched, [JOPPY_INDEX, root + 'demo', root + 'blocked']);
  assert.equal(result.report.state, 'partial');
  assert.equal(result.report.count, 1);
  assert.equal(result.items[0].provider, 'Joppy');
});

test('board pagination stops at the last page, retains partial results and isolates failed sources', async () => {
  const urls: string[] = [];
  const input = board('https://jobs.acme.test/jobs');
  const entries = await readBoard(input, signal, { read: async url => {
    urls.push(url);
    const i = urls.length;
    return page('<a class="job-card" href="/jobs/role-' + i + '"><span class="title">QA</span></a><a href="?page=' + (i === 1 ? 2 : 1) + '">Other page</a>');
  } });
  assert.deepEqual(urls, [input.endpoint, input.endpoint + '?page=2']);
  assert.equal(entries.items.length, 2);
  assert.equal(entries.report.state, 'ok');
  const incomplete = await readBoard(board('https://careers.smartrecruiters.com/acme'), signal, { read: async url => {
    if (url.includes('offset=100')) throw new PublicHttpError(429, false, 0);
    return page('{"totalFound":101,"content":[{"id":"123456","name":"Dev"}]}');
  } });
  assert.equal(incomplete.report.state, 'partial');
  assert.equal(incomplete.items.length, 1);
  const got = await readBoard(board('https://work.example.test/'), signal, { read: async () => { throw new PublicHttpError(403); } });
  assert.equal(got.report.state, 'blocked');
});

test('Workday preserves the total when subsequent pages report zero', async () => {
  const offsets: number[] = [];
  const data = await readBoard(board('https://acme.wd1.myworkdayjobs.com/External'), signal, { workday: async (_, offset) => {
    offsets.push(offset);
    return page(JSON.stringify({ total: offset ? 0 : 41, jobPostings: Array.from({ length: Math.min(20, 41 - offset) },
      (_, n) => ({ title: 'Engineer', externalPath: '/job/Engineer_R0155' + (offset + n) })) }));
  } });
  assert.deepEqual(offsets, [0, 20, 40]);
  assert.equal(data.report.total, 41);
  assert.equal(data.report.state, 'ok');
});

test('Workday uses only a matching public country facet and dates precise enough for strict filters', async () => {
  const source = { ...board('https://country.wd3.myworkdayjobs.com/External'), country: 'ES' };
  const id = 'a'.repeat(32);
  const spain = { descriptor: 'España', count: 1, id };
  const locations = { facetParameter: 'locationCountry', values: [spain] };
  const facets = [{ facetParameter: 'locationMainGroup', values: [locations] }];
  assert.deepEqual(workdayCountry(facets, 'ES'), { parameter: 'locationCountry', count: 1, id });
  assert.equal(workdayCountry(facets, 'PT'), undefined);
  assert.equal(workdayCountry([{ ...locations, facetParameter: 'city' }], 'ES'), undefined);
  for (const parameter of ['Location_Country', 'locationHierarchy1']) {
    assert.deepEqual(workdayCountry([{ ...locations, facetParameter: parameter }], 'ES'), { parameter, id, count: 1 });
  }
  assert.equal(workdayCountry([{ ...locations, values: [{ ...spain, id: 'foreign-value' }] }], 'ES'), undefined);
  assert.equal(workdayCountry([{ ...locations, values: [spain, spain] }], 'ES'), undefined);
  assert.throws(() => downloadWorkdayPage(source.endpoint, 0, signal, {}, { parameter: 'Country', id: 'arbitrary text' }));
  assert.equal(workdayDate('Posted 30+ Days Ago', date), null);
  assert.equal(workdayDate('Posted Yesterday', date), '2026-04-14');
  assert.equal(workdayDate('Publicado hace 3 días', date), '2026-04-12');
  const result = await readBoard(source, signal, { workday: async (_url, offset, _signal, _, filter) => {
    assert.equal(offset, 0);
    if (!filter) return page(JSON.stringify({ total: 700, facets, jobPostings: [{ title, externalPath: '/job/Paris/Developer_R12' }] }));
    assert.equal(filter.parameter, 'locationCountry');
    assert.equal(filter.id, id);
    return page(JSON.stringify({ total: 1, jobPostings: [{ title, externalPath: '/job/Sevilla-Andalucia/Developer_R13', timeType: 'Part time' }] }));
  } });
  assert.deepEqual(result.items[0].countries, ['ES']);
  assert.equal(result.items[0].contract, 'part_time');
  assert.equal(result.items[0].location, 'Sevilla Andalucia');
  assert.equal(result.report.total, 1);
});

test('a changing Workday facet count only narrows pages and never overrides the advertised location', async () => {
  const source = { ...board('https://drift.wd1.myworkdayjobs.com/External'), country: 'ES' };
  const id = '1'.repeat(32);
  const facets = [{ facetParameter: 'Location_Country', values: [{ descriptor: 'Spain', id, count: 3 }] }];
  const data = await readBoard(source, signal, { workday: async (_url, _offset, _signal, _, filter) => {
    if (!filter) return page(JSON.stringify({ total: 700, facets, jobPostings: [] }));
    assert.equal(filter.parameter, 'Location_Country');
    return page(JSON.stringify({ total: 2, jobPostings: [
      { title, externalPath: '/job/Barcelona/Engineer_R0155' },
      { title, externalPath: '/job/Berlin/Engineer_R0156' },
    ] }));
  } });
  assert.equal(data.report.total, 2);
  assert.deepEqual(data.items.map(item => item.countries), [[], []]);
  assert.deepEqual(match(data.items, { country: 'ES' }).map(item => item.location), ['Barcelona']);
  const cursor = '8:0:161:160:0123456789abcdef01234567:Location_Country:' + id + ':local';
  const more = await readBoard({ ...source, cursor }, signal, { workday: async (_url, offset, _signal, _, filter) => {
    assert.equal(offset, 160);
    assert.deepEqual(filter, { parameter: 'Location_Country', id });
    return page(JSON.stringify({ total: 0, jobPostings: [{ title, externalPath: '/job/Berlin/Engineer_R0999' }] }));
  } });
  assert.equal(more.report.state, 'ok');
  assert.equal(match(more.items, { country: 'ES' }).length, 0);
  await assert.rejects(readBoard({ ...source, cursor: cursor.replace('Location_Country', 'Unsupported') }, signal), /RADAR_CONFLICT/);
});

test('an ignored or blocked Workday facet does not relabel an unfiltered job as local', async () => {
  const source = { ...board('https://fallback.wd1.myworkdayjobs.com/Site'), country: 'ES' };
  const facets = [{ facetParameter: 'Country', values: [{ descriptor: 'Spain', count: 1, id: 'f'.repeat(32) }] }];
  const job = { title, externalPath: '/job/Paris/Developer_R1200' };
  for (const blocked of [false, true]) {
    const data = await readBoard(source, signal, { workday: async (_url, _offset, _signal, _, filter) => {
      if (blocked && filter) throw new PublicHttpError(429);
      return page(JSON.stringify({ total: 2, facets, jobPostings: [job, { ...job, externalPath: '/job/Paris/Developer_R1201' }] }));
    } });
    assert.equal(data.report.state, blocked ? 'partial' : 'ok');
    assert.equal(data.items.length, 2);
    assert.equal(match(data.items, { country: 'ES' }).length, 0);
  }
});

test('slow sources leave time to publish successful boards and never start after the scan deadline', async () => {
  const boards = Array.from({ length: 7 }, (_, i) => ({ name: 'Board ' + i, url: 'https://board' + i + '.example.test/jobs' }));
  const criteria = parseCriteria({ defaults: false, boards });
  const budget = new AbortController();
  const progress: number[] = [];
  const started: string[] = [];
  const result = await scanOffers(criteria, { signal, date, deadline: budget.signal,
    onProgress: async done => { progress.push(done); },
    board: async ({ name, provider }, stop) => {
      started.push(name);
      if (name === 'Board 0') return { items: [card()], report: { name, provider, count: 1, state: 'ok' } };
      if (name === 'Board 1') throw new PublicHttpError(403);
      if (name === 'Board 3') budget.abort();
      if (!stop.aborted) await new Promise(resolve => stop.addEventListener('abort', resolve, { once: true }));
      throw stop.reason;
    },
  });
  assert.deepEqual(started, boards.slice(0, 4).map(board => board.name));
  assert.deepEqual(progress, [0, 3, 6, 7]);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.sources.map(source => source.state), ['ok', 'blocked', ...Array(5).fill('timeout')]);
  assert.deepEqual(Object.values(result.cursors!), Array(5).fill(''));
  const resumed = await scanOffers(criteria, { signal, date, cursors: result.cursors, board: async ({ name, provider }) =>
    ({ items: [], report: { name, provider, count: 0, state: 'ok' } }) });
  assert.deepEqual(resumed.sources.map(source => source.name), boards.slice(2).map(board => board.name));
  assert.equal(resumed.cursors, undefined);
});

test('a deadline halfway through a board preserves complete pages and resumes from the first unread offset', async () => {
  const source = board('https://deadline.wd1.myworkdayjobs.com/External');
  const criteria = parseCriteria({ defaults: false, boards: [{ name: source.name, url: source.url }] });
  const budget = new AbortController();
  const offsets: number[] = [];
  const read: typeof readBoard = (input, stop) => readBoard(input, stop, { workday: async (_, offset) => {
    offsets.push(offset);
    if (offset && !budget.signal.aborted) {
      budget.abort(new DOMException('Source budget', 'TimeoutError'));
      stop.throwIfAborted();
    }
    return page(JSON.stringify({ total: offset ? 0 : 21, jobPostings: Array.from({ length: offset ? 1 : 20 },
      (_, n) => ({ title: 'Engineer', externalPath: '/job/Engineer_R999' + (offset + n) })) }));
  } });
  const first = await scanOffers(criteria, { signal, date, deadline: budget.signal, board: read });
  assert.equal(first.items.length, 20);
  assert.equal(first.sources[0].state, 'partial');
  assert.match(Object.values(first.cursors!)[0], /^1:0:21:20:/);
  const rest = await scanOffers(criteria, { signal, date, cursors: first.cursors, board: read });
  assert.deepEqual(offsets, [0, 20, 20]);
  assert.equal(rest.items.length, 1);
  assert.equal(rest.sources[0].state, 'ok');
  assert.equal(rest.cursors, undefined);
});

test('cancellation and a lost progress lease invalidate the entire search even when a board responded', async () => {
  const criteria = parseCriteria({ defaults: false, boards: [{ name: company, url: 'https://acme.example.test/jobs' }] });
  const parent = new AbortController();
  const success = { items: [card()], report: { name: company, provider: 'HTML', count: 1, state: 'ok' as const } };
  await assert.rejects(scanOffers(criteria, { signal: parent.signal, date, board: async () => {
    parent.abort(new Error('JOB_CANCELLED'));
    return success;
  } }), /JOB_CANCELLED/);
  await assert.rejects(scanOffers(criteria, { signal, date, board: async () => success,
    onProgress: async done => { if (done) throw new Error('RADAR_LEASE_LOST'); },
  }), /RADAR_LEASE_LOST/);
});

test('direct board cursors resume at the next offset, preserve totals and ignore finished or reordered boards', async () => {
  const source = board('https://acme.wd1.myworkdayjobs.com/External');
  const secondary = board('https://jobs.example.test/jobs');
  const criteria = parseCriteria({ defaults: false, boards: [source, secondary].map(({ name, url }) => ({ name, url })) });
  const offsets: number[] = [];
  let otherCalls = 0;
  const read: typeof readBoard = async (item, stop) => {
    if (item.endpoint !== source.endpoint) {
      otherCalls++;
      return { items: [], report: { name: 'other', provider: 'HTML', count: 0, state: 'ok' } };
    }
    return readBoard(item, stop, { workday: async (_, offset) => {
      offsets.push(offset);
      return page(JSON.stringify({ total: offset ? 0 : 161, jobPostings: Array.from({ length: Math.min(20, 161 - offset) },
        (_, n) => ({ title: 'Engineer', externalPath: '/job/Engineer_R0155' + (offset + n) })) }));
    } });
  };
  const first = await scanOffers(criteria, { signal, date, board: read });
  assert.equal(first.items.length, 160);
  assert.equal(first.sources[0].state, 'more');
  assert.equal(Object.keys(first.cursors!).length, 1);
  assert.doesNotMatch(JSON.stringify(first.cursors), /acme|https/);
  const more = await scanOffers({ ...criteria, boards: [...criteria.boards].reverse() }, { signal, date, board: read, cursors: first.cursors });
  assert.deepEqual(offsets, [0,20,40,60,80,100,120,140,160]);
  assert.equal(otherCalls, 1);
  assert.equal(more.items.length, 1);
  assert.equal(more.sources[0].state, 'ok');
  assert.equal(more.sources[0].total, 161);
  assert.equal(more.cursors, undefined);
  await assert.rejects(readBoard({ ...source, cursor: 'https://other.example.test' }, signal), /RADAR_CONFLICT/);
});

test('repeating the same page stops without generating another cursor or double-counting rows', async () => {
  let hits = 0;
  const result = await readBoard(board('https://careers.smartrecruiters.com/repeat'), signal, { read: async () => {
    hits++;
    return page('{"totalFound":5000,"content":[{"id":"123456","name":"Dev"}]}');
  } });
  assert.equal(hits, 2);
  assert.equal(result.items.length, 1);
  assert.equal(result.report.state, 'partial');
  assert.equal(result.nextCursor, undefined);
});

test('preview quotes explicit work requirements and never converts a location or benefit into an eligibility claim', () => {
  const text = ['Es obligatorio disponer de permiso de trabajo en España.', 'We cannot sponsor a visa for this position.',
    'Applicants must have the right to work in Ireland.'];
  assert.deepEqual(workAuthorizationQuotes(text.concat(text).join(' ')), text);
  assert.deepEqual(workAuthorizationQuotes('No ofrecemos patrocinio de visados.'), ['No ofrecemos patrocinio de visados.']);
  assert.deepEqual(workAuthorizationQuotes('Remote Spain. Visa sponsorship offered. A work permit is not required. ' +
    'No se requiere permiso de trabajo. Are you authorized to work in Spain? Must have experience with Visa payments.'), []);
});

test('Map sends only opt-in public filters and handles employer-only and regional remote searches', () => {
  const criteria = parseCriteria({ role: 'QA, Test', employers: 'Acme, Foo', location: 'Madrid', country: 'ES', useMap: true,
    remoteRegions: true, exclude: 'personal', salaryMin: 70000, postedDays: 2, workplace: 'remote', contract: 'full_time',
    boards: [{ name: 'Private list', url: 'https://work.example.test/jobs' }] });
  assert.deepEqual(mapFilters(criteria, 'QA', date, 'opaque'), { query: 'QA Madrid', employers: ['Acme', 'Foo'],
    candidate_country: 'ES', workplace: ['remote'], employment_type: ['full_time'], posted_since: '2026-04-13', limit: 50, cursor: 'opaque' });
  assert.deepEqual(mapFilters(parseCriteria({ useMap: true, employers: company }), '', date), { employers: [company], limit: 50 });
  assert.throws(() => mapFilters(criteria, 'other', date));
  assert.throws(() => mapFilters({ ...criteria, useMap: false }, 'QA', date));
});

test('Map discards inactive and malformed cards, validates detail IDs and never infers the requested country', () => {
  const criteria = parseCriteria({ useMap: true, role: 'software', country: 'ES' });
  const result = parseMap(asMcp({ results: [offer, { ...offer, listed: false }, { ...offer, url: 'http://127.0.0.1/x' }],
    total: 14, next_cursor: 'offset', catalog: { built_at: date.toISOString() } }));
  assert.equal(result.items.length, 1);
  assert.equal(result.cursor, 'offset');
  const more = { ...offer, countries: ['ES'], locations: ['Berlin', 'Barcelona'], listing: { state: 'listed' } };
  expandMapCards(asMcp({ results: [{ ...more, url: base + '-another' }] }), result.extra, criteria);
  assert.equal(match(result.items, criteria).length, 0);
  expandMapCards(asMcp({ results: [more], read: [{ id: uid, places: [{ city: 'Barcelona', country: 'ES' }] }] }), result.extra, criteria);
  assert.equal(match(result.items, criteria).length, 1);
  assert.match(result.items[0].location!, /Barcelona/);
  const remote = parseMap(asMcp({ results: [{ ...offer, candidate_match: 'remote', remote_regions: ['EU'], locations: [] }] }));
  assert.equal(remote.items[0].remoteRegion, true);
  assert.equal(remote.items[0].workplace, 'remote');
  assert.throws(() => parseMap(asMcp({ paused: true, results: [] })));
  assert.throws(() => parseMap(asMcp({ results: Array(51).fill(offer) })));
});

test('each alternative keeps its own Map cursor even when the offset is identical', async () => {
  const queried: string[] = [];
  const criteria = parseCriteria({ useMap: true, role: 'frontend, backend' });
  const data = await searchMap(criteria, signal, date, undefined, async filters => {
    queried.push([filters.query, filters.cursor || 0].join(':'));
    return page(asMcp({ results: [], next_cursor: filters.cursor ? '2' : '1' }));
  });
  assert.deepEqual(queried, ['frontend:0', 'backend:0', 'frontend:1', 'backend:1']);
  assert.deepEqual(data.cursors, { '0': '2', '1': '2' });
  assert.equal(data.report.state, 'more');
});

test('InfoJobs list and detail require the exact employer link, offer ID and active flag', async () => {
  assert.equal(infoJobsId(ijUrl), ij);
  assert.equal(infoJobsId(ijUrl.replace('www.infojobs.net', 'infojobs.net.example.test')), null);
  const info = infoJobsPosting(ijRow)!;
  assert.equal(info.annualMaxEur, 55000);
  assert.equal(info.workplace, 'remote');
  assert.equal(info.contract, 'full_time');
  assert.equal(infoJobsPosting({ ...ijRow, id: 'mismatch' }), null);
  assert.equal(infoJobsDetail(ij, ijRow), null);
  assert.equal(infoJobsDetail('wrong', { ...ijRow, active: true }), null);
  assert.equal(infoJobsDetail(ij, { ...ijRow, active: false })?.closed, true);
  const listed = await searchInfoJobs(parseCriteria({ role: 'software', useInfoJobs: true }), signal, { ij0: '3' }, async request => {
    assert.deepEqual(request, { page: 3, role: 'software' });
    return page(JSON.stringify({ offers: [ijRow], totalResults: 101, currentPage: 3, totalPages: 3 }));
  });
  assert.deepEqual(listed.items, [info]);
  assert.deepEqual(listed.cursors, {});
  const actual = await inspectOffer(ijUrl, { infoJobs: async () => page(JSON.stringify({ ...ijRow, profile: { name: company }, active: true, description: desc })) });
  assert.equal(actual.check.status, 'active');
  assert.equal(actual.detail?.company, company);
  for (const [fields, status] of [[{ active: false }, 'expired'], [{ active: true, id: 'mismatch' }, 'unknown'],
    [{ active: 'false' }, 'unknown']] as const) {
    const inspected = await inspectOffer(ijUrl, {
      infoJobs: async () => page(JSON.stringify({ ...ijRow, ...fields, description: desc })),
      page: async () => page(jobHtml(), ijUrl),
    });
    assert.equal(inspected.check.status, status);
  }
});

test('InfoJobs cannot forward credentials or accept an arbitrary URL or posting ID', async t => {
  const old = [process.env.INFOJOBS_CLIENT_ID, process.env.INFOJOBS_CLIENT_SECRET];
  t.after(() => ['INFOJOBS_CLIENT_ID', 'INFOJOBS_CLIENT_SECRET'].forEach((key, index) => {
    if (old[index] === undefined) delete process.env[key]; else process.env[key] = old[index];
  }));
  delete process.env.INFOJOBS_CLIENT_ID;
  assert.throws(() => downloadInfoJobs({ role: 'QA', page: 1 }, signal), /INFOJOBS_DISABLED/);
  process.env.INFOJOBS_CLIENT_ID = 'fixture';
  process.env.INFOJOBS_CLIENT_SECRET = 'fixture-only';
  assert.throws(() => downloadInfoJobs({ id: '../foo' }, signal), /OFFER_URL_INVALID/);
  const hits: URL[] = [];
  const request = ((target: URL, options: { headers: Record<string, string> }, callback: (r: PassThrough) => void) => {
    hits.push(target);
    assert.equal(target.origin, 'https://api.infojobs.net');
    assert.match(options.headers.Authorization, /^Basic /);
    assert.doesNotMatch(target.href, /fixture/);
    const req = new EventEmitter();
    return Object.assign(req, { end: () => queueMicrotask(() => callback(Object.assign(new PassThrough(), {
      statusCode: 302, headers: { location: 'https://unrelated.example.test/next' },
    }))) });
  }) as unknown as typeof httpRequest;
  await assert.rejects(downloadInfoJobs({ role: 'C++ & QA', page: 2 }, signal, {
    request, resolveHost: async () => ({ address: '8.8.8.8', family: 4 }),
  }), /OFFER_REDIRECT_LIMIT/);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].searchParams.get('q'), 'C++ & QA');
  assert.equal(hits[0].searchParams.get('page'), '2');
});

test('completing one paged provider does not restart it or a direct board on the next batch', async () => {
  const criteria = parseCriteria({ role: 'software', useInfoJobs: true, useMap: true });
  const result = await scanOffers(criteria, { signal, date, cursors: { ij0: '2' },
    board: async () => assert.fail('board already scanned'), map: async () => assert.fail('Map finished'),
    infoJobs: async (_criteria, _signal, previous) => {
      assert.deepEqual(previous, { ij0: '2' });
      return { items: [card()], report: { name: 'InfoJobs', provider: 'InfoJobs', state: 'ok', count: 1 }, cursors: {} };
    } });
  assert.equal(result.found, 1);
  assert.equal(result.items.length, 1);
});

const jobHtml = (fields: object = {}) => '<script type="application/ld+json">' + JSON.stringify({
  '@type': 'JobPosting', title, description: desc, hiringOrganization: { name: company }, ...fields,
}) + '</script>';
test('a closure beats stale JobPosting data, but login, unrelated or ambiguous pages do not establish closure', () => {
  const status = (html: string, url?: string) => inspectPage(page(html, url), base, date).check;
  assert.equal(status(jobHtml()).status, 'active');
  assert.equal(status(jobHtml({ validThrough: '2026-04-14' })).reason, 'deadline');
  assert.equal(deadlinePassed('2026-04-15', date), false);
  assert.equal(deadlinePassed('2026-04-15T10:00:00Z', date), true);
  assert.equal(deadlinePassed('2026-02-31', date), false);
  assert.equal(status('<h2>Esta oferta ha caducado</h2>' + jobHtml()).status, 'expired');
  assert.equal(status('<title>Access denied</title>' + jobHtml()).reason, 'blocked');
  assert.equal(status(jobHtml(), 'https://jobs.example.test/jobs').reason, 'redirect');
  assert.equal(status(jobHtml({ url: base + '/other' })).status, 'unknown');
  assert.equal(status('<h1>QA</h1><main>' + desc + '<button disabled>Apply</button></main>').status, 'unknown');
  assert.equal(status('<h1>QA</h1><main>' + desc + '<button>Apply</button></main>').reason, 'apply');
  const original = 'https://jobs.ashbyhq.com/acme/' + randomUUID();
  assert.equal(inspectPage(page(jobHtml(), 'https://jobs.ashbyhq.com/acme/' + randomUUID()), original, date).check.reason, 'redirect');
  assert.equal(inspectPage(page(jobHtml(), original.replace('/acme/', '/other/')), original, date).check.reason, 'redirect');
  assert.equal(status('<h2>Job not found</h2>', 'https://other.example.test/vacancies/456').reason, 'redirect');
  const workday = 'https://acme.wd1.myworkdayjobs.com/External/job/Madrid/Engineer_R0155';
  assert.equal(inspectPage(page(jobHtml(), workday.replace('/External/', '/en-US/External/')), workday, date).check.status, 'active');
  assert.equal(inspectPage(page(jobHtml(), workday.replace('External', 'OtherSite')), workday, date).check.reason, 'redirect');
  assert.equal(status(jobHtml(), base + '?utm_source=alert').status, 'active');
  assert.equal(status(jobHtml(), base + '?jobId=456789').reason, 'redirect');
});

test('stale JobPosting data does not override explicit closure, invalid dates or a future publication', () => {
  const check = (html: string) => inspectPage(page(html), base, date).check;
  for (const notice of ['Esta oferta ya no acepta inscripciones', 'La vacante ha sido retirada', 'Oferta inactiva',
    'No se admiten más inscripciones', 'Applications are closed', 'This job is no longer taking applications']) {
    assert.equal(check('<h2>' + notice + '</h2>' + jobHtml()).reason, 'closed', notice);
  }
  for (const jobPostingStatus of ['closed', 'EXPIRED', 'Filled', 'Inactive', 'Archived', 'Withdrawn']) {
    assert.equal(check(jobHtml({ jobPostingStatus })).status, 'expired');
  }
  assert.equal(check(jobHtml({ isActive: false })).status, 'expired');
  assert.equal(check(jobHtml({ jobPostingStatus: 'Open', directApply: false })).status, 'active');
  for (const fields of [{ jobPostingStatus: 'draft' }, { validThrough: '2026-02-31' }, { validThrough: 'ayer' },
    { datePosted: '2026-04-16' }, { datePosted: '2026-04-15T12:01:00Z' }]) {
    assert.equal(check(jobHtml(fields)).status, 'unknown');
  }
  assert.equal(check(jobHtml({ validThrough: date.toISOString() })).status, 'expired');
  assert.equal(check(jobHtml({ validThrough: date.getTime() - 1 })).status, 'expired');
  assert.equal(check(jobHtml({ validThrough: '2026-04-15' })).status, 'active');
  assert.equal(check(jobHtml({ description: 'Esta oferta ha caducado. ' + desc })).status, 'expired');
  assert.equal(check(jobHtml({ description: desc + ' We will notify you if this position has been filled.' })).status, 'active');
  for (const warning of ['No se aceptan candidaturas por correo', 'We are not accepting applications via email']) {
    assert.equal(check('<p>' + warning + '</p>' + jobHtml()).status, 'active');
  }
});

test('only visible and usable application controls support an open job on the expected detail page', () => {
  const check = (html: string, url = base) => inspectPage(page(html, url), url, date).check;
  for (const action of ['<a href="#">Apply</a>', '<a href="javascript:void(0)">Inscribirme</a>',
    '<button aria-disabled="true">Apply</button>', '<fieldset disabled><button>Apply</button></fieldset>',
    '<a class="disabled" href="/apply">Apply now</a>']) {
    assert.equal(check('<h1>QA</h1><main>' + desc + action + '</main>').status, 'unknown', action);
    assert.equal(check(jobHtml() + action).status, 'unknown', action);
  }
  for (const attr of ['hidden', 'inert', 'aria-hidden="true"', 'style="display: none !important"', 'class="related-jobs"']) {
    assert.equal(check('<div ' + attr + '>' + jobHtml() + '</div>').status, 'unknown', attr);
    assert.equal(check('<h1>QA</h1><main>' + desc + '<div ' + attr + '><button>Apply</button></div></main>').status,
      'unknown', attr);
    assert.equal(check('<div ' + attr + '>Esta oferta ha caducado</div>' + jobHtml()).status, 'active', attr);
  }
  assert.equal(check(jobHtml() + '<a href="/apply/456">Apply</a>').status, 'active');
  assert.equal(check('<link rel="canonical" href="/vacancies/457">' + jobHtml()).reason, 'redirect');
  assert.equal(check('<link rel="canonical" href="/vacancies/456">' + jobHtml()).status, 'active');
  for (const path of ['jobs?search=qa', 'search?q=qa', 'ofertas-empleo?provincia=madrid']) {
    assert.equal(check(jobHtml(), 'https://jobs.example.test/' + path).status, 'unknown');
  }
});

test('Factorial and Personio require the application link of this employer and posting', () => {
  const factorial = 'https://acme.factorial.com/job_posting/software-335070';
  const personio = 'https://acme.jobs.personio.de/job/2948295';
  for (const [url, apply, content] of [
    [factorial, '/apply/software-335070', '<div class="styledText">' + desc + '</div>'],
    [personio, '/job/2948295/apply', '<main>' + desc + '</main>'],
  ]) {
    const check = (href: string) => inspectPage(page('<link rel="canonical" href="' + url +
      (url === personio ? '?language=en' : '') + '"><h1>QA</h1>' + content +
      '<a href="' + href + '"><button>Apply now</button></a>', url), url, date);
    assert.equal(check(apply).check.reason, 'apply');
    assert.ok(check(apply).detail?.description.includes(desc));
    assert.equal(check(apply.replace(/\d+/, '54321')).check.status, 'unknown');
    assert.equal(check('https://other.example.test' + apply).check.status, 'unknown');
  }
});

test('a 404 after redirect, rate limit, unsafe URL or timeout cannot become an expired listing', async () => {
  for (const [status, redirected, reason] of [[404, false, 'http404'], [410, false, 'http410'], [404, true, 'redirect'], [429, false, 'blocked'],
    [500, false, 'unavailable']] as const) {
    const item = await inspectOffer('https://h' + status + redirected + '.test/jobs/117', { page: async () => { throw new PublicHttpError(status, redirected); } });
    assert.equal(item.check.reason, reason);
    assert.equal(item.check.status, reason.startsWith('http') ? 'expired' : 'unknown');
  }
  assert.equal((await inspectOffer(null)).check.reason, 'no_link');
  assert.equal((await inspectOffer('http://127.0.0.1/admin')).check.reason, 'unsafe');
  assert.equal((await inspectOffer(base, { page: async () => { throw new DOMException('timeout', 'TimeoutError'); } })).check.reason, 'timeout');
});

test('ATS JSON evidence must correspond to this job and a missing API falls back to the original page', async () => {
  const url = 'https://jobs.elastic.co/jobs?gh_jid=17425&gh_jid=17425';
  const api = detailEndpoint(new URL(url))!;
  assert.equal(api.url, 'https://boards-api.greenhouse.io/v1/boards/elastic/jobs/17425');
  assert.equal(api.parse({ id: 2, title, content: desc }), null);
  const actual = await inspectOffer(url, { api: async () => page(JSON.stringify({ id: 17425, title, content: desc })) });
  assert.equal(actual.check.reason, 'api');
  const fallback = await inspectOffer('https://jobs.smartrecruiters.com/acme/123456', {
    api: async () => { throw new PublicHttpError(404); }, page: async target => page(jobHtml(), target),
  });
  assert.equal(fallback.check.status, 'active');
  assert.equal(fallback.check.reason, 'posting');
  assert.equal(detailEndpoint(new URL('https://jobs.smartrecruiters.com.example.test/acme/123456')), null);
});
