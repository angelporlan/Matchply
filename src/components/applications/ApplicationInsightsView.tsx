'use client';

import { useState } from 'react';
import { ArrowLeft, ArrowUpRight, BarChart3, Search } from 'lucide-react';
import type { ApplicationInsights, Outcomes } from '@/lib/application-insights';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import NavigationLink from '@/components/navigation/NavigationLink';
import { ButtonLink } from '@/components/ui/Button';

const sources: Record<string, [string, string]> = {
  unrated: ['Sin evaluación vigente', 'No current score'],
  direct: ['Buscador directo', 'Direct search'], file: ['Enlaces importados', 'Imported links'],
  map: ['career-ops Map', 'career-ops Map'], discovery: ['Candidaturas para ti', 'Jobs for you'],
  extension: ['Extensión de LinkedIn', 'LinkedIn extension'], agent: ['Agente o MCP', 'Agent or MCP'],
  manual: ['Registro manual', 'Manual entry'], other: ['Otros', 'Other'], no_link: ['Sin enlace', 'No link'],
};
const metrics = {
  saved: ['Guardadas', 'Saved'], sent: ['Enviadas', 'Sent'], advanced: ['Entrevista u oferta', 'Interview or offer'],
  offers: ['Ofertas recibidas', 'Offers received'], rejected: ['Rechazos tras enviar', 'Rejected after sending'],
  rejectedAfterInterview: ['De ellos, tras entrevista u oferta', 'Of those, after interview or offer'],
  waiting: ['Sin respuesta registrada', 'No response recorded'],
} as const;
const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const panel = 'min-w-0 rounded-xl border border-subtle bg-surface p-4 shadow-sm sm:p-6';
const heading = 'font-display text-xl font-bold tracking-tight';
const note = 'max-w-prose text-sm leading-6 text-text-muted';

function Breakdown({ rows, es }: { rows: Outcomes[]; es: boolean }) {
  const i = es ? 0 : 1;
  return <ul className="mt-4 divide-y divide-subtle">
    {rows.map(row => {
      const rate = row.sent ? Math.round(row.advanced / row.sent * 100) : null;
      const name = Object.hasOwn(sources, row.source) ? sources[row.source][i] : row.source;
      return <li key={row.source} className="grid items-center gap-3 py-4 xl:grid-cols-[minmax(12rem,1fr)_2fr] xl:gap-8">
        <div>
          <div className="flex items-center justify-between gap-2 text-sm font-semibold [overflow-wrap:anywhere]">
            {name}
            <span className="whitespace-nowrap tabular-nums">{rate === null ? '—' : `${rate}%`}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-success-text" style={{ width: `${rate ?? 0}%` }} />
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
          {(['sent', 'advanced', 'offers', 'rejected', 'rejectedAfterInterview', 'waiting'] as const).map(key => <div key={key} className="flex min-w-0 flex-col-reverse justify-end">
            <dt className="text-xs leading-5 text-text-muted">{metrics[key][i]}</dt>
            <dd className="font-semibold tabular-nums">{row[key]}</dd>
          </div>)}
        </dl>
      </li>;
    })}
  </ul>;
}

