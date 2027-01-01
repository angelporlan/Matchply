'use client';

import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart3, Bell, CalendarCheck, Clock3, Search, Target } from 'lucide-react';
import { sources } from '@/components/applications/outcome-sources';
import NavigationLink from '@/components/navigation/NavigationLink';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import type { ForYouPage } from '@/lib/offer-radar/for-you';
import { DailySearches, Preferences, icon, muted, panel, radarTime, textLink, title } from './ForYouSettings';
import ForYouResults from './ForYouResults';

function Overview({ data }: { data: ForYouPage }) {
  const es = useLanguage().language === 'es';
  const { summary, filter } = data;
  const cards = [
    { key: 'new', name: es ? 'Nuevas compatibles' : 'New matches', value: summary.newCompatible, Icon: Bell,
      hint: es ? 'Búsquedas diarias' : 'Daily searches' },
    { key: 'high', name: es ? 'Alta afinidad' : 'Strong matches', value: summary.highAffinity, Icon: Target,
      hint: es ? 'Más del 85 %' : 'Above 85%' },
    { key: 'today', name: es ? 'Recién publicadas' : 'Just posted', value: summary.published24h, Icon: Clock3,
      hint: es ? 'Menos de 24 h' : 'Under 24h' },
    { key: 'due', name: es ? 'Seguimientos' : 'Follow-ups', value: summary.dueFollowUps, Icon: CalendarCheck,
      hint: es ? 'Fecha vencida' : 'Due now' },
  ] as const;
  return <nav className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={es ? 'Resumen personal' : 'Personal summary'}>
    {cards.map(({ key, name, value, Icon, hint }) => {
      const active = filter === key;
      const href = key === 'due' ? '#follow-ups' : active ? '/dashboard/for-you' : '/dashboard/for-you?view=' + key;
      const content = <>
        <div className="flex items-start justify-between gap-1">
          <span className="leading-5">{name}</span>
          <Icon aria-hidden="true" className={icon + ' mt-0.5 hidden text-text-muted sm:block'} />
        </div>
        <span className="mt-2 block font-display text-3xl font-bold tabular-nums">{value ?? '—'}</span>
        <span className="mt-1 flex items-center justify-between gap-1 text-xs font-medium leading-5 text-text-muted">
          {hint}{value !== null && <ArrowDownRight className={icon} aria-hidden="true" />}
        </span>
      </>;
      const style = 'min-w-0 rounded-xl border p-3 text-sm font-semibold shadow-sm sm:p-4 ' +
        (active ? 'border-control bg-surface-muted ring-1 ring-control' : 'border-subtle bg-surface');
      if (key === 'due') return <a key={key} href={href} className={style + ' hover:border-control focus-visible:outline-focus'}>{content}</a>;
      return value === null ? <div key={key} className={style}>{content}</div> :
        <NavigationLink key={key} href={href} isCurrent={active}
          className={style + ' hover:border-control focus-visible:outline-focus'}>{content}</NavigationLink>;
    })}
  </nav>;
}

function Gaps({ summary }: { summary: ForYouPage['summary'] }) {
  const es = useLanguage().language === 'es';
  return <section className={panel + ' order-first xl:order-none'}>
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <h2 className={title}>{es ? 'Competencias por revisar' : 'Skills to review'}</h2>
      <a className={textLink + ' xl:hidden'} href="#daily-searches">{es ? 'Búsquedas diarias' : 'Daily searches'}</a>
    </div>
    {!summary.topMissing.length ? <p className={muted + ' mt-2'}>{!summary.compatible ?
      es ? 'Aparecerán cuando haya competencias que comparar con tu CV base.' : 'Shown when job skills can be compared with your base resume.' :
      es ? 'Las competencias detectadas ya aparecen en tu CV base.' : 'All detected skills appear in your base resume.'}</p> : <>
      <p className={muted + ' mt-2'}>{es ? 'Se mencionan en ofertas compatibles y no aparecen en tu CV base.' : 'Mentioned in matching jobs and absent from your base resume.'}</p>
      <ol className="mt-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-3 xl:grid-cols-1 xl:gap-4">
        {summary.topMissing.map(({ name, count }) => <li key={name} className="min-w-0 [overflow-wrap:anywhere]">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-sm min-[360px]:flex-col sm:flex-row xl:flex-row"><strong className="font-semibold">{name}</strong>
            <span className="tabular-nums text-text-muted">{count} {es ? 'de' : 'of'} {summary.compatible}</span></div>
          <div className="h-1.5 rounded-full bg-surface-muted" aria-hidden="true">
            <div className="h-full min-w-1 rounded-full bg-text" style={{ width: `${100 * count / summary.compatible!}%` }} />
          </div>
        </li>)}
      </ol>
    </>}
  </section>;
}

