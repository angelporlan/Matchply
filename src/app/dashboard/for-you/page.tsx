import { redirect } from 'next/navigation';
import ForYou from '@/components/offer-radar/ForYou';
import { forYouPage } from '@/lib/offer-radar/for-you';
import { getDashboardViewer } from '@/lib/session';
import { getUsageAllowance } from '@/lib/usage';

export const dynamic = 'force-dynamic';

export default async function ForYouPage({ searchParams }: { searchParams?: { view?: string; page?: string } }) {
  const viewer = await getDashboardViewer();
  if (!viewer) redirect('/login');
  if (viewer.impersonation) redirect('/dashboard/applications');
  const [data, allowance] = await Promise.all([
    forYouPage(viewer.user.id, searchParams?.view, Number(searchParams?.page)),
    getUsageAllowance(viewer.user.id, 'discovery'),
  ]);
  return <ForYou data={data} guest={viewer.isGuest} canSave={!!allowance.unlimited || allowance.remaining > 0} />;
}
