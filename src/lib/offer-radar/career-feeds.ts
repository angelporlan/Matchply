import { load, type CheerioAPI } from 'cheerio';
import { htmlText } from '@/lib/offer-import/extract';
import type { Board } from './boards';
import type { PostingDetail } from './detail-api';
import type { Feed } from './feeds';
import { clean, join, posting, record, rows, type Fields, type RawPosting } from './posting';

const formatError = () => new Error('RADAR_FEED_FORMAT');
const slugSeparator = new RegExp('[^\\p{L}\\d]+', 'gu');

function hiBobLocation(job: Fields) {
  if (job.hideLocationInformation) return '';
  const places = rows(job.postingLocations).map(place => join([place.displayValue, place.country], ', '));
  return join([join([job.site, job.country], ', '), ...places]);
}

export function hiBobDetail(data: Fields, id: string, company: string): PostingDetail | null {
  const matches = rows(data.jobAdDetails).filter(job => job.id === id);
  if (matches.length !== 1) return null;
  const job = matches[0];
  if (job.isInternal || job.published === false) return null;
  const parts = [job.description, job.responsibilities, job.requirements, job.benefits]
    .map(value => typeof value === 'string' ? htmlText(value.slice(0, 100_000)) : '').filter(Boolean);
  return { title: clean(job.title), company, description: parts.join('\n\n'), datePosted: job.publishedAt,
    workplace: job.workspaceTypeId, location: hiBobLocation(job) };
}

export function oracleFeed(origin: string, site: string, offset: number) {
  const query = 'onlyData=true&expand=requisitionList.workLocation,requisitionList.secondaryLocations' +
    `&finder=findReqs;siteNumber=${site},limit=50,sortBy=POSTING_DATES_DESC,offset=${offset}&limit=50&offset=${offset}`;
  return origin + '/hcmRestApi/resources/latest/recruitingCEJobRequisitions?' + query;
}

export function adpOrganization(html: string, domain: string) {
  const site = record(JSON.parse(html));
  if (clean(site.domain).toLowerCase() !== domain.toLowerCase() || site.active === false ||
    typeof site.orgoid !== 'string' || !/^[a-z0-9_-]{4,80}$/i.test(site.orgoid)) throw formatError();
  return { org: site.orgoid, company: clean(site.clientName) };
}

function adpLocation(job: Fields) {
  return join(['postingLocations', 'workLocations', 'requisitionLocations'].flatMap(key => rows(job[key]).map(location => {
    const address = record(location.address);
    return join([address.cityName, record(address.countrySubdivisionLevel1).longName, record(address.country).longName], ', ');
  })));
}

export function adpDetail(data: Fields, id: string, company: string): PostingDetail | null {
  const job = rows(data.jobRequisitions).find(row => row.reqId === id);
  if (!job || typeof job.canApply !== 'boolean') return null;
  return { title: clean(job.publishedJobTitle) || clean(job.jobTitle), company, location: adpLocation(job), datePosted: job.postingDate,
    description: [job.jobDescription, job.jobQualifications].filter((s): s is string => typeof s === 'string').map(s => htmlText(s)).join('\n\n'),
    closed: !job.canApply };
}

function zohoLocation(job: Fields) { return join([job.City, job.State, job.Country], ', '); }

/** Some Zoho pages embed one JSON array inside an escaped JS string. Decode
 * the string as data only. Never run any of the downloaded script. */
export function zohoDetail(html: string, id: string): PostingDetail | null {
  const encoded = html.match(/\bvar\s+jobs\s*=\s*JSON\.parse\(\s*'([^']{1,500000})'\s*\)/)?.[1];
  if (!encoded) return null;
  try {
    const source = encoded.replace(/\\(x[\da-f]{2}|u[\da-f]{4}|.)/gi, (_, code: string) =>
      code.length > 1 ? String.fromCharCode(parseInt(code.slice(1), 16)) : code);
    const jobs = rows(JSON.parse(source));
    const job = jobs[0];
    if (jobs.length !== 1 || job.id !== id || typeof job.Publish !== 'boolean' || typeof job.Is_Locked !== 'boolean') return null;
    return { title: clean(job.Posting_Title), location: zohoLocation(job), datePosted: job.Date_Opened,
      closed: !job.Publish || job.Is_Locked, workplace: job.Remote_Job === true ? 'remote' : undefined,
      description: typeof job.Job_Description === 'string' ? htmlText(job.Job_Description) : '' };
  } catch { return null; }
}

