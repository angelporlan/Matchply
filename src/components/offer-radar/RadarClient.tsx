'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Briefcase, CheckCircle2, FileInput, Loader2, Search, Target, X } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { refreshPlanUsage } from '@/lib/plan-presentation';
import { defaultCriteria, type SourceLabel, type RadarCriteria, type RadarHistory, type RadarJobView,
  type RadarPage, type RadarProgress, type RadarTask } from '@/lib/offer-radar/types';
import { checkSummary, followRadar, progressLabel, radarError, radarRequest } from './client';
import { SearchForm } from './SearchForm';
import { ImportLinks } from './ImportLinks';
import History from './History';
import Results, { initialFilter, type ResultFilter } from './Results';

const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const latest = (history: RadarHistory) => history.recent.find(job => job.status === 'completed');
type Change = RadarTask | { action: 'pin'; id: string; name: string; criteria: RadarCriteria }
  | { action: 'unpin'; id: string } | { action: 'hide' | 'restore'; ids: string[] };

function JobProgress({ job }: { job: RadarJobView }) {
  const es = useLanguage().language === 'es';
  const p = job.progress;
  return <div role="status" className="space-y-2 rounded-xl border border-control bg-surface p-4">
    <div className="flex items-center gap-2 text-sm font-semibold">
      <Loader2 className={icon + ' motion-safe:animate-spin'} aria-hidden="true" />
      {progressLabel(p, es)}{p.total > 0 && <span className="ml-auto tabular-nums">{p.done} / {p.total}</span>}
    </div>
    {p.total > 0 && <progress className="block h-2 w-full accent-action" max={p.total} value={p.done} aria-label={progressLabel(p, es)} />}
    <p className="text-sm text-text-muted">{es ? 'Puedes seguir usando Matchply. El trabajo continuará en segundo plano.' : 'You can keep using Matchply. The task will continue in the background.'}</p>
  </div>;
}

