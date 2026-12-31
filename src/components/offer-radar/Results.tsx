'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, Columns2, Eye, EyeOff, Link2, MapPin, Plus, RotateCw, Search, X } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { MAP_URL, MAX_CHECK, MAX_RESULTS, MAX_SAVE, PAGE_SIZE, SORTS, VIEWS,
  type RadarHistory, type RadarJobView, type RadarOrigin, type RadarPage, type RadarRow, type RadarSort, type RadarView, type SourceReport } from '@/lib/offer-radar/types';
import { checkBox, displayDate, field, jobLabel, label } from './client';
import { CheckBadge } from './LinkCheck';
import OfferPreview from './OfferPreview';
import CompareOffers from './CompareOffers';
import { contracts, workplaces } from './SearchForm';

export type ResultFilter = { view: RadarView; sort: RadarSort; query: string; provider: string; origin: RadarOrigin | ''; page: number };
export const initialFilter: ResultFilter = { view: 'available', sort: 'position', query: '', provider: '', origin: '', page: 1 };
type Action = 'verify' | 'save' | 'hide' | 'restore';
type Props = {
  data: RadarPage; filters: ResultFilter; loading: boolean; busy: boolean;
  onFilter: (filters: ResultFilter) => void; run: (action: Action, ids: string[]) => Promise<boolean>;
  onMore: (job: RadarJobView) => void; allowance: RadarHistory['allowance'];
};
const views: Record<RadarView, [string, string]> = {
  available: ['Por revisar', 'To review'], new: ['Nuevas', 'New'], active: ['Abiertas', 'Open'],
  added: ['Última ampliación', 'Latest batch'], reposts: ['Posibles republicaciones', 'Possible reposts'],
  closing: ['Cierran en 7 días', 'Closing within 7 days'],
  unchecked: ['Sin comprobar', 'Unchecked'],
  unknown: ['Sin confirmar', 'Unconfirmed'], expired: ['Cerradas', 'Closed'],
  saved: ['En tu tablero', 'On your board'], hidden: ['Ocultas', 'Hidden'], all: ['Todas', 'All'],
};
const sorts: Record<RadarSort, [string, string]> = {
  skills: ['Competencias del CV', 'Resume skills'],
  position: ['Orden inicial', 'Original order'], newest: ['Publicación reciente', 'Newest postings'],
  closing: ['Cierre más próximo', 'Closing soonest'], salary: ['Mayor salario anual (€)', 'Highest annual pay (€)'],
  verified: ['Apertura verificada', 'Recently verified open'],
};
const origins: [ResultFilter['origin'], string, string][] = [
  ['', 'Todos los orígenes', 'All sources'], ['direct', 'Solo directas', 'Direct only'],
  ['map', 'Solo Map', 'Map only'], ['both', 'Ambas vías', 'Both sources'],
];
const sourceLabels: Record<SourceReport['state'], [string, string]> = {
  more: ['Hay más resultados', 'More results available'],
  ok: ['Consultada', 'Checked'], failed: ['No disponible', 'Unavailable'], timeout: ['Sin respuesta', 'Timed out'],
  blocked: ['Acceso limitado', 'Access restricted'], partial: ['Parcial', 'Partial'],
};
const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const smallButton = '!min-h-11 px-3';

