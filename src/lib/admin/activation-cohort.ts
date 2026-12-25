import { sql } from 'drizzle-orm';
import { db } from '@/db';

export type CohortDays = 30 | 90;
export type ActivationMetrics = {
  accounts: number; adapted: number; downloaded: number; viewed: number; cta: number;
  checkout: number; trials: number; paid: number; mature: number; repeated: number;
  repeatCheckout: number; repeatPaid: number;
};

/** Use account creation for membership only. A guest may adapt and download before signup.
 * Only the positive invoice event measures payment. Stripe can grant access for a zero invoice.
 */
export async function getActivationCohort(days: CohortDays, database: Pick<typeof db, 'execute'> = db) {
  const result = await database.execute(sql`
    with cohort as (
      select id, "firstValueAt", "stripeTrialUsedAt",
        "firstValueAt" + interval '7 days' as deadline
      from "user"
      where "createdAt" >= now() - ${days}::int * interval '1 day' and "createdAt" <= now()
        and not "isGuest" and role = 'user'
    ), events as (
      select e."userId", bool_or(event = 'paywall_view') as viewed, bool_or(event = 'paywall_cta') as cta,
        bool_or(event = 'checkout_started') as checkout, bool_or(event = 'subscription_paid') as paid
      from monetization_event e join cohort c on c.id = e."userId"
      where event in ('paywall_view','paywall_cta','checkout_started','subscription_paid')
      group by e."userId"
    ), repeated as (
      select j."userId" from job_offer j join cohort c on c.id = j."userId"
      where c.deadline <= now() and j."createdAt" < c.deadline
      group by j."userId", c."firstValueAt"
      having count(*) >= 2 and max(j."createdAt") >= c."firstValueAt"
    )
    select count(*)::int as accounts, count("firstValueAt")::int as adapted,
      count(*) filter (where exists (select 1 from audit_log a
        where a."userId" = c.id and a.action = 'cv_download_pdf'))::int as downloaded,
      count(*) filter (where viewed)::int as viewed, count(*) filter (where cta)::int as cta,
      count(*) filter (where checkout)::int as checkout,
      count("stripeTrialUsedAt")::int as trials, count(*) filter (where paid)::int as paid,
      count(*) filter (where deadline <= now())::int as mature, count(r."userId")::int as repeated,
      count(r."userId") filter (where checkout)::int as "repeatCheckout",
      count(r."userId") filter (where paid)::int as "repeatPaid"
    from cohort c left join events e on e."userId" = c.id left join repeated r on r."userId" = c.id
  `);
  return result.rows[0] as ActivationMetrics;
}
