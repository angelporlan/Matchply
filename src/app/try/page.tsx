import { chromeExtensionStoreUrl } from '@/lib/chrome-extension-store';
import { redirect } from 'next/navigation';
import { getTryGate } from '@/lib/try-gate';
import { comparisonLanguage, readChannel } from '@/lib/acquisition';
import TryEntry from './TryEntry';

export default async function TryPage(
  props: { searchParams?: Promise<{ via?: string | string[]; capture?: string }> }
) {
  const searchParams = await props.searchParams;
  const gate = await getTryGate();
  const comparison = comparisonLanguage(searchParams?.capture);
  if (gate.kind === 'redirect') {
    if (gate.href === '/dashboard' && searchParams?.capture === 'linkedin') redirect('/dashboard/applications');
    if (gate.href === '/dashboard' && comparison) redirect('/dashboard/applications?capture=compare');
    const channel = readChannel(searchParams?.via);
    const via = channel ? `&via=${channel}` : '';
    const capture = comparison ? `&capture=compare-${comparison}` : '';
    redirect(gate.href !== '/dashboard' ? `${gate.href}${via}${capture}` : gate.href);
  }
  return <TryEntry fromComparison={Boolean(comparison)} extensionStoreUrl={chromeExtensionStoreUrl(process.env.CHROME_EXTENSION_STORE_URL)} />;
}

export const dynamic = 'force-dynamic';
