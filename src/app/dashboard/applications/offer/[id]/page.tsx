import { offerMatchJobId } from '@/lib/ai-jobs/queue';
import RelatedPeople from '@/components/people/RelatedPeople';
import { redirect } from 'next/navigation';
import { db } from '@/db';
import { jobOffers, cvs } from '@/db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { hasProAccess } from '@/lib/subscription';
import JobOfferDetailsPage from '@/components/applications/JobOfferDetailsPage';
import { getResearchRunForUser } from '@/lib/research/queue';
import { cvListColumns } from '@/lib/job-offer-queries';
import { listCompanyLookups } from '@/lib/company-service';
import { getDashboardViewer } from '@/lib/session';

interface OfferPageProps {
  searchParams?: Promise<{ continue?: string; matchJob?: string }>;
  params: Promise<{
    id: string;
  }>;
}

export default async function OfferDetailsPage(props: OfferPageProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const viewer = await getDashboardViewer();
  if (!viewer) {
    redirect(`/login?next=${encodeURIComponent(`/dashboard/applications/offer/${params.id}${searchParams?.continue === '1' ? '?continue=1' : ''}`)}`);
  }
  const dbUser = viewer.user;

  const userId = dbUser.id;
  const offerId = params.id;
  const isPremium = hasProAccess(dbUser);

  // Detalle completo de la oferta (tabla ancha: solo aquí), CVs, empresas e investigación en paralelo.
  const [[offer], userCvs, companies, initialResearch, initialMatchJobId] = await Promise.all([
    db
      .select()
      .from(jobOffers)
      .where(and(eq(jobOffers.id, offerId), eq(jobOffers.userId, userId)))
      .limit(1),
    db
      .select(cvListColumns)
      .from(cvs)
      .where(eq(cvs.userId, userId))
      .orderBy(desc(cvs.createdAt)),
    listCompanyLookups(userId),
    getResearchRunForUser(userId, offerId),
    offerMatchJobId(userId, offerId, searchParams?.matchJob),
  ]);

  if (!offer) {
    redirect(searchParams?.continue === '1' ? '/dashboard?importReturn=missing' : '/dashboard/applications');
  }

  return (
    <div className="relative overflow-x-hidden min-h-screen">
      {/* Background blurs */}
      <div className="absolute top-[-10%] right-[-10%] w-[45%] h-[45%] rounded-full bg-ai/3 dark:bg-ai/5 blur-[130px] pointer-events-none" />
      <div className="absolute bottom-[10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-ai/3 dark:bg-ai/5 blur-[120px] pointer-events-none" />

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-8 relative">
        <JobOfferDetailsPage
          initialOffer={offer}
          userCvs={userCvs}
          companies={companies}
          isPremium={isPremium}
          initialResearch={initialResearch}
          initialMatchJobId={initialMatchJobId}
          continueAdaptation={searchParams?.continue === '1'}
        />
        <RelatedPeople userId={dbUser.id} offerId={params.id} />
      </main>
    </div>
  );
}

export const dynamic = 'force-dynamic';