function FollowUps({ data }: { data: ForYouPage }) {
  const es = useLanguage().language === 'es';
  return <section id="follow-ups" className={panel + ' scroll-mt-6'} tabIndex={-1}>
    <h2 className={title}>{es ? 'Seguimientos pendientes' : 'Follow-ups due'}</h2>
    {!data.pending.length && <p className={muted + ' mt-2'}>{es ? 'Estás al día.' : 'You’re all caught up.'}</p>}
    <ul className="mt-1 divide-y divide-subtle">
      {data.pending.map(row => <li key={row.id}>
        <NavigationLink href={'/dashboard/applications/offer/' + row.id} className="block rounded py-3 text-sm [overflow-wrap:anywhere] hover:underline focus-visible:outline-focus">
          <p className="font-semibold">{row.company} · {row.title}</p>
          <p className="mt-1 text-text-muted">{radarTime(row.due, es)}</p>
        </NavigationLink>
      </li>)}
    </ul>
    <NavigationLink className={textLink} href="/dashboard/applications">{es ? 'Ver candidaturas' : 'View applications'}</NavigationLink>
  </section>;
}

function Performance({ items }: { items: ForYouPage['performance'] }) {
  const es = useLanguage().language === 'es';
  return <section className={panel}>
    <h2 className={title + ' flex items-center gap-2'}><BarChart3 aria-hidden="true" className={icon} />{es ? 'CV y canal de origen' : 'Resume and source'}</h2>
    <p className={muted + ' mt-2'}>{items.length
      ? es ? 'Primer envío registrado de cada candidatura con PDF vinculado. Hasta cinco combinaciones.' :
        'First recorded send per application with a linked PDF. Up to five combinations.'
      : es ? 'Al confirmar un envío, vincula el PDF que usaste para ver aquí sus resultados.' :
        'When you confirm a submission, link the PDF you used to see its results here.'}</p>
    <ul className="divide-y divide-subtle">
      {items.map(row => <li key={row.exportId + row.channel} className="py-2 text-sm">
        <a className={textLink + ' [overflow-wrap:anywhere]'} href={'/api/cv/exports/' + row.exportId}>
          {row.filename} · {row.exportId.slice(0, 8)}<ArrowUpRight aria-hidden="true" className={icon} />
        </a>
        <p className="font-medium">{sources[row.channel]?.[es ? 0 : 1] ?? row.channel}</p>
        <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {[[es ? 'Envíos' : 'Sent', row.sent], [es ? 'Respuestas' : 'Replies', row.responses],
            [es ? 'Avances' : 'Advanced', row.advanced]].map(([label, count]) => <div key={label}>
            <dt className="text-xs text-text-muted">{label}</dt><dd className="font-semibold tabular-nums">{count}</dd>
          </div>)}
        </dl>
      </li>)}
    </ul>
    <NavigationLink className={textLink} href="/dashboard/applications/insights">{es ? 'Ver resultados' : 'View outcomes'}</NavigationLink>
  </section>;
}

export default function ForYou({ data, guest, canSave }: { data: ForYouPage; guest: boolean; canSave: boolean }) {
  const es = useLanguage().language === 'es';
  const [settings, setSettings] = useState(false);
  return <main className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6 lg:space-y-6 lg:px-8 lg:py-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight sm:text-[2rem]">{es ? 'Para ti' : 'For you'}</h1>
        <p className={muted + ' mt-1'}>{data.summary.hasSkills ?
          es ? 'Ofertas verificadas en las últimas 24 h, ordenadas con tu CV base.' : 'Jobs verified in the last 24h, ranked against your base resume.' :
          es ? 'Tus ofertas verificadas en las últimas 24 horas.' : 'Your jobs verified in the last 24 hours.'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!guest && <Button variant="secondary" aria-expanded={settings} aria-controls="for-you-settings" onClick={() => setSettings(!settings)}>
          {es ? 'Ajustar filtros' : 'Adjust filters'}</Button>}
        <ButtonLink href="/dashboard/discover"><Search aria-hidden="true" className={icon} />{es ? 'Buscar ofertas' : 'Find jobs'}</ButtonLink>
      </div>
    </header>
    {!guest && <div id="for-you-settings" hidden={!settings}>{settings && <Preferences data={data} />}</div>}
    <Overview data={data} />
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-6">
      <ForYouResults key={data.filter + data.page} data={data} canSave={canSave} />
      <aside className="contents min-w-0 items-start gap-5 xl:grid">
        <Gaps summary={data.summary} />
        <DailySearches searches={data.searches} guest={guest} />
        <FollowUps data={data} />
        <Performance items={data.performance} />
      </aside>
    </div>
    <p className={muted}>{es ? 'Horas de Madrid. La afinidad y las búsquedas diarias no consumen cuota de IA.' :
      'Madrid time. Ranking and daily searches use no AI credits.'}</p>
  </main>;
}
