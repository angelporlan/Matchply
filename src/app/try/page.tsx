import { chromeExtensionStoreUrl } from '@/lib/chrome-extension-store';
import { count, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { db } from '@/db';
import { cvs, jobOffers } from '@/db/schema';
import { getDashboardViewer } from '@/lib/session';
import { resolveTryGate } from '@/lib/try-entry';
import { comparisonLanguage, readChannel } from '@/lib/acquisition';
import TryEntry from './TryEntry';

export default async function TryPage({ searchParams }: { searchParams?: { via?: string | string[]; capture?: string } }) {
  const viewer = await getDashboardViewer();
  let cvCount = 0;
  let offerCount = 0;
  if (viewer) {
    const userId = viewer.user.id;
    const [[cvRow], [offerRow]] = await Promise.all([
      db.select({ value: count() }).from(cvs).where(eq(cvs.userId, userId)),
      db.select({ value: count() }).from(jobOffers).where(eq(jobOffers.userId, userId)),
    ]);
    cvCount = Number(cvRow?.value || 0);
    offerCount = Number(offerRow?.value || 0);
  }

  const gate = resolveTryGate({ hasViewer: Boolean(viewer), cvCount, offerCount });
  const comparison = comparisonLanguage(searchParams?.capture);
  if (gate.kind === 'redirect') {
    if (gate.href === '/dashboard' && searchParams?.capture === 'linkedin') redirect('/dashboard/applications');
    if (gate.href === '/dashboard' && comparison) redirect('/dashboard/applications?capture=compare');
    const channel = readChannel(searchParams?.via);
    const via = channel ? `&via=${channel}` : '';
    const capture = comparison ? `&capture=compare-${comparison}` : '';
    redirect(!viewer ? `${gate.href}${via}${capture}` : gate.href);
  }
  return <TryEntry fromComparison={Boolean(comparison)} extensionStoreUrl={chromeExtensionStoreUrl(process.env.CHROME_EXTENSION_STORE_URL)} />;
}

export const dynamic = 'force-dynamic';
