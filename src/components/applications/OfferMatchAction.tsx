'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { startOfferMatchAction } from '@/app/dashboard/applications/actions';
import { useAiPromptDebug } from '@/components/ai/AiPromptDebugContext';
import { InlineAllowance } from '@/components/subscription/InlineAllowance';
import { Button } from '@/components/ui/Button';
import { readMatchBatchResult } from '@/lib/ai-jobs/match-batch-state';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { refreshPlanUsage, reportPlanRestriction } from '@/lib/plan-presentation';
import { userErrorMessage } from '@/lib/user-errors';

export default function OfferMatchAction({ offerId, title, initialJobId, hasMatch, onEvaluated }: {
  offerId: string; title: string; initialJobId: string | null; hasMatch: boolean; onEvaluated: () => void;
}) {
  const { language } = useLanguage();
  const es = language === 'es';
  const router = useRouter();
  const { inspectOrExecutePrompt } = useAiPromptDebug();
  const [jobId, setJobId] = useState(initialJobId);
  const [starting, setStarting] = useState(false);
  const [issue, setIssue] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const request = useRef<string | null>(null);
  const evaluated = useRef(onEvaluated);
  useEffect(() => { evaluated.current = onEvaluated; }, [onEvaluated]);

  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const finish = (error?: string) => {
      request.current = null;
      setJobId(null);
      setIssue(error ?? null);
      refreshPlanUsage();
      const url = new URL(window.location.href);
      if (url.searchParams.has('matchJob')) {
        url.searchParams.delete('matchJob');
        window.history.replaceState(window.history.state, '', url);
      }
      if (!error) evaluated.current();
      router.refresh();
    };
    const poll = async () => {
      try {
        const response = await fetch(`/api/ai/jobs/${jobId}`, {
          cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        });
        if (signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) return finish('OFFER_NOT_FOUND');
        if (!response.ok) throw new Error();
        const job = await response.json();
        if (signal.aborted) return;
        setReconnecting(false);
        failures = 0;
        const result = readMatchBatchResult(job.result);
        if (result.items.some(item => item.id === offerId)) return finish();
        if (job.status === 'failed' || job.status === 'completed') {
          const code = result.errors.find(error => error.id === offerId)?.code;
          return finish(code === 'lookup' ? 'OFFER_IMPORT_FAILED' : code === 'outdated' ? 'STALE_OPTIMIZATION' : 'AI_UNAVAILABLE');
        }
      } catch {
        if (signal.aborted) return;
        failures++;
        setReconnecting(true);
      }
      timer = setTimeout(poll, failures ? 6_000 : 2_000);
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [jobId, offerId, router]);

  const start = async () => {
    if (jobId || starting) return;
    setStarting(true);
    setIssue(null);
    try {
      const proceed = await inspectOrExecutePrompt({ action: 'curate_offers', title,
        data: { offerIds: [offerId], kind: 'deep' } });
      if (!proceed) return;
      const result = await startOfferMatchAction(offerId, request.current ??= crypto.randomUUID());
      if (!result.success) {
        request.current = null;
        reportPlanRestriction(result, 'match-single');
        setIssue(result.code);
        return;
      }
      setJobId(result.jobId);
      refreshPlanUsage();
    } catch { setIssue('NETWORK_ERROR'); }
    finally { setStarting(false); }
  };

  return <div className="mt-3 w-full space-y-2">
    {jobId ? <p role="status" className="rounded-lg bg-ai-surface p-3 text-sm text-ai-text">
      {reconnecting
        ? (es ? 'Recuperando el progreso…' : 'Reconnecting…')
        : (es ? 'Analizando el encaje. Puedes volver a la lista mientras termina.' : 'Analyzing your match. You can go back to the list while it finishes.')}
    </p> : <>
      <Button variant="secondary" className="w-full text-ai-text" onClick={() => void start()} loading={starting}>
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        {hasMatch ? (es ? 'Recalcular encaje' : 'Recalculate match') : (es ? 'Analizar encaje' : 'Analyze match')}
      </Button>
      <InlineAllowance bucket="matching" />
    </>}
    {issue && <p role="alert" className="text-sm text-danger-text">{userErrorMessage(issue, language)}</p>}
  </div>;
}
