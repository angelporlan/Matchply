'use client';

import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, SlidersHorizontal } from 'lucide-react';
import NavigationLink from '@/components/navigation/NavigationLink';
import { Button } from '@/components/ui/Button';
import { CEFR_LEVELS } from '@/lib/curation-constraints';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import type { ForYouPage } from '@/lib/offer-radar/for-you';
import { checkBox, field, label, radarError, radarRequest } from './client';

export const panel = 'min-w-0 rounded-xl border border-subtle bg-surface p-4 shadow-sm sm:p-5';
export const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
export const muted = 'text-sm leading-6 text-text-muted';
export const title = 'font-display text-lg font-bold leading-6 tracking-tight';
export const textLink = 'inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold underline decoration-control underline-offset-4 hover:decoration-current focus-visible:outline-focus';

export function radarTime(value: string, es: boolean) {
  return new Intl.DateTimeFormat(es ? 'es-ES' : 'en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
  }).format(new Date(value));
}

function useEdit() {
  const { language } = useLanguage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function edit(id: string, body: object, success: string) {
    setError(''); setSaving(id); setMessage('');
    try {
      await radarRequest({}, body);
      startTransition(() => router.refresh());
      setMessage(success);
    } catch (issue) {
      setError(issue instanceof Error && issue.message === 'RADAR_LIMIT'
        ? language === 'es' ? 'Puedes activar hasta tres búsquedas diarias.' : 'You can enable up to three daily searches.'
        : radarError(issue, language));
    } finally { setSaving(''); }
  }
  return { edit, saving, busy: !!saving || pending, feedback: <>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    {message && <p role="status" className="text-sm text-success-text">{message}</p>}
  </> };
}

export function Preferences({ data }: { data: ForYouPage }) {
  const es = useLanguage().language === 'es';
  const { edit, busy, feedback } = useEdit();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void edit('prefs', { action: 'fitPreferences', maxEnglish: values.get('english') || null,
      strictYears: values.has('years'), strictStack: values.has('stack') },
    es ? 'Filtros guardados.' : 'Filters saved.');
  };
  return <section className={panel}>
    <h2 className={title + ' pb-3'}>
      <SlidersHorizontal aria-hidden="true" className={icon + ' mx-2 inline'} />{es ? 'Filtros y cálculo de afinidad' : 'Filters and match calculation'}
    </h2>
    <form onSubmit={submit} className="grid gap-4 border-t border-subtle py-4 lg:grid-cols-2">
      <div className="space-y-2">
        <label className={label}>{es ? 'Máximo de inglés exigido' : 'Highest acceptable English requirement'}
          <select className={field} name="english" defaultValue={data.preferences.maxEnglish ?? ''}>
            <option value="">{es ? 'Sin límite adicional' : 'No additional limit'}</option>
            {CEFR_LEVELS.map(level => <option key={level} value={level}>{level === 'native' ? es ? 'Nativo' : 'Native' : level.toUpperCase()}</option>)}
          </select>
        </label>
        <p className={muted}>{es ? 'Si solo pone «fluido», estimamos C1. También se aplican las reglas de inglés de tu perfil.' :
          'We approximate “fluent” as C1 when no level is given. English rules from your profile still apply.'}</p>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="stack" className={checkBox} defaultChecked={data.preferences.strictStack} />
          {es ? 'Ocultar ofertas cuya tecnología principal no figura en mi CV base' : 'Hide jobs whose primary stack is missing from my base resume'}</label>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="years" className={checkBox} defaultChecked={data.preferences.strictYears} />
          {es ? 'Ocultar si exigen más años de experiencia de los que tengo' : 'Hide jobs requiring more years of experience than I have'}</label>
        <Button type="submit" variant="strong" loading={busy}>{es ? 'Guardar filtros' : 'Save filters'}</Button>
        {feedback}
      </div>
      <div className="space-y-3 rounded-lg bg-surface-muted p-4 text-sm leading-6">
        <p className="font-semibold">{es ? 'Cómo se ordenan las ofertas' : 'How jobs are ranked'}</p>
        <p>{es ? 'Hasta 95 puntos por la proporción de competencias del anuncio que aparecen en tu CV base y 5 más por ubicación preferida. Otra ciudad no te excluye.' :
          'Up to 95 points for the share of listed skills in your base resume, plus 5 for a preferred location. Other cities are still included.'}</p>
        <p>{es ? 'Buscamos al menos una coincidencia. El porcentaje mide coincidencias de texto y puede bajar por tus reglas de inglés. No predice entrevistas.' :
          'At least one match is needed. The percentage measures text overlap and can be reduced by your English rules. It does not predict interviews.'}</p>
        <p>{es ? `Experiencia en tu perfil · ${data.years === null ? 'sin indicar' : data.years + ' años'}` :
          `Profile experience · ${data.years === null ? 'not set' : data.years + ' years'}`}<br />
          {es ? (data.hasLocations ? 'Ubicaciones configuradas' : 'Sin ubicaciones preferidas') :
            (data.hasLocations ? 'Preferred locations set' : 'No preferred locations')}</p>
        <NavigationLink className={textLink} href="/dashboard/profile?tab=profile">{es ? 'Editar perfil profesional' : 'Edit career profile'}</NavigationLink>
      </div>
    </form>
  </section>;
}

