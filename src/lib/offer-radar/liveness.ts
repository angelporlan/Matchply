import { load, type CheerioAPI } from 'cheerio';
import { htmlText, structuredPostings } from '@/lib/offer-import/extract';
import { atsRoute } from '@/lib/offer-import/ats-route';
import { hiBobTenant, isFactorialHost, isPhenomHost } from '@/lib/offer-import/hosted-boards';
import { discoveryUrl, samePublicPosting } from '@/lib/offer-import/identity';
import { assertPublicOfferUrl, downloadAdpJobs, downloadBoardFeed, downloadInfoJobs, infoJobsEnabled, downloadPublicPage, downloadPublicText, PublicHttpError, type PublicPage } from '@/lib/offer-import/public-page';
import { usableOfferDescription } from '@/lib/offer-import/types';
import { detailEndpoint, type PostingDetail } from './detail-api';
import { adpDetail, adpOrganization, avatureDetail, hiBobDetail, zohoDetail } from './career-feeds';
import { infoJobsDetail, infoJobsId } from './infojobs';
import { paced } from './net';
import { clean, closingDates, join, namedMonthDate, postingDate, record, type Fields } from './posting';
import type { LiveCheck, LiveReason, LiveStatus, RadarCard } from './types';

export type Inspection = { check: LiveCheck; detail?: PostingDetail };
export type CheckOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
  now?: Date;
  page?: typeof downloadPublicPage;
  api?: typeof downloadPublicText;
  infoJobs?: typeof downloadInfoJobs;
  adp?: typeof downloadAdpJobs;
};
function result(status: LiveStatus, reason: LiveReason, now: Date, detail?: PostingDetail): Inspection {
  return { check: { status, reason, checkedAt: now.toISOString() }, ...(detail && { detail }) };
}

export function deadlinePassed(value: unknown, now: Date) {
  const dates = closingDates(value);
  return !!dates && dates.closingAt <= now.toISOString();
}

/** Repeated reads often omit the deadline. Only a new explicit date can
 * extend a deadline that has already passed. */
export function respectDeadline(inspection: Inspection, card: Pick<RadarCard, 'closingAt' | 'closingDate'>, now = new Date()): Inspection {
  if (inspection.check.status !== 'active') return inspection;
  const end = inspection.detail?.validThrough;
  const passed = end ? deadlinePassed(end, now) : deadlinePassed(card.closingAt, now) || deadlinePassed(card.closingDate, now);
  return passed ? result('expired', 'deadline', now) : inspection;
}

function fromDetail(data: PostingDetail, reason: 'api' | 'posting' | 'apply', now: Date): Inspection {
  if (data.closed || closedNotice(clean(data.description, 300), true)) return result('expired', 'closed', now);
  if (deadlinePassed(data.validThrough, now)) return result('expired', 'deadline', now);
  const start = postingDate(data.datePosted);
  const malformedEnd = data.validThrough != null && data.validThrough !== '' && !postingDate(data.validThrough);
  const title = clean(data.title, 240);
  const description = data.description.replace(/\0/g, '').trim();
  if (malformedEnd || (start && start > now) || !title || !usableOfferDescription(description)) {
    return result('unknown', 'ambiguous', now);
  }
  return result('active', reason, now, { ...data, title, description: description.slice(0, 60000) });
}

