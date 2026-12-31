'use client';

import { Bookmark, ChevronRight, Clock3, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { Button } from '@/components/ui/Button';
import type { RadarCriteria, RadarHistory, RadarJobView } from '@/lib/offer-radar/types';
import { displayDate, jobLabel, progressLabel } from './client';

type Props = {
  history: RadarHistory;
  current?: string;
  busy: boolean;
  onLoad: (criteria: RadarCriteria) => void;
  onOpen: (job: RadarJobView) => void;
  onPage: (page: number) => void;
  onRemove: (id: string) => void;
};
const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const item = 'inline-flex min-w-0 min-h-11 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60';

export default function History({ history, current, busy, onOpen, onLoad, onRemove, onPage }: Props) {
  const es = useLanguage().language === 'es';
  return <aside className="min-w-0 space-y-4 rounded-xl border border-subtle bg-surface p-4 shadow-sm sm:p-5">
    <section>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Bookmark aria-hidden="true" className={icon} />
        {es ? 'Mis búsquedas' : 'Saved searches'}
      </h2>
      {!history.searches.length && <p className="mt-2 text-sm leading-6 text-text-muted">
        {es ? 'Guarda tus filtros para repetir la búsqueda y ver qué ofertas han aparecido desde la última vez.' :
          'Save your filters to search again and spot new job postings.'}
      </p>}
      <ul className="-mx-1 mt-1 max-h-60 overflow-y-auto p-1">{history.searches.map(search => <li key={search.id} className="flex min-w-0 items-center gap-1">
        <button type="button" className={item} disabled={busy} onClick={() => onLoad(search.criteria)}>
          <span className="min-w-0 [overflow-wrap:anywhere]">{search.name}{search.criteria.useMap && <span className="block text-xs text-text-muted">+ career-ops Map</span>}</span>
          <ChevronRight className={icon} aria-hidden="true"/>
        </button>
        <Button type="button" variant="ghost" className="min-w-11 px-2" disabled={busy}
          aria-label={es ? `Quitar de guardadas ${search.name}` : `Unpin ${search.name}`} title={es ? 'Quitar de guardadas' : 'Unpin'}
          onClick={() => onRemove(search.id)}><X className={icon} aria-hidden="true" /></Button>
      </li>)}</ul>
    </section>
    <section className="border-t border-subtle pt-4">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Clock3 aria-hidden="true" className={icon} />
        {es ? 'Historial' : 'Recent searches'}
      </h2>
      {!history.recent.length && <p className="mt-2 text-sm leading-6 text-text-muted">
        {es ? 'Aquí podrás recuperar los resultados de tus últimas búsquedas.' : 'Your recent search results will appear here.'}
      </p>}
      <ul key={history.page} className="-mx-1 mt-1 max-h-56 space-y-1 overflow-y-auto p-1">
        {history.recent.map(job => <li key={job.id} className="flex min-w-0">
          <button type="button" className={item + (current === job.id ? ' bg-surface-muted' : '')} onClick={() => onOpen(job)} disabled={busy}
            aria-current={current === job.id ? 'true' : undefined}>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{jobLabel(job, es)}</span>
              <span className="block text-xs leading-5 text-text-muted">
                <time dateTime={job.createdAt} suppressHydrationWarning>{displayDate(job.createdAt, es)}</time> · {job.status === 'failed' ?
                  (es ? 'Falló' : 'Failed') : job.status !== 'completed' ? progressLabel(job.progress, es) :
                  (es ? `${job.progress.results} ofertas` : `${job.progress.results} jobs`)}
              </span>
            </span>
            <ChevronRight className={icon} aria-hidden="true"/>
          </button>
        </li>)}
      </ul>
      {(history.page > 1 || history.hasNextPage) && <nav aria-label={es ? 'Páginas del historial' : 'Search history pages'}
        className="mt-2 flex flex-wrap items-center justify-between gap-1">
        <Button type="button" size="sm" variant="ghost" disabled={busy || history.page === 1}
          onClick={() => onPage(history.page - 1)}>{es ? 'Anterior' : 'Previous'}</Button>
        <span role="status" className="text-sm tabular-nums"><span className="sr-only">{es ? 'Página ' : 'Page '}</span>{history.page}</span>
        <Button type="button" size="sm" variant="ghost" disabled={busy || !history.hasNextPage}
          onClick={() => onPage(history.page + 1)}>{es ? 'Siguiente' : 'Next'}</Button>
      </nav>}
    </section>
  </aside>;
}