function SourceSummary({ job }: { job: RadarJobView }) {
  const es = useLanguage().language === 'es';
  const p = job.progress;
  const sources = p.sources ?? [];
  const incomplete = sources.filter(source => !['ok', 'more'].includes(source.state));
  const none = sources.length > 0 && sources.every(source => !['ok', 'more', 'partial'].includes(source.state));
  const map = sources.find(row => row.provider === 'career-ops Map');
  if (p.action === 'import') return <p className="text-sm text-text-muted">
    {es ? `${p.found} enlaces · ${p.expired} cerrados · ${p.unknown} sin confirmar` : `${p.found} links · ${p.expired} closed · ${p.unknown} unconfirmed`}
    {!!p.skipped && (es ? ' · Solo se incluyen fichas abiertas con puesto y empresa.' : ' · Only open postings with a title and company are included.')}
  </p>;
  return <div className="space-y-2 text-sm leading-6">
    <p className="text-text-muted tabular-nums">
      {es ? `${p.found ?? 0} leídas · ${p.filtered ?? 0} fuera de filtros · ${p.duplicates ?? 0} duplicadas · ${p.fresh ?? 0} nuevas · ${p.reposts ?? 0} posibles republicaciones` :
        `${p.found ?? 0} fetched · ${p.filtered ?? 0} filtered out · ${p.duplicates ?? 0} duplicates · ${p.fresh ?? 0} new · ${p.reposts ?? 0} possible reposts`}
    </p>
    {p.added !== undefined && <p role="status" className="text-sm font-semibold">{es ? `Se han añadido ${p.added} ofertas al final de esta búsqueda.` :
      `${p.added} jobs appended to this search.`}</p>}
    {!!p.held && <p className="text-warning-text">{es ? `Se han omitido ${p.held} por el límite por empresa o el máximo de ${MAX_RESULTS} por búsqueda. Afina los filtros para ver más.` :
      `${p.held} omitted due to the company limit or the ${MAX_RESULTS}-job search cap. Refine your filters to see more.`}</p>}
    {none && <p role="alert" className="text-danger-text">{es ? 'Ninguna fuente respondió correctamente. Reintenta o cambia las fuentes.' : 'No source responded successfully. Retry or change your sources.'}</p>}
    {map && <p className="text-text-muted">
      <a className="font-semibold underline underline-offset-2" href={MAP_URL} target="_blank" rel="noreferrer">career-ops Map</a>
      {` · ${map.count}`}{map.total !== undefined && (es ? ` de ${map.total} en el índice` : ` of ${map.total} indexed`)}
      {!!map.repeated && (es ? ` · ${map.repeated} repetidas en origen` : ` · ${map.repeated} source repeats`)}
      {!!map.omitted && (es ? ` · ${map.omitted} fichas no admitidas` : ` · ${map.omitted} cards not admitted`)}
      {map.builtAt && !Number.isNaN(Date.parse(map.builtAt)) && ` · ${displayDate(map.builtAt, es, true)}`}
    </p>}
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
        {es ? `Ver ${sources.length} fuentes` : `View ${sources.length} sources`}
        {incomplete.length > 0 && <span className="rounded-md bg-warning-surface px-2 text-xs leading-6 text-warning-text">
          {es ? `${incomplete.length} con resultados parciales o sin respuesta` : `${incomplete.length} partial or unavailable`}</span>}
        <ChevronDown aria-hidden="true" className={icon + ' group-open:rotate-180'} />
      </summary>
      <ul className="mb-3 grid gap-x-6 text-sm sm:grid-cols-2 2xl:grid-cols-3">
        {sources.map((source, i) => <li key={i} className="flex items-start justify-between gap-2 border-b border-subtle py-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">{source.name}
            {source.provider !== source.name && <span className="block text-xs text-text-muted">{source.provider}</span>}
          </span>
          <span className={`shrink-0 text-right text-xs leading-5 ${['ok', 'more'].includes(source.state) ? 'text-text-muted' : 'text-warning-text'}`}>
            {sourceLabels[source.state][es ? 0 : 1]} · {source.count}
            {source.total !== undefined && source.total > source.count && (es ? ` de ${source.total}` : ` of ${source.total}`)}
          </span>
        </li>)}
      </ul>
    </details>
  </div>;
}

