import { redirect } from 'next/navigation';
import { getDashboardViewer } from '@/lib/session';
import { applicationInsights } from '@/lib/application-insights';
import ApplicationInsightsView from '@/components/applications/ApplicationInsightsView';

export const dynamic = 'force-dynamic';

export default async function InsightsPage({ searchParams }: { searchParams: { days?: string } }) {
  const viewer = await getDashboardViewer();
  if (!viewer) redirect('/login');
  const days = Number(searchParams?.days);
  const data = await applicationInsights(viewer.user.id, [30, 90, 365].includes(days) ? days : 0);
  return <ApplicationInsightsView data={data} />;
}
