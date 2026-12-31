import { assertPublicWebUrl } from '@/lib/offer-import/public-page';
import { hiBobTenant, isPhenomHost } from '@/lib/offer-import/hosted-boards';
import { normalizeCompanyName } from '@/lib/company-name';
import { RadarError, sourcesForCountry, type BoardInput, type SourceLabel } from './types';
import { TECNO_RSS, tecnoFeed } from './tecnoempleo';
import { joppyBoard } from './joppy';
import { AMAZON_ES_FEED } from './amazon';

export type Provider = 'Greenhouse' | 'Ashby' | 'Lever' | 'Personio' | 'Workable' | 'SmartRecruiters'
  | 'Recruitee' | 'Teamtailor' | 'BambooHR' | 'Trakstar' | 'Workday' | 'Manfred' | 'LaraJobs'
  | 'Paylocity' | 'Breezy' | 'ApplicantPro' | 'ClearCompany' | 'PageUp' | 'Taleez' | 'Varbi'
  | 'OracleCloud' | 'ADP-MyJobs' | 'Zoho-Recruit' | 'Keka' | 'Homerun' | 'Avature' | 'Joppy' | 'Phenom' | 'HiBob'
  | 'Factorial' | 'Viterbit' | 'Bizneo' | 'Tecnoempleo' | 'Jobvite' | 'JazzHR' | 'JOIN' | 'SuccessFactors' | 'Pinpoint' | 'Amazon Jobs' | 'HTML';
export type Board = BoardInput & { provider: Provider; endpoint: string };

