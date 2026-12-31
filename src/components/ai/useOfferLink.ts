'use client';

import { useEffect, useRef, useState } from 'react';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';
import { shouldResetAiOperation } from '@/lib/ai-operation-retry';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { normalizePastedOfferUrl, usableOfferDescription, type ImportedOffer, type OfferImportStage } from '@/lib/offer-import/types';
import { reportPlanRestriction, refreshPlanUsage } from '@/lib/plan-presentation';
import { userError, userErrorMessage } from '@/lib/user-errors';

const wait = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const done = () => { signal.removeEventListener('abort', abort); resolve(); };
  const timer = setTimeout(done, 1_500);
  const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
});

/** Share validation, retries and the durable import across onboarding, CVs and applications. */
export function useOfferLink() {
  const { t, language } = useLanguage();
  const [stage, setStage] = useState<OfferImportStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const request = useRef<{ url: string; id: string } | null>(null);

  useEffect(() => () => { active.current?.abort(); }, []);
  const reset = () => {
    active.current?.abort();
    active.current = null;
    request.current = null;
    setStage(null);
    setError(null);
  };

  const read = async (url: string, callbacks: {
    onOffer: (offer: ImportedOffer) => void;
    onExisting?: (offerId: string) => void;
    onFallback: () => void;
    onStart?: () => void;
  }) => {
    if (active.current) return;
    let normalized: string;
    try { normalized = normalizePastedOfferUrl(url); } catch {
      trackUmamiConversion('offer_import_failed', { method: 'url', domain: url, error_code: 'OFFER_URL_INVALID' });
      setError(t('offerImport.invalid')); return;
    }
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    if (!request.current || request.current.url !== normalized) request.current = { url: normalized, id: crypto.randomUUID() };
    setError(null);
    setStage('reading');
    callbacks.onStart?.();
    try {
      const response = await fetch('/api/ai/offers/import', {
        method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized, requestId: request.current.id, capture: !!callbacks.onExisting, preview: true }),
      });
      const created = await response.json();
      signal.throwIfAborted();
      if (!response.ok) {
        if (shouldResetAiOperation(created)) request.current = null;
        if (reportPlanRestriction(created, 'offer-import')) throw Object.assign(new Error('planLimit'), { code: created.code });
        if (response.status === 400) throw new Error('invalid');
        if (response.status === 429) throw new Error('rateLimited');
        throw new Error(created.code === 'OFFER_EXPIRED' ? 'expired' : created.code === 'OFFER_PORTAL_BLOCKED' ? 'blocked' : 'failed');
      }
      if (created.offerId && callbacks.onExisting) return callbacks.onExisting(created.offerId);
      const finish = (offer: ImportedOffer) => {
        if (!usableOfferDescription(offer?.jobDescription)) throw new Error('failed');
        trackUmamiConversion('offer_imported', { method: 'url', domain: normalized });
        refreshPlanUsage();
        callbacks.onOffer(offer);
      };
      if (created.offer) return finish(created.offer);
      if (!created.jobId) throw new Error('failed');
      const started = Date.now();
      while (!signal.aborted && Date.now() - started < 8 * 60_000) {
        const status = await fetch(`/api/ai/jobs/${created.jobId}`, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]), cache: 'no-store',
        });
        if (!status.ok) throw new Error('failed');
        const job = await status.json();
        signal.throwIfAborted();
        if (job.status === 'failed') { request.current = null; throw new Error(job.errorCode === 'OFFER_EXPIRED' ? 'expired' : job.errorCode === 'OFFER_PORTAL_BLOCKED' ? 'blocked' : 'failed'); }
        if (job.status === 'completed') return finish(job.result);
        const nextStage = job.result?.stage;
        if (['reading', 'searching', 'structuring'].includes(nextStage)) setStage(nextStage);
        await wait(signal);
      }
      if (!signal.aborted) throw new Error('failed');
    } catch (failure) {
      if (signal.aborted) return;
      const code = failure instanceof Error && ['invalid', 'rateLimited', 'blocked', 'planLimit', 'expired'].includes(failure.message) ? failure.message : 'failed';
      const reason = ({ invalid: 'OFFER_URL_INVALID', rateLimited: 'RATE_LIMITED', blocked: 'OFFER_PORTAL_BLOCKED', expired: 'OFFER_EXPIRED', planLimit: 'QUOTA_EXCEEDED', failed: 'OFFER_IMPORT_FAILED' } as Record<string, string>)[code];
      trackUmamiConversion('offer_import_failed', { method: 'url', domain: normalized, error_code: userError(failure, 'es', reason).code });
      setError(code === 'planLimit' ? t('plans.quotaBody') : userErrorMessage(reason, language, 'OFFER_IMPORT_FAILED'));
      if (code !== 'invalid' && code !== 'expired') callbacks.onFallback();
    } finally {
      if (active.current === controller) { active.current = null; setStage(null); }
    }
  };
  return { stage, error, reset, read, clearError: () => setError(null) };
}
