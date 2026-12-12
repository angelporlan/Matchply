'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Copy,
  Download,
  Eye,
  Pencil,
  Star,
  Trash2,
} from 'lucide-react';
import { CvListItem, CvTargetSummary } from '@/lib/job-offer-queries';
import { scoreToPercent } from '@/lib/application-views';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { timeAgo } from '@/lib/time-ago';
import { cn } from '@/lib/utils';
import DropdownMenu, { DropdownMenuItem } from '@/components/ui/DropdownMenu';
import CvThumbnail from './CvThumbnail';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';
import { matchScoreBadgeClass } from '@/components/applications/matchScoreStyle';
import { GuestSavePrompt } from '@/components/cv/GuestSavePrompt';
import { consumeGuestSavePrompt } from '@/lib/guest-save-prompt';
import { downloadPdf } from '@/lib/pdf-download';
import { usePlanUsage } from '@/components/subscription/PlanUsageProvider';

interface CvCardProps {
  compact?: boolean;
  cv: CvListItem;
  target?: CvTargetSummary;
  isGuest?: boolean;
  isPending: boolean;
  onPreview: (cv: CvListItem, trigger?: HTMLElement) => void;
  onSetPrincipal: (cvId: string) => void;
  onRename: (cvId: string, title: string) => void;
  onDuplicate: (cvId: string) => void;
  onDelete: (cvId: string) => void;
  guestCanDownload?: boolean;
  onGuestDownloadConsumed?: () => void;
}

