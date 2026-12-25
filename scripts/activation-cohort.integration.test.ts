import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';

const url = process.env.ACTIVATION_TEST_DATABASE_URL;
test('activation counts accounts once, including claimed work, after seven full days of observation', { skip: !url }, async () => {
  const target = new URL(url!);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && target.pathname.includes('test'));
  process.env.DATABASE_URL = url;
  const { db, pool } = await import('@/db');
  const { users, jobOffers, auditLogs, monetizationEvents, aiJobs } = await import('@/db/schema');
  const { getActivationCohort } = await import('@/lib/admin/activation-cohort');
  const rollback = new Error('test complete');
  try {
    await assert.rejects(db.transaction(async tx => {
      const start = await getActivationCohort(30, tx);
      const older = await getActivationCohort(90, tx);
      const age = (days: number) => sql`now() - ${days}::int * interval '1 day'`;
      const user = (days: number, adapted: number | null) => ({
        id: randomUUID(), email: randomUUID() + '@example.test', createdAt: age(days),
        firstValueAt: adapted === null ? null : age(adapted),
      });
      const claimed = user(8, 9), early = user(5, 5), last = user(10, 10), before = user(12, 8);
      const inactive = user(9, null), prior = user(60, 59), boundary = user(7, 7);
      const guest = { ...user(9, 9), isGuest: true }, admin = { ...user(9, 9), role: 'admin' };
      await tx.insert(users).values([
        { ...claimed, stripeTrialUsedAt: age(8) }, early, { ...last, stripePaidAt: age(2) }, before,
        inactive, prior, boundary, guest, admin, user(91, 87),
      ]);
      for (const [owner, dates] of [
        [claimed, [10, 8, 7]], [early, [5, 4]], [last, [10, 3]], [before, [12, 9]], [inactive, [8, 7]],
        [prior, [60, 58]], [boundary, [7, 6]], [guest, [9, 8]], [admin, [9, 8]],
      ] as const) {
        await tx.insert(jobOffers).values(dates.map(days => ({ userId: owner.id, title: 'Role', company: 'Test', createdAt: age(days) })));
      }
      await tx.insert(auditLogs).values([claimed, claimed, guest].map(owner => ({
        userId: owner.id, action: 'cv_download_pdf', createdAt: age(9),
      })));
      const events = ['paywall_view', 'paywall_cta', 'checkout_started', 'subscription_paid'];
      await tx.insert(monetizationEvents).values([claimed, claimed, admin, guest].flatMap(owner => events.map(event => ({
        userId: owner.id, event, source: 'test', experimentVersion: 1, variant: 'a', createdAt: age(2),
      }))));
      const job = (owner: { id: string }, days: number, status: string, lastError: string | null = null) => ({
        userId: owner.id, kind: 'optimize_cv_variants', createdAt: age(days), status, payload: {}, lastError,
      });
      await tx.insert(aiJobs).values([
        job(claimed, 10, 'failed', 'NO_USABLE_VARIANTS'), job(claimed, 9, 'completed'),
        job(guest, 9, 'completed'), job(guest, 8, 'failed'), job(admin, 9, 'failed'),
        job(inactive, 8, 'failed', 'AI_NOT_CONFIGURED'), job(before, 2, 'running'),
        { ...job(last, 10, 'failed'), payload: { retry: true } },
        { ...job(early, 4, 'completed'), initiatedByUserId: admin.id },
        { ...job(boundary, 6, 'failed'), kind: 'import_offer' }, job(prior, 59, 'completed'),
      ]);
      const expected = { accounts: 6, adapted: 5, downloaded: 1, viewed: 1, cta: 1, checkout: 1, trials: 1,
        paid: 1, mature: 4, repeated: 2, repeatCheckout: 1, repeatPaid: 1,
        firstSuccess: 1, firstFailure: 2, firstPending: 1, noVariant: 1, notConfigured: 1, recovered: 1 };
      for (const days of [30, 90] as const) {
        const data = await getActivationCohort(days, tx);
        const initial = days === 30 ? start : older;
        for (const key of Object.keys(expected) as Array<keyof typeof expected>) {
          const extra = days === 90 && ['accounts', 'adapted', 'mature', 'repeated', 'firstSuccess'].includes(key) ? 1 : 0;
          assert.equal(data[key] - initial[key], expected[key] + extra, days + 'd ' + key);
        }
      }
      throw rollback;
    }), error => error === rollback);
  } finally { await pool.end(); }
});
