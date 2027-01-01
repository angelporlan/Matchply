import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { currentMatchScore } from '@/lib/job-offer-queries';
import { requireUserFeature } from '@/lib/permissions';
import { RadarError } from '@/lib/offer-radar/types';

// Keep both reports on the same acquisition channels. Queries project source and method first.
const sourceChannel = sql`case when source = 'offer_radar' and method = 'map' then 'map'
  when source = 'offer_radar' and method = 'file' then 'file'
  when source = 'offer_radar' then 'direct'
  when source = 'openai_web_search' then 'discovery'
  when source = 'linkedin_extension' then 'extension'
  when source = 'agent_api' then 'agent'
  when source is null or source = 'manual' then 'manual' else 'other' end`;

export type Outcomes = {
  source: string;
  saved: number;
  sent: number;
  advanced: number;
  offers: number;
  rejected: number;
  rejectedAfterInterview: number;
  waiting: number;
  evaluated: number;
};
export type RequirementGap = {
  name: string; appearances: number; partial: number; unknown: number; missing: number; exampleId: string;
};
export type ApplicationInsights = {
  days: number; total: Outcomes; channels: Outcomes[]; portals: Outcomes[]; bands: Outcomes[]; gaps: RequirementGap[];
};

// Only aggregate rows cross the server boundary. Use one row per application even after repeated transitions.
export async function applicationInsights(userId: string, days = 0): Promise<ApplicationInsights> {
  if (![0, 30, 90, 365].includes(days)) throw new RadarError('RADAR_INVALID');
  await requireUserFeature(userId, 'applications');
  const cohort = sql`${jobOffers.userId} = ${userId}::uuid ${days ? sql`and ${jobOffers.createdAt} >= ${new Date(Date.now() - days * 86_400_000).toISOString()}::timestamp` : sql``}`;
  const [results, gaps] = await Promise.all([
    db.execute(sql`
      with jobs as (
        select id, regexp_replace(status, '^archived:', '') as stage, source,
          "sourceMetadata"->>'method' as method, "sourceMetadata"->>'provider' as provider,
          lower(substring(url from '^https?://([^/?#]+)')) as host,
          ${currentMatchScore} as score
        from ${jobOffers} where ${cohort}
      ), history as (
        select a."offerId",
          min(a."createdAt") filter (where a.kind = 'sent' or s.phase in ('applied', 'interview', 'offer')) as sent_at,
          min(a."createdAt") filter (where s.phase in ('interview', 'offer')) as advanced_at,
          bool_or(s.phase = 'offer') as offered,
          bool_or(a.kind = 'response') as answered,
          max(a."createdAt") filter (where a.payload->>'to' in ('rejected', 'archived:rejected')
            and a.payload->>'from' is distinct from 'rejected' and a.payload->>'from' is distinct from 'archived:rejected') as rejected_at
        from application_event a inner join jobs on jobs.id = a."offerId"
        cross join lateral (values (regexp_replace(a.payload->>'from', '^archived:', '')),
          (regexp_replace(a.payload->>'to', '^archived:', ''))) as s(phase)
        where a."userId" = ${userId}::uuid
        group by a."offerId"
      ), flags as (
        select
          ${sourceChannel} as channel,
          case when source = 'offer_radar' and provider ~ '^[A-Za-z][A-Za-z0-9 ._-]{0,40}$' and provider <> 'Web' then provider
               when host ~ '(^|[.])linkedin[.]com$' then 'LinkedIn'
               when host ~ '(^|[.])infojobs[.]net$' then 'InfoJobs'
               when host ~ '(^|[.])indeed[.](com|es)$' then 'Indeed'
               when host ~ '(^|[.])tecnoempleo[.]com$' then 'Tecnoempleo'
               when host in ('atoz.amazon', 'www.amazon.jobs', 'amazon.jobs') then 'Amazon Jobs'
               when host = 'jobs.telefonica.com' then 'SuccessFactors'
               when host ~ '(^|[.])greenhouse[.]io$' then 'Greenhouse'
               when host ~ '(^|[.])ashbyhq[.]com$' then 'Ashby'
               when host ~ '(^|[.])lever[.]co$' then 'Lever'
               when host ~ '(^|[.])myworkdayjobs[.]com$' then 'Workday'
               when host ~ '(^|[.])smartrecruiters[.]com$' then 'SmartRecruiters'
               when host ~ '(^|[.])getmanfred[.]com$' then 'Manfred'
               when host ~ '(^|[.])personio[.](de|com)$' then 'Personio'
               when host ~ '(^|[.])factorial(hr)?[.](es|com)$' then 'Factorial'
               when host ~ '(^|[.])teamtailor[.]com$' then 'Teamtailor'
               when host ~ '(^|[.])workable[.]com$' then 'Workable'
               when host is null then 'no_link' else 'other' end as site,
          case when score is null then 'unrated' when score >= 70 then '70–100'
               when score >= 40 then '40–69' else '0–39' end as band,
          stage in ('applied', 'interview', 'offer') or history.sent_at is not null as sent,
          stage in ('interview', 'offer') or history.advanced_at is not null as advanced,
          stage = 'offer' or coalesce(history.offered, false) as offered,
          stage = 'rejected' or history.rejected_at >= history.sent_at as rejected,
          history.advanced_at is not null and (stage = 'rejected' or history.rejected_at >= history.advanced_at) as late_rejection,
          stage = 'applied' and not coalesce(history.answered, false) and history.advanced_at is null
            and not coalesce(history.rejected_at >= history.sent_at, false) as waiting, score is not null as evaluated
        from jobs left join history on history."offerId" = jobs.id
      )
      select case when grouping(channel) = 0 then 'channel' when grouping(site) = 0 then 'portal'
        when grouping(band) = 0 then 'band' else 'total' end as section,
        coalesce(channel, site, band, 'total') as source, count(*)::int as saved,
        count(*) filter (where sent)::int as sent, count(*) filter (where advanced)::int as advanced,
        count(*) filter (where offered)::int as offers, count(*) filter (where sent and rejected)::int as rejected,
        count(*) filter (where late_rejection)::int as "rejectedAfterInterview",
        count(*) filter (where waiting)::int as waiting, count(*) filter (where evaluated)::int as evaluated
      from flags group by grouping sets ((), (channel), (site), (band))
      order by sent desc, saved desc, source
    `),
    db.execute(sql`
      with assessment as (
        select id, "matchEvaluatedAt" as reviewed, "matchEvidence"->'requirements' as requirements
        from ${jobOffers} where ${cohort} and ${currentMatchScore} is not null
      ), per_job as (
        select id, reviewed, lower(trim(req->>'name')) as key, min(trim(req->>'name')) as name,
          max(case req->>'status' when 'met' then 4 when 'partial' then 3 when 'missing' then 2 else 1 end) as coverage
        from assessment cross join lateral jsonb_array_elements(
          case when jsonb_typeof(requirements) = 'array' then requirements else '[]'::jsonb end) as req
        where req->>'importance' = 'required' and req->>'kind' in ('skill', 'language', 'experience', 'seniority')
          and req->>'status' in ('met', 'partial', 'missing', 'unknown')
          and length(trim(req->>'name')) between 2 and 100 and length(trim(req->'offerEvidence'->>'quote')) > 0
        group by id, reviewed, lower(trim(req->>'name'))
      )
      select min(name) as name, count(*)::int as appearances, count(*) filter (where coverage = 3)::int as partial,
        count(*) filter (where coverage = 2)::int as missing, count(*) filter (where coverage = 1)::int as unknown,
        (array_agg(id order by reviewed desc nulls last, id) filter (where coverage < 4))[1] as "exampleId"
      from per_job group by key having bool_or(coverage < 4)
      order by count(*) filter (where coverage < 4) desc, count(*) desc, key limit 12
    `),
  ]);
  const rows = results.rows as Array<Outcomes & { section: string }>;
  const group = (name: string) => rows.filter(row => row.section === name).map(({ section, ...outcome }) => outcome);
  const sequence = ['70–100', '40–69', '0–39', 'unrated'];
  const bands = group('band').sort((a, b) => sequence.indexOf(a.source) - sequence.indexOf(b.source));
  return { days, total: group('total')[0], channels: group('channel'), portals: group('portal'), bands, gaps: gaps.rows as RequirementGap[] };
}

