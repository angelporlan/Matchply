'use client';

import { useEffect, useId, useRef } from 'react';
import dynamic from 'next/dynamic';
import { X } from 'lucide-react';
import { CvListItem } from '@/lib/job-offer-queries';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { A4PageSkeleton } from '@/components/skeletons';

const PdfViewer = dynamic(() => import('@/components/editor/PdfViewer'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center p-4">
      <A4PageSkeleton className="max-h-full" />
    </div>
  ),
});

interface CvQuickPreviewModalProps {
  cv: CvListItem;
  trigger: HTMLElement | null;
  onClose: () => void;
}

export default function CvQuickPreviewModal({ cv, trigger, onClose }: CvQuickPreviewModalProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      trigger?.focus({ preventScroll: true });
    };
  }, [trigger]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="workspace-dialog m-auto w-[calc(100%-1.5rem)] max-w-5xl rounded-2xl border border-subtle bg-surface p-0 text-text shadow-dialog backdrop:bg-black/60 sm:w-[calc(100%-3rem)]"
    >
      <div className="flex h-[min(90dvh,60rem)] flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-subtle shrink-0">
          <div className="min-w-0">
            <span className="block text-xs font-medium text-text-muted font-sans">
              {t('dashboard.cvs.card.preview')}
            </span>
            <h2 id={titleId} className="break-words font-display font-semibold text-text">{cv.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-subtle bg-canvas text-text-muted hover:text-text dark:hover:text-white transition-colors shrink-0"
          >
            <X className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-3 sm:p-4 bg-canvas/40">
          <PdfViewer cvId={cv.id} version={new Date(cv.updatedAt).getTime()} />
        </div>
      </div>
    </dialog>
  );
}
