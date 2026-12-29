import RecommendTrial from '@/components/dashboard/RecommendTrial';
import { chromeExtensionStoreUrl } from '@/lib/chrome-extension-store';
import { redirect } from 'next/navigation';
import { db } from '@/db';
import { cvs, jobOffers } from '@/db/schema';
import { and, eq, desc, isNotNull } from 'drizzle-orm';
import { cvListColumns, cvTargetColumns } from '@/lib/job-offer-queries';
import { hasProAccess } from '@/lib/subscription';
import { getDashboardViewer } from '@/lib/session';
import { guestHasPdfDownloadRemaining } from '@/lib/guest-pdf';
import DashboardClient from './DashboardClient';
import { publicOptimizeModes } from '@/lib/optimize-modes';
import { timed } from '@/lib/logger';

export default async function DashboardPage(
  props: { searchParams?: Promise<{ offerId?: string; importCv?: string; importReturn?: string }> }
) {
  const searchParams = await props.searchParams;
  const viewer = await getDashboardViewer();
  if (!viewer) {
    redirect(`/login?next=${encodeURIComponent('/dashboard' + (searchParams?.importCv === '1' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(searchParams.offerId || '') ? `?importCv=1&offerId=${searchParams.offerId}` : ''))}`);
  }

  const dbUser = viewer.user;
  const isGuest = viewer.isGuest;
  const userId = dbUser.id;

  const isPremium = hasProAccess(dbUser);
  const guestCanDownloadPdf = isGuest ? await guestHasPdfDownloadRemaining(userId) : false;

  const [userCvs, cvTargets] = await timed('nav_queries', { route: '/dashboard' }, () => Promise.all([
    db
      .select(cvListColumns)
      .from(cvs)
      .where(eq(cvs.userId, userId))
      .orderBy(desc(cvs.isPrincipal), desc(cvs.updatedAt)),
    db
      .selectDistinctOn([jobOffers.cvId], cvTargetColumns)
      .from(jobOffers)
      .where(and(eq(jobOffers.userId, userId), isNotNull(jobOffers.cvId)))
      .orderBy(jobOffers.cvId, desc(jobOffers.updatedAt)),
  ]));
  const [returnOffer] = searchParams?.importCv === '1' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(searchParams.offerId || '') ? await db.select({ id: jobOffers.id }).from(jobOffers).where(and(eq(jobOffers.id, searchParams.offerId!), eq(jobOffers.userId, userId))).limit(1) : [];
  const availablePrompts = publicOptimizeModes();

  return (
    <main className="mx-auto max-w-7xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-7 lg:px-8">
      <DashboardClient
        extensionStoreUrl={chromeExtensionStoreUrl(process.env.CHROME_EXTENSION_STORE_URL)}
        initialCvs={userCvs}
        returnOfferId={returnOffer?.id}
        importOfferMissing={searchParams?.importReturn === 'missing' || (searchParams?.importCv === '1' && !returnOffer)}
        cvTargets={cvTargets}
        isPremium={isPremium}
        isGuest={isGuest}
        guestCanDownloadPdf={guestCanDownloadPdf}
        availablePrompts={availablePrompts || []}
      />
      {!isGuest && !viewer.impersonation && userCvs.some(cv => !cv.isBase) && <RecommendTrial />}
    </main>
  );
}

export const dynamic = 'force-dynamic';
