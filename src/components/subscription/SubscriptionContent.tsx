'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock3, CircleX } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { PlanConfig } from '@/lib/plan-config';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { refreshPlanUsage } from '@/lib/plan-presentation';
import { SubscriptionCards } from './SubscriptionCards';

export default function SubscriptionContent({
  config,
  isPremium,
}: {
  config: PlanConfig;
  isPremium: boolean;
}) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [checkCount, setCheckCount] = useState(0);
  const [canRecheck, setCanRecheck] = useState(false);

  // Stripe checkout confirmation polling
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id');
    if (params.get('checkout') !== 'success' || !sessionId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    setConfirmation('pending');
    setCanRecheck(false);
    const confirm = async () => {
      try {
        const response = await fetch(
          `/api/stripe/status?session_id=${encodeURIComponent(sessionId)}`,
          { cache: 'no-store', signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error('CHECKOUT_STATUS_UNAVAILABLE');
        const result = await response.json();
        setConfirmation(result.status);
        if (result.status === 'canceled') return;
        if (result.status === 'trialing' || result.status === 'active') {
          refreshPlanUsage();
          router.refresh();
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      attempts += 1;
      if (attempts < 10 && !controller.signal.aborted) {
        timer = setTimeout(() => void confirm(), 3000);
      } else if (!controller.signal.aborted) {
        setCanRecheck(true);
      }
    };
    void confirm();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [router, checkCount]);

  const confirmed = confirmation === 'active' || confirmation === 'trialing';
  const canceled = confirmation === 'canceled';
  const StatusIcon = confirmed ? CheckCircle2 : canceled ? CircleX : Clock3;

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-6">
      {confirmation && (
        <div className={`workspace-status flex flex-wrap items-center justify-between gap-2 rounded-lg border border-subtle p-3 text-sm ${confirmed ? 'bg-success-surface text-success-text' : canceled ? 'bg-surface-muted text-text' : 'bg-info-surface text-info-text'}`}>
          <p role="status" className="flex items-center gap-2">
            <StatusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t(confirmed ? 'plans.paymentConfirmed' : canceled ? 'plans.paymentCanceled' : 'plans.paymentPending')}
          </p>
          {canRecheck && <button type="button" className="btn-raised btn-raised--secondary" onClick={() => setCheckCount(count => count + 1)}>
            {language === 'es' ? 'Volver a comprobar' : 'Check again'}
          </button>}
        </div>
      )}

      <SubscriptionCards config={config} isPremium={isPremium} />
    </main>
  );
}