function ResultItem({ item, selected, toggle, busy, canSave, act, preview }: {
  item: RadarRow; selected: boolean; toggle: () => void; busy: boolean; canSave: boolean; act: (action: Action) => void; preview: () => void;
}) {
  const { language } = useLanguage();
  const es = language === 'es';
  const closed = item.check?.status === 'expired';
  return <li className={`grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-y-3 border-t border-subtle py-4 pr-3 sm:pr-5 xl:grid-cols-[3.5rem_minmax(0,1fr)_auto] xl:gap-x-2 ${selected ? 'bg-surface-muted' : ''}`}>
    <label className="flex h-11 w-11 cursor-pointer items-center justify-center xl:ml-2">
      <input type="checkbox" className={checkBox} checked={selected} onChange={toggle} disabled={busy}
        aria-label={es ? `Seleccionar ${item.title} en ${item.company}` : `Select ${item.title} at ${item.company}`} />
    </label>
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="min-w-0 font-display text-lg font-semibold leading-6">
          <a className="rounded hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" href={item.url} target="_blank" rel="noopener noreferrer">
            {item.title}<ArrowUpRight aria-hidden="true" className={icon + ' ml-1 inline text-text-muted'} />
            <span className="sr-only">{es ? ' (abre el anuncio original)' : ' (opens original job posting)'}</span>
          </a>
        </h3>
        {item.isNew && !item.offerId && <span className="rounded-md bg-info-surface px-2 py-1 text-xs font-medium text-info-text">{es ? 'Nueva' : 'New'}</span>}
        {item.suggested && <span className="rounded-md bg-surface-muted px-2 py-1 text-xs font-medium">{es ? 'Sugerida por Map' : 'Map suggestion'}</span>}
        {item.possibleRepost && <span title={es ? 'Coinciden puesto, empresa y lugar con otro enlace.' : 'Another link has the same company, title and location.'}
          className="rounded-md bg-warning-surface px-2 py-1 text-xs font-medium text-warning-text">{es ? 'Posible republicación' : 'Possible repost'}</span>}
      </div>
      <p className="mt-1 text-sm leading-6"><strong className="font-semibold">{item.company}</strong>
        {item.location && <span className="ml-2 text-text-muted"><MapPin aria-hidden="true" className="mr-1 inline h-3.5 w-3.5" />{item.location}</span>}
      </p>
      <p className="mt-1 text-sm leading-5 text-text-muted">
        {[item.workplace && workplaces[language][item.workplace], item.contract && contracts[language][item.contract],
          es ? item.salary : item.salary?.replace(' / año', ' / year'),
          item.remoteRegion && (es ? 'Región compatible según Map, confirma la residencia' : 'Region covered according to Map, check residency'),
          item.provider, item.origin === 'both' ? (es ? 'Directa y Map' : 'Direct and Map') : item.source === 'map' ? 'career-ops Map' : null,
          item.publishedAt ? (es ? 'Publicada el ' : 'Posted ') + displayDate(item.publishedAt, es, true)
            : (es ? 'Detectada el ' : 'First seen ') + displayDate(item.firstSeenAt, es, true),
          item.closingDate && (es ? 'Cierre ' : 'Closes ') + displayDate(item.closingDate, es, true),
        ].filter(Boolean).join(' · ')}
      </p>
      <div className="mt-2"><CheckBadge check={item.check} /></div>
      {item.sharedSkills && <p className="mt-2 text-sm leading-5 text-text-muted">
        {item.sharedSkills.length ? <>
          <strong className="font-semibold text-text">{es ? 'En tu CV base' : 'In your base resume'} ({item.sharedSkills.length})</strong>
          <span className="block [overflow-wrap:anywhere]">{item.sharedSkills.join(' · ')}</span>
        </> : (es ? 'Sin coincidencias entre los términos detectados' : 'No overlap among recognized terms')}
      </p>}
    </div>
    <div className="col-start-2 flex max-w-full flex-wrap gap-1 xl:col-start-3 xl:max-w-xs xl:justify-end">
      {item.offerId ? <ButtonLink className={smallButton} variant="secondary" size="sm" href={`/dashboard/applications/offer/${item.offerId}`}>
        <Check aria-hidden="true" className={icon} />{es ? 'Ver candidatura' : 'View application'}</ButtonLink>
        : !item.dismissed && !closed && <Button className={smallButton} variant="secondary" size="sm" disabled={busy || !canSave}
          onClick={() => act('save')}><Plus aria-hidden="true" className={icon} />{es ? 'Guardar' : 'Save'}</Button>}
      <Button className={smallButton} variant="ghost" size="sm" disabled={busy} id={`review-job-${item.id}`} onClick={preview} aria-haspopup="dialog">
        <Eye aria-hidden="true" className={icon} />{es ? 'Revisar oferta' : 'Review job'}
      </Button>
      {!item.offerId && <Button className={smallButton + ' min-w-11'} variant="ghost" size="sm" disabled={busy}
        aria-label={item.dismissed ? (es ? `Recuperar ${item.title}` : `Restore ${item.title}`) : (es ? `Ocultar ${item.title}` : `Hide ${item.title}`)}
        title={item.dismissed ? (es ? 'Recuperar' : 'Restore') : (es ? 'Ocultar' : 'Hide')} onClick={() => act(item.dismissed ? 'restore' : 'hide')}>
        {item.dismissed ? <Eye aria-hidden="true" className={icon} /> : <EyeOff aria-hidden="true" className={icon} />}
      </Button>}
    </div>
  </li>;
}