export function DailySearches({ searches, guest }: { searches: ForYouPage['searches']; guest: boolean }) {
  const es = useLanguage().language === 'es';
  const router = useRouter();
  const { saving, busy, edit, feedback } = useEdit();
  const total = searches.filter(row => row.enabled).length;
  const waiting = searches.some(row => row.enabled && (row.status === 'due' || row.status === 'queued' || row.status === 'running'));
  // Follow a just-enabled search while this page is visible. Do not poll all day or start a job on a GET.
  useEffect(() => {
    if (!waiting) return;
    const deadline = Date.now() + 6 * 60_000;
    const interval = window.setInterval(() => {
      if (Date.now() >= deadline) window.clearInterval(interval);
      else if (!document.hidden) router.refresh();
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [router, waiting]);
  return <section className={panel} id="daily-searches">
    <h2 className={title + ' flex items-center gap-2'}><CalendarClock className={icon} aria-hidden="true" />
      {es ? 'Búsquedas diarias' : 'Daily searches'}</h2>
    <p className={muted + ' mt-2'}>{guest ? es ? 'Crea una cuenta para programar búsquedas.' : 'Create an account to schedule searches.' :
      es ? 'Activa hasta tres búsquedas guardadas. Verás aquí las novedades de la última ejecución, sin correos.' :
        'Enable up to three saved searches. New results from the latest run appear here, without emails.'}</p>
    {!guest && searches.length > 0 && <ul className="mt-2 max-h-96 divide-y divide-subtle overflow-y-auto">
      {searches.map(row => {
        const sources = [row.map && 'career-ops Map', row.infoJobs && 'InfoJobs'].filter(Boolean).join(' · ');
        return <li key={row.id} className="py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{row.name}</h3>
            <Button className="min-h-11 px-3" variant="secondary" loading={saving === row.id}
              aria-pressed={row.enabled} disabled={busy || (!row.enabled && total >= 3)}
              aria-label={(row.enabled ? es ? 'Pausar ' : 'Pause ' : es ? 'Activar ' : 'Enable ') + row.name}
              onClick={() => void edit(row.id, { action: 'schedule', id: row.id, enabled: !row.enabled },
                row.enabled ? es ? 'Búsqueda en pausa.' : 'Search paused.' : es ? 'Búsqueda diaria activada.' : 'Daily search enabled.')}>
              {row.enabled ? es ? 'Pausar' : 'Pause' : es ? 'Activar' : 'Enable'}
            </Button>
          </div>
          {sources && <p className={muted}>{(es ? 'Se compartirán los filtros con ' : 'Filters will be shared with ') + sources}.</p>}
          {row.enabled && row.last && <p className={muted}>{es ? 'Última revisión · ' : 'Last checked · '}{radarTime(row.last, es)}</p>}
          {row.enabled && <p className={row.status === 'retry' ? 'text-sm leading-6 text-warning-text' : muted}>
            {row.status === 'running' ? es ? 'Comprobando ofertas…' : 'Checking jobs…' :
              row.status === 'queued' ? es ? 'En cola' : 'Queued' :
              row.status === 'due' ? es ? 'Pendiente de inicio' : 'Waiting to start' :
              row.next && (row.status === 'retry' ? es ? 'Revisión fallida. Reintento desde ' : 'Check failed. Retrying from ' :
                es ? 'Próxima revisión desde ' : 'Next check from ') + radarTime(row.next, es)}
          </p>}
        </li>;
      })}
    </ul>}
    {feedback}
    <NavigationLink className={textLink + ' mt-1'} href={guest ? '/register' : '/dashboard/discover'}>
      {guest ? es ? 'Crear cuenta' : 'Create account' : es ? 'Guardar una búsqueda' : 'Save a search'}
    </NavigationLink>
  </section>;
}