/** No credentials, account IDs, URL templates or API methods are accepted from the browser. */
export function parseBoard(input: BoardInput): Board {
  const name = normalizeCompanyName(input?.name);
  if (!name || typeof input.url !== 'string' || input.url.length > 300 || /[?#\\\s]/.test(input.url)) throw new RadarError('RADAR_SOURCE');
  let url: URL;
  try { url = assertPublicWebUrl(input.url); } catch { throw new RadarError('RADAR_SOURCE'); }
  const { host, origin, pathname } = url;
  if (url.protocol !== 'https:' || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || !/^\/(?:[\w.-]+\/){0,6}[\w.-]*$/.test(pathname)) {
    throw new RadarError('RADAR_SOURCE');
  }
  const parts = pathname.split('/').filter(Boolean);
  const slug = parts[0];
  const board = (provider: Provider, endpoint: string): Board => ({ name, url: url.href, provider, endpoint });
  if (!parts.length && isPhenomHost(host)) return board('Phenom', origin + '/widgets');
  if (hiBobTenant(host) && /^\/(?:jobs\/?)?$/.test(pathname)) return board('HiBob', origin + '/api/job-ad');
  if (host === 'www.getmanfred.com' && !parts.length) return board('Manfred', origin + '/api/v2/public/offers?lang=ES');
  if (host === 'www.amazon.jobs' && /^\/es\/search\/?$/.test(pathname)) return board('Amazon Jobs', AMAZON_ES_FEED);
  if (host === 'www.joppy.me' || host === 'joppy.me') {
    const source = joppyBoard(pathname);
    if (!source) throw new RadarError('RADAR_SOURCE');
    return board('Joppy', source);
  }
  if (/^[\w-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com$/.test(host) &&
    /^\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[a-zA-Z]{2})?\/sites\/[\w-]{1,80}\/jobs\/?$/.test(pathname)) {
    return board('OracleCloud', url.href.replace(/\/$/, ''));
  }
  if (host === 'myjobs.adp.com' && /^\/[\w-]{1,100}\/cx\/job-listing\/?$/.test(pathname)) {
    return board('ADP-MyJobs', origin + '/public/staffing/v1/career-site/' + slug);
  }
  if (/^[\w-]+\.zohorecruit\.(com|ca|eu|in|com\.au|jp|sa|com\.cn)$/.test(host) && /^\/jobs\/Careers\/?$/.test(pathname)) {
    return board('Zoho-Recruit', origin + '/jobs/Careers');
  }
  if (/^[\w-]+\.keka\.com$/.test(host) && /^\/careers\/?$/.test(pathname)) return board('Keka', origin + '/careers');
  if (/^[\w-]+\.avature\.net$/.test(host) && /^\/[\w-]+\/SearchJobs\/?$/.test(pathname)) return board('Avature', url.href);
  if (/^[\w-]+\.homerun\.co$/.test(host) && !parts.length && !['feed', 'www', '404'].includes(host.split('.')[0])) {
    return board('Homerun', 'https://feed.homerun.co/' + host.split('.')[0]);
  }
  if (host === 'www.tecnoempleo.com' && (!parts.length || url.href === TECNO_RSS)) return board('Tecnoempleo', TECNO_RSS);
  if (host === 'larajobs.com' && !parts.length) return board('LaraJobs', url.href);
  if (host === 'jobs.jobvite.com' && /^\/[\w-]+(?:\/jobs)?\/?$/.test(pathname)) return board('Jobvite', origin + '/' + slug + '/jobs');
  if (/^[\w-]+\.applytojob\.com$/.test(host) && /^\/(?:apply\/?)?$/.test(pathname)) return board('JazzHR', origin + '/apply');
  if (host === 'join.com' && /^\/companies\/[\w-]+\/?$/.test(pathname)) return board('JOIN', url.href);
  const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  if (host === 'recruiting.paylocity.com' && /^\/Recruiting\/Jobs\/All\/[^/]+$/.test(pathname) && guid.test(parts[3])) {
    return board('Paylocity', url.href);
  }
  if (host === 'careers-api.clearcompany.com' && parts.length === 2 && slug === 'v1' && guid.test(parts[1])) {
    return board('ClearCompany', url.href);
  }
  if (host === 'careers.pageuppeople.com' && /^\/\d{1,5}\/[a-z0-9]{1,20}\/[a-z]{2}(?:-[a-z]{1,3})?\/listing\/?$/i.test(pathname)) {
    return board('PageUp', url.href);
  }
  if (/^\/(?:[a-z]{2}\/)?postings\.json$/.test(pathname)) return board('Pinpoint', url.href);
  if (/^\/(?:[\w-]+\/)?search\/$/.test(pathname)) return board('SuccessFactors', url.href);
  if (parts.length === 1 && /^[\w-]+(?:\.[\w-]+)*$/.test(slug)) {
    if (/^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$/.test(host)) return board('Greenhouse', `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    if (host === 'jobs.ashbyhq.com') return board('Ashby', `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`);
    if (/^jobs(?:\.eu)?\.lever\.co$/.test(host)) return board('Lever', `https://${host.replace(/^jobs/, 'api')}/v0/postings/${slug}?mode=json`);
    if (host === 'apply.workable.com') return board('Workable', `https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`);
    if (/^(careers|jobs)\.smartrecruiters\.com$/.test(host)) return board('SmartRecruiters', `https://api.smartrecruiters.com/v1/companies/${slug}/postings`);
  }
  if (/^[\w-]+\.wd\d+\.myworkdayjobs\.com$/.test(host) && /^(?:\/[a-z]{2}-[A-Z]{2})?\/[\w-]+\/?$/.test(pathname)) {
    return board('Workday', `${origin}/wday/cxs/${host.split('.')[0]}/${parts[parts.length - 1]}/jobs`);
  }
  if (!parts.length || parts.length === 1 && ['jobs', 'careers', 'jobs.rss'].includes(slug)) {
    if (/^[\w-]+\.breezy\.hr$/.test(host)) return board('Breezy', origin + '/json');
    if (/^[\w-]+\.applicantpro\.com$/.test(host)) return board('ApplicantPro', origin + '/jobs/');
    if (/^[\w-]+\.pinpointhq\.com$/.test(host)) return board('Pinpoint', origin + '/postings.json');
    if (/^[\w-]+\.taleez\.com$/.test(host)) return board('Taleez', origin + '/api/careez');
    if (/^[\w-]+\.varbi\.com$/.test(host)) return board('Varbi', origin + '/');
    if (/^[\w-]+\.jobs\.personio\.(?:de|com)$/.test(host)) return board('Personio', origin + '/xml?language=en');
    if (/^[\w-]+\.recruitee\.com$/.test(host)) return board('Recruitee', origin + '/api/offers/');
    if (/^[\w-]+\.teamtailor\.com$/.test(host) || slug === 'jobs.rss') return board('Teamtailor', origin + '/jobs.rss');
    if (/^[\w-]+\.bamboohr\.com$/.test(host)) return board('BambooHR', origin + '/careers/list');
    if (/^[\w-]+\.hire\.trakstar\.com$/.test(host)) return board('Trakstar', origin + '/jobs');
    if (/^[\w-]+\.factorial(?:hr)?\.(?:com|es|pt|fr|it|de|co\.uk|com\.br)$/.test(host)) {
      return board('Factorial', origin.replace(/\.factorialhr\.com$/, '.factorial.com') + '/');
    }
    if (host === 'careers.prosegur.com' || host.endsWith('.viterbit.site')) return board('Viterbit', origin + '/');
  }
  // Custom domains can expose Bizneo, Viterbit, Teamtailor and schema.org JobPosting lists.
  // Limit generic reads to public careers pages, never accept an arbitrary query or a form action.
  if (!parts.length || /^(?:jobs|careers|empleo|ofertas|trabaja-con-nosotros|vacancies|jobs\.rss)$/i.test(slug) && parts.length === 1) {
    return board('HTML', url.href);
  }
  throw new RadarError('RADAR_SOURCE');
}

const starters: BoardInput[] = [
  ['Manfred', 'www.getmanfred.com'],
  ['Tecnoempleo', 'www.tecnoempleo.com'],
  ['Joppy', 'www.joppy.me/es/companies'],
  ['Amazon España', 'www.amazon.jobs/es/search'],
  ['Telefónica', 'jobs.telefonica.com/search/'],
  ['Amadeus', 'amadeus.wd502.myworkdayjobs.com/jobs'],
  ['Banco Santander', 'santander.wd3.myworkdayjobs.com/SantanderCareers'],
  ['Iberdrola', 'iberdrola.wd3.myworkdayjobs.com/Iberdrola'],
  ['Repsol', 'repsol.wd3.myworkdayjobs.com/Repsol'],
  ['Mango', 'mango.wd3.myworkdayjobs.com/Mango_Work_Your_Passion'],
  ['Factorial', 'careers.factorial.com'],
  ['Prosegur', 'careers.prosegur.com'],
  ['Cabify', 'job-boards.greenhouse.io/cabify'],
  ['Fever', 'job-boards.eu.greenhouse.io/feverup'],
  ['Aily Labs', 'ailylabs.jobs.personio.de'],
  ['Personio', 'personio.jobs.personio.de'],
  ['Docplanner', 'jobs.ashbyhq.com/docplanner'],
  ['Block Labs', 'jobs.ashbyhq.com/block-labs'],
  ['ClickHouse', 'jobs.ashbyhq.com/clickhouse'],
  ['Contentsquare', 'jobs.lever.co/contentsquare'],
  ['Zyte', 'apply.workable.com/zyte'],
  ['Multiverse Computing', 'multiversecomputing.teamtailor.com'],
  ['Ambit', 'ambit.teamtailor.com'],
  ['Keyrus Spain', 'jobs.keyrus.es/jobs.rss'],
  ['Vueling', 'careers.vueling.com/jobs.rss'],
  ['Sportradar', 'careers.smartrecruiters.com/Sportradar'],
  ['bunq', 'bunq.recruitee.com'],
  ['Data4', 'data4.bamboohr.com'],
  ['AXON Networks', 'axon-networks.hire.trakstar.com'],
  ['LaraJobs', 'larajobs.com'],
  ['Elastic', 'job-boards.greenhouse.io/elastic'],
  ['Datadog', 'job-boards.greenhouse.io/datadog'],
  ['Awin', 'job-boards.greenhouse.io/awin'],
  ['T-Systems Iberia', 'careers.smartrecruiters.com/T-SystemsIberia'],
  ['Managing Composites', 'jobs.managingcomposites.com/jobs'],
  ['Jungheinrich', 'jobs.jungheinrich.bizneo.cloud/jobs'],
  ['Revel', 'jobs.driverevel.com/jobs.rss'],
  ['Brite Payments', 'careers.britepayments.com/jobs.rss'],
  ['Ookla', 'jobs.jobvite.com/ookla'],
  ['TAPTAP Digital', 'taptapnetworks.applytojob.com/apply'],
  ['MediaMarkt España', 'careers.mediamarktsaturn.com/MediaMarktES/search/'],
  ['Align Technology', 'jobs.aligntech.com/en/postings.json'],
  ['Wallapop', 'job-boards.eu.greenhouse.io/wallapop'],
  ['Plain Concepts', 'apply.workable.com/plainconcepts'],
  ['Scopely', 'job-boards.greenhouse.io/scopely'],
  ['Perk', 'jobs.ashbyhq.com/Perk'],
  ['Red Points', 'careers.smartrecruiters.com/RedPoints1'],
  ['SACYR', 'sacyr.teamtailor.com'],
  ['n8n', 'jobs.ashbyhq.com/n8n'],
  ['Celonis', 'job-boards.greenhouse.io/celonis'],
  ['Alan', 'jobs.ashbyhq.com/alan'],
  ['GitLab', 'job-boards.greenhouse.io/gitlab'],
  ['PayFit', 'payfit.teamtailor.com'],
  ['Grafana Labs', 'job-boards.greenhouse.io/grafanalabs'],
  ['ElevenLabs', 'jobs.ashbyhq.com/elevenlabs'],
  ['Typeform', 'job-boards.greenhouse.io/typeform'],
  ['Docker', 'jobs.ashbyhq.com/docker'],
  ['N26', 'job-boards.greenhouse.io/n26'],
].map(([name, path]) => ({ name, url: `https://${path}` }));

// These larger international boards have a public Spanish hiring footprint.
// Only add them to searches for Spain. An explicit board always takes precedence.
const spain: [string, string][] = [
  ['Cisco', 'careers.cisco.com'],
  ['Roche', 'careers.roche.com'],
  ['Airbus', 'ag.wd3.myworkdayjobs.com/Airbus'],
  ['Back Market', 'jobs.ashbyhq.com/backmarket'],
  ['Indra Group', 'careers.indragroup.com/search/'],
  ['Nexthink', 'careers.smartrecruiters.com/Nexthink'],
  ['ABB', 'careers.abb'],
  ['Siemens Healthineers', 'careers.siemens-healthineers.com'],
  ['Preply', 'jobs.ashbyhq.com/preply'],
  ['Clarivate', 'careers.clarivate.com'],
  ['Sanofi', 'sanofi.wd3.myworkdayjobs.com/SanofiCareers'],
  ['RavenPack', 'ravenpack.teamtailor.com'],
  ['New Relic', 'job-boards.greenhouse.io/newrelic'],
  ['Boston Consulting Group', 'careers.bcg.com'],
  ['ING', 'ing.wd3.myworkdayjobs.com/ICSGBLCOR'],
  ['GE HealthCare', 'careers.gehealthcare.com'],
  ['Sopra Steria', 'careers.smartrecruiters.com/SopraSteria1'],
  ['Givaudan', 'careers.givaudan.com'],
  ['Rover', 'jobs.lever.co/rover'],
  ['MongoDB', 'job-boards.greenhouse.io/mongodb'],
  ['Merck KGaA', 'careers.emdgroup.com'],
  ['AstraZeneca', 'astrazeneca.wd3.myworkdayjobs.com/Careers'],
  ['EcoVadis', 'careers.smartrecruiters.com/ecovadis'],
  ['Twilio', 'job-boards.greenhouse.io/twilio'],
  ['King', 'careers.king.com'],
  ['Electrolux Group', 'career.electroluxgroup.com'],
  ['Accenture', 'accenture.wd103.myworkdayjobs.com/AccentureCareers'],
];

export const STARTER_SOURCES: (BoardInput & SourceLabel)[] = [
  ...starters,
  ...spain.map(([name, path]) => ({ name, url: 'https://' + path, region: 'ES' })),
];

export function boardsFor(boards: BoardInput[], defaults: boolean, location = '', country = '') {
  const unique = new Map<string, Board>();
  for (const input of [...(defaults ? sourcesForCountry(STARTER_SOURCES, country) : []), ...boards]) {
    const board = parseBoard(input);
    if (board.provider === 'Tecnoempleo') board.endpoint = tecnoFeed(location);
    unique.set(board.endpoint, board);
  }
  return Array.from(unique.values());
}