export default function CvCard({
  compact = false,
  cv,
  target,
  isGuest = false,
  isPending,
  onPreview,
  onSetPrincipal,
  onRename,
  onDuplicate,
  onDelete,
  guestCanDownload = false,
  onGuestDownloadConsumed,
}: CvCardProps) {
  const { t, language } = useLanguage();
  const { data: usage } = usePlanUsage();
  const readOnly = usage?.cv.readOnlyIds.includes(cv.id) || false;
  const offerId = useId();
  const renameTrigger = useRef<HTMLElement | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(cv.title);
  const [savePromptOpen, setSavePromptOpen] = useState(false);

  useEffect(() => {
    if (!isEditing) setDraft(cv.title);
  }, [cv.title, isEditing]);

  const matchPercent = scoreToPercent(target?.scoreOverall);
  const scoreLabel = matchPercent != null ? `${matchPercent}%` : null;

  const commitRename = () => {
    if (!isEditing) return;
    const next = draft.trim().replace(/\s+/g, ' ');
    setIsEditing(false);
    if (!next || next === cv.title) {
      setDraft(cv.title);
      return;
    }
    onRename(cv.id, next);
  };

  const menuItems: DropdownMenuItem[] = [
    {
      label: t('dashboard.cvs.card.quickPreview'),
      icon: <Eye className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />,
      onSelect: () => onPreview(cv),
    },
    {
      label: t('dashboard.cvs.card.rename'),
      disabled: readOnly,
      icon: <Pencil className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />,
      onSelect: () => {
        renameTrigger.current = document.activeElement as HTMLElement | null;
        setIsEditing(true);
      },
    },
    {
      label: t('dashboard.cvs.card.duplicate'),
      disabled: readOnly,
      icon: <Copy className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />,
      onSelect: () => onDuplicate(cv.id),
    },
    {
      label: t('dashboard.cvs.card.download'),
      icon: <Download className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />,
      onSelect: () => {
        if (isGuest && !guestCanDownload) {
          window.location.href = '/register?source=guest-pdf';
          return;
        }
        void downloadPdf({
          url: `/api/pdf?cvId=${cv.id}&download=true`,
          filename: isGuest ? `${cv.title || 'CV'}.pdf` : undefined,
          onForbidden: () => {
            if (!isGuest) return;
            onGuestDownloadConsumed?.();
            window.location.href = '/register?source=guest-pdf';
          },
          onDownloaded: (exportId, exportStatus) => {
            if (exportId) sessionStorage.setItem(`matchply_export_cv_${cv.id}`, exportId);
            else sessionStorage.removeItem(`matchply_export_cv_${cv.id}`);
            if (exportStatus === 'unavailable') window.alert(language === 'es' ? 'PDF descargado, copia no conservada.' : 'PDF downloaded; copy not retained.');
            if (isGuest) onGuestDownloadConsumed?.();
            trackUmamiConversion('cv_downloaded');
            if (isGuest && consumeGuestSavePrompt(sessionStorage)) setSavePromptOpen(true);
          },
        });
      },
    },
    ...(!cv.isPrincipal
      ? [
          {
            label: t('dashboard.cvs.card.setPrimary'),
            icon: <Star className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />,
            disabled: readOnly || isPending,
            onSelect: () => onSetPrincipal(cv.id),
          },
        ]
      : []),
    {
      label: t('dashboard.cvs.card.delete'),
      icon: <Trash2 className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />,
      onSelect: () => onDelete(cv.id),
      destructive: true,
    },
  ];


  const title = isEditing ? (
    <input
      autoFocus
      value={draft}
      maxLength={120}
      onChange={event => setDraft(event.target.value)}
      onBlur={commitRename}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        if (event.key === 'Enter') commitRename();
        else { setIsEditing(false); setDraft(cv.title); }
        requestAnimationFrame(() => renameTrigger.current?.focus({ preventScroll: true }));
      }}
      aria-label={t('dashboard.cvs.card.rename')}
      className="min-h-11 w-full rounded-lg border border-control bg-surface px-2 text-base"
    />
  ) : (
    <Link
      href={`/editor/${cv.id}`} aria-describedby={target ? offerId : undefined}
      className="inline-flex min-h-11 max-w-full items-center rounded-sm font-display text-base font-semibold leading-snug text-text hover:underline underline-offset-4"
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{cv.title}</span>
    </Link>
  );

  const badges = (
    <div className="flex flex-wrap gap-1 text-xs text-text-muted">
      <span className="rounded-md bg-surface-muted px-1.5 py-0.5">
        {t(cv.isBase ? 'dashboard.cvs.card.base' : 'dashboard.cvs.card.copy')}
      </span>
      {cv.isPrincipal && (
        <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-1.5 py-0.5 text-text">
          <Star className="h-3 w-3 fill-current" aria-hidden="true" />{t('dashboard.cvs.card.primary')}
        </span>
      )}
      {readOnly && <span className="rounded-md bg-warning-surface px-1.5 py-0.5 text-warning-text">{t('plans.readOnly')}</span>}
    </div>
  );

  const offer = target ? (
    <div id={offerId} className="min-w-0 [overflow-wrap:anywhere]">
      {target.title && <p className="text-sm font-medium leading-snug text-text">{target.title}</p>}
      {target.company && <p className="mt-0.5 text-sm leading-snug text-text-muted">{target.company}</p>}
      {!compact && scoreLabel && (
        <span aria-label={`${t('dashboard.cvs.card.matchScore')}: ${scoreLabel}`} className={cn(
          'mt-1 inline-block rounded-md border px-1.5 py-0.5 text-xs font-semibold tabular-nums',
          matchScoreBadgeClass(matchPercent),
        )}>{scoreLabel}</span>
      )}
    </div>
  ) : null;

  const updatedAt = new Date(cv.updatedAt);
  const updated = (
    <time dateTime={updatedAt.toISOString()} title={updatedAt.toLocaleString(language)}>
      {compact ? updatedAt.toLocaleDateString(language) : t('dashboard.cvs.card.updated', { time: timeAgo(cv.updatedAt, language) })}
    </time>
  );
  const previewLabel = `${t('dashboard.cvs.card.quickPreview')}: ${cv.title}`;
  const menu = (
    <DropdownMenu
      items={menuItems}
      label={`${t('dashboard.cvs.card.actions')}: ${cv.title}`}
      triggerClassName="flex min-h-11 min-w-11 items-center justify-center"
    />
  );

  return (
    <>
      {compact ? (
        <tr role="row" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1 border-t border-subtle p-2 text-text first:border-t-0 lg:table-row lg:first:border-t">
          <td role="cell" className="min-w-0 lg:px-4 lg:py-2">
            {title}
            {badges}
          </td>
          <td role="cell" className="col-start-1 row-start-2 min-w-0 lg:px-4 lg:py-3">
            {offer ?? <span className="hidden text-text-muted lg:inline">—</span>}
          </td>
          <td role="cell" className="col-start-1 text-xs text-text-muted lg:px-4 lg:py-3">{updated}</td>
          <td role="cell" className="col-start-2 row-start-1 lg:px-3 lg:py-2">
            <div className="flex items-center justify-end">
              <button type="button" onClick={event => onPreview(cv, event.currentTarget)} aria-label={previewLabel} aria-describedby={target ? offerId : undefined} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-muted hover:text-text">
                <Eye className="h-4 w-4" aria-hidden="true" />
              </button>
              {menu}
            </div>
          </td>
        </tr>
      ) : (
        <article className="group relative grid min-w-0 grid-cols-[minmax(0,1fr)_4.25rem] content-start gap-x-3 gap-y-2 rounded-xl border border-subtle bg-surface p-3 shadow-card focus-within:z-10 hover:border-control sm:grid-cols-1 sm:grid-rows-[auto_1fr_auto_auto] sm:p-4">
          <div className="col-span-2 flex min-w-0 items-start justify-between gap-1 sm:col-span-1">
            <h2 className="min-w-0 flex-1">{title}</h2>
            {menu}
          </div>
          <div className="min-w-0 space-y-2">
            {offer}
            {badges}
          </div>
          <button
            type="button"
            onClick={event => onPreview(cv, event.currentTarget)}
            aria-label={previewLabel} aria-describedby={target ? offerId : undefined}
            className="group/preview relative justify-self-end w-full min-h-11 self-start overflow-hidden rounded-lg border border-subtle bg-surface-muted hover:border-control sm:mt-1 sm:h-32"
          >
            <span className="relative mx-auto block w-full aspect-[210/297] overflow-hidden bg-white sm:mt-2 sm:w-[70%] sm:max-w-52 sm:border sm:border-subtle sm:shadow-card">
              <CvThumbnail key={updatedAt.getTime()} cvId={cv.id} version={updatedAt.getTime()} />
            </span>
            <span aria-hidden="true" className="absolute bottom-1 right-1 flex items-center justify-center rounded-md border border-subtle bg-surface p-1.5 text-text shadow-card sm:bottom-2 sm:right-2">
              <Eye className="h-4 w-4" />
            </span>
          </button>
          <div className="col-span-2 flex flex-wrap items-center gap-x-2 text-xs text-text-muted sm:col-span-1 sm:pt-1">
            {updated}<span aria-hidden="true">·</span><span className="capitalize">{cv.templateName}</span>
          </div>
        </article>
      )}
      <GuestSavePrompt open={savePromptOpen} onClose={() => setSavePromptOpen(false)} />
    </>
  );
}
