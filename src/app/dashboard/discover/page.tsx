import { redirect } from 'next/navigation';
import { getDashboardViewer } from '@/lib/session';
import { userPlanFeature } from '@/lib/plan-store';
import { infoJobsEnabled } from '@/lib/offer-import/public-page';
import { STARTER_SOURCES } from '@/lib/offer-radar/boards';
import { radarHistory } from '@/lib/offer-radar/store';
import RadarClient from '@/components/offer-radar/RadarClient';

export const dynamic = 'force-dynamic';

export default async function DiscoverPage() {
  const viewer = await getDashboardViewer();
  if (!viewer) redirect('/login');
  if (viewer.impersonation || !await userPlanFeature(viewer.user.id, 'applications')) redirect('/dashboard/applications');
  const sources = STARTER_SOURCES.map(({ name, region }) => ({ name, region }));
  return <RadarClient initial={await radarHistory(viewer.user.id)} sources={sources} infoJobs={infoJobsEnabled()} />;
}