function Summary({ progress: p, dismiss }: { progress: RadarProgress; dismiss: () => void }) {
  const es = useLanguage().language === 'es';
  const created = p.saved?.filter(row => row.created) ?? [];
  const skipped = p.skipped ?? 0;
  const message = p.action === 'save' ? es ? `${created.length} nuevas en Interesado · ${p.duplicates} ya guardadas · ${skipped} omitidas` :
    `${created.length} new in Interested · ${p.duplicates} already saved · ${skipped} skipped` : checkSummary(p, es);
  return <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-2">
    <div className="min-w-0 py-2 text-sm leading-6">
      <p className="flex items-center gap-2 font-semibold"><CheckCircle2 className={icon + ' text-success-text'} aria-hidden="true" />{message}</p>
      {p.action === 'save' && skipped > 0 && <p className="text-text-muted">{es ? 'Solo se añaden ofertas abiertas con descripción verificable y plazas disponibles.' :
        'Only verified open jobs with a description and available slots are added.'}</p>}
      {p.quotaReached && <p className="text-warning-text">{es ? 'Has agotado las plazas de descubrimiento.' : 'You have used all your discovery slots.'}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {created.length > 0 && <ButtonLink variant="secondary" href={created.length === 1 ? `/dashboard/applications/offer/${created[0].offerId}` : '/dashboard/applications'}>
        {es ? (created.length === 1 ? 'Ver candidatura' : 'Ver tablero') : (created.length === 1 ? 'View application' : 'View board')}
        <ArrowRight className={icon} aria-hidden="true" />
      </ButtonLink>}
      <Button variant="ghost" aria-label={es ? 'Cerrar aviso' : 'Dismiss'} className="min-w-11 px-2" onClick={dismiss}><X className={icon} aria-hidden="true" /></Button>
    </div>
  </div>;
}

export default function RadarClient({ initial, sources, infoJobs }: { initial: RadarHistory; sources: SourceLabel[]; infoJobs: boolean }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [history, setHistory] = useState(initial);
  const [criteria, setCriteria] = useState(initial.active?.criteria ?? latest(initial)?.criteria ?? defaultCriteria);
  const [importing, setImporting] = useState(false);
  const [pending, setPending] = useState<RadarJobView | null>(initial.active);
  const [busy, setBusy] = useState(true);
  const [loading, setLoading] = useState(!!latest(initial));
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<RadarProgress | null>(null);
  const [notice, setNotice] = useState('');
  const [data, setData] = useState<RadarPage | null>(null);
  const [filters, setFilters] = useState(initialFilter);
  const read = useRef<AbortController>();
  const mutation = useRef<AbortController>();
  const results = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLDivElement>(null);

  const showResults = useCallback(async (id: string, next: ResultFilter, scroll: boolean) => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    setLoading(true);
    try {
      const fetchPage = (page: number) => radarRequest<RadarPage>({ searchId: id, ...next, page: String(page) }, undefined, controller.signal);
      let page = await fetchPage(next.page);
      if (!page.items.length && page.page > 1) page = await fetchPage(1);
      controller.signal.throwIfAborted();
      setData(page); setFilters({ ...next, page: page.page });
      if (scroll) requestAnimationFrame(() => { results.current?.focus({ preventScroll: true }); results.current?.scrollIntoView({ block: 'start' }); });
    } catch (issue) {
      if (!controller.signal.aborted) setError(radarError(issue, language));
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, [language]);

  const finishJob = useCallback(async (job: RadarJobView, signal: AbortSignal, previousId?: string, currentFilters = initialFilter, scroll = false) => {
    const final = await followRadar(job, signal, setPending);
    signal.throwIfAborted();
    setPending(null);
    const progress = final.progress;
    const search = progress.action === 'search' || progress.action === 'import';
    if (!search) setSummary(progress);
    if (progress.action === 'save') refreshPlanUsage();
    const id = search ? final.id : previousId;
    if (id) await showResults(id, progress.added ? { ...initialFilter, view: 'added' } : search ? initialFilter : currentFilters, scroll);
  }, [showResults]);

  // On return, always read the live queue. Next's router cache may contain a previous worker attempt.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    mutation.current = controller;
    setBusy(true);
    const resume = async () => {
      // Let an immediate unmount cancel the read before it reaches the server.
      await Promise.resolve();
      signal.throwIfAborted();
      const fresh = await radarRequest<RadarHistory>({}, undefined, signal);
      signal.throwIfAborted();
      setHistory(fresh);
      const recent = latest(fresh);
      if (fresh.active) {
        if (fresh.active.criteria) setCriteria(fresh.active.criteria);
        await finishJob(fresh.active, signal, recent?.id);
        setHistory(await radarRequest<RadarHistory>({}, undefined, signal));
      } else {
        setPending(null);
        if (recent) await showResults(recent.id, initialFilter, false);
        else setLoading(false);
      }
    };
    void resume().catch(issue => {
      if (!signal.aborted) { setError(radarError(issue, language)); setLoading(false); }
    }).finally(() => {
      if (!signal.aborted && mutation.current === controller) {
        mutation.current = undefined; setBusy(false); setPending(null);
      }
    });
    return () => { controller.abort(); mutation.current?.abort(); mutation.current = undefined; read.current?.abort(); };
  }, [finishJob, language, showResults]);

  const run = async (change: Change): Promise<boolean> => {
    if (mutation.current) return false;
    const controller = new AbortController();
    mutation.current = controller;
    const { signal } = controller;
    const search = change.action === 'search' || change.action === 'import';
    const queued = !['hide', 'restore', 'pin', 'unpin'].includes(change.action);
    setBusy(true); setError(''); setNotice(''); setSummary(null);
    try {
      const response = await radarRequest<RadarJobView | { ok: true } | { id: string }>({},
        queued ? { ...change, requestId: crypto.randomUUID() } : change, signal);
      signal.throwIfAborted();
      if ('progress' in response) {
        if (search) { setData(null); results.current?.scrollIntoView({ block: 'nearest' }); }
        await finishJob(response, signal, data?.job.id, filters, search);
      } else if (change.action === 'pin') setNotice(es ? 'Búsqueda guardada.' : 'Search saved.');
      else if (change.action === 'unpin') setNotice(es ? 'Búsqueda retirada de guardadas.' : 'Search removed from saved searches.');
      else if (data) await showResults(data.job.id, filters, false);
      if (change.action !== 'hide' && change.action !== 'restore') {
        setHistory(await radarRequest<RadarHistory>({}, undefined, signal));
      }
      return true;
    } catch (issue) {
      if (!signal.aborted) {
        setError(radarError(issue, language));
        void radarRequest<RadarHistory>({}, undefined, signal).then(setHistory).catch(() => undefined);
      }
      return false;
    } finally {
      if (!signal.aborted) { mutation.current = undefined; setBusy(false); setPending(null); }
    }
  };

  const showHistory = async (page: number) => {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true); setError('');
    try {
      const recent = await radarRequest<RadarHistory>({ page: String(page) }, undefined, controller.signal);
      if (!controller.signal.aborted) setHistory(recent);
    } catch (issue) {
      if (!controller.signal.aborted) setError(radarError(issue, language));
    } finally {
      if (!controller.signal.aborted) { mutation.current = undefined; setBusy(false); }
    }
  };
  const loadCriteria = (value: RadarCriteria) => {
    setCriteria(value); setImporting(false); setNotice(''); setError('');
    requestAnimationFrame(() => { form.current?.scrollIntoView({ block: 'start' }); document.getElementById('radar-role')?.focus({ preventScroll: true }); });
  };
  const open = (job: RadarJobView) => {
    setError(''); setNotice(''); setSummary(null);
    if (job.criteria) { setCriteria(job.criteria); setImporting(false); }
    if (job.status === 'completed') void showResults(job.id, initialFilter, true);
    else if (job.status === 'failed') setError(radarError('RADAR_UNAVAILABLE', language));
    else window.location.reload();
  };

  return <main className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:space-y-6 lg:px-8 lg:py-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight sm:text-[2rem]">{es ? 'Buscar ofertas' : 'Find jobs'}</h1>
        <p className="mt-1 max-w-prose text-sm leading-6 text-text-muted">
          {es ? 'Busca y comprueba anuncios sin gastar cuota de IA. Tú decides qué guardar en el tablero.' :
            'Search and check job postings without spending AI credits. Choose what to add to your board.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink variant="secondary" href="/dashboard/for-you"><Target className={icon} aria-hidden="true" />{es ? 'Para ti' : 'For you'}</ButtonLink>
        <ButtonLink variant="secondary" href="/dashboard/applications"><Briefcase className={icon} aria-hidden="true" />{es ? 'Mis candidaturas' : 'My applications'}</ButtonLink>
      </div>
    </header>
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem] xl:gap-6">
      <div ref={form} className="min-w-0 scroll-mt-4 rounded-xl border border-subtle bg-surface p-4 shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-center gap-1" role="group" aria-label={es ? 'Origen de las ofertas' : 'Job source'}>
          <button type="button" className="pill-tab !min-h-11" aria-pressed={!importing} disabled={busy} onClick={() => setImporting(false)}>
            <Search className={icon} aria-hidden="true" />{es ? 'Buscar' : 'Search'}
          </button>
          <button type="button" className="pill-tab !min-h-11" aria-pressed={importing} disabled={busy} onClick={() => setImporting(true)}>
            <FileInput className={icon} aria-hidden="true" />{es ? 'Importar enlaces' : 'Import links'}
          </button>
        </div>
        <div hidden={!importing}><ImportLinks busy={busy} run={links => run({ action: 'import', links })} /></div>
        {!importing && <SearchForm infoJobs={infoJobs} busy={busy} sources={sources} criteria={criteria} onChange={setCriteria}
            search={() => void run({ action: 'search', criteria })} pin={name => run({ action: 'pin', name, criteria, id: crypto.randomUUID() })} />}
        {notice && <p className="mt-3 text-sm text-success-text" role="status">{notice}</p>}
      </div>
      <History history={history} current={data?.job.id} busy={busy} onLoad={loadCriteria} onOpen={open} onPage={showHistory}
        onRemove={id => void run({ action: 'unpin', id })} />
    </div>
    <div ref={results} tabIndex={-1} className="min-w-0 scroll-mt-20 space-y-4 pb-14 focus:outline-none md:scroll-mt-4">
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-surface p-4 text-sm text-danger-text">
        {error}<Button variant="secondary" size="sm" onClick={() => window.location.reload()}>{es ? 'Actualizar' : 'Refresh'}</Button>
      </div>}
      {pending && <JobProgress job={pending} />}
      {summary && <Summary progress={summary} dismiss={() => setSummary(null)} />}
      {loading && !pending && !data && <p role="status" className="text-sm text-text-muted">{es ? 'Recuperando resultados…' : 'Loading results…'}</p>}
      {data && <Results key={data.job.id} data={data} busy={busy} loading={loading} filters={filters} allowance={history.allowance}
        run={(action, ids) => run({ action, ids })} onFilter={next => void showResults(data.job.id, next, next.page !== filters.page)}
        onMore={job => { if (job.criteria) void run({ action: 'search', criteria: job.criteria, continueFrom: job.id }); }} />}
    </div>
  </main>;
}
