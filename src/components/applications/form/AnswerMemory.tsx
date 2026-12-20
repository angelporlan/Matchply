'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { editRememberedAnswer, getRememberedAnswers } from '@/app/dashboard/applications/form-actions';
import { Button } from '@/components/ui/Button';
import { MAX_ANSWER, type MemoryEntry } from '@/lib/application-form/questions';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { userErrorMessage } from '@/lib/user-errors';
import { inputClass } from './AnswerEditor';

export default function AnswerMemory({ onReturn, onChange }: {
  onReturn: () => void; onChange: (id: string, value: MemoryEntry | null) => void;
}) {
  const { t, language } = useLanguage();
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<MemoryEntry[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [issue, setIssue] = useState('');
  const [editing, setEditing] = useState<{ id: string; value: string | null } | null>(null);
  const loadPage = useCallback(async (nextPage: number) => {
    setIssue(''); setLoading(true); setEditing(null);
    try {
      const result = await getRememberedAnswers(nextPage);
      if (!result.success) { setIssue(userErrorMessage(result.code, language)); return; }
      setPage(nextPage); setItems(result.value.items); setMore(result.value.more);
    } catch { setIssue(userErrorMessage('NETWORK_ERROR', language)); }
    finally { setLoading(false); }
  }, [language]);

  useEffect(() => { void loadPage(0); }, [loadPage]);

  const save = async (item: MemoryEntry, answer: string | null) => {
    if (loading) return;
    setIssue(''); setLoading(true);
    try {
      const result = await editRememberedAnswer(item.id, item.revision, answer);
      if (!result.success) { setIssue(userErrorMessage(result.code, language)); return; }
      onChange(item.id, result.value);
      await loadPage(answer === null && items.length === 1 ? Math.max(0, page - 1) : page);
    } catch { setIssue(userErrorMessage('NETWORK_ERROR', language)); }
    finally { setLoading(false); }
  };

  return <div className="min-h-0 overflow-y-auto p-4 sm:px-6">
    <Button type="button" variant="ghost" onClick={onReturn} disabled={loading}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('applicationForm.back')}
    </Button>
    <p className="mt-3 text-sm leading-6 text-text-muted">{t('applicationForm.memoryHelp')}</p>
    {issue && <p role="alert" className="mt-3 text-sm text-danger-text">{issue}</p>}
    {loading && <p role="status" className="mt-3 text-sm text-text-muted">{t('applicationForm.waiting')}</p>}
    {!items.length && !loading && !issue && <p className="my-5 text-sm">{t('applicationForm.noMemory')}</p>}
    <fieldset disabled={loading} className="mt-4 min-w-0 space-y-3">
      {items.map(item => <section key={item.id} className="min-w-0 space-y-2 rounded-xl border border-subtle p-4">
        <h3 className="text-sm font-bold [overflow-wrap:anywhere]">{item.question}</h3>
        {editing?.id === item.id ? <>
          {editing.value === null ? <p className="text-sm text-warning-text">{t('applicationForm.confirmForget')}</p> :
            <textarea className={inputClass} rows={3} maxLength={MAX_ANSWER} value={editing.value} aria-label={item.question}
              onChange={event => setEditing({ id: item.id, value: event.target.value })} />}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>{t('applicationForm.cancel')}</Button>
            <Button type="button" variant={editing.value === null ? 'danger' : 'primary'} disabled={editing.value !== null && !editing.value.trim()}
              onClick={() => void save(item, editing.value)}>
              {t(editing.value === null ? 'applicationForm.forget' : 'applicationForm.update')}
            </Button>
          </div>
        </> : <>
          <p className="whitespace-pre-wrap text-sm text-text-muted [overflow-wrap:anywhere]">{item.answer}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={!!editing} onClick={() => setEditing({ id: item.id, value: item.answer })}>{t('applicationForm.edit')}</Button>
            <Button type="button" variant="ghost" disabled={!!editing} className="text-danger-text" onClick={() => setEditing({ id: item.id, value: null })}>{t('applicationForm.forget')}</Button>
          </div>
        </>}
      </section>)}
    </fieldset>
    {(more || page > 0) && <div className="mt-4 flex flex-wrap justify-between gap-2">
      <Button type="button" variant="secondary" disabled={loading || !!editing || !page} onClick={() => void loadPage(page - 1)}>{t('applicationForm.prev')}</Button>
      <Button type="button" variant="secondary" disabled={loading || !!editing || !more} onClick={() => void loadPage(page + 1)}>{t('applicationForm.next')}</Button>
    </div>}
  </div>;
}
