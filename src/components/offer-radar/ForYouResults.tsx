'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Bookmark, Columns2, Eye, MapPin, X } from 'lucide-react';
import NavigationLink from '@/components/navigation/NavigationLink';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { refreshPlanUsage } from '@/lib/plan-presentation';
import type { ForYouPage, Recommendation } from '@/lib/offer-radar/for-you';
import { MAP_URL, type RadarJobView, type RadarRow } from '@/lib/offer-radar/types';
import { checkBox, followRadar, radarError, radarRequest } from './client';
import CompareOffers from './CompareOffers';
import { icon, muted, panel, radarTime, textLink, title } from './ForYouSettings';
import OfferPreview from './OfferPreview';
import { workplaces } from './SearchForm';

const offerUrl = (id: string) => '/dashboard/applications/offer/' + id;
const original = 'inline-flex min-h-11 items-center gap-1 rounded px-1 text-sm font-semibold hover:underline focus-visible:outline-focus';
const actionStyle = 'min-h-11 !px-3';
const tag = 'inline-flex items-center gap-1 rounded-md bg-surface-muted px-2 py-1 text-xs font-medium';

function Job({ item, selected, disabled, busy, saving, canSave, toggle, preview, save }: {
  item: Recommendation; selected: boolean; disabled: boolean; busy: boolean; saving: boolean; canSave: boolean;
  toggle: () => void; preview: () => void; save: (tailor: boolean) => void;
}) {
  const { language } = useLanguage();
  const es = language === 'es';
  const { fit, requirements, offerId, check } = item;
  const level = requirements?.english;
  const conditions = [
    item.location, item.workplace && workplaces[language][item.workplace], item.salary,
    level && (es ? 'Inglés ' : 'English ') + (level === 'native' ? es ? 'nativo' : 'native' : level.toUpperCase()),
    requirements?.minYears && (requirements.minYears + (es ? '+ años' : '+ years')),
  ].filter(Boolean);
  return <article className={panel + ' [overflow-wrap:anywhere]' + (selected ? ' ring-2 ring-control' : '')}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-sm font-semibold text-text-muted">{item.company}</p>
        <h3 className="mt-1 font-display text-xl font-bold leading-6 tracking-tight">
          <button type="button" className="rounded text-left hover:underline focus-visible:outline-focus" onClick={preview}>{item.title}</button>
        </h3>
      </div>
      {fit.score !== null && <div className="text-right tabular-nums">
        <span className={'inline-block rounded-lg px-3 py-1.5 font-display text-xl font-bold ' +
          (fit.score >= 70 ? 'bg-success-surface text-success-text' : fit.score >= 40 ? 'bg-warning-surface text-warning-text' : 'bg-surface-muted text-text')}>
          <span className="sr-only">{es ? 'Afinidad ' : 'Match '}</span>{fit.score}%
        </span>
        <p className="mt-1 text-xs leading-5 text-text-muted">
          <span className="sr-only">{es ? 'Competencias detectadas · ' : 'Detected skills · '}</span>
          {fit.shared.length}/{fit.shared.length + fit.missing.length}{es ? ' en CV' : ' on resume'}
        </p>
      </div>}
    </div>
    {!!conditions.length && <p className={muted + ' mt-2'}>{conditions.join(' · ')}</p>}
    <div className="mt-3 flex flex-wrap gap-1.5">
      {item.isNew && <span className="rounded-md bg-success-surface px-2 py-1 text-xs font-semibold text-success-text">{es ? 'Nueva' : 'New'}</span>}
      {item.recent && <span className={tag}>{es ? 'Publicada hace menos de 24 h' : 'Posted under 24h ago'}</span>}
      {fit.favorite && <span className={tag}><MapPin className={icon} aria-hidden="true" />{es ? 'Ubicación preferida' : 'Preferred location'}</span>}
      {fit.shared.slice(0, 5).map(skill => <span className={tag} key={skill}>{skill}</span>)}
      {fit.shared.length > 5 && <span className={tag}>+{fit.shared.length - 5}</span>}
    </div>
    {!!fit.missing.length && <p className={muted + ' mt-2'}>{es ? 'Sin mención en tu CV · ' : 'Missing from your resume · '}
      {fit.missing.slice(0, 5).join(', ')}{fit.missing.length > 5 && '…'}</p>}
    {check && <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 text-xs text-text-muted">
      <p className="flex flex-wrap items-center gap-1.5"><BadgeCheck aria-hidden="true" className={icon + ' text-success-text'} />
        {es ? 'Verificada' : 'Verified'} {radarTime(check.checkedAt, es)} · {item.provider}
        {item.source === 'map' && <a className="underline" href={MAP_URL} target="_blank" rel="noopener noreferrer">career-ops Map</a>}
      </p>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-text">
        <input type="checkbox" className={checkBox} checked={selected} disabled={disabled || busy} onChange={toggle}
          aria-label={(es ? 'Comparar ' : 'Compare ') + item.title} />{es ? 'Comparar' : 'Compare'}
      </label>
    </div>}
    <div className="flex flex-wrap items-center gap-2 border-t border-subtle pt-3">
      {offerId ? <ButtonLink className={actionStyle} variant="secondary" href={offerUrl(offerId)}>{es ? 'Abrir ficha' : 'Open record'}</ButtonLink> :
        <Button className={actionStyle} variant="secondary" loading={saving} disabled={busy || !canSave} onClick={() => save(false)}>
          <Bookmark className={icon} aria-hidden="true" />{es ? 'Guardar' : 'Save'}
        </Button>}
      <Button className={actionStyle} variant="ghost" disabled={busy} onClick={preview}>
        <Eye className={icon} aria-hidden="true" />{es ? 'Ver con mi CV' : 'View with resume'}
      </Button>
      {offerId ? <ButtonLink className={actionStyle} variant="ghost" href={offerUrl(offerId) + '?continue=1'}>{es ? 'Adaptar CV' : 'Tailor resume'}</ButtonLink> :
        <Button className={actionStyle} variant="ghost" disabled={busy || !canSave} onClick={() => save(true)}>
          {es ? 'Guardar y adaptar CV' : 'Save and tailor resume'}
        </Button>}
      <a className={original + ' sm:ml-auto'} href={item.url} target="_blank" rel="noopener noreferrer">
        {es ? 'Ver original' : 'Original post'}<ArrowUpRight aria-hidden="true" className={icon} />
      </a>
    </div>
  </article>;
}