export function avatureDetail($: CheerioAPI, url: URL, id: string): PostingDetail | null {
  const action = $('a[href]').toArray().some(el => {
    const link = $(el);
    if (!/^(apply( now)?|solicitar|inscribirme)$/i.test(link.text().trim())) return false;
    try {
      const target = new URL(link.attr('href')!, url);
      return target.origin === url.origin && target.searchParams.get('jobId') === id;
    } catch { return false; }
  });
  const sections = $('main article.article--details');
  if (!action || sections.length < 2) return null;
  return { title: clean(sections.first().text()), description: htmlText(sections.slice(1).toString()) };
}

export function parseCareerFeed(board: Board, body: string): Feed {
  const { name: company, provider } = board;
  const url = new URL(board.url);
  const output: Feed = { items: [], provider };
  const add = (data: Omit<RawPosting, 'company'>) => {
    const card = posting({ ...data, company, provider });
    if (card) output.items.push(card);
  };
  const collection = (source: unknown, total?: unknown) => {
    if (!Array.isArray(source)) throw formatError();
    if (typeof total === 'number' && Number.isSafeInteger(total) && total >= 0) output.total = total;
    return rows(source);
  };
  switch (provider) {
    case 'Phenom': {
      const result = record(JSON.parse(body)?.refineSearch);
      if (result.status !== 200 || !Number.isSafeInteger(result.totalHits)) throw formatError();
      const jobs = record(result.data).jobs;
      for (const job of collection(jobs ?? (result.totalHits === 0 ? [] : null), result.totalHits)) {
        const id = String(job.jobId ?? '');
        // The global search widget can return a UK or US careers site. On
        // these tenants a hard-coded /global/en/ path can produce a false 404.
        const locale = clean(job.locale).toLowerCase().match(/^([a-z]{2})_([a-z]{2,10})$/);
        const visibility = Array.isArray(job.jobVisibility) ? job.jobVisibility : clean(job.jobVisibility).split(',');
        if (!locale || !/^[\w-]{1,120}$/.test(id) || job.siteType !== 'external' ||
            (job.visibilityType && clean(job.visibilityType).toLowerCase() !== 'external') ||
            (job.jobVisibility && !visibility.some(value => clean(value).toLowerCase() === 'external'))) continue;
        const title = htmlText(clean(job.title));
        const slug = title.replace(slugSeparator, '-').replace(/^-|-$/g, '') || 'Job';
        const places = Array.isArray(job.multi_location) ? job.multi_location : [];
        const base = url.host === 'careers.clarivate.com' ? '' : '/' + locale[2] + '/' + locale[1];
        add({ title, url: url.origin + base + '/job/' + id + '/' + encodeURIComponent(slug),
          location: join([job.location || job.cityStateCountry || join([job.city, job.state, job.country], ', '), ...places]),
          publishedAt: job.postedDate, closingDate: job.endDate, contract: job.jobType || job.type });
      }
      break;
    }
    case 'HiBob': {
      for (const job of collection(JSON.parse(body)?.jobAdDetails)) {
        if (typeof job.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(job.id) ||
            job.isInternal || job.published === false) continue;
        add({ title: job.title, url: url.origin + '/jobs/' + job.id, location: hiBobLocation(job),
          publishedAt: job.publishedAt, contract: job.employmentTypeId === 'Temporary' ? 'temporary' : job.employmentType,
          workplace: job.workspaceTypeId });
      }
      break;
    }
    case 'OracleCloud': {
      const data = rows(JSON.parse(body)?.items)[0];
      if (!data || (!data.requisitionList && data.TotalJobsCount !== 0)) throw formatError();
      for (const row of collection(data.requisitionList ?? [], data.TotalJobsCount)) {
        const id = String(row.Id ?? '');
        if (!/^[\w-]{1,80}$/.test(id)) continue;
        const locations = rows(row.secondaryLocations);
        add({ title: row.Title, url: url.href.replace(/\/jobs\/?$/, '/job/' + id), publishedAt: row.PostedDate,
          closingDate: row.PostingEndDate, location: join([row.PrimaryLocation, ...locations.map(l => l.LocationName)]),
          countries: [row.PrimaryLocationCountry, ...locations.map(l => l.CountryCode)], contract: row.JobSchedule });
      }
      break;
    }
    case 'ADP-MyJobs': {
      const data = record(JSON.parse(body));
      for (const row of collection(data.jobRequisitions, data.count)) {
        if (row.canApply === false || typeof row.reqId !== 'string' || !/^[\w-]{1,80}$/.test(row.reqId)) continue;
        add({ title: row.jobTitle, location: adpLocation(row), publishedAt: row.postingDate,
          url: url.href.replace(/\/job-listing\/?$/, '/job-details?reqId=' + row.reqId) });
      }
      break;
    }
    case 'Zoho-Recruit': {
      const data = load(body)('input#jobs').attr('value');
      if (!data) throw formatError();
      for (const row of collection(JSON.parse(data))) {
        if (row.Is_Locked === true || row.Publish === false || typeof row.id !== 'string' || !/^\d{6,30}$/.test(row.id)) continue;
        add({ title: row.Posting_Title, url: url.origin + '/jobs/Careers/' + row.id, location: zohoLocation(row),
          workplace: row.Remote_Job === true ? 'remote' : null, contract: row.Job_Type, publishedAt: row.Date_Opened });
      }
      break;
    }
    case 'Keka': {
      for (const row of collection(JSON.parse(body))) {
        if (!/^\d{1,16}$/.test(String(row.id ?? ''))) continue;
        const locations = rows(row.jobLocations);
        add({ title: row.title, url: url.origin + '/careers/jobdetails/' + row.id, contract: row.jobType, publishedAt: row.publishedOn,
          location: join(locations.map(l => join([l.city, l.countryName], ', '))), countries: locations.map(l => l.countryCode) });
      }
      break;
    }
    case 'Homerun': {
      const $ = load(body, { xml: true });
      if (!$('feed').length) throw formatError();
      $('entry').each((_, el) => {
        const entry = $(el);
        const link = entry.find('link[rel="alternate"]').first().attr('href');
        if (!link?.startsWith(url.origin + '/')) return;
        add({ title: entry.find('title').text(), url: link, location: entry.find('location').text(),
          salary: entry.find('salary_indication').text(), contract: entry.find('type').text(), publishedAt: entry.find('published').text() });
      });
      break;
    }
    case 'Avature': {
      const $ = load(body);
      const jobs = $('article.article--result');
      if (!jobs.length && !/no jobs found|no results found|no matching jobs/i.test($('main').text())) throw formatError();
      jobs.each((_, el) => {
        const link = $(el).find('a[href*="/JobDetail/"]').first();
        const href = link.attr('href');
        if (!href) return;
        try {
          const target = new URL(href, url);
          if (target.origin !== url.origin || !/^\/[\w-]+\/JobDetail\/(?:[^/]+\/)?\d+\/?$/i.test(target.pathname)) return;
          add({ title: link.text(), url: target.href, location: $(el).find('.list-item-location').first().text() });
        } catch { /* Skip malformed cards. */ }
      });
      output.offsets = $('a[href*="jobOffset="]').toArray().map(el => Number($(el).attr('href')?.match(/[?&]jobOffset=(\d+)/)?.[1]))
        .filter(Number.isSafeInteger);
      break;
    }
    default: throw formatError();
  }
  return output;
}
