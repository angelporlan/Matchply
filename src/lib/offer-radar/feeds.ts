import { load } from 'cheerio';
import { structuredPostings } from '@/lib/offer-import/extract';
import type { Board } from './boards';
import { parseCareerFeed } from './career-feeds';
import { clean, join, namedMonthDate, posting, record, rows, salaryRange, type Fields, type RawPosting } from './posting';
import { amazonPosting } from './amazon';
import { workdayDate } from './workday';
import type { RadarCard } from './types';
import { tecnoPosting } from './tecnoempleo';

export type Feed = { items: RadarCard[]; total?: number; next?: boolean; offsets?: number[]; provider: string };
const array = (value: unknown) => Array.isArray(value) ? value : [];
const id = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';

function jsonPosting(board: Board, root: Fields, row: Fields): RawPosting | null {
  const { provider, name: company, url } = board;
  const place = record(row.location);
  switch (provider) {
    case 'Amazon Jobs': {
      const card = amazonPosting(row);
      return card?.countries.includes('ES') ? card : null;
    }
    case 'Paylocity': {
      if (row.IsInternal !== false || !/^\d+$/.test(id(row.JobId))) return null;
      const location = record(row.JobLocation);
      return { title: row.JobTitle, company, url: 'https://recruiting.paylocity.com/Recruiting/Jobs/Details/' + row.JobId,
        location: row.ShouldDisplayLocation === true ? join([location.City, location.State, location.Country]) : '',
        workplace: row.IsRemote === true ? 'remote' : null, publishedAt: row.PublishedDate };
    }
    case 'Breezy': {
      if (!/^[\da-f]+$/i.test(id(row.id)) || typeof row.url !== 'string' ||
          !row.url.startsWith(new URL(url).origin + '/p/' + row.id + '-')) return null;
      const country = record(place.country);
      return { title: row.name, company, url: row.url, publishedAt: row.published_date, countries: [country.id],
        location: join([place.name, country.name]), contract: record(row.type).id,
        workplace: record(place.remote_details).value || (place.is_remote === true ? 'remote' : null) };
    }
    case 'ApplicantPro': {
      if (!/^\d+$/.test(id(row.id))) return null;
      const target = new URL('/jobs/' + row.id, url).href;
      if (row.jobUrl && row.jobUrl !== target) return null;
      return { title: row.title, company, url: target, location: join([row.city, row.stateName, row.iso3]),
        workplace: row.workplaceType, contract: row.employmentType };
    }
    case 'Taleez':
      if (root.activated !== true || !/^[a-z0-9-]+$/i.test(clean(row.slug))) return null;
      return { title: row.label, company, url: 'https://taleez.com/apply/' + clean(row.slug), publishedAt: row.publishDate,
        location: join([place.city, place.region, place.country]), countries: [place.country], contract: row.contract };
    case 'ClearCompany': {
      if (typeof row.applyLink !== 'string' || !/^https:\/\/[\w-]+\.clearcompany\.com\/careers\/jobs\/[\da-f-]{36}\/apply$/i.test(row.applyLink)
        || row.applyLink.split('/')[5] !== row.id) return null;
      return { title: row.positionTitle, company, url: row.applyLink.slice(0, -6), location: row.location,
        countries: rows(row.locations).map(location => location.country) };
    }
    case 'Greenhouse':
      return { title: row.title, company: row.company_name || company, url: row.absolute_url, location: place.name,
        publishedAt: row.first_published, closingDate: row.application_deadline };
    case 'Lever': {
      const categories = record(row.categories);
      const salary = record(row.salaryRange);
      return { title: row.text, company, url: row.hostedUrl, location: join(array(categories.allLocations)) || categories.location,
        countries: [row.country], workplace: row.workplaceType, contract: categories.commitment,
        ...salaryRange(salary.min, salary.max, salary.currency, /^(per-year|year|annual)$/i.test(clean(salary.interval))) };
    }
    case 'Ashby': {
      if (row.isListed === false) return null;
      const locations = [{ location: row.location, address: row.address }, ...rows(row.secondaryLocations)];
      const address = locations.map(entry => record(record(entry.address).postalAddress).addressCountry);
      const compensation = record(row.compensation);
      const base = rows(compensation.summaryComponents).find(s => s.compensationType === 'Salary' && s.interval === '1 YEAR');
      const annual = base ? salaryRange(base.minValue, base.maxValue, base.currencyCode, true) : {};
      return { title: row.title, company, url: row.jobUrl, location: join([...locations.map(entry => entry.location), ...address]),
        countries: address, workplace: row.workplaceType || (row.isRemote === true ? 'remote' : null), contract: row.employmentType,
        publishedAt: row.publishedAt, salary: compensation.scrapeableCompensationSalarySummary || compensation.compensationTierSummary, ...annual };
    }
    case 'SmartRecruiters': {
      const slug = new URL(url).pathname.split('/')[1];
      if (!/^\d+$/.test(id(row.id)) || (row.visibility && clean(row.visibility).toUpperCase() !== 'PUBLIC')) return null;
      return { title: row.name, company: record(row.company).name || company, url: `https://jobs.smartrecruiters.com/${slug}/${row.id}`,
        location: clean(place.fullLocation).replace(/,\s*,/g, ',') || join([place.city, place.country]),
        workplace: place.hybrid === true ? 'hybrid' : place.remote === true ? 'remote' : null,
        countries: [place.country], contract: record(row.typeOfEmployment).label, publishedAt: row.releasedDate };
    }
    case 'Recruitee': {
      if (row.status && row.status !== 'published') return null;
      const salary = record(row.salary);
      return { title: row.title, company: row.company_name || company, url: row.careers_url, location: row.location,
        workplace: row.hybrid === true ? 'hybrid' : row.remote === true ? 'remote' : row.on_site === true ? 'onsite' : null,
        countries: [row.country_code], contract: row.employment_type_code, publishedAt: row.published_at, closingDate: row.close_at,
        ...salaryRange(salary.min, salary.max, salary.currency, /^(year|yearly|annual)$/i.test(clean(salary.period))) };
    }
    case 'Workable':
      return { title: row.title, company: root.name || company, url: row.shortlink || row.url,
        location: join([row.city, row.country]), countries: rows(row.locations).map(entry => entry.countryCode),
        workplace: row.telecommuting === true ? 'remote' : null, contract: row.employment_type, publishedAt: row.published_on };
    case 'BambooHR':
      if (!/^\d+$/.test(id(row.id))) return null;
      return { title: row.jobOpeningName, company, url: new URL(`/careers/${row.id}`, url).href,
        location: join([place.city, place.state, record(row.atsLocation).country]), contract: row.employmentStatusLabel,
        workplace: row.isRemote === true ? 'remote' : null };
    case 'Pinpoint': {
      if (typeof row.url !== 'string' || !row.url.startsWith(new URL(url).origin + '/')) return null;
      const pay = row.compensation_visible === true ? salaryRange(row.compensation_minimum, row.compensation_maximum,
        row.compensation_currency, /^(annual|yearly|year)$/i.test(clean(row.compensation_frequency))) : {};
      return { title: row.title, company, url: row.url, location: join([place.city, place.province, place.name]),
        workplace: row.workplace_type, contract: row.employment_type, closingDate: row.deadline_at, ...pay };
    }
    case 'Manfred': {
      if (row.status !== 'ACTIVE' || !/^\d+$/.test(id(row.id)) || !/^[\wÀ-ÿ-]+$/.test(clean(row.slug))) return null;
      const percent = row.remotePercentage;
      return { title: row.position, company: record(row.company).name,
        url: `https://www.getmanfred.com/ofertas-empleo/${row.id}/${encodeURIComponent(clean(row.slug))}`,
        location: join(array(row.locations)), contract: row.isFreelance === true ? 'contract' : null,
        workplace: percent === 100 ? 'remote' : percent === 0 ? 'onsite' : typeof percent === 'number' && percent > 0 && percent < 100 ? 'hybrid' : null,
        ...salaryRange(row.salaryFrom, row.salaryTo, row.currency, true) };
    }
    case 'Workday': {
      const path = clean(row.externalPath, 1200);
      if (!/^\/job\/[^?#\\]+$/.test(path) || path.includes('..') || /%(?:2f|5c|2e|25)/i.test(path)) return null;
      const location = path.match(/^\/job\/([^/]+)\//)?.[1];
      return { title: row.title, company, url: url.replace(/\/$/, '') + path,
        location: clean(row.locationsText) || location?.replace(/-/g, ' '),
        publishedAt: workdayDate(row.postedOn), contract: row.timeType, workplace: row.remoteType };
    }
    case 'LaraJobs': {
      const path = clean(row.applyUrl);
      if (row.origin !== 'direct' || !/^\/jobs\/[\w-]+\/apply$/.test(path)) return null;
      const salary = record(row.salary);
      return { title: row.title, company: row.company, url: new URL(path, url).href,
        location: join(rows(row.locations).map(entry => entry.label)), countries: rows(row.locations).map(entry => entry.country),
        contract: array(row.employment)[0], workplace: join(array(row.workplaces)), publishedAt: row.postedOn,
        salary: join([salary.amount, salary.period], ' ') };
    }
    default: return null;
  }
}

function parseJson(board: Board, data: unknown): Feed {
  const root = record(data);
  if (board.provider === 'Amazon Jobs' && root.error) throw new Error('RADAR_FEED_FORMAT');
  const collection = ['Manfred', 'Lever', 'Breezy'].includes(board.provider) ? data
    : board.provider === 'Paylocity' ? root.Jobs : board.provider === 'ClearCompany' ? root.results
    : board.provider === 'ApplicantPro' ? (root.success === true ? record(root.data).jobs : null)
    : board.provider === 'SmartRecruiters' ? root.content : board.provider === 'Recruitee' ? root.offers
    : board.provider === 'Pinpoint' ? root.data : board.provider === 'BambooHR' ? root.result : board.provider === 'Workday' ? root.jobPostings
    : board.provider === 'LaraJobs' ? record(record(record(root.props).groups).direct).data : root.jobs;
  if (!Array.isArray(collection)) throw new Error('RADAR_FEED_FORMAT');
  const items = rows(collection).flatMap(row => {
    const raw = jsonPosting(board, root, row);
    const card = raw && posting({ ...raw, provider: board.provider });
    return card ? [card] : [];
  });
  const total = board.provider === 'Amazon Jobs' ? root.hits : root.totalFound ?? root.total ?? record(root.meta).total ?? record(root.data).jobCount;
  return { provider: board.provider, items, ...(typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? { total } : {}) };
}

function parseXml(board: Board, html: string): Feed {
  const $ = load(html, { xml: true });
  const personio = board.provider === 'Personio';
  if (!$(personio ? 'workzag-jobs' : 'rss channel').length) throw new Error('RADAR_FEED_FORMAT');
  const items: RadarCard[] = [];
  $(personio ? 'position' : 'item').slice(0, 10000).each((_, node) => {
    const root = $(node);
    const field = (tag: string) => root.children(tag).first().text().trim();
    if (board.provider === 'Tecnoempleo') {
      const card = tecnoPosting(board.endpoint, field('title'), field('link'), field('pubDate'), field('description'));
      if (card) items.push(card);
      return;
    }
    if (personio && !/^\d+$/.test(field('id'))) return;
    const mode = field('remoteStatus');
    const card = posting(personio ? {
      title: field('name'), company: field('subcompany') || board.name, provider: board.provider,
      url: new URL(`/job/${field('id')}`, board.url).href, location: join([field('office'), field('additionalOffices')]),
      contract: field('employmentType') === 'intern' ? 'internship' : field('schedule'),
    } : {
      title: field('title'), company: board.name, provider: board.provider, url: field('link'), publishedAt: field('pubDate'),
      workplace: mode === 'fully' ? 'remote' : mode === 'none' ? null : mode,
      location: join(root.find('tt\\:location').toArray().flatMap(loc => [
        $(loc).find('tt\\:city').text() || $(loc).find('tt\\:name').text(), $(loc).find('tt\\:country').text(),
      ])),
    });
    if (card) items.push(card);
  });
  return { items, provider: board.provider };
}

function parseHtml(board: Board, html: string, pageNumber: number): Feed {
  const $ = load(html);
  if ($('#challenge-form, #cf-challenge-running, input[type="password"]').length ||
      /just a moment|access denied|acceso denegado/i.test($('title').text())) throw new Error('OFFER_PORTAL_BLOCKED');
  if (board.provider === 'LaraJobs') return parseJson(board, JSON.parse($('script[data-page]').first().text()));
  if (board.provider === 'Paylocity') {
    const data = $('script').toArray().map(node => $(node).text().match(/window\.pageData\s*=\s*(\{[^\n\r]*\})\s*;/)?.[1]).find(Boolean);
    if (!data) throw new Error('RADAR_FEED_FORMAT');
    return parseJson(board, JSON.parse(data));
  }
  const items: RadarCard[] = [];
  const host = new URL(board.endpoint).host;
  const add = (provider: string, row: Omit<RawPosting, 'company'>) => {
    if (typeof row.url !== 'string' || !row.url) return;
    let url: URL;
    try { url = new URL(row.url, board.endpoint); } catch { return; }
    if (url.protocol !== 'https:' || (url.host !== host &&
      !(provider === 'Factorial' && url.hostname.split('.')[0] === host.split('.')[0] && /^[\w-]+\.factorial(?:hr)?\.(?:com|es|pt|fr|it|de|co\.uk|com\.br)$/.test(url.hostname)))) return;
    const card = posting({ ...row, url: url.href, company: board.name, provider });
    if (card) items.push(card);
  };
  if (board.provider === 'Jobvite') $('.jv-job-list-name a[href*="/job/"]').each((_, node) => {
    const link = $(node);
    add('Jobvite', { title: link.text(), url: link.attr('href'), location: link.closest('tr').find('.jv-job-list-location').text() });
  });
  if (board.provider === 'PageUp') $('a.job-link[href*="/job/"]').each((_, node) => {
    const link = $(node), row = link.closest('tr');
    const prefix = new URL(board.endpoint).pathname.replace(/listing\/?$/, 'job/');
    if (link.attr('href')?.replace(new URL(board.endpoint).origin, '').startsWith(prefix)) {
      add('PageUp', { title: link.text(), url: link.attr('href'), location: row.find('.location').text(),
        contract: row.find('.work-type').text().split(' - ').pop() });
    }
  });
  if (board.provider === 'Varbi') $('.position-list-row h2 a[href*="/job/"]').each((_, node) => {
    const link = $(node), row = link.closest('.position-list-row');
    add('Varbi', { title: link.text(), url: link.attr('href'), location: row.find('.town').text(),
      closingDate: row.find('.last-application-date').text().match(/\d{4}-\d{2}-\d{2}/)?.[0] });
  });
  if (board.provider === 'JazzHR') $('a.resumator-job-title-link[href*="/apply/"]').each((_, node) => {
    const link = $(node);
    add('JazzHR', { title: link.text(), url: link.attr('href'),
      location: link.parent().parent().find('.resumator-job-location').first().parent().text().replace(/^[^:]*:\s*/, '') });
  });
  if (board.provider === 'SuccessFactors') $('tr.data-row').each((_, node) => {
    const link = $(node).find('a.jobTitle-link[href*="/job/"]').first();
    const location = clean($(node).find('.jobLocation').first().text());
    add('SuccessFactors', { title: link.text(), url: link.attr('href'), location,
      countries: [location.match(/,\s*([A-Z]{2})$/)?.[1]], publishedAt: namedMonthDate($(node).find('.jobDate').first().text()) });
  });
  if (board.provider === 'JOIN') $('a[href*="/companies/"]').each((_, node) => {
    const link = $(node);
    const href = link.attr('href') || '';
    if (!/^\/companies\/[\w-]+\/\d+(?:-|$)/.test(href.replace(/^https:\/\/join\.com/, ''))) return;
    add('JOIN', { title: link.find('h2,h3,[class*="body-strong"]').first().text(), url: href,
      location: link.find('[class*="caption"]').last().siblings().first().text() });
  });
  $('[data-job-postings-url]').each((_, node) => {
    const el = $(node);
    const place = el.attr('data-location-key')?.replace(/^city:/, '').replace(/-/g, ' ');
    const title = el.find('.factorial__headingFontFamily, span > div').first().text();
    const mode = el.find('div').toArray().map(el => clean($(el).text())).find(text => /^(remote|remot[oa]|onsite|hybrid|híbrido|presencial)$/i.test(text));
    add('Factorial', { title, url: el.attr('data-job-postings-url'), location: place,
      workplace: mode || (el.attr('data-is-remote') === 'true' ? 'remote' : null), contract: el.attr('data-contract-type') });
  });
  $('a.kt-widget4__username[href], a.vb-job-title[href]').each((_, node) => {
    const el = $(node);
    const info = el.closest('.kt-widget4__info');
    add('Viterbit', { title: el.text(), url: el.attr('href'), location: info.find('.la-map-marker').parent().text(),
      workplace: info.find('.la-briefcase, .la-laptop').parent().text() });
  });
  $('a.job-card[href*="/jobs/"]').each((_, node) => {
    const el = $(node);
    add('Bizneo', { title: el.find('.title').text(), url: el.attr('href'), location: el.find('.details span:not(.aggregation)').first().text(),
      workplace: el.find('.details span:not(.aggregation)').eq(1).text() });
  });
  $('.js-careers-page-job-list-item').each((_, node) => {
    const el = $(node);
    add('Trakstar', { title: el.find('.js-job-list-opening-name').text(), url: el.attr('data-href') || el.find('a').first().attr('href'),
      location: el.find('.js-job-list-opening-loc').text() });
  });
  if (!items.length) for (const data of structuredPostings($)) {
    const location = record(record(data.jobLocation).address);
    add('JobPosting', { title: data.title, url: data.url, location: join([location.addressLocality, location.addressCountry]),
      countries: [location.addressCountry], workplace: data.jobLocationType, publishedAt: data.datePosted,
      closingDate: data.validThrough, contract: data.employmentType });
  }
  if (!items.length && !$('.career-site, [data-controller="job-filters"], .vb-job-list, .js-careers-page-job-list').length) {
    throw new Error('RADAR_FEED_FORMAT');
  }
  const next = $('a[rel="next"], .pagination a.next:not(.disabled)').length > 0 ||
    $('a[href*="?page="]').toArray().some(node => Number($(node).attr('href')?.match(/[?&]page=(\d+)/)?.[1]) > pageNumber);
  const offsets = $('.pagination a[href*="startrow="]').toArray()
    .map(node => Number($(node).attr('href')?.match(/[?&]startrow=(\d+)/)?.[1])).filter(n => n > 0);
  return { provider: items[0]?.provider ?? board.provider, items, next,
    ...(board.provider === 'SuccessFactors' && { offsets }) };
}

export function parseFeed(board: Board, body: string, pageNumber = 1): Feed {
  switch (board.provider) {
    case 'Phenom': case 'HiBob': case 'OracleCloud': case 'ADP-MyJobs': case 'Zoho-Recruit': case 'Keka':
    case 'Homerun': case 'Avature': return parseCareerFeed(board, body);
    case 'Personio': case 'Teamtailor': case 'Tecnoempleo': return parseXml(board, body);
    case 'Factorial': case 'Viterbit': case 'Bizneo': case 'LaraJobs': case 'Trakstar':
    case 'Paylocity': case 'PageUp': case 'Varbi':
    case 'Jobvite': case 'JazzHR': case 'SuccessFactors': case 'JOIN': case 'HTML': return parseHtml(board, body, pageNumber);
    default: return parseJson(board, JSON.parse(body));
  }
}
