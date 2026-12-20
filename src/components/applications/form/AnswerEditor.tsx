'use client';

import { useState } from 'react';
import { Check, Copy, Pencil, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { canRemember, MAX_ANSWER, type AnswerRow } from '@/lib/application-form/questions';

export const inputClass = 'block w-full min-w-0 min-h-11 rounded-lg border border-control bg-canvas px-3 py-2.5 text-base font-normal leading-6 text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus sm:text-sm';

export function AnswerEditor({ row, index, position, copied, update, remove, copy }: {
  row: AnswerRow; index: number; position: number; copied: boolean;
  update: (patch: Partial<AnswerRow>) => void;
  remove: () => void; copy: () => void;
}) {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const fieldId = 'application-answer-' + index;
  const manual = row.source === 'manual';
  const empty = !row.answer.trim();
  const change = (answer: string) => update({ answer, source: answer.trim() ? 'edited' : 'empty', evidence: undefined });
  if (!expanded && !empty && ['memory', 'saved', 'cv', 'profile'].includes(row.source)) {
    return <section data-matchply-question={row.question} className="flex min-w-0 items-center gap-1 rounded-xl border border-subtle bg-surface px-2">
      <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-2 text-left hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-focus"
        onClick={() => { setExpanded(true); requestAnimationFrame(() => document.getElementById(fieldId)?.focus()); }}
        aria-label={t('applicationForm.edit') + ' ' + row.question}>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="block text-xs font-semibold text-success-text">{t('applicationForm.source.' + row.source)}</span>
          <span className="mt-1 block text-sm font-semibold">{position + 1}. {row.question}</span>
          <span data-matchply-answer className="line-clamp-2 text-sm text-text-muted">{row.answer}</span>
        </span>
        <Pencil className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <Button type="button" variant="ghost" className="min-w-11 shrink-0 px-2" onClick={copy} aria-label={t('applicationForm.copy') + ' ' + row.question}>
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </section>;
  }
  return <section data-matchply-question={manual ? undefined : row.question} aria-labelledby={fieldId + '-label'} className="min-w-0 scroll-mt-3 space-y-2 rounded-xl border border-subtle bg-surface p-3 sm:p-4">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className={`text-xs font-semibold ${manual ? 'text-text-muted' : empty ? 'text-warning-text' : row.source === 'draft' ? 'text-ai-text' : 'text-success-text'}`}>
          {t('applicationForm.source.' + row.source)}
        </p>
        <label id={fieldId + '-label'} htmlFor={manual ? undefined : fieldId} className="mt-1 block text-sm font-semibold [overflow-wrap:anywhere]">
          {position + 1}. {row.question}
        </label>
      </div>
      <Button type="button" className="min-w-11 shrink-0 p-2" variant="ghost" onClick={remove} aria-label={t('applicationForm.remove', { index: position + 1 })}>
        <X aria-hidden="true" className="h-4 w-4" />
      </Button>
    </div>
    {manual ? <p className="text-sm text-text-muted">{t('applicationForm.manual')}</p> : <>
      {row.source === 'conflict' && <p className="text-sm text-warning-text">{t('applicationForm.conflict')}</p>}
      {row.options?.length
        ? <select data-matchply-answer id={fieldId} className={inputClass} value={row.answer} onChange={event => change(event.target.value)}>
            <option value="">{t('applicationForm.pick')}</option>
            {row.options.map(option => <option value={option} key={option}>{option}</option>)}
          </select>
        : <textarea data-matchply-answer id={fieldId} autoComplete="off" rows={row.answer.length > 90 ? 4 : 2}
            className={inputClass} value={row.answer} maxLength={MAX_ANSWER} onChange={event => change(event.target.value)}
            placeholder={t('applicationForm.empty')} />}
      {row.evidence && row.source === 'draft' && <details className="text-xs text-text-muted">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">{t('applicationForm.evidence')}</summary>
        <p className="whitespace-pre-line [overflow-wrap:anywhere]">{row.evidence}</p>
      </details>}
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        {canRemember(row.question)
          ? <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text-muted">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-action" checked={row.remember} onChange={e => update({ remember: e.target.checked })} />
              {t('applicationForm.remember')}
            </label>
          : <p className="text-xs text-text-muted">{t('applicationForm.onlyHere')}</p>}
        {!empty && <Button type="button" variant="ghost" onClick={copy} className="min-h-11 px-2">
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {t(copied ? 'applicationForm.copied' : 'applicationForm.copy')}
        </Button>}
      </div>
      {row.memory && row.remember && row.source === 'edited' && <p className="text-xs text-text-muted">{t('applicationForm.remembered')}</p>}
    </>}
  </section>;
}