export default function Results({ data, filters, busy, loading, onFilter, run, onMore, allowance }: Props) {
  const es = useLanguage().language === 'es';
  const [preview, setPreview] = useState<RadarRow[] | null>(null);
  const Preview = preview && preview.length > 1 ? CompareOffers : OfferPreview;
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (busy || loading || preview || !returnTo.current) return;
    if (document.activeElement === document.body) {
      const button = document.getElementById(returnTo.current);
      (button ?? document.getElementById('radar-results-title'))?.focus({ preventScroll: !!button });
    }
    returnTo.current = null;
  }, [busy, loading, preview]);
  const [picked, setPicked] = useState<RadarRow[]>([]);
  const [query, setQuery] = useState(filters.query);
  const [issue, setIssue] = useState('');
  const selected = new Set(picked.map(row => row.id));
  const all = !!data.items.length && data.items.every(row => selected.has(row.id));
  const eligible = picked.filter(row => !row.offerId && !row.dismissed && row.check?.status !== 'expired');
  const pages = Math.ceil(data.total / PAGE_SIZE);
  const disabled = busy || loading;
  const room = allowance.unlimited ? MAX_SAVE : Math.min(MAX_SAVE, allowance.remaining);
  const criteria = data.job.criteria;
  const compareSources = criteria?.useMap && (criteria.defaults || criteria.useInfoJobs || !!criteria.boards?.length);
  const filter = (value: Partial<ResultFilter>) => {
    if (!value.page) { setPicked([]); setIssue(''); }
    onFilter({ ...filters, ...(!value.page && { query: query.trim() }), page: 1, ...value });
  };
  const toggle = (items: RadarRow[], remove: boolean) => {
    const changes = new Set(items.map(item => item.id));
    const next = remove ? picked.filter(row => !changes.has(row.id)) : [...picked, ...items.filter(row => !selected.has(row.id))];
    if (next.length > MAX_CHECK) return setIssue(es ? `Selecciona hasta ${MAX_CHECK} enlaces.` : `Select up to ${MAX_CHECK} links.`);
    setPicked(next); setIssue('');
  };
  const updateChecked = (rows: RadarRow[]) => {
    setPreview(null);
    if (rows.length) setPicked(current => current.map(row => rows.find(checked => checked.id === row.id) ?? row));
  };
  const act = async (action: Action, rows: RadarRow[]) => {
    const ids = rows.map(row => row.id);
    if (await run(action, ids)) {
      setPicked(current => current.filter(row => !ids.includes(row.id)));
      setIssue('');
    }
  };
  return <section aria-labelledby="radar-results-title" className="min-w-0 rounded-xl border border-subtle bg-surface shadow-sm">
    <div className="px-4 pt-4 sm:px-6 sm:pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 tabIndex={-1} id="radar-results-title" className="min-w-0 font-display text-xl font-bold [overflow-wrap:anywhere]">
          {jobLabel(data.job, es)} <span className="text-text-muted">· {data.unfiltered}</span>
        </h2>
        {data.job.progress.hasMore && <Button variant="secondary" disabled={disabled} onClick={() => onMore(data.job)}>
          {es ? 'Buscar más ofertas' : 'Find more jobs'}<ArrowRight className={icon} aria-hidden="true" />
        </Button>}
      </div>
      <SourceSummary job={data.job} />
      {!!data.importIssues?.length && <details className="my-2 text-sm leading-6">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">{es ? 'Ver enlaces omitidos' : 'Review skipped links'} ({data.importIssues.length})</summary>
        <p className="text-text-muted">{es ?
          'El número corresponde al orden de los enlaces únicos. Si LinkedIn pide iniciar sesión, abre la oferta y revísala con la extensión de Matchply.' :
          'Numbers follow the order of unique links. If LinkedIn requires a login, open the posting and review it with the Matchply extension.'}</p>
        <ul className="max-h-72 divide-y divide-subtle overflow-y-auto" tabIndex={0}>
          {data.importIssues.map(({ position, check, linkedInUrl }) => <li key={position} className="flex flex-wrap items-center gap-2 py-2">
            <span className="font-semibold tabular-nums">#{position}</span><CheckBadge check={check} />
            {check.status === 'active' && <span>{es ? 'Faltan datos de la oferta' : 'Missing job details'}</span>}
            {linkedInUrl && <a className="inline-flex min-h-11 items-center gap-1 font-semibold underline" href={linkedInUrl} target="_blank" rel="noopener noreferrer">
              LinkedIn<ArrowUpRight aria-hidden="true" className={icon} /></a>}
          </li>)}
        </ul>
      </details>}
      <form className="grid min-w-0 items-end gap-3 border-y border-subtle py-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.5fr]" onSubmit={event => {
        event.preventDefault(); filter({ query: query.trim() });
      }}>
        <label className={label}>{es ? 'Vista' : 'View'}
          <select className={field} value={filters.view} disabled={disabled} onChange={event => {
            const view = event.target.value as RadarView;
            filter({ view, ...(view === 'closing' && { sort: 'closing' }) });
          }}>
            {VIEWS.filter(view => view !== 'added' || !!data.job.progress.added).map(view =>
              <option key={view} value={view}>{views[view][es ? 0 : 1]}</option>)}
          </select>
        </label>
        <label className={label}>{es ? 'Portal' : 'Job site'}
          <select className={field} value={filters.provider} disabled={disabled} onChange={event => filter({ provider: event.target.value })}>
            <option value="">{es ? 'Todos' : 'All'}</option>
            {data.providers.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className={label}>{es ? 'Ordenar por' : 'Sort by'}
          <select className={field} value={filters.sort} disabled={disabled} onChange={event => filter({ sort: event.target.value as RadarSort })}>
            {SORTS.map(sort => <option key={sort} value={sort}>{sorts[sort][es ? 0 : 1]}</option>)}
          </select>
        </label>
        <div className="flex min-w-0 items-end gap-2">
          <label className={label + ' flex-1'}>{es ? 'Dentro de los resultados' : 'Within results'}
            <input className={field} type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)}
              placeholder={es ? 'Puesto, empresa o lugar' : 'Job, company or location'} />
          </label>
          <Button type="submit" className="min-w-11 px-3" variant="secondary" disabled={disabled} aria-label={es ? 'Filtrar resultados' : 'Filter results'}><Search aria-hidden="true" className={icon} /></Button>
        </div>
      </form>
      {compareSources && <div className="mt-3 space-y-1">
        <div className="flex flex-wrap gap-1" role="group" aria-label={es ? 'Origen en esta búsqueda' : 'Source in this search'}>
          {origins.map(([origin, spanish, english]) => <button key={origin} type="button" className="pill-tab !min-h-11"
            aria-pressed={filters.origin === origin} disabled={disabled} onClick={() => filter({ origin })}>
            {es ? spanish : english}
          </button>)}
        </div>
        <p className="text-xs leading-5 text-text-muted">{es
          ? 'Se comparan los enlaces que cumplen tus filtros en las páginas consultadas hasta ahora.'
          : 'Compares links that match your filters on the pages searched so far.'}</p>
      </div>}
      {filters.sort === 'salary' && <p className="mt-3 text-xs leading-5 text-text-muted">{es
        ? 'Se usa el máximo anual publicado en euros. Las ofertas sin una cifra comparable aparecen al final.'
        : 'Sorted by the highest annual amount listed in euros. Jobs without comparable pay appear last.'}</p>}
      {data.skillRanking && <p role="status" className="mt-3 text-sm leading-5 text-text-muted">
        {!data.skillRanking.hasBase
          ? (es ? 'Guarda un CV base para comparar competencias. Se mantiene el orden inicial.' : 'Save a base resume to compare skills. Showing the original order.')
          : !data.skillRanking.hasSkills
            ? (es ? 'No reconocimos competencias en tu CV base. Se mantiene el orden inicial.' : 'No skills recognized in your base resume. Showing the original order.')
            : es ? `Comparadas ${data.skillRanking.comparable} de ${data.total} ofertas. Primero aparecen las abiertas con más competencias en común con tu CV base. Comprueba los enlaces para incluir más ofertas.`
              : `Compared ${data.skillRanking.comparable} of ${data.total} jobs. Open jobs with more skills in common with your base resume appear first. Check links to include more jobs.`}
      </p>}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
        <span role="status" className="text-sm font-semibold tabular-nums">
          {loading ? (es ? 'Actualizando…' : 'Updating…') : es ? `${data.total} en esta vista` : `${data.total} in this view`}
        </span>
        <p className="text-xs leading-5 text-text-muted">
          {es ? 'Cada alta en Interesado consume una plaza. ' : 'Each new job added to Interested uses one slot. '}
          <strong className="text-text">{allowance.unlimited ? (es ? 'Sin límite' : 'Unlimited') :
            (es ? `${allowance.remaining} de ${allowance.limit} disponibles` : `${allowance.remaining} of ${allowance.limit} left`)}</strong>
        </p>
      </div>
      {(!!data.items.length || !!picked.length) && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" className={checkBox} checked={all} disabled={disabled || !data.items.length} onChange={() => toggle(data.items, all)} />
          {es ? 'Toda la página' : 'This page'}
        </label>
        {!picked.length && !!data.nextChecks?.length && <Button variant="secondary" size="sm" className={smallButton}
          disabled={disabled} onClick={() => run('verify', data.nextChecks!)}>
          <Link2 aria-hidden="true" className={icon} />
          {es ? `Comprobar las primeras ${data.nextChecks.length} pendientes` : `Check the first ${data.nextChecks.length} pending jobs`}
        </Button>}
        {!!picked.length && <>
          {picked.length <= 3 && <Button id="compare-jobs" variant="secondary" size="sm" className={smallButton}
            disabled={disabled || picked.length < 2} onClick={() => { returnTo.current = 'compare-jobs'; setPreview(picked); }}>
            <Columns2 className={icon} aria-hidden="true" />{es ? 'Comparar 2 o 3' : 'Compare 2 or 3'}
          </Button>}
          <Button variant="secondary" size="sm" className={smallButton} disabled={disabled} onClick={() => act('verify', picked)}>
            <Link2 className={icon} aria-hidden="true" />{es ? 'Comprobar' : 'Check'} ({picked.length})
          </Button>
          {!!eligible.length && <Button size="sm" className={smallButton} disabled={disabled || eligible.length > room} onClick={() => act('save', eligible)}>
            <Plus className={icon} aria-hidden="true" />{es ? 'Guardar' : 'Save'} ({eligible.length})
          </Button>}
          {picked.some(row => !row.offerId && !row.dismissed) && <Button className={smallButton} size="sm" variant="ghost" disabled={disabled} onClick={() => act('hide', picked.filter(row => !row.offerId && !row.dismissed))}>
            <EyeOff aria-hidden="true" className={icon} />{es ? 'Ocultar' : 'Hide'}
          </Button>}
          {picked.some(row => row.dismissed) && <Button className={smallButton} size="sm" variant="ghost" disabled={disabled} onClick={() => act('restore', picked.filter(row => row.dismissed))}>
            <Eye aria-hidden="true" className={icon} />{es ? 'Recuperar' : 'Restore'}
          </Button>}
          <Button variant="ghost" size="sm" className={smallButton} disabled={disabled} onClick={() => { setPicked([]); setIssue(''); }}>
            <X className={icon} aria-hidden="true" />{es ? 'Deseleccionar' : 'Clear selection'}
          </Button>
          {eligible.length > room && <p className="w-full pb-1 text-sm text-warning-text">{es ? `Puedes guardar hasta ${room} ahora.` : `You can save up to ${room} now.`}</p>}
        </>}
        {issue && <p className="w-full text-sm text-warning-text" role="alert">{issue}</p>}
      </div>}
    </div>
    {data.items.length ? <ul aria-busy={loading}>
      {data.items.map(item => <ResultItem key={item.id} item={item} selected={selected.has(item.id)} busy={disabled} canSave={room > 0}
        preview={() => { returnTo.current = 'review-job-' + item.id; setPreview([item]); }} toggle={() => toggle([item], selected.has(item.id))} act={action => act(action, [item])} />)}
    </ul> : <div className="border-t border-subtle p-6 text-center">
      <p className="text-sm text-text-muted">{!data.unfiltered ? (es ? 'No hay ofertas que mostrar. Prueba otras palabras o amplía los filtros.' : 'No results. Try other keywords or broaden your filters.') :
        (es ? 'No hay ofertas en esta vista.' : 'No jobs in this view.')}</p>
      {!!data.unfiltered && <Button variant="ghost" className="mt-2" onClick={() => { setQuery(''); setPicked([]); onFilter({ ...initialFilter, view: 'all' }); }}>
        <RotateCw aria-hidden="true" className={icon} />{es ? 'Ver todas' : 'View all'}
      </Button>}
    </div>}
    {preview && <Preview items={preview} canSave={!disabled && room > 0}
      onClose={checked => { updateChecked(checked); onFilter(filters); }}
      onSave={(item, checked) => { updateChecked(checked); void act('save', [item]); }} />}
    {pages > 1 && <nav aria-label={es ? 'Páginas de resultados' : 'Result pages'} className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle p-4">
      <Button variant="secondary" className="px-3" disabled={disabled || data.page < 2} onClick={() => filter({ page: data.page - 1 })}>
        <ArrowLeft aria-hidden="true" className={icon} /><span className="hidden sm:inline">{es ? 'Anterior' : 'Previous'}</span><span className="sr-only sm:hidden">{es ? 'Anterior' : 'Previous'}</span>
      </Button>
      <span className="text-sm tabular-nums">{data.page} / {pages}</span>
      <Button variant="secondary" className="px-3" disabled={disabled || data.page >= pages} onClick={() => filter({ page: data.page + 1 })}>
        <span className="hidden sm:inline">{es ? 'Siguiente' : 'Next'}</span><span className="sr-only sm:hidden">{es ? 'Siguiente' : 'Next'}</span><ArrowRight aria-hidden="true" className={icon} />
      </Button>
    </nav>}
  </section>;
}
