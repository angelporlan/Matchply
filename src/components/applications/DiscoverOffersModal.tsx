'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { refreshPlanUsage, reportPlanRestriction } from '@/lib/plan-presentation';
import { blankCriteria } from '@/lib/offer-discovery/criteria';
import { initialDiscoveryProgress, type DiscoveryCriteria, type DiscoveryProgress } from '@/lib/offer-discovery/types';
import ApplicationScoreBadge from './ApplicationScoreBadge';
import { InlineAllowance } from '@/components/subscription/InlineAllowance';
import { handleOfferPaste, type NewOfferSource } from './offerPaste';

type DiscoveryJob = { id: string; status: string; result: DiscoveryProgress | null; lastError: string | null };

export default function DiscoverOffersModal({ isOpen, onClose, onCompleted, onAdd, onCompare, onPrepare, preparing, prepareIssue }: {
  isOpen: boolean; onCompare: () => void; onAdd: (source?: NewOfferSource) => void; onClose: () => void; onCompleted: (result: DiscoveryProgress) => void;
  onPrepare: (ids: string[]) => void; preparing: boolean; prepareIssue: string;
}) {
  const { t } = useLanguage();
  const [criteria, setCriteria] = useState<DiscoveryCriteria>(blankCriteria);
  const [editing, setEditing] = useState(false);
  const changed = useRef(false);
  const roleField = useRef<HTMLInputElement>(null);
  const [mounted, setMounted] = useState(false);
  const [job, setJob] = useState<DiscoveryJob | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState(false);
  const requestId = useRef<string | null>(null);
  const startingRef = useRef(false);
  const completedRef = useRef(onCompleted);
  const notified = useRef(new Set<string>());
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { completedRef.current = onCompleted; }, [onCompleted]);
  const busy = job?.status === 'queued' || job?.status === 'running';
  const jobId = job?.id;
  const progress = job?.result ?? initialDiscoveryProgress();

  const showResults = !editing && job?.status === 'completed' && progress.added.length > 0;
  const showForm = !showResults && !busy && !starting && !loading;
  const edit = (patch: Partial<DiscoveryCriteria>) => {
    requestId.current = null;
    changed.current = true;
    setCriteria(current => ({ ...current, ...patch }));
    setEditing(true);
    setError(null);
  };
  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch('/api/ai/offers/discover', { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) }).then(async response => {
      const data = await response.json();
      if (!response.ok) { reportPlanRestriction(data, 'discover_offers'); throw new Error(data.code || 'DISCOVERY_UNAVAILABLE'); }
      if (!controller.signal.aborted) {
        setJob(data.job);
        if (!changed.current || ['running', 'queued'].includes(data.job?.status)) {
          setCriteria(data.job?.result?.criteria ?? blankCriteria);
          setEditing(false);
        }
      }
    }).catch(() => { if (!controller.signal.aborted) setError('DISCOVERY_UNAVAILABLE'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trigger = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, [isOpen]);

  // Continue polling when the dialog is closed; reopening/reloading also finds the persisted job.
  useEffect(() => {
    if (!jobId || !busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`/api/ai/jobs/${jobId}`, { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) });
        if (!response.ok) throw new Error('DISCOVERY_POLL_FAILED');
        const current = await response.json() as DiscoveryJob;
        if (controller.signal.aborted) return;
        setPollError(false);
        setJob(current);
        if (current.status === 'completed' || current.status === 'failed') {
          refreshPlanUsage();
          if (current.status === 'completed' && current.result && !notified.current.has(current.id)) {
            notified.current.add(current.id);
            completedRef.current(current.result);
          }
          return;
        }
      } catch { if (controller.signal.aborted) return; setPollError(true); }
      timer = setTimeout(poll, 4000);
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [jobId, busy]);

  const start = async () => {
    if (startingRef.current || busy || loading) return;
    startingRef.current = true;
    setStarting(true); setError(null); setPollError(false); setJob(null);
    requestId.current ??= crypto.randomUUID();
    try {
      const response = await fetch('/api/ai/offers/discover', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: requestId.current, criteria }), signal: AbortSignal.timeout(30000),
      });
      const data = await response.json();
      if (!response.ok) {
        requestId.current = null;
        reportPlanRestriction(data, 'discover_offers');
        throw new Error(data.code || 'DISCOVERY_UNAVAILABLE');
      }
      changed.current = false;
      setCriteria(data.criteria ?? blankCriteria);
      setEditing(false);
      setJob({ id: data.jobId, status: 'queued', result: initialDiscoveryProgress(data.criteria), lastError: null });
      requestId.current = null;
      refreshPlanUsage();
    } catch (failure) {
      // Retain the request ID after a lost response so retrying cannot enqueue a second search.
      setError(failure instanceof Error ? failure.message : 'DISCOVERY_UNAVAILABLE');
    } finally { startingRef.current = false; setStarting(false); }
  };

  const errorText = (code: string) => {
    const key = `offerDiscovery.errors.${code}`;
    const message = t(key);
    return message === key ? t('offerDiscovery.errors.DISCOVERY_UNAVAILABLE') : message;
  };

  const field = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-control bg-canvas px-3 py-2 text-base font-normal text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus sm:text-sm';
  const subtitle = [criteria.role, criteria.location, criteria.workplace !== 'any' && t(`offerDiscovery.${criteria.workplace}`)].filter(Boolean).join(' · ');
  if (!mounted || !isOpen) return null;
  return createPortal(
    <dialog ref={node => { if (node && !node.open) node.showModal(); }}
      onCancel={event => { event.preventDefault(); onClose(); }}
      aria-labelledby="offer-discovery-title" aria-describedby="offer-discovery-help"
      className={`w-[calc(100%_-_2rem)] ${showResults ? 'max-w-2xl' : 'max-w-xl'} overflow-y-auto max-h-[calc(100dvh_-_2rem)] p-0 rounded-xl border border-subtle bg-surface text-text shadow-xl backdrop:bg-black/50`}>
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="offer-discovery-title" className="font-display text-xl font-bold flex items-center gap-2">
            <Search className="w-5 h-5 text-ai-text stroke-[1.75] shrink-0" aria-hidden="true" />
            {t(showResults ? 'offerDiscovery.results' : 'offerDiscovery.title')}
          </h2>
          <Button variant="ghost" onClick={onClose} aria-label={t('offerDiscovery.close')} className="shrink-0 min-w-11 min-h-11 p-2">
            <X className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
          </Button>
        </div>
        <p id="offer-discovery-help" className="text-sm text-text-muted mt-2 leading-relaxed [overflow-wrap:anywhere]">
          {showForm ? t('offerDiscovery.help') : subtitle || t('offerDiscovery.fromProfile')}
        </p>
        {showForm && <form id="discovery-form" className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void start(); }}>
          <label className="block text-sm font-semibold">
            {t('offerDiscovery.role')}
            <input ref={roleField} type="text" autoComplete="off" maxLength={120} className={field}
              onPaste={event => handleOfferPaste(event, onAdd)}
              value={criteria.role} onChange={event => edit({ role: event.target.value })} placeholder={t('offerDiscovery.roleHint')} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block min-w-0 text-sm font-semibold">
              {t('offerDiscovery.location')}
              <input type="text" autoComplete="off" maxLength={80} className={field} value={criteria.location}
                onChange={event => edit({ location: event.target.value })} placeholder={t('offerDiscovery.locationHint')} />
            </label>
            <label className="block min-w-0 text-sm font-semibold">
              {t('offerDiscovery.workplace')}
              <select value={criteria.workplace} onChange={event => edit({ workplace: event.target.value as DiscoveryCriteria['workplace'] })} className={field}>
                {(['any','remote','hybrid','onsite'] as const).map(value => <option value={value} key={value}>{t(`offerDiscovery.${value}`)}</option>)}
              </select>
            </label>
          </div>
          {subtitle && <button className="min-h-11 text-sm font-semibold text-text hover:underline" type="button" onClick={() => edit(blankCriteria)}>
            {t('offerDiscovery.clear')}
          </button>}
          <p className="text-xs leading-5 text-text-muted">{t('offerDiscovery.usage')}</p>
          <InlineAllowance bucket="discovery" />
        </form>}

        <div role="status" aria-live="polite" className="mt-5">
          {(busy || starting || loading) && <div className="rounded-lg bg-ai-surface border border-subtle p-4 text-sm text-ai-text">
            <p className="font-semibold">{t(`offerDiscovery.stages.${loading ? 'loading' : progress.stage}`)}</p>
            {busy && <p className="mt-1 text-text-muted">{t('offerDiscovery.background')}</p>}
          </div>}
          {pollError && <p className="mt-3 text-sm text-warning-text">{t('offerDiscovery.connection')}</p>}
          {!editing && job?.status === 'completed' && <div className={`rounded-lg p-4 text-sm ${progress.added.length ? 'bg-success-surface' : 'bg-info-surface'}`}>
            <p className={`font-semibold flex items-start gap-2 ${progress.added.length ? 'text-success-text' : 'text-info-text'}`}>
              {progress.added.length ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 stroke-[1.75]" aria-hidden="true" /> : <Search className="w-4 h-4 shrink-0 mt-0.5 stroke-[1.75]" aria-hidden="true" />}
              {progress.added.length ? t(progress.added.length === 1 ? 'offerDiscovery.completedOne' : 'offerDiscovery.completed', { count: progress.added.length }) : t('offerDiscovery.empty')}
            </p>
            {!!progress.outsideWorkplace && <p className="mt-2 text-text-muted">{t('offerDiscovery.outsideWorkplace', { count: progress.outsideWorkplace })}</p>}
            {progress.duplicates > 0 && <p className="mt-2 text-text-muted">{t(progress.duplicates === 1 ? 'offerDiscovery.duplicatesOne' : 'offerDiscovery.duplicates', { count: progress.duplicates })}</p>}
            {!!progress.closed && <p className="mt-2 text-text-muted">{t('offerDiscovery.closed', { count: progress.closed })}</p>}
            {!!progress.unsafe && <p className="mt-2 text-text-muted">{t('offerDiscovery.unsafe', { count: progress.unsafe })}</p>}
            {progress.belowThreshold > 0 && <p className="mt-2 text-text-muted">{t(progress.belowThreshold === 1 ? 'offerDiscovery.belowThresholdOne' : 'offerDiscovery.belowThreshold', { count: progress.belowThreshold })}</p>}
            {progress.evaluationErrors > 0 && <p className="mt-2 text-warning-text">{t(progress.evaluationErrors === 1 ? 'offerDiscovery.evaluationErrorsOne' : 'offerDiscovery.evaluationErrors', { count: progress.evaluationErrors })}</p>}
          </div>}
        </div>
        {(error || (!editing && job?.status === 'failed')) && <p role="alert" className="mt-4 rounded-lg bg-danger-surface p-4 text-sm text-danger-text">
          {errorText(error || job?.lastError || 'DISCOVERY_UNAVAILABLE')}
        </p>}
        {error === 'DISCOVERY_PROFILE_REQUIRED' && <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href="/dashboard">{t('offerDiscovery.addCv')}</Link>}
        {showForm && <button type="button" className="min-h-11 text-left text-sm font-semibold text-ai-text underline underline-offset-4 focus-visible:outline-focus"
          onClick={() => onAdd()}>{t('offerDiscovery.paste')}</button>}
        {showResults && <ul className="mt-4 space-y-3">
          {progress.added.map(offer => <li key={offer.id} className="rounded-lg border border-subtle p-3">
            <div className="flex items-start justify-between gap-3">
              <Link prefetch={false} href={`/dashboard/applications/offer/${offer.id}`} className="text-sm font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus rounded [overflow-wrap:anywhere]">{offer.title}</Link>
              <ApplicationScoreBadge score={offer.score} />
            </div>
            <p className="text-sm text-text-muted mt-1 [overflow-wrap:anywhere]">{[offer.company, offer.location, offer.workplace].filter(Boolean).join(' · ')}</p>
            {!!offer.matched?.length && <p className="mt-1 text-sm text-success-text [overflow-wrap:anywhere]">{t('offerDiscovery.matched', { skills: offer.matched.join(', ') })}</p>}
            <a href={offer.url} target="_blank" rel="noopener noreferrer" className="text-xs text-ai-text inline-flex min-h-11 items-center gap-1.5 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus rounded">
              {t('offerDiscovery.source')} <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
            </a>
          </li>)}
        </ul>}
        {showResults && progress.added.length > 1 && <p className="mt-4 text-sm text-text-muted">{t('applicationForm.sequenceHelp')}</p>}
        {showResults && prepareIssue && <p role="alert" className="mt-2 text-sm text-danger-text">{prepareIssue}</p>}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-end gap-3 mt-6">
          {!showResults && <Button variant="secondary" onClick={onClose}>{t('offerDiscovery.close')}</Button>}
          {showResults && <Button variant="ghost" disabled={preparing} className="px-2" onClick={() => { setEditing(true); requestAnimationFrame(() => roleField.current?.focus()); }}>
            {t('offerDiscovery.searchAgain')}
          </Button>}
          {showResults && <Button variant="secondary" className="px-3" disabled={preparing} onClick={onCompare}>{t('offerDiscovery.compare')}</Button>}
          {showResults && <Button loading={preparing} className="px-3" onClick={() => onPrepare(progress.added.map(offer => offer.id))}>
            {t(progress.added.length === 1 ? 'applicationForm.cta' : 'applicationForm.sequence')}
          </Button>}
          {showForm && <Button type="submit" form="discovery-form" variant="ai">
            <Search className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
            {t('offerDiscovery.start')}
          </Button>}
        </div>
      </div>
    </dialog>, document.body,
  );
}