export default function ForYouResults({ data, canSave }: { data: ForYouPage; canSave: boolean }) {
  const router = useRouter();
  const { language } = useLanguage();
  const es = language === 'es';
  const [dialog, setDialog] = useState<RadarRow[] | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  const selected = data.items.filter(item => checked.includes(item.id));
  const { summary, filter, page, pages } = data;
  const pageHref = (n: number) => `/dashboard/for-you?view=${filter}&page=${n}`;
  const Preview = dialog && dialog.length > 1 ? CompareOffers : OfferPreview;
  const save = async (item: RadarRow, tailor: boolean) => {
    if (request.current || item.offerId) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(item.id); setError(''); setSaved(''); setDialog(null);
    try {
      const job = await radarRequest<RadarJobView>({}, { action: 'save', ids: [item.id], requestId: crypto.randomUUID() }, controller.signal);
      const { progress } = await followRadar(job, controller.signal, () => {});
      const offer = progress.saved?.find(row => row.itemId === item.id);
      if (offer) {
        setSaved(offer.offerId);
        refreshPlanUsage();
        if (tailor) router.push(offerUrl(offer.offerId) + '?continue=1');
      } else setError(progress.quotaReached ? es ? 'Has agotado las plazas de descubrimiento.' : 'No discovery slots left.' :
        es ? 'No pudimos verificar la oferta y su descripción. No se ha guardado.' : 'We could not verify the posting and its description. It was not saved.');
      router.refresh();
    } catch (issue) {
      if (!controller.signal.aborted) setError(radarError(issue, language));
    } finally {
      if (!controller.signal.aborted) setSaving('');
      request.current = undefined;
    }
  };
  return <section className="min-w-0 space-y-4" aria-label={es ? 'Ofertas para ti' : 'Jobs for you'}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={title}>{summary.compatible === null ? es ? 'Ofertas verificadas' : 'Verified jobs' :
        filter === 'new' ? es ? 'Nuevas compatibles' : 'New matches' : filter === 'high' ? es ? 'Alta afinidad' : 'Strong matches' :
          filter === 'today' ? es ? 'Publicadas en las últimas 24 h' : 'Posted in the last 24h' :
            es ? 'Ofertas compatibles' : 'Matching jobs'} <span className="text-text-muted">· {data.total}</span></h2>
      {filter !== 'all' && <NavigationLink className={textLink} href="/dashboard/for-you">{es ? 'Ver todas' : 'Show all'}</NavigationLink>}
    </div>
    {summary.compatible === null && <div className={panel}>
      <p className="text-sm leading-6">{!summary.hasBase ? es ? 'Añade un CV base para calcular tu afinidad.' : 'Add a base resume to calculate matches.' :
        !summary.hasSkills ? es ? 'No hemos reconocido competencias en tu CV base.' : 'We could not identify skills in your base resume.' :
          es ? 'Estas ofertas no indican competencias que podamos comparar.' : 'These jobs do not specify skills we can compare.'}</p>
      {!summary.hasSkills && <NavigationLink href="/dashboard" className={textLink}>{es ? 'Mis CV' : 'My resumes'}</NavigationLink>}
    </div>}
    {summary.truncated && <p className={muted}>{es ? 'Se han considerado las 500 verificaciones más recientes.' : 'Based on the latest 500 checks.'}</p>}
    {!canSave && <p className="text-sm text-warning-text">{es ? 'No quedan plazas de descubrimiento. Puedes consultar los anuncios originales.' :
      'No discovery slots left. You can still open the original postings.'}</p>}
    {!!selected.length && <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-control bg-surface p-3 shadow-sm">
      <Button variant="secondary" disabled={selected.length < 2 || !!saving} onClick={() => setDialog(selected)}>
        <Columns2 className={icon} aria-hidden="true" />{selected.length < 2 ? es ? 'Elige otra oferta' : 'Select another job' :
          es ? `Comparar ${selected.length} ofertas` : `Compare ${selected.length} jobs`}
      </Button>
      <Button variant="ghost" onClick={() => setChecked([])}><X className={icon} aria-hidden="true" />{es ? 'Cancelar' : 'Cancel'}</Button>
    </div>}
    {error && <p role="alert" className="rounded-xl bg-danger-surface p-3 text-sm text-danger-text">{error}</p>}
    {saved && <p role="status" className="rounded-xl bg-success-surface px-4 py-1 text-sm text-success-text">
      {es ? 'Oferta guardada. ' : 'Job saved. '}<NavigationLink className={textLink} href={offerUrl(saved)}>{es ? 'Abrir ficha' : 'Open record'}</NavigationLink>
    </p>}
    {data.items.map(item => <Job key={item.id} item={item} canSave={canSave} busy={!!saving} saving={item.id === saving}
      preview={() => setDialog([item])} save={tailor => void save(item, tailor)} selected={checked.includes(item.id)}
      disabled={selected.length >= 3 && !checked.includes(item.id)}
      toggle={() => setChecked(values => values.includes(item.id) ? values.filter(id => id !== item.id) : [...values, item.id])} />)}
    {!data.items.length && <div className={panel}>
      <h3 className={title}>{!summary.checked ? es ? 'Busca tu próxima oportunidad' : 'Find your next opportunity' :
        es ? 'No hay ofertas con estos filtros' : 'No jobs match these filters'}</h3>
      <p className={muted + ' mt-2'}>{filter === 'new' ? es ? 'Aquí verás las ofertas nuevas de la última búsqueda diaria.' : 'New matches from the latest daily search will appear here.' :
        es ? 'Busca y comprueba ofertas públicas. Aquí aparecerán las que coincidan con tus competencias y filtros.' :
          'Find and verify public jobs. Those matching your skills and filters will appear here.'}</p>
      {filter === 'new' ? <a className={textLink + ' mt-2'} href="#daily-searches">{es ? 'Búsquedas diarias' : 'Daily searches'}</a>
        : <NavigationLink className={textLink + ' mt-2'} href="/dashboard/discover">
          {es ? 'Ir al buscador' : 'Go to search'}<ArrowRight className={icon} aria-hidden="true" />
        </NavigationLink>}
    </div>}
    {pages > 1 && <nav aria-label={es ? 'Páginas de resultados' : 'Result pages'} className="flex flex-wrap items-center justify-between gap-3">
      {page > 1 && <ButtonLink href={pageHref(page - 1)} variant="secondary"><ArrowLeft className={icon} aria-hidden="true" />{es ? 'Anterior' : 'Previous'}</ButtonLink>}
      <span className={muted}>{page} / {pages}</span>
      {page < pages && <ButtonLink href={pageHref(page + 1)} variant="secondary">{es ? 'Siguiente' : 'Next'}<ArrowRight className={icon} aria-hidden="true" /></ButtonLink>}
    </nav>}
    {dialog && <Preview items={dialog} canSave={canSave && !saving} onClose={rows => {
      setDialog(null);
      if (rows.length) router.refresh();
    }} onSave={item => void save(item, false)} />}
  </section>;
}
