import { atsRoute } from '@/lib/offer-import/ats-route';
import { discoveryUrl, samePublicPosting } from '@/lib/offer-import/identity';
import { htmlText } from '@/lib/offer-import/extract';
import { clean, join, record, rows, type Fields } from './posting';
import { amazonJobQuery, amazonPosting } from './amazon';

type Endpoint = {
  url: string;
  parse: (data: Fields) => PostingDetail | null;
};

export type PostingDetail = {
  title: string;
  description: string;
  company?: string;
  location?: string;
  closed?: boolean;
  validThrough?: unknown;
  datePosted?: unknown;
  workplace?: unknown;
};

const toText = (value: unknown) => typeof value === 'string' ? htmlText(value.slice(0, 200_000)) : '';
const parts = (...fragments: unknown[]) => fragments.map(toText).filter(Boolean).join('\n\n');
const validId = (id: string, value: unknown) => typeof value === 'number' || typeof value === 'string' ? String(value) === id : false;

/** Only known ATS routes can select a JSON API. A response for another job is never proof. */
export function detailEndpoint(url: URL): Endpoint | null {
  const { hostname, pathname, origin } = url;
  let match: RegExpMatchArray | null;
  const route = atsRoute(new URL(discoveryUrl(url.href)));
  if (route?.key.startsWith('atoz.amazon/jobs/job/')) {
    return {
      url: amazonJobQuery(route.id),
      parse: data => {
        if (data.error) return null;
        for (const job of rows(data.jobs)) {
          const item = amazonPosting(job, route.id);
          if (item) return { title: item.title, company: item.company, location: item.location, workplace: item.workplace,
            datePosted: item.publishedAt, description: parts(job.description, job.basic_qualifications, job.preferred_qualifications) };
        }
        return null;
      },
    };
  }
  if (route?.oracleSite && url.protocol === 'https:') {
    const { oracleSite, id } = route;
    return {
      url: `${origin}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?onlyData=true&finder=ById;Id=${id},siteNumber=${oracleSite}`,
      parse: data => {
        const job = rows(data.items).find(row => validId(id, row.Id));
        if (!job) return null;
        return { title: clean(job.Title), description: parts(job.ExternalDescriptionStr, job.ExternalResponsibilitiesStr, job.ExternalQualificationsStr),
          location: clean(job.PrimaryLocation), company: clean(job.LegalEmployer), validThrough: job.ExternalPostedEndDate,
          datePosted: job.ExternalPostedStartDate };
      },
    };
  }
  if (route?.greenhouse) {
    const { greenhouse: board, id } = route;
    return {
      url: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}`,
      parse: data => validId(id, data.id) ? {
        title: clean(data.title), description: toText(data.content), company: clean(data.company_name) || board,
        location: clean(record(data.location).name), validThrough: data.application_deadline, datePosted: data.first_published,
      } : null,
    };
  }
  if (/^jobs(?:\.eu)?\.lever\.co$/.test(hostname) &&
    (match = pathname.match(/^\/([\w-]+(?:\.[\w-]+)*)\/([a-f0-9-]{32,36})(?:\/apply)?\/?$/i))) {
    const [, board, id] = match;
    return {
      url: `https://${hostname.replace(/^jobs/, 'api')}/v0/postings/${board}/${id}?mode=json`,
      parse: data => validId(id, data.id) ? {
        title: clean(data.text), company: board, location: clean(record(data.categories).location), workplace: data.workplaceType,
        description: parts(data.description || data.descriptionPlain, ...rows(data.lists).flatMap(item => [item.text, item.content]), data.additional),
      } : null,
    };
  }
  if (hostname === 'jobs.smartrecruiters.com' && (match = pathname.match(/^\/([\w-]+)\/(\d+)(?:-.*)?\/?$/))) {
    const [, board, id] = match;
    return {
      url: `https://api.smartrecruiters.com/v1/companies/${board}/postings/${id}`,
      parse: data => {
        if (!validId(id, data.id)) return null;
        const sections = record(record(data.jobAd).sections);
        return { title: clean(data.name), company: clean(record(data.company).name), closed: data.active === false,
          location: clean(record(data.location).fullLocation), datePosted: data.releasedDate,
          description: parts(...['jobDescription', 'qualifications', 'companyDescription', 'additionalInformation'].map(key => record(sections[key]).text)) };
      },
    };
  }
  if (hostname === 'apply.workable.com' && (match = pathname.match(/^\/([\w-]+)\/j\/([\w-]+)(?:\/apply)?\/?$/))) {
    const [, account, id] = match;
    return {
      url: `https://apply.workable.com/api/v2/accounts/${account}/jobs/${id}`,
      parse: data => validId(id, data.shortcode) && !data.isInternal && ['published', 'closed', 'archived'].includes(clean(data.state))
        ? { title: clean(data.title), company: account, closed: data.state !== 'published', datePosted: data.published,
          location: join([record(data.location).city, record(data.location).country]), workplace: data.workplace,
          description: parts(data.description, data.requirements, data.benefits) } : null,
    };
  }
  if (/^[\w-]+\.bamboohr\.com$/.test(hostname) && (match = pathname.match(/^\/careers\/(\d+)\/?$/))) {
    const [, id] = match;
    return {
      url: `${origin}/careers/${id}/detail`,
      parse: data => {
        const job = record(record(data.result).jobOpening);
        if (job.jobOpeningShareUrl !== `${origin}/careers/${id}` || !['Open', 'Closed'].includes(clean(job.jobOpeningStatus))) return null;
        return { title: clean(job.jobOpeningName), company: hostname.split('.')[0], description: toText(job.description),
          closed: job.jobOpeningStatus === 'Closed', datePosted: job.datePosted, location: clean(record(job.location).city) };
      },
    };
  }
  if (route?.workday) {
    const { site, path } = route.workday;
    const tenant = hostname.split('.')[0];
    return {
      url: `${origin}/wday/cxs/${tenant}/${site}/job/${path}`,
      parse: data => {
        const job = record(data.jobPostingInfo);
        const id = clean(job.jobReqId);
        // Workday can publish several copies of R123 as R123-1, R123-2…
        // Only the exact external URL ties a suffixed copy to its requisition.
        const linked = typeof job.externalUrl === 'string' && samePublicPosting(job.externalUrl, url.href);
        if (!id || typeof job.canApply !== 'boolean' || (job.externalUrl != null && !linked)) return null;
        if (route.id !== id && !(linked && route.id.startsWith(id + '-') && /^\d+$/.test(route.id.slice(id.length + 1)))) return null;
        return { title: clean(job.title), company: clean(job.company) || tenant, description: toText(job.jobDescription),
          closed: job.canApply === false, datePosted: job.startDate, validThrough: job.endDate, location: clean(job.location) };
      },
    };
  }
  return null;
}
