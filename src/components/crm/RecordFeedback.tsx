'use client';

import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';

export type RecordNotice = {
  id?: string;
  message: string;
  kind: 'success' | 'error';
  retry?: () => void;
};

export function RecordFeedback({ notice }: { notice: RecordNotice }) {
  const { language } = useLanguage();
  const failed = notice.kind === 'error';
  const Icon = failed ? AlertCircle : CheckCircle2;

  return (
    <div onClick={event => event.stopPropagation()} className={`workspace-status mt-1 flex min-w-0 flex-wrap items-center gap-x-2 rounded-md px-2 py-1 text-xs ${failed ? 'bg-danger-surface text-danger-text' : 'workspace-confirmed bg-success-surface text-success-text'}`}>
      <p role={failed ? 'alert' : 'status'} className="flex items-start gap-1.5 [overflow-wrap:anywhere]">
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{notice.message}</span>
      </p>
      {notice.retry && (
        <button type="button" className="min-h-11 rounded-sm font-semibold underline underline-offset-2" onClick={notice.retry}>
          {language === 'es' ? 'Reintentar' : 'Retry'}
        </button>
      )}
    </div>
  );
}
