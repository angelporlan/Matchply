import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { getDashboardViewer } from '@/lib/session';
import { resolveTryGate } from '@/lib/try-entry';

/** Opening /try creates a guest, even before a CV is added. Only actual work changes the destination. */
export async function getTryGate() {
  const viewer = await getDashboardViewer();
  if (!viewer) return resolveTryGate({ hasViewer: false, cvCount: 0, offerCount: 0 });
  const result = await db.execute(sql`
    select exists(select 1 from cv where "userId" = ${viewer.user.id}) as "hasCv",
      exists(select 1 from job_offer where "userId" = ${viewer.user.id}) as "hasOffer"
  `);
  const { hasCv, hasOffer } = result.rows[0];
  return resolveTryGate({ hasViewer: true, cvCount: Number(hasCv), offerCount: Number(hasOffer) });
}