export default function ApplicationInsightsView({ data }: { data: ApplicationInsights }) {
  const es = useLanguage().language === 'es';
  const i = es ? 0 : 1;
  const [group, setGroup] = useState<'channels' | 'portals' | 'bands'>('channels');
  return <main className="mx-auto max-w-[1320px] space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
    <header>
      <NavigationLink href="/dashboard/applications" className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-text-muted hover:text-text">
        <ArrowLeft className={icon} aria-hidden="true"/>{es ? 'Volver a candidaturas' : 'Back to applications'}
      </NavigationLink>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight sm:text-[2rem]">{es ? 'Resultados de candidaturas' : 'Application outcomes'}</h1>
        <nav className="flex flex-wrap gap-1" aria-label={es ? 'Fecha de alta' : 'Date added'}>
          {[30, 90, 365, 0].map(days => <NavigationLink key={days} href={days ? `/dashboard/applications/insights?days=${days}` : '/dashboard/applications/insights'}
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-text-muted hover:bg-surface-muted"
            activeClassName="bg-surface-muted !text-text font-semibold" isCurrent={data.days === days}>
            {days ? `${days} ${es ? 'días' : 'days'}` : es ? 'Siempre' : 'All time'}
          </NavigationLink>)}
        </nav>
      </div>
      <p className={note + ' mt-2'}>{es ? 'Incluye las candidaturas que guardaste en el periodo elegido, también las archivadas. Cada una cuenta una vez por fase alcanzada.' :
        'Includes applications saved during the selected period, including archived ones. Each application counts once per stage reached.'}</p>
    </header>
    {!data.total.saved ? <section className={panel}>
      <h2 className={heading}>{es ? 'Todavía no hay candidaturas en este periodo' : 'No applications in this period yet'}</h2>
      <p className={note + ' my-4'}>{es ? 'Amplía el periodo o busca ofertas para empezar a comparar canales.' : 'Expand the date range or find jobs to start comparing channels.'}</p>
      <ButtonLink href="/dashboard/discover"><Search className={icon} aria-hidden="true"/>{es ? 'Buscar ofertas' : 'Find jobs'}</ButtonLink>
    </section> : <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
        {(['saved', 'sent', 'advanced', 'offers', 'rejected', 'waiting'] as const).map(key => <div key={key} className="rounded-xl border border-subtle bg-surface p-4">
          <dt className="text-sm text-text-muted">{metrics[key][i]}</dt>
          <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">{data.total[key]}</dd>
        </div>)}
      </dl>
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={heading + ' flex items-center gap-2'}><BarChart3 aria-hidden="true" className="h-5 w-5 shrink-0"/>
            {es ? 'Avance después del envío' : 'Progress after applying'}
          </h2>
          <div className="flex flex-wrap gap-1" role="group" aria-label={es ? 'Agrupar por' : 'Group by'}>
            <button type="button" className="pill-tab !min-h-11" aria-pressed={group === 'channels'} onClick={() => setGroup('channels')}>{es ? 'Canal de origen' : 'Source channel'}</button>
            <button type="button" className="pill-tab !min-h-11" aria-pressed={group === 'portals'} onClick={() => setGroup('portals')}>{es ? 'Portal o ATS' : 'Job site or ATS'}</button>
            <button type="button" className="pill-tab !min-h-11" aria-pressed={group === 'bands'} onClick={() => setGroup('bands')}>{es ? 'Encaje' : 'Match score'}</button>
          </div>
        </div>
        <p className={note + ' mt-2'}>{es ? 'La barra muestra qué porcentaje de envíos llegó a entrevista o recibió oferta. Un guion indica que no consta ningún envío.' :
          'Each bar shows the share of sent applications that reached an interview or an offer. A dash means no recorded submissions.'}</p>
        {group === 'bands' && <p className={note + ' mt-2'}>{es ?
          'Usamos el encaje vigente en cada candidatura. Puede haber cambiado desde el envío. El porcentaje resume tu historial y no predice tus opciones.' :
          'These are current match scores. They may have changed since you applied. Each percentage describes past outcomes and does not predict your chances.'}</p>}
        <Breakdown es={es} rows={data[group]} />
        <p className={note + ' mt-2'}>{es ? 'Cuenta como envío el registro de envío o el paso por Postulado, Entrevista u Ofrecido. Las cifras dependen de lo que anotes. Con pocos casos, los porcentajes pueden variar mucho.' :
          'Sent includes logged submissions and applications that reached Applied, Interview or Offer. Results depend on what you recorded. Small samples can produce large swings.'}</p>
      </section>
      <section className={panel}>
        <h2 className={heading}>{es ? 'Requisitos que conviene documentar' : 'Requirements worth documenting'}</h2>
        <p className={note + ' mt-2'}>{es ? `Hay ${data.total.evaluated} evaluaciones vigentes. Cuando faltan pruebas en tu perfil o CV, revisa si puedes añadir un ejemplo real antes de descartar la oferta.` :
          `You have ${data.total.evaluated} current assessments. When your profile or resume lacks evidence, see whether a real example could fill the gap before ruling out the job.`}</p>
        {!data.gaps.length ? <p className="mt-4 text-sm">
          {data.total.evaluated ? (es ? 'No hay requisitos obligatorios pendientes en estas evaluaciones.' : 'No outstanding required criteria in these assessments.') :
            (es ? 'Evalúa el encaje de una candidatura desde el tablero para empezar.' : 'Assess a job match on the board to get started.')}
        </p> : <ul className="mt-4 divide-y divide-subtle">
          {data.gaps.map(gap => <li key={gap.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <h3 className="font-semibold">{gap.name}</h3>
              <p className={note}>{es ? `En ${gap.appearances} ofertas · ${gap.missing} sin evidencia · ${gap.partial} con evidencia parcial · ${gap.unknown} por confirmar` :
                `In ${gap.appearances} jobs · ${gap.missing} missing evidence · ${gap.partial} partial · ${gap.unknown} unclear`}</p>
            </div>
            <NavigationLink className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold hover:underline" href={`/dashboard/applications/offer/${gap.exampleId}#match`}>
              {es ? 'Revisar ejemplo' : 'Review example'}<ArrowUpRight aria-hidden="true" className={icon} />
            </NavigationLink>
          </li>)}
        </ul>}
      </section>
    </>}
  </main>;
}