const CLOSED = [
  /\bthis (?:job|position|posting|role|vacancy|opportunity)(?: posting| opening| listing)? (?:is (?:now )?(?:closed|expired|unavailable|no longer (?:available|active|open))|has (?:expired|closed|been (?:closed|filled|removed)))\b/i,
  /\b(?:this (?:job|position|role|vacancy) is |we are |we're )?(?:no longer|not) (?:accepting|taking) applications\b(?! (?:by|via|through|from) )/i,
  /\b(?:job (?:not found|has expired|is no longer available)|position (?:has been filled|is no longer available)|applications (?:have closed|are (?:now )?closed))\b/i,
  /\b(?:esta |la )?(?:oferta|vacante|posici[oó]n)(?: de (?:empleo|trabajo))? (?:ya no (?:est[aá] (?:disponible|activa)|(?:admite|acepta) (?:m[aá]s |nuevas )?(?:solicitudes|candidaturas|inscripciones)|existe)|(?:ha |est[aá] |ha sido )?(?:caducad[ao]|expirad[ao]|cerrad[ao]|cubiert[ao]|eliminad[ao]|finalizad[ao]|retirad[ao]|inactiv[ao])|no (?:encontrada|disponible))\b/i,
  /\b(?:ya )?no se (?:aceptan|admiten) (?:m[aá]s |nuevas )?(?:solicitudes|candidaturas|inscripciones)\b(?! (?:por|v[ií]a|de) )/i,
  /\b(?:proceso de selecci[oó]n|plazo de inscripci[oó]n) (?:ha )?(?:finalizado|cerrado)\b/i,
  /cette offre n.est plus disponible|cette annonce a expiré|diese stelle ist nicht mehr verfügbar|esta vaga (?:foi encerrada|não está mais disponível)/i,
];
function closedNotice(text: string, leading = false) {
  return CLOSED.some(pattern => {
    const match = pattern.exec(text);
    if (!match) return false;
    if (leading) return match.index === 0;
    return !/\b(?:if|when|once|si|cuando)\s*$/i.test(text.slice(0, match.index));
  });
}
const APPLY = /^(?:apply(?: now| for (?:this )?(?:position|role|job)| with (?:linkedin|indeed))?|submit application|inscribirme(?: (?:a|en) (?:esta|la) oferta)?|solicitar(?: ahora| empleo| puesto)?|aplicar(?: ahora)?|postular(?:me)?|enviar (?:mi )?candidatura|bewerben|jetzt bewerben|postuler)$/i;
const GENERIC = /^\/(?:(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:jobs|careers|job-search|buscar|search|ofertas(?:-empleo)?|empleo|vacancies|open-positions|positions)(?:\/search)?)?\/?$/i;
const WALL = /access denied|403 forbidden|just a moment|attention required|verify (?:you are|you're|that you are) human|verifica que eres humano|acceso denegado|sign in to (?:view|continue)|captcha/i;

function corresponds(candidate: unknown, expected: URL) {
  if (!candidate) return true;
  if (typeof candidate !== 'string') return false;
  try {
    return samePublicPosting(new URL(candidate, expected).href, expected.href);
  } catch { return false; }
}

/** A missing control can be a JS-only form. An explicitly disabled or
 * mismatched one contradicts an otherwise plausible structured posting. */
function applicationAction($: CheerioAPI, target: URL, applicationPath?: string) {
  const controls = $('a,button,input[type="submit"],[role="button"]').toArray().filter(el => {
    const button = $(el);
    const label = clean(button.text()) || clean(button.attr('value')) || clean(button.attr('aria-label'));
    return APPLY.test(label.replace(/\s*[»›→]+$/, ''));
  });
  if (!controls.length) return null;
  return controls.some(el => {
    const button = $(el);
    const disabled = '[disabled],[aria-disabled="true"],.disabled';
    if (button.closest(disabled).length || button.find(disabled).length) return false;
    const link = button.closest('a');
    if (!link.length) return !applicationPath;
    const href = link.attr('href')?.trim();
    if (!href || href.startsWith('#')) return false;
    try {
      const dest = new URL(href, target);
      if (!/^https?:$/.test(dest.protocol) || dest.username || dest.password) return false;
      if (!applicationPath) return dest.href !== target.href;
      return dest.origin === target.origin && dest.pathname.replace(/\/$/, '') === applicationPath &&
        samePublicPosting(dest.href, target.href);
    } catch { return false; }
  });
}

function structuredDetail(post: Fields, $: CheerioAPI, target: URL): PostingDetail {
  const org = record(post.hiringOrganization);
  const location = record(record(post.jobLocation).address);
  let description = typeof post.description === 'string' ? htmlText(post.description) : '';
  if (target.hostname === 'www.getmanfred.com' && /^(?:\/es)?\/ofertas-empleo\/\d+\//.test(target.pathname)) {
    const main = $('main').first().clone();
    main.find('button, form, [class*="related"], [class*="similar"]').remove();
    const text = htmlText(main.html() || '');
    if (text.length > description.length) description = text;
  }
  return { title: clean(post.title), description, company: clean(org.name),
    location: join([location.addressLocality, location.addressCountry]), validThrough: post.validThrough,
    datePosted: post.datePosted, workplace: post.jobLocationType };
}

export function inspectPage(page: PublicPage, requested: string, now = new Date()): Inspection {
  const target = assertPublicOfferUrl(page.url);
  const initial = assertPublicOfferUrl(requested);
  const $ = load(page.html);
  $('noscript, template, [hidden], [inert], [aria-hidden="true"], [class*="related-job"], [class*="similar-job"], [class*="recommended-job"]').remove();
  $('[style]').filter((_, el) => /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test($(el).attr('style')!)).remove();
  const heading = clean($('[itemprop="title"]').first().text() || $('meta[property="og:title"]').attr('content') || $('h1').first().text(), 300);
  const header = clean($('title').text() + ' ' + heading);
  if (WALL.test(header) || $('#challenge-form, #cf-challenge-running').length ||
    /\/(?:authwall|login|sign-?in|checkpoint|captcha)(?:\/|$)/i.test(target.pathname) ||
    ($('input[type="password"]').length && /log in|sign in|iniciar sesi[oó]n/i.test(header))) return result('unknown', 'blocked', now);
  const canonical = $('link[rel="canonical"]').attr('href');
  if (!corresponds(initial.href, target) || !corresponds(canonical, target)) return result('unknown', 'redirect', now);
  const route = atsRoute(new URL(discoveryUrl(target.href)));
  if (GENERIC.test(target.pathname) && !route && !Array.from(target.searchParams).some(([key, value]) =>
    /^(?:id|job_?id|gh_jid|reqId|vacancyId)$/i.test(key) && /^[\w-]+$/.test(value))) return result('unknown', 'ambiguous', now);

  let postings = structuredPostings($);
  // Some Trakstar HTML contains literal newlines in JSON-LD strings.
  if (!postings.length && target.hostname.endsWith('.hire.trakstar.com')) {
    try {
      const job = record(JSON.parse($('script[type="application/ld+json"]').first().text().replace(/\r?\n/g, ' ')));
      if (job['@type'] === 'JobPosting') postings = [job];
    } catch { /* Continue with the visible page. */ }
  }
  $('script, style, nav, footer, aside').remove();
  // Phenom ships both states on the same page. Its inactive template can
  // contain a closure notice even when the matching posting is still open.
  if (isPhenomHost(target.host)) {
    $('[ph-page-state].hide, [ph-page-state].phw-d-none').remove();
    if ($('[ph-page-state="expired"]').length && !$('[ph-page-state="exists"]').length) {
      return result('expired', 'closed', now);
    }
  }
  const notices = $('h1,h2,[role="alert"],.alert,.job-closed,.jobs-details-top-card__apply-error,.jobs-unified-top-card__closed-job')
    .slice(0, 16).map((_, el) => $(el).text()).get().join(' ');
  const beginning = clean($('body').text(), 1800);
  if (closedNotice(header) || closedNotice(clean(notices, 1500)) || closedNotice(beginning)) return result('expired', 'closed', now);
  const action = applicationAction($, target, route?.applicationPath);
  if (postings.length) {
    const matching = postings.filter(post => (postings.length === 1 || post.url) && corresponds(post.url, target));
    if (matching.length !== 1) return result('unknown', 'ambiguous', now);
    if (route && isPhenomHost(target.host)) {
      const identifier = record(matching[0].identifier).value;
      const requisition = clean(String(identifier ?? '')).replace(/-/g, '');
      const canonicalSequence = canonical && corresponds(canonical, target) && requisition.length >= 5 &&
        route.id.includes(requisition + 'EXTERNAL');
      if (identifier != null ? String(identifier) !== route.id && !canonicalSequence : !canonical || !corresponds(canonical, target)) {
        return result('unknown', 'redirect', now);
      }
    }
    const post = matching[0];
    const status = clean(post.jobPostingStatus).toLowerCase();
    if (post.active === false || post.isActive === false || post.acceptingApplications === false ||
      /^(?:closed|expired|filled|inactive|archived|withdrawn|removed|cancelled|canceled)$/.test(status)) {
      return result('expired', 'closed', now);
    }
    if (post.jobPostingStatus != null && !/^(?:active|open|published)$/.test(status)) return result('unknown', 'ambiguous', now);
    const inspected = fromDetail(structuredDetail(post, $, target), 'posting', now);
    return action === false && inspected.check.status === 'active' ? result('unknown', 'ambiguous', now) : inspected;
  }
  if (route && target.hostname.includes('.zohorecruit.')) {
    const detail = zohoDetail(page.html, route.id);
    if (detail) return fromDetail(detail, 'posting', now);
    return result('unknown', 'ambiguous', now);
  }
  if (route && target.hostname.endsWith('.avature.net')) {
    const detail = avatureDetail($, target, route.id);
    if (detail) return fromDetail(detail, 'apply', now);
    return result('unknown', 'ambiguous', now);
  }
  if (route && target.hostname.endsWith('.keka.com')) {
    if ($('[selectedjobid]').first().attr('selectedjobid') === route.id && $('#apply-job:not([disabled]):not([aria-disabled="true"])').length) {
      return fromDetail({ title: heading, description: htmlText($('.job-description-container').first().html() || '') }, 'apply', now);
    }
    return result('unknown', 'ambiguous', now);
  }
  if (target.hostname.endsWith('.varbi.com')) {
    const id = target.pathname.match(/-(\d+)\.html$/)?.[1];
    const action = $('a.btn-apply[href]').first().attr('href');
    if (id && action?.includes('/jobID:' + id + '/') && $('h1.job-title').length === 1) {
      const deadline = $('th').filter((_, el) => /Sista ansökningsdag|Last application date/i.test($(el).text())).next().text().trim();
      return fromDetail({ title: clean($('h1.job-title').text()), description: htmlText($('.job-desc').first().html() || ''),
        validThrough: deadline }, 'apply', now);
    }
  }
  if (target.hostname === 'careers.pageuppeople.com') {
    const id = target.pathname.match(/\/job\/(\d+)(?:\/|$)/)?.[1];
    const action = $('#job-content a.apply-link[href]').first().attr('href');
    if (id && action && /[?&]lJobID=\d+(?:&|$)/i.test(action) && action.match(/[?&]lJobID=(\d+)/i)?.[1] === id) {
      return fromDetail({ title: clean($('#job-content h2').first().text()), description: htmlText($('#job-details').html() || '') }, 'apply', now);
    }
  }
  const requisition = target.pathname.match(/\/job\/[^/]+\/(\d{5,})\/?$/)?.[1];
  if (requisition && $('.jobDisplayShell[itemtype$="/JobPosting"]').length === 1 && $('a.dialogApplyBtn').length) {
    const apply = $('a.dialogApplyBtn[href]:not([disabled]):not([aria-disabled="true"])').toArray().some(node => {
      try {
        const href = new URL($(node).attr('href')!, target);
        return href.origin === target.origin && href.pathname.replace(/\/$/, '') === '/talentcommunity/apply/' + requisition;
      } catch { return false; }
    });
    if (!apply) return result('unknown', 'ambiguous', now);
    return fromDetail({ title: heading, company: clean($('meta[itemprop="hiringOrganization"]').attr('content')),
      location: clean($('#job-location .jobGeoLocation').first().text()),
      datePosted: namedMonthDate($('#job-date').text().replace(/^[^:]*:/, '')),
      validThrough: $('meta[itemprop="validThrough"]').attr('content'),
      description: htmlText($('.jobDisplayShell [itemprop="description"]').first().html() || '') }, 'apply', now);
  }
  if (route?.applicationPath && isFactorialHost(target.hostname)) {
    const body = $('.styledText');
    if (!action || !canonical || $('h1').length !== 1 || body.length !== 1) return result('unknown', 'ambiguous', now);
    return fromDetail({ title: clean($('h1').text()), description: htmlText(body.html() || '') }, 'apply', now);
  }
  const selected = $('.detail-content-block-conditions, [class*="job-detail-description-"], .show-more-less-html__markup, .jobs-description__content, #jobDescriptionText, [itemprop="description"], [data-testid="job-description"], .job-description, .description.ql-editor').first();
  const container = selected.length ? selected : $('main,article').first();
  if (action && heading && container.length && (selected.length || $('h1').length === 1 && $('article').length <= 1)) {
    const company = clean($('meta[itemprop="hiringOrganization"]').attr('content')) ||
      clean($('.topcard__org-name-link,[itemprop="hiringOrganization"]').first().text()) ||
      clean($('meta[property="og:site_name"]').attr('content'));
    return fromDetail({ title: heading, company, description: htmlText(container.html() || '') }, 'apply', now);
  }
  return result('unknown', 'ambiguous', now);
}

function classifyFailure(error: unknown, now: Date) {
  if (error instanceof PublicHttpError) {
    if (error.redirected && [404, 410].includes(error.status)) return result('unknown', 'redirect', now);
    if (error.status === 404 || error.status === 410) return result('expired', error.status === 404 ? 'http404' : 'http410', now);
  }
  if (error instanceof Error) {
    if (error.message === 'OFFER_PORTAL_BLOCKED') return result('unknown', 'blocked', now);
    if (/OFFER_URL_(BLOCKED|INVALID)/.test(error.message)) return result('unknown', 'unsafe', now);
    if (error.name === 'TimeoutError' || error.name === 'AbortError') return result('unknown', 'timeout', now);
  }
  return result('unknown', 'unavailable', now);
}

/** Reuse a response that has already been fetched by the importer. */
export async function readUnexpiredPage(url: string, signal: AbortSignal,
  read: (url: string, signal: AbortSignal) => Promise<PublicPage> = downloadPublicPage) {
  let page: PublicPage;
  try { page = await read(url, signal); }
  catch (error) {
    if (classifyFailure(error, new Date()).check.status === 'expired') throw new Error('OFFER_EXPIRED');
    throw error;
  }
  const { check } = inspectPage(page, url);
  if (check.status === 'expired') throw new Error('OFFER_EXPIRED');
  if (check.reason === 'blocked') throw new Error('OFFER_PORTAL_BLOCKED');
  if (check.reason === 'redirect') return null;
  return page;
}

export async function inspectOffer(raw: string | null, options: CheckOptions = {}): Promise<Inspection> {
  const now = options.now ?? new Date();
  options.signal?.throwIfAborted();
  if (!raw?.trim()) return result('unknown', 'no_link', now);
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 9000);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const readApi = async (target: URL) => {
    const id = (options.infoJobs || infoJobsEnabled()) && infoJobsId(target.href);
    const endpoint = detailEndpoint(target);
    const adp = target.hostname === 'myjobs.adp.com' && atsRoute(target);
    const tenant = hiBobTenant(target.host);
    const hiBob = tenant && target.protocol === 'https:' && atsRoute(target);
    if (!endpoint && !id && !(adp && adp.adpSite) && !hiBob) return null;
    try {
      if (tenant && hiBob) {
        const page = await paced(target.host, signal, () => (options.api ?? downloadBoardFeed)(target.origin + '/api/job-ad', signal));
        const detail = hiBobDetail(record(JSON.parse(page.html)), hiBob.id, tenant);
        return detail ? fromDetail(detail, 'api', now) : result('unknown', 'ambiguous', now);
      }
      if (adp && adp.adpSite) {
        const site = 'https://myjobs.adp.com/public/staffing/v1/career-site/' + adp.adpSite;
        const response = await paced(target.hostname, signal, () => (options.api ?? downloadPublicText)(site, signal));
        const { org, company } = adpOrganization(response.html, adp.adpSite);
        const job = await paced(target.hostname, signal, () => (options.adp ?? downloadAdpJobs)(org, { id: adp.id }, signal));
        const info = adpDetail(record(JSON.parse(job.html)), adp.id, company);
        return info ? fromDetail(info, 'api', now) : null;
      }
      const page = id ? await paced('api.infojobs.net', signal, () => (options.infoJobs ?? downloadInfoJobs)({ id }, signal), 700)
        : await paced(new URL(endpoint!.url).hostname, signal, () => (options.api ?? downloadPublicText)(endpoint!.url, signal));
      const data = record(JSON.parse(page.html));
      const detail = id ? infoJobsDetail(id, data) : endpoint!.parse(data);
      // An identified but conflicting API record must not be overridden by
      // stale HTML. Missing endpoints still fall back to the public page.
      const verdict = detail && fromDetail(detail, 'api', now);
      if (id || data.jobPostingInfo) return verdict ?? result('unknown', 'ambiguous', now);
      return verdict;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof PublicHttpError && [401, 403, 429].includes(error.status)) throw error;
      // A discontinued API route cannot close a job. Fall back to the original public link.
      return null;
    }
  };
  try {
    const target = assertPublicOfferUrl(raw);
    const api = await readApi(target);
    if (api) return api;
    const page = await paced(target.hostname, signal, () => (options.page ?? downloadPublicPage)(target.href, signal));
    const final = assertPublicOfferUrl(page.url);
    const shortcode = target.hostname === 'apply.workable.com' && target.pathname.match(/^\/j\/([\w-]+)\/?$/)?.[1];
    if (shortcode && final.hostname === target.hostname && final.pathname.split('/')[3] === shortcode) {
      const actual = await readApi(final);
      if (actual) return actual;
    }
    return inspectPage(page, target.href, now);
  } catch (error) {
    options.signal?.throwIfAborted();
    return classifyFailure(deadline.aborted ? deadline.reason : error, now);
  }
}