export type VersionPerformance = {
  exportId: string; filename: string; channel: string; sent: number; responses: number; advanced: number;
};

/** First confirmed send per application. Later edits, resends and previous phases cannot inflate attribution. */
export async function versionPerformance(userId: string) {
  const result = await db.execute(sql`
    with first_send as (
      select distinct on (e."offerId") e."offerId", e."exportId", e."createdAt" as sent_at,
        j.source, j."sourceMetadata"->>'method' as method
      from application_event e
      join job_offer j on j.id = e."offerId" and j."userId" = e."userId"
      where e."userId" = ${userId}::uuid and e.kind = 'sent'
      order by e."offerId", e."createdAt", e.id
    ), outcomes as (
      select s."offerId", v.id as version, v.filename, s.sent_at,
        case when source is null then 'unknown' else ${sourceChannel} end as channel,
        bool_or(a.kind = 'response') as answered,
        bool_or(a.payload->>'to' in ('interview', 'offer')
          and a.payload->>'from' is distinct from a.payload->>'to') as advanced
      from first_send s
      join cv_export v on v.id = s."exportId" and v."userId" = ${userId}::uuid
      left join application_event a on a."userId" = ${userId}::uuid and a."offerId" = s."offerId"
        and a."createdAt" > s.sent_at and a.kind in ('response', 'status_changed')
      group by s."offerId", v.id, s.sent_at, s.source, s.method
    )
    select version as "exportId", filename, channel, count(*)::int as sent,
      count(*) filter (where answered)::int as responses, count(*) filter (where advanced)::int as advanced
    from outcomes group by version, filename, channel
    order by sent desc, max(sent_at) desc, version, channel limit 5
  `);
  return result.rows as VersionPerformance[];
}
