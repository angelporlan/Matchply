'use client';

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, CircleHelp, CircleX, Link2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { MAX_CHECK, type LiveCheck, type LiveReason, type RadarJobView, type RadarProgress } from '@/lib/offer-radar/types';
import { checkSummary, displayDate, followRadar, progressLabel, radarError, radarRequest } from './client';

type OfferLink = {
  id: string; url?: string | null; livenessStatus?: string | null;
  livenessReason?: string | null; livenessCheckedAt?: Date | string | null;
};

const reasons: Record<LiveReason, [string, string]> = {
  api: ['Ficha del portal', 'Listing API'], posting: ['Ficha de empleo', 'Job posting'],
  apply: ['Formulario o botón de solicitud', 'Application form or button'],
  http404: ['El enlace devuelve 404', 'Link returned 404'], http410: ['El enlace devuelve 410', 'Link returned 410'],
  closed: ['La empresa indica que ha cerrado', 'Employer marked the job closed'],
  deadline: ['El plazo ha terminado', 'Deadline passed'],
  blocked: ['El portal limita el acceso', 'Restricted by the job site'],
  timeout: ['El portal tardó demasiado', 'The job site timed out'],
  unavailable: ['No se pudo leer la página', 'Could not load the page'],
  redirect: ['El enlace lleva a otra página', 'Link redirected elsewhere'],
  ambiguous: ['La página no confirma la vacante', 'The page does not confirm the opening'],
  unsafe: ['El enlace no es público', 'Non-public link'],
  no_link: ['Sin enlace de origen', 'No source link'],
};

export function storedCheck(offer: OfferLink): LiveCheck | null {
  if (!offer.livenessCheckedAt || !offer.livenessReason || !Object.hasOwn(reasons, offer.livenessReason)) return null;
  return { status: offer.livenessStatus === 'expired' || offer.livenessStatus === 'active' ? offer.livenessStatus : 'unknown',
    reason: offer.livenessReason as LiveReason, checkedAt: new Date(offer.livenessCheckedAt).toISOString() };
}

export function linkFields(check: LiveCheck) {
  return { livenessStatus: check.status, livenessCheckedAt: new Date(check.checkedAt), livenessReason: check.reason };
}

export function CheckBadge({ check, expired, compact }: { check: LiveCheck | null; expired?: boolean; compact?: boolean }) {
  const es = useLanguage().language === 'es';
  const state = check?.status ?? (expired ? 'expired' : 'unknown');
  const Icon = state === 'active' ? BadgeCheck : state === 'expired' ? CircleX : CircleHelp;
  const tone = state === 'active' ? 'bg-success-surface text-success-text' :
    state === 'expired' ? 'bg-danger-surface text-danger-text' : 'bg-surface-muted text-text-muted';
  const name = state === 'active' ? (es ? 'Abierta' : 'Open') : state === 'expired' ? (es ? 'Cerrada' : 'Closed')
    : check ? (es ? 'Sin confirmar' : 'Unconfirmed') : (es ? 'Sin comprobar' : 'Unchecked');
  const reason = check ? reasons[check.reason]?.[es ? 0 : 1] : '';
  return <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
    <span title={compact ? reason : undefined} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${tone}`}>
      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />{name}
    </span>
    {check && !compact && <span className="text-xs leading-5 text-text-muted">
      {reason} · <time suppressHydrationWarning dateTime={check.checkedAt}>{displayDate(check.checkedAt, es)}</time>
    </span>}
  </span>;
}

export function ApplicationCheckButton({ ids, onChecked, single = false }: {
  ids: string[]; onChecked: (result: RadarProgress) => void; single?: boolean;
}) {
  const { language } = useLanguage();
  const es = language === 'es';
  const router = useRouter();
  const current = useRef<AbortController>();
  const [pending, setPending] = useState('');
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => () => { current.current?.abort(); }, []);
  const start = async () => {
    if (!ids.length || current.current) return;
    setIssue(''); setNotice('');
    const controller = new AbortController();
    const { signal } = controller;
    current.current = controller;
    setPending(es ? 'En cola' : 'Queued');
    try {
      const job = await radarRequest<RadarJobView>({}, { action: 'checkApplications', ids, requestId: crypto.randomUUID() }, signal);
      const { progress } = await followRadar(job, signal, ({ progress }) => {
        setPending(progressLabel(progress, es) + (progress.total > 1 ? ` · ${progress.done}/${progress.total}` : ''));
      });
      if (progress.skipped) setNotice(es ? 'Se han conservado los enlaces editados o con un cierre previo sin nueva confirmación.' : 'Edited links and earlier closures without new confirmation were preserved.');
      else if (!single) setNotice(checkSummary(progress, es));
      onChecked(progress);
      router.refresh();
    } catch (error) {
      if (!signal.aborted) setIssue(radarError(error, language));
    } finally {
      if (!signal.aborted) { current.current = undefined; setPending(''); }
    }
  };
  return <span className="inline-flex max-w-full flex-wrap items-center gap-2">
    <Button type="button" className="min-h-11" size="sm" variant="secondary" disabled={!ids.length || ids.length > MAX_CHECK} loading={!!pending} onClick={start}>
      {!pending && <Link2 aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />}
      {pending || (single ? (es ? 'Comprobar enlace' : 'Check link') : (es ? 'Comprobar enlaces' : 'Check links'))}
    </Button>
    {ids.length > MAX_CHECK && <span className="text-xs text-text-muted">{es ? `Máximo ${MAX_CHECK} por lote` : `Up to ${MAX_CHECK} at a time`}</span>}
    {issue && <span role="alert" className="text-sm text-danger-text">{issue}</span>}
    {notice && <span role="status" className="text-sm text-text-muted">{notice}</span>}
  </span>;
}

export function OfferLinkCheck({ offer, onChange }: { offer: OfferLink; onChange: (check: LiveCheck) => void }) {
  const es = useLanguage().language === 'es';
  if (!offer.url) return null;
  const check = storedCheck(offer);
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
    <CheckBadge check={check} expired={offer.livenessStatus === 'expired'} />
    <ApplicationCheckButton key={offer.id + offer.url} ids={[offer.id]} single onChecked={result => {
      const latest = result.checks?.find(row => row.id === offer.id);
      if (latest) onChange(latest);
    }} />
    {offer.livenessStatus === 'expired' && <p className="w-full text-sm text-danger-text">
      {es ? 'La adaptación del CV queda en pausa hasta que el anuncio vuelva a estar abierto.' : 'Resume tailoring is paused until the posting reopens.'}
    </p>}
    {check?.status === 'unknown' && <p className="w-full text-sm text-text-muted">
      {es ? 'Comprueba la página original antes de preparar la candidatura.' : 'Review the original posting before preparing your application.'}
    </p>}
  </div>;
}
