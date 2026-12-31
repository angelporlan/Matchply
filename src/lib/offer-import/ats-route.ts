import { hiBobTenant, isFactorialHost, isPersonioHost, isPhenomHost } from './hosted-boards';

type PostingRoute = { key: string; id: string; greenhouse?: string; oracleSite?: string; adpSite?: string;
  workday?: { site: string; path: string }; applicationPath?: string };

/** Known alternate URL shapes for a single public posting. Keep the tenant and region in the key.
 * A Workable shortcode is also a standalone public permalink. Other unrecognised query strings
 * remain part of the identity because a portal may use one endpoint for multiple postings. */
export function atsRoute(url: URL): PostingRoute | null {
  const { hostname: host, searchParams, pathname } = url;
  const path = pathname.replace(/\/$/, '');
  const only = (...keys: string[]) => Array.from(searchParams.keys()).every(key => keys.includes(key));
  const ghIds = Array.from(new Set(searchParams.getAll('gh_jid')));
  const ghId = ghIds.length === 1 && /^\d+$/.test(ghIds[0]) ? ghIds[0] : null;
  const gh = (region: string, board: string, id: string): PostingRoute =>
    ({ key: 'job-boards' + region + '.greenhouse.io/' + board + '/jobs/' + id, id, greenhouse: board });
  let m: RegExpMatchArray | null;
  if (/^[\w-]+\.wd\d+\.myworkdayjobs\.com$/.test(host) && only() && !/%(?:2f|5c|2e|25)/i.test(path) &&
      (m = path.match(/^(?:\/[a-z]{2}-[A-Z]{2})?\/([\w-]+)\/job\/([\w./%()+,-]+_([a-zA-Z0-9-]{1,100}))(?:\/apply)?$/))) {
    // Keep the entire posting path. Two copies of a requisition can have a
    // different location or suffix even when the displayed job number agrees.
    return { key: host + '/' + m[1] + '/job/' + m[2], id: m[3], workday: { site: m[1], path: m[2] } };
  }
  if (isPhenomHost(host) && only() && (m = path.match(/^(?:\/[a-z]{2,10}\/[a-z]{2})?\/job\/([a-z0-9_-]{1,120})(?:\/[^/]+)?$/i))) {
    const id = host === 'careers.cisco.com' ? m[1].replace(/^CISCISGLOBAL(\d+)EXTERNALENGLOBAL$/, '$1') : m[1];
    return { key: host + '/job/' + id, id };
  }
  if (host === 'www.getmanfred.com' && only() && (m = path.match(/^(?:\/es)?(\/ofertas-empleo\/(\d+)\/[^/]+)$/))) {
    return { key: 'getmanfred.com' + m[1], id: m[2] };
  }
  if (hiBobTenant(host) && only() && (m = path.match(/^\/jobs\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:\/apply)?$/i))) {
    return { key: host + '/jobs/' + m[1], id: m[1] };
  }
  if (only() && (host === 'www.amazon.jobs' || host === 'amazon.jobs' || host === 'atoz.amazon')) {
    const id = host === 'atoz.amazon'
      ? path.match(/^\/[a-z]{2}-[a-z]{2}\/jobs\/job\/(\d{6,12})$/i)?.[1]
      : path.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?jobs\/(\d{6,12})(?:\/[\w.%-]+)?$/i)?.[1];
    if (id) return { key: 'atoz.amazon/jobs/job/' + id, id };
  }
  const ghHost = host.match(/^(?:job-)?boards(\.eu)?\.greenhouse\.io$/);
  if (ghHost && only('gh_jid') && (m = path.match(/^\/([\w-]+(?:\.[\w-]+)*)\/jobs\/(\d+)$/)) &&
    (!ghIds.length || ghId === m[2])) return gh(ghHost[1] ?? '', m[1], m[2]);
  if (ghId && only('gh_jid')) {
    if (host === 'jobs.elastic.co' && path === '/jobs') return gh('', 'elastic', ghId);
    if (host === 'careers.datadoghq.com' && path === '/detail/' + ghId) return gh('', 'datadog', ghId);
    if (host === 'www.mongodb.com' && path === '/careers/job') return gh('', 'mongodb', ghId);
    if (host === 'www.wizeline.ai' && path === '/careers/job') return gh('', 'wizeline', ghId);
    if (host === 'n26.com' && /^\/[\w-]+\/careers\/positions\/\d+$/.test(path) && path.endsWith('/' + ghId)) return gh('', 'n26', ghId);
  }
  if (host === 'apply.workable.com' && only() && (m = path.match(/^\/(?:[\w-]+\/)?j\/([A-Z0-9]{8,20})(?:\/apply)?$/))) {
    return { key: host + '/j/' + m[1], id: m[1] };
  }
  if ((/^jobs(?:\.eu)?\.lever\.co$/.test(host) || host === 'jobs.ashbyhq.com') && only() &&
      (m = path.match(/^\/([\w-]+(?:\.[\w-]+)*)\/([a-f0-9-]{36})(?:\/apply|\/application)?$/i))) {
    return { key: host + '/' + m[1] + '/' + m[2], id: m[2] };
  }
  if (only() && (host === 'jobs.smartrecruiters.com' || host === 'join.com') &&
      (m = path.match(/^\/((?:companies\/)?[\w-]+)\/(\d{6,})(?:-[^/]+)?$/))) {
    return { key: host + '/' + m[1] + '/' + m[2], id: m[2] };
  }
  if ((host === 'www.infojobs.net' || host === 'infojobs.net') && only() &&
      (m = path.match(/\/of-i([a-f0-9]{24,64})$/i))) {
    return { key: 'infojobs.net/of-i' + m[1].toLowerCase(), id: m[1].toLowerCase() };
  }
  if ((host === 'www.tecnoempleo.com' || host === 'tecnoempleo.com') && only() &&
    (m = path.match(/\/rf-([a-zA-Z0-9]{6,64})$/))) {
    return { key: 'www.tecnoempleo.com/rf-' + m[1], id: m[1] };
  }
  if (isPersonioHost(host) && only('language') && searchParams.getAll('language').length <= 1 &&
    (!searchParams.has('language') || /^[a-z]{2}(?:-[A-Z]{2})?$/.test(searchParams.get('language')!)) &&
    (m = path.match(/^\/job\/(\d{1,20})(?:\/apply)?$/))) {
    return { key: host + '/job/' + m[1], id: m[1], applicationPath: '/job/' + m[1] + '/apply' };
  }
  if (isFactorialHost(host) && only() && (m = path.match(/^\/(?:job_posting|apply)\/((?:[\w-]+-)?(\d{1,20}))$/))) {
    return { key: host + '/job_posting/' + m[1], id: m[2], applicationPath: '/apply/' + m[1] };
  }
  if (/^[\w-]+\.applicantpro\.com$/.test(host) && only() && (m = path.match(/^\/jobs\/(\d+)(?:\.html)?$/))) {
    return { key: host + '/jobs/' + m[1], id: m[1] };
  }
  if (host === 'recruiting.paylocity.com' && only() && (m = path.match(/^\/Recruiting\/Jobs\/Details\/(\d+)(?:\/[^/]+)*$/i))) {
    return { key: host + '/Recruiting/Jobs/Details/' + m[1], id: m[1] };
  }
  if (/^[\w-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com$/.test(host) && only() &&
    (m = path.match(/^\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[a-zA-Z]{2})?\/sites\/([\w-]{1,80})\/job\/([\w-]{1,80})$/))) {
    return { key: host + '/sites/' + m[1] + '/job/' + m[2], id: m[2], oracleSite: m[1] };
  }
  if (host === 'myjobs.adp.com' && only('reqId') && searchParams.getAll('reqId').length === 1 &&
    (m = path.match(/^\/([\w-]{1,100})\/cx\/job-details$/))) {
    const id = searchParams.get('reqId')!;
    if (/^[\w-]{1,80}$/.test(id)) return { key: host + path + '?reqId=' + id, id, adpSite: m[1] };
  }
  if (/^[\w-]+\.zohorecruit\.(com|ca|eu|in|com\.au|jp|sa|com\.cn)$/.test(host) && only() &&
    (m = path.match(/^\/jobs\/Careers\/(\d{6,30})(?:\/[^/]+)?$/))) {
    return { key: host + '/jobs/Careers/' + m[1], id: m[1] };
  }
  if (/^[\w-]+\.avature\.net$/.test(host) && only() && (m = path.match(/^\/([\w-]+)\/JobDetail\/(?:[^/]+\/)?(\d+)$/i))) {
    return { key: host + '/' + m[1] + '/JobDetail/' + m[2], id: m[2] };
  }
  if (/^[\w-]+\.keka\.com$/.test(host) && only() && (m = path.match(/^\/careers\/jobdetails\/(\d+)$/))) {
    return { key: host + path, id: m[1] };
  }
  if (['www.joppy.me', 'joppy.me'].includes(host) && only() &&
    (m = path.match(/^\/(?:es\/)?companies\/([\w.-]+)\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i))) {
    return { key: 'www.joppy.me/companies/' + m[1] + '/' + m[2], id: m[2] };
  }
  return null;
}
