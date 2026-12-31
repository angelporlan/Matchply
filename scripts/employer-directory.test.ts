import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import manifest from '@/assets/employers/manifest.json';
import { parseBoard } from '@/lib/offer-radar/boards';
import { parseCriteria } from '@/lib/offer-radar/criteria';
import { employerBoards } from '@/lib/offer-radar/directory';
import { parseFeed } from '@/lib/offer-radar/feeds';
import { inspectOffer, inspectPage } from '@/lib/offer-radar/liveness';
import { discoveryIdentity } from '@/lib/offer-import/identity';
import { downloadAdpJobs, downloadPhenomJobs } from '@/lib/offer-import/public-page';
import { detailEndpoint } from '@/lib/offer-radar/detail-api';
import { readBoard, scanOffers } from '@/lib/offer-radar/scan';

const signal = new AbortController().signal;
const page = (html: string, url: string) => ({ html, url, visitedUrls: [url] });
const company = (url: string) => parseBoard({ name: 'Example', url });
const uuid = '11111111-2222-4333-a444-555555555555';
const description = 'Join our team to develop APIs, help with delivery and improve the reliability of distributed systems.';

test('Phenom restricts public widgets to registered employers, paginates and keeps secondary locations', async () => {
  const board = company('https://careers.cisco.com/');
  assert.equal(board.provider, 'Phenom');
  assert.equal(company('https://careers.cisco.com.example.test/').provider, 'HTML');
  for (const url of ['https://other.example.test/widgets', board.url + 'other', board.endpoint + '?x=bad', board.endpoint.replace('https:', 'http:')]) {
    assert.throws(() => downloadPhenomJobs(url, 0, 'ES', signal), /OFFER_URL_INVALID/);
  }
  assert.throws(() => downloadPhenomJobs(board.endpoint, 1, 'ES', signal), /OFFER_URL_INVALID/);
  assert.throws(() => downloadPhenomJobs(board.endpoint, 0, 'Spain', signal), /OFFER_URL_INVALID/);
  const job = { title: 'R&amp;D Developer', siteType: 'external', jobId: 'JR-2456', locale: 'en_GLOBAL',
    visibilityType: 'External', jobVisibility: ['internal', 'external'], location: 'Paris, France',
    multi_location: ['Barcelona, Spain', 'Paris, France'], postedDate: '2026-03-19T00:00:00.000+0000',
    applyUrl: 'https://other.example.test/apply', descriptionTeaser: 'Do not store' };
  const body = (jobs: object[], totalHits = jobs.length) => JSON.stringify({ refineSearch: { status: 200, totalHits, data: { jobs } } });
  const offsets: number[] = [];
  const result = await readBoard({ ...board, country: 'ES' }, signal, { phenom: async (target, offset, country) => {
    assert.equal(target, board.endpoint);
    assert.equal(country, 'ES');
    offsets.push(offset);
    return page(body(Array.from({ length: offset ? 1 : 100 }, (_, i) => ({ ...job, jobId: 'JR-' + (offset + i) })), 101), target);
  } });
  assert.deepEqual(offsets, [0, 100]);
  assert.equal(result.report.state, 'ok');
  assert.equal(result.items.length, 101);
  const first = result.items[0];
  assert.equal(first.title, 'R&D Developer');
  assert.equal(first.location, 'Paris, France · Barcelona, Spain');
  assert.equal(first.url, board.url + 'global/en/job/JR-0/R-D-Developer');
  assert.equal(first.publishedAt, '2026-03-19');
  assert.doesNotMatch(JSON.stringify(first), /Do not store|other.example/);
  const rejected = parseFeed(board, body([{ ...job, jobVisibility: ['internal'] }, { ...job, siteType: 'internal' },
    { ...job, locale: '../ignore' }, { ...job, jobId: '12?arg' }, { ...job, visibilityType: 'internal' }]));
  assert.deepEqual(rejected.items, []);
  assert.match(parseFeed(board, body([{ ...job, locale: 'en_US' }])).items[0].url, /\/us\/en\/job\//);
  assert.equal(parseFeed(company('https://careers.clarivate.com'), body([job])).items[0].url,
    'https://careers.clarivate.com/job/JR-2456/R-D-Developer');
});

test('a hidden Phenom expiry template cannot close a job, and an unrelated ID never confirms it', () => {
  const url = 'https://careers.emdgroup.com/us/en/job/123456/Engineer';
  const post = { '@type': 'JobPosting', title: 'Engineer', identifier: { value: '123456' }, description };
  const html = '<script type="application/ld+json">' + JSON.stringify(post) + '</script>' +
    '<div ph-page-state="exists">Open</div><div ph-page-state="expired" class="hide">This job has expired</div>';
  const check = (body: string) => inspectPage(page(body, url), url).check;
  assert.equal(check(html).status, 'active');
  assert.equal(check(html.replace('hide', 'phw-d-none')).status, 'active');
  assert.equal(check(html.replace('hide', 'visible')).status, 'expired');
  assert.equal(check(html.replace('123456', '654321')).reason, 'redirect');
  assert.equal(discoveryIdentity(url), discoveryIdentity(url.replace('us/en', 'global/es').replace('Engineer', 'Ingeniero')));
  assert.notEqual(discoveryIdentity(url), discoveryIdentity(url.replace('123456', '123457')));
});

test('Cisco and Manfred canonical links must keep the same posting', () => {
  for (const [url, canonical, id] of [
    ['https://careers.cisco.com/global/en/job/2031034/Engineer', '/global/en/job/CISCISGLOBAL2031034EXTERNALENGLOBAL/Engineer', '2031034'],
    ['https://www.getmanfred.com/ofertas-empleo/8561/engineer', '/es/ofertas-empleo/8561/engineer', '8561'],
  ]) {
    const post = { '@type': 'JobPosting', title: 'Engineer', identifier: { value: id }, description };
    const check = (href: string) => inspectPage(page(`<link rel="canonical" href="${href}">
      <script type="application/ld+json">${JSON.stringify(post)}</script>`, url), url).check;
    assert.equal(check(canonical).status, 'active');
    assert.equal(check(canonical.replace(id, id + '1')).reason, 'redirect');
    assert.equal(check('https://other.example' + canonical).reason, 'redirect');
    assert.equal(check(canonical + '?id=123').reason, 'redirect');
  }
});

test('HiBob checks the exact public job in the tenant list without disclosing hidden locations', async () => {
  const board = company('https://example.careers.hibob.com/jobs');
  const job = { id: uuid, title: 'Quality Technician', description, site: 'Private region', country: 'Spain',
    postingLocations: [{ displayValue: 'Private city' }], hideLocationInformation: true, workspaceTypeId: 'hybrid' };
  const html = JSON.stringify({ jobAdDetails: [job, { ...job, id: '../invalid' }, { ...job, isInternal: true }] });
  const feed = parseFeed(board, html);
  assert.equal(feed.items.length, 1);
  assert.equal(feed.items[0].workplace, 'hybrid');
  assert.equal(feed.items[0].location, null);
  assert.doesNotMatch(JSON.stringify(feed), /Private|Join our/);
  const url = feed.items[0].url;
  const detail = await inspectOffer(url, { api: async link => {
    assert.equal(link, 'https://example.careers.hibob.com/api/job-ad');
    return page(JSON.stringify({ jobAdDetails: [job] }), link);
  } });
  assert.equal(detail.check.status, 'active');
  assert.equal(detail.detail?.description, description);
  assert.doesNotMatch(JSON.stringify(detail), /Private/);
  const missing = await inspectOffer(url, { api: async link => page('{"jobAdDetails":[]}', link) });
  assert.equal(missing.check.status, 'unknown');
  assert.equal(discoveryIdentity(url), discoveryIdentity(url + '/apply'));
  assert.notEqual(discoveryIdentity(url), discoveryIdentity(url.replace('example.', 'other.')));
});

test('Oracle keeps the site identity, honors all pages and checks the exact requisition and closing date', async () => {
  const board = company('https://acme.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/es/sites/CX_102/jobs');
  const seen: string[] = [];
  const feed = await readBoard(board, signal, { read: async url => {
    seen.push(url);
    const start = Number(new URL(url).searchParams.get('offset'));
    return page(JSON.stringify({ items: [{ TotalJobsCount: 51, requisitionList: Array.from({ length: Math.min(50, 51 - start) }, (_, i) =>
      ({ Title: 'Software Engineer', Id: String(start + i + 10), PrimaryLocationCountry: 'ES', PrimaryLocation: 'Madrid' })) }] }), url);
  } });
  assert.equal(feed.report.state, 'ok');
  assert.equal(feed.report.count, 51);
  assert.match(seen[1], /siteNumber=CX_102,limit=50,sortBy=POSTING_DATES_DESC,offset=50/);
  const job = feed.items[0];
  assert.deepEqual(job.countries, ['ES']);
  assert.equal(discoveryIdentity(job.url), discoveryIdentity(job.url.replace('/es/', '/en/')));
  assert.notEqual(discoveryIdentity(job.url), discoveryIdentity(job.url.replace('CX_102', 'CX_2')));
  const detail = detailEndpoint(new URL(job.url))!;
  assert.match(detail.url, /ById;Id=10,siteNumber=CX_102/);
  assert.equal(detail.parse({ items: [{ Id: '11', Title: 'Other' }] }), null);
  const result = await inspectOffer(job.url, { api: async url => page(JSON.stringify({ items: [
    { Id: '10', Title: 'Engineer', ExternalDescriptionStr: description, ExternalPostedEndDate: '2005-01-03' },
  ] }), url) });
  assert.equal(result.check.reason, 'deadline');
  assert.throws(() => company(board.url.replace('CX_102', 'CX_102,limit=999')), /RADAR_SOURCE/);
  assert.throws(() => company(board.url.replace('oraclecloud.com', 'oraclecloud.com.example.net')), /RADAR_SOURCE/);
});

test('ADP keeps the public tenant and exact requisition together. Inactive and mismatched boards cannot supply jobs', async () => {
  const board = company('https://myjobs.adp.com/employer/cx/job-listing');
  const site = JSON.stringify({ domain: 'employer', active: true, clientName: 'Demo', orgoid: 'public-organization' });
  const job = { reqId: '1234567890', jobTitle: 'Engineer', canApply: true, jobDescription: description,
    requisitionLocations: [{ address: { cityName: 'Bilbao', country: { longName: 'Spain' } } }] };
  const data = (canApply: boolean) => page(JSON.stringify({ count: 1, jobRequisitions: [{ ...job, canApply }] }), board.endpoint);
  const feed = await readBoard(board, signal, { read: async url => page(site, url), adp: async (org, query) => {
    assert.equal(org, 'public-organization'); assert.deepEqual(query, { offset: 0 }); return data(true);
  } });
  assert.equal(feed.report.state, 'ok');
  assert.equal(feed.items[0].location, 'Bilbao, Spain');
  const url = feed.items[0].url;
  assert.equal(url, 'https://myjobs.adp.com/employer/cx/job-details?reqId=1234567890');
  assert.notEqual(discoveryIdentity(url), discoveryIdentity(url.replace('employer', 'other')));
  const result = await inspectOffer(url, { api: async link => page(site, link), adp: async (org, query) => {
    assert.equal(org, 'public-organization'); assert.deepEqual(query, { id: job.reqId }); return data(false);
  } });
  assert.equal(result.check.status, 'expired');
  const mismatch = await readBoard(board, signal, { read: async url => page(site.replace('employer', 'other'), url), adp: async () => data(true) });
  assert.equal(mismatch.report.state, 'failed');
  assert.throws(() => downloadAdpJobs('tenant\r\nInjected', { offset: 0 }, signal), /OFFER_URL_INVALID/);
  assert.throws(() => downloadAdpJobs('demo', { id: '../client' }, signal), /OFFER_URL_INVALID/);
  assert.throws(() => downloadAdpJobs('demo', { offset: -1 }, signal), /OFFER_URL_INVALID/);
});

test('Zoho keeps long IDs without rounding, skips hidden jobs and parses a single data string without running scripts', () => {
  const board = company('https://example.zohorecruit.eu/jobs/Careers');
  const job = { id: '7654321000987654321', Posting_Title: 'Programador', Publish: true, Is_Locked: false, Remote_Job: true,
    Job_Description: description, City: 'Madrid', Country: 'España', Date_Opened: '2026-01-01' };
  const list = JSON.stringify([job, { ...job, id: '11111111', Is_Locked: true }, { ...job, id: '22222222', Publish: false }]);
  const feed = parseFeed(board, '<input type="hidden" id="jobs" value="' + list.replace(/"/g, '&quot;') + '">');
  assert.equal(feed.items.length, 1);
  const url = feed.items[0].url;
  assert.equal(url, board.url + '/' + job.id);
  assert.equal(feed.items[0].workplace, 'remote');
  assert.equal(discoveryIdentity(url), discoveryIdentity(url + '/programador?source=CareerSite'));
  const json = JSON.stringify([job]).replace(/"/g, '\\x22');
  const html = `<script>var jobs = JSON.parse('${json}'); throw Error("untrusted");</script>`;
  assert.equal(inspectPage(page(html, url), url).check.status, 'active');
  assert.equal(inspectPage(page(html.replace(job.id, '11111111'), url), url).check.status, 'unknown');
  assert.equal(inspectPage(page(html.replace('Is_Locked\\x22:false', 'Is_Locked\\x22:true'), url), url).check.status, 'expired');
  assert.throws(() => parseFeed(board, '<html>Unknown tenant</html>'), /RADAR_FEED_FORMAT/);
});

test('Avature and Homerun accept only links on the configured employer site', () => {
  const board = company('https://example.avature.net/careers/SearchJobs');
  const article = (link: string) => `<article class="article--result"><a href="${link}">Developer</a><p class="list-item-location">Málaga</p></article>`;
  const feed = parseFeed(board, article('/careers/JobDetail/Test/123') + article('https://other.example.test/careers/JobDetail/599')
    + '<a href="?jobOffset=12">Next</a>');
  assert.deepEqual(feed.offsets, [12]); assert.equal(feed.items.length, 1);
  const url = feed.items[0].url;
  const detail = `<main><article class="article--details">Developer</article><article class="article--details">${description}</article>
    <a href="/careers/Login?jobId=123">Apply now</a></main>`;
  assert.equal(inspectPage(page(detail, url), url).check.status, 'active');
  assert.equal(inspectPage(page(detail.replace('123', '345'), url), url).check.status, 'unknown');
  const atom = company('https://example.homerun.co');
  const entry = (host: string) => `<entry><link rel="alternate" href="https://${host}/developer"/><title>Developer</title><location>ES</location></entry>`;
  const jobs = parseFeed(atom, '<feed>' + entry('example.homerun.co') + entry('other.example.test') + '</feed>');
  assert.equal(atom.endpoint, 'https://feed.homerun.co/example');
  assert.equal(jobs.items.length, 1);
  assert.equal(jobs.items[0].location, 'ES');
});

test('Keka uses the public tenant identifier and requires a matching apply button', async () => {
  const board = company('https://demo.keka.com/careers');
  const calls: string[] = [];
  const feed = await readBoard(board, signal, { read: async url => {
    calls.push(url);
    return page(calls.length === 1 ? `<script>fetch('/ats/documents/${uuid}/careerportal/key.html')</script>` :
      JSON.stringify([{ id: 123, title: 'Engineer', jobLocations: [{ city: 'Madrid', countryCode: 'ES' }] }]), url);
  } });
  assert.deepEqual(calls, [board.url, board.url + '/api/embedjobs/default/active/' + uuid]);
  assert.deepEqual(feed.items[0].countries, ['ES']);
  const html = `<h1>Engineer</h1><div selectedJobId="123" class="job-description-container">${description}</div><button id="apply-job">Apply</button>`;
  const url = feed.items[0].url;
  assert.equal(inspectPage(page(html, url), url).check.status, 'active');
  assert.equal(inspectPage(page(html.replace('123', '456'), url), url).check.status, 'unknown');
});

test('the offline, attributed directory only advertises supported, distinct, public boards', () => {
  const entries: [string, string, string][] = JSON.parse(gunzipSync(readFileSync('src/assets/employers/boards.json.gz')).toString());
  assert.equal(entries.length, manifest.count);
  const endpoints = new Set<string>();
  const totals: Record<string, number> = {};
  for (const [name, url, provider] of entries) {
    const board = parseBoard({ name, url });
    assert.equal(board.provider, provider);
    assert.notEqual(provider, 'HTML');
    endpoints.add(board.endpoint);
    totals[provider] = 1 + (totals[provider] ?? 0);
  }
  assert.equal(entries.length, endpoints.size);
  assert.deepEqual(totals, manifest.providers);
  const credits = readFileSync('public/employer-directory-credits.txt', 'utf8');
  assert.ok(credits.includes(manifest.revision) && credits.includes('CC BY 4.0'));
});

test('local directory search normalizes accents, paginates, and contacts only selected boards on scan', async () => {
  const [unaccented, accented, first, second] = await Promise.all([
    employerBoards('telefonica'), employerBoards('Telefónica'), employerBoards('tech'), employerBoards('tech', 2),
  ]);
  assert.deepEqual(accented, unaccented);
  assert.ok(accented.boards.some(b => b.name === 'Grupo Telefónica'));
  assert.equal(first.boards.length, 12);
  assert.equal(second.boards.length, 12);
  assert.equal(new Set([...first.boards, ...second.boards].map(board => board.url)).size, 24);
  for (const query of ['a', '... ', 'https://acme.test', 'a@b.test']) await assert.rejects(employerBoards(query), /RADAR_INVALID/);
  await assert.rejects(employerBoards('acme', 0), /RADAR_INVALID/);
  const { name, url } = (await employerBoards('Vercel')).boards[0];
  const options = parseCriteria({ defaults: false, boards: [{ name, url }, { name, url }] });
  const urls: string[] = [];
  await scanOffers(options, { signal, map: async () => assert.fail('Unexpected Map call'),
    board: async (board, stop) => readBoard(board, stop, { read: async endpoint => {
      urls.push(endpoint); return page('{"jobs":[]}', endpoint);
    } }) });
  assert.deepEqual(urls, ['https://boards-api.greenhouse.io/v1/boards/vercel/jobs']);
});

test('JSON boards reject internal jobs, wrong employers and mismatched posting keys', () => {
  const pay = company('https://recruiting.paylocity.com/Recruiting/Jobs/All/' + uuid);
  const row = { JobId: 12345, JobTitle: 'Product Designer', IsInternal: false, ShouldDisplayLocation: false,
    JobLocation: { City: 'Private city', Address: 'Private location' } };
  const feed = parseFeed(pay, '<script>window.pageData = ' + JSON.stringify({ Jobs: [row, { ...row, IsInternal: true }] }) + ';</script>');
  assert.equal(feed.items.length, 1);
  assert.doesNotMatch(JSON.stringify(feed), /Private/);
  assert.equal(feed.items[0].url, 'https://recruiting.paylocity.com/Recruiting/Jobs/Details/12345');
  const breezy = { id: 'a0f1', name: 'QA', url: 'https://demo.breezy.hr/p/a0f1-qa', location: {
    is_remote: true, remote_details: { value: 'hybrid' }, country: { id: 'ES' } } };
  const direct = parseFeed(company('https://demo.breezy.hr'), JSON.stringify([breezy, { ...breezy, id: 'a0f2' }]));
  assert.deepEqual(direct.items.map(item => item.workplace), ['hybrid']);
  const taleez = { activated: true, jobs: [{ label: 'Gestion', slug: 'gestion', location: { country: 'FR' } }, { label: 'Q', slug: '../other' }] };
  assert.equal(parseFeed(company('https://acme.taleez.com'), JSON.stringify(taleez)).items.length, 1);
  const job = { id: uuid, positionTitle: 'Designer', applyLink: 'https://acme.clearcompany.com/careers/jobs/' + uuid + '/apply' };
  assert.equal(parseFeed(company('https://careers-api.clearcompany.com/v1/' + uuid),
    JSON.stringify({ results: [job, { ...job, id: 'wrong' }] })).items[0].url, job.applyLink.slice(0, -6));
  assert.equal(company('https://jobs.ashbyhq.com/acme.ai').provider, 'Ashby');
  assert.equal(company('https://jobs.lever.co/other.ai').provider, 'Lever');
  assert.equal(company('https://acme.pinpointhq.com/').endpoint, 'https://acme.pinpointhq.com/postings.json');
});

test('ApplicantPro identifiers select a fixed same-site JSON endpoint and accept the matching .html posting', async () => {
  const board = company('https://demo.applicantpro.com/jobs/');
  const pending = ['domainId : 123, getParams : {}', JSON.stringify({ success: true, data: { jobs: [
    { title: 'QA', id: 12 }, { title: 'No', id: 13, jobUrl: 'https://other.example/job/13' },
  ] } })];
  const calls: string[] = [];
  const result = await readBoard(board, signal, { read: async url => { calls.push(url); return page(pending.shift()!, url); } });
  assert.deepEqual(calls, ['https://demo.applicantpro.com/jobs/', 'https://demo.applicantpro.com/core/jobs/123?getParams=%7B%7D']);
  assert.equal(result.items.length, 1);
  const { url } = result.items[0];
  const html = '<script type="application/ld+json">' + JSON.stringify({ '@type': 'JobPosting', title: 'QA', description, url: url + '.html' }) + '</script>';
  assert.equal(inspectPage(page(html, url), url).check.status, 'active');
  assert.equal(inspectPage(page(html, url + '3'), url + '3').check.status, 'unknown');
});

test('PageUp and Varbi require matching job ID, a usable description and a public apply link', () => {
  const tests = [
    ['https://careers.pageuppeople.com/123/cw/en/listing/', '<a class="job-link" href="/123/cw/en/job/1234/qa">QA</a>',
      '<div id="job-content"><h2>QA</h2><div id="job-details">' + description + '</div><a class="apply-link" href="https://secure.pageuppeople.com/apply/?lJobID=1234">Apply now</a></div>'],
    ['https://acme.varbi.com', '<div class="position-list-row"><h2><a href="/job/malmo/qa-1234.html">QA</a></h2></div>',
      '<h1 class="job-title">QA</h1><div class="job-desc">' + description + '</div><a class="btn-apply" href="/se/what:login/jobID:1234/type:job/apply:1/">Sök nu</a>'],
  ];
  for (const [site, html, detail] of tests) {
    const url = parseFeed(company(site), html).items[0].url;
    assert.equal(inspectPage(page(detail, url), url).check.status, 'active');
    assert.equal(inspectPage(page(detail.replace('1234', '9999'), url), url).check.status, 'unknown');
  }
});
