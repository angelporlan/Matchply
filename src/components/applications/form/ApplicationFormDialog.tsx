'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Check, ClipboardList, Copy, ExternalLink, ListPlus, ScanText, Sparkles, X } from 'lucide-react';
import { confirmFormAnswers, draftFormAnswers, getFormAnswers, getPublicFormQuestions } from '@/app/dashboard/applications/form-actions';
import { Button } from '@/components/ui/Button';
import { InlineAllowance } from '@/components/subscription/InlineAllowance';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { offerPlatform } from '@/lib/offer-import/types';
import { refreshPlanUsage, reportPlanRestriction } from '@/lib/plan-presentation';
import { userErrorMessage } from '@/lib/user-errors';
import {
  canDraft, compatibleAnswer, MAX_PASTE, MAX_QUESTIONS, mergeFormRows, parsePastedQuestions, questionKey,
  type AnswerRow, type FormQuestion, type MemoryEntry, type PreparedForm,
} from '@/lib/application-form/questions';
import { AnswerEditor, inputClass } from './AnswerEditor';
import AnswerMemory from './AnswerMemory';
import ApplicationScoreBadge from '../ApplicationScoreBadge';

type Props = {
  offerId: string; title: string; company: string; url: string | null;
  portalQuestions: FormQuestion[] | null; onClose: () => void;
  sequence?: { current: number; total: number; score: number | null; advance: () => void };
};
type Action = 'load' | 'read' | 'prepare' | 'draft' | 'save';

export default function ApplicationFormDialog({ offerId, title, company, url, portalQuestions, onClose, sequence }: Props) {
  const { t, language } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const paste = useRef<HTMLTextAreaElement>(null);
  const received = useRef<FormQuestion[] | null>(null);
  const aiRequest = useRef<string | null>(null);
  const [busy, setBusy] = useState<Action | null>('load');
  const [pendingFocus, setPendingFocus] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const [needsPaste, setNeedsPaste] = useState(false);
  const autoAttempted = useRef(false);
  const [rows, setRows] = useState<AnswerRow[]>([]);
  // Keep the portal order for copying, but put missing facts first for review.
  // Freeze the order between imports so a field never moves while someone types in it.
  const [priority, setPriority] = useState<Set<string>>(new Set());
  const presentRows = useCallback((items: AnswerRow[]) => {
    setRows(items);
    setPriority(new Set(items.filter(r => !r.answer && r.source !== 'manual').map(r => questionKey(r.question))));
  }, []);
  const displayRows = rows.map((row, index) => ({ row, index, first: priority.has(questionKey(row.question)) }))
    .sort((a, b) => Number(b.first) - Number(a.first));
  const [revision, setRevision] = useState(0);
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [memory, setMemory] = useState(false);
  const [discard, setDiscard] = useState<'close' | 'skip' | null>(null);
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();
  const ready = rows.filter(row => row.answer.trim()).length;
  const manual = rows.some(row => row.source === 'manual');
  const pending = rows.findIndex(row => row.source !== 'manual' && !row.answer.trim());
  const draftable = rows.filter(row => row.source === 'empty' && !row.options?.length && canDraft(row.question));
  const showInput = !rows.length || adding;
  const limitNotice = t('applicationForm.limit');
  const reviewed = !!ready && !!revision && !dirty && !busy && !failed && !discard && !memory && !adding;
  const hasNext = sequence && sequence.current < sequence.total;
  const saveAndContinue = hasNext && dirty && !portalQuestions && pending < 0 && !manual && ready > 0;

  useEffect(() => {
    if (!reviewed || !url) return;
    let active = true;
    const verify = async (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'string' ||
          !/^matchply:verified:[a-f0-9-]{36}$/.test(event.detail)) return;
      event.preventDefault();
      let verified = false;
      try {
        const result = await getFormAnswers(offerId, undefined, url);
        if (result.success && result.value.revision === revision) {
          const current = new Map(result.value.rows.map(row => [row.question, row.answer]));
          verified = rows.every(row => !row.answer || current.get(row.question) === row.answer);
        }
        if (active && !verified) setIssue(userErrorMessage(result.success ? 'FORM_CHANGED' : result.code, language));
      } catch {
        if (active) setIssue(userErrorMessage('NETWORK_ERROR', language));
      } finally {
        window.dispatchEvent(new CustomEvent(event.detail, { detail: active && verified }));
      }
    };
    window.addEventListener('matchply:verify-answers', verify);
    return () => { active = false; window.removeEventListener('matchply:verify-answers', verify); };
  }, [reviewed, url, offerId, language, revision, rows]);

  useEffect(() => {
    const node = dialog.current;
    const previous = document.body.style.overflow;
    const trigger = document.activeElement;
    node?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(copyTimer.current);
      node?.close();
      document.body.style.overflow = previous;
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);

  const setForm = useCallback((form: PreparedForm) => {
    presentRows(form.rows);
    setRevision(form.revision);
    setDirty(false);
    setAdding(false);
    aiRequest.current = null;
  }, [presentRows]);
  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy('load'); setIssue(''); setFailed(false);
    try {
      const result = await getFormAnswers(offerId, undefined, url ?? undefined);
      if (signal?.aborted) return;
      if (!result.success) { setFailed(true); setIssue(userErrorMessage(result.code, language)); return; }
      setForm(result.value);
    } catch { if (!signal?.aborted) { setFailed(true); setIssue(userErrorMessage('NETWORK_ERROR', language)); } }
    finally { if (!signal?.aborted) setBusy(null); }
  }, [offerId, language, url, setForm]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Opening "Prepare answers" is the opt-in. Never prefetch portals from the board or spend AI quota here.
  // Leave paste available during a slow public read, and discard that read once the user starts typing.
  useEffect(() => {
    if (busy || failed || revision || portalQuestions || !url || dirty || text || memory || discard || autoAttempted.current) return;
    if (offerPlatform(url) === 'linkedin') { setNeedsPaste(true); return; }
    let active = true;
    const timer = setTimeout(async () => {
      autoAttempted.current = true;
      setReading(true);
      try {
        const result = await getPublicFormQuestions(offerId, url);
        if (!active) return;
        if (!result.success) {
          if (result.code === 'FORM_NOT_PUBLIC') setNeedsPaste(true);
          else setIssue(userErrorMessage(result.code, language));
          return;
        }
        if (result.value.revision !== revision) { setIssue(userErrorMessage('FORM_CHANGED', language)); return; }
        presentRows(result.value.rows);
        setDirty(true);
        if (result.value.truncated) setNotice(limitNotice);
      } catch {
        if (active) setIssue(userErrorMessage('NETWORK_ERROR', language));
      } finally { if (active) setReading(false); }
    }, 0);
    return () => { active = false; clearTimeout(timer); setReading(false); };
  }, [busy, failed, revision, portalQuestions, url, dirty, text, memory, discard, offerId, language, limitNotice, presentRows]);

  const close = () => {
    if (busy === 'save') return;
    if (discard) setDiscard(null);
    else if (dirty || text.trim()) setDiscard('close');
    else onClose();
  };
  const focusField = useCallback((index: number) => {
    const field = document.getElementById('application-answer-' + index);
    if (!field) return false;
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
  }, []);
  const focusRow = useCallback((index: number) => {
    if (index < 0) return;
    if (!busy && focusField(index)) return;
    setPendingFocus(index);
  }, [busy, focusField]);
  useEffect(() => {
    if (busy || pendingFocus === null) return;
    focusField(pendingFocus);
    setPendingFocus(null);
  }, [busy, pendingFocus, focusField]);
  const start = (action: Action) => {
    setIssue(''); setNotice(''); setBusy(action); setCopied('');
  };
  const update = (index: number, patch: Partial<AnswerRow> | null) => {
    setRows(current => patch ? current.map((row, i) => i === index ? { ...row, ...patch } : row) : current.filter((_,i) => i !== index));
    setDirty(true); setNotice(''); setIssue(''); setCopied('');
    aiRequest.current = null;
  };
  const memoryChanged = (id: string, value: MemoryEntry | null) => {
    setRows(current => current.map(row => {
      if (row.memory?.id !== id) return row;
      const ref = value ? { id, revision: value.revision } : undefined;
      if (row.source !== 'memory' && row.source !== 'conflict') return { ...row, memory: ref, remember: value ? row.remember : false };
      const answer = value ? compatibleAnswer(value.answer, row.options) : '';
      return { ...row, answer, memory: ref, source: answer ? 'memory' : value ? 'conflict' : 'empty', remember: Boolean(answer) };
    }));
    setNotice(''); setCopied(''); aiRequest.current = null;
  };

  const prepare = async (read: boolean, incoming?: FormQuestion[]) => {
    if (busy) return;
    start(read ? 'read' : 'prepare');
    try {
      const result = read && url ? await getPublicFormQuestions(offerId, url) : await getFormAnswers(offerId, incoming ?? parsePastedQuestions(text), url ?? undefined);
      if (!result.success) { setIssue(userErrorMessage(result.code, language)); return; }
      if (result.value.revision !== revision) { setIssue(userErrorMessage('FORM_CHANGED', language)); return; }
      const merged = mergeFormRows(rows, result.value.rows);
      if (merged.first === -1) { setNotice(t('applicationForm.duplicate')); return; }
      presentRows(merged.rows); setDirty(true); setNeedsPaste(false);
      if (!read && !incoming) setText('');
      setAdding(Boolean((read || incoming) && text.trim()));
      aiRequest.current = null;
      if ('truncated' in result.value && result.value.truncated) setNotice(t('applicationForm.limit'));
      const unanswered = merged.rows.findIndex((row, index) => index >= merged.first && row.source !== 'manual' && !row.answer);
      if (unanswered >= 0 && !result.value.rows.some(row => row.source === 'empty' && canDraft(row.question))) focusRow(unanswered);
      else content.current?.scrollTo({ top: 0 });
    } catch (error) { setIssue(userErrorMessage(error, language, 'NETWORK_ERROR')); }
    finally { setBusy(null); }
  };
  useEffect(() => {
    if (!portalQuestions || received.current === portalQuestions || busy || failed || discard || memory) return;
    received.current = portalQuestions;
    void prepare(false, portalQuestions);
  });

  const save = async () => {
    if (busy) return;
    start('save');
    try {
      const inputs = rows.map(({ question, answer, remember, options, memory }) => ({ question, answer, remember, options, memory }));
      const result = await confirmFormAnswers(offerId, revision, inputs);
      if (!result.success) { setIssue(userErrorMessage(result.code, language)); return; }
      if (saveAndContinue) { sequence.advance(); return; }
      const saved = new Map(result.value.rows.map(row => [questionKey(row.question), row]));
      const refreshed = rows.map(row => row.source === 'manual' ? row : saved.get(questionKey(row.question)) ?? row);
      setForm({ revision: result.value.revision, rows: refreshed });
      setNotice(t(result.value.rows.length ? 'applicationForm.saved' : 'applicationForm.cleared'));
      content.current?.scrollTo({ top: 0 });
    } catch { setIssue(userErrorMessage('NETWORK_ERROR', language)); }
    finally { setBusy(null); }
  };
  const draft = async () => {
    if (busy || !draftable.length) return;
    start('draft');
    try {
      const result = await draftFormAnswers(offerId, draftable.map(({ question }) => ({ question })), language, aiRequest.current ??= crypto.randomUUID());
      if (!result.success) {
        if (result.code !== 'OPERATION_IN_PROGRESS') aiRequest.current = null;
        reportPlanRestriction(result, 'application-form');
        setIssue(userErrorMessage(result.code, language));
        return;
      }
      aiRequest.current = null;
      const examples = new Map(result.value.map(item => [item.key, item]));
      setRows(current => current.map(row => {
        const match = examples.get(questionKey(row.question));
        return row.answer || !match ? row : { ...row, answer: match.answer, evidence: match.evidence, source: 'draft', remember: false };
      }));
      setDirty(true); setNotice(t('applicationForm.drafts'));
      focusRow(rows.findIndex(row => examples.has(questionKey(row.question))));
    } catch { setIssue(userErrorMessage('NETWORK_ERROR', language)); }
    finally { setBusy(null); refreshPlanUsage(); }
  };
  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key); setIssue('');
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(''), 1800);
    } catch { setIssue(t('applicationForm.copyError')); }
  };

  return createPortal(<dialog ref={dialog}
    data-matchply-offer-id={sequence ? offerId : undefined} data-matchply-offer-url={sequence && url ? url : undefined}
    data-matchply-reviewed={reviewed ? offerId : undefined} onCancel={event => { event.preventDefault(); close(); }}
    aria-labelledby="application-form-heading" className="m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden rounded-2xl border border-subtle bg-surface p-0 text-text shadow-dialog backdrop:bg-black/50">
    <div className="flex max-h-[calc(100dvh-1.5rem-2px)] min-w-0 flex-col">
      <header className="relative shrink-0 border-b border-subtle px-4 py-2 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <h2 id="application-form-heading" className="flex items-center gap-2 pr-12 font-display text-base font-bold sm:text-lg">
            <ClipboardList className="hidden h-5 w-5 shrink-0 sm:block" aria-hidden="true" />
            {t(memory ? 'applicationForm.memory' : 'applicationForm.title')}
          </h2>
          <p className="mt-1 line-clamp-2 pr-12 text-sm text-text-muted [overflow-wrap:anywhere]">{company} · {title}</p>
          {sequence && !memory && <div className="flex flex-wrap items-center gap-x-3 text-xs font-semibold">
            <span>{t('applicationForm.position', { current: sequence.current, total: sequence.total })}</span>
            {sequence.score !== null && <ApplicationScoreBadge score={sequence.score} />}
            <a href={`/dashboard/applications/offer/${offerId}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 underline underline-offset-2">
              {t('applicationForm.detail')}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>}
        </div>
        <Button type="button" className="absolute right-2 top-2 h-11 w-11 !p-2 sm:right-4 sm:top-4" variant="ghost" disabled={busy === 'save'} onClick={close} aria-label={t('common.close')}>
          <X className="h-5 w-5 shrink-0" aria-hidden="true" />
        </Button>
      </header>
      {discard ? <div className="space-y-4 overflow-y-auto p-5">
        <p>{t(discard === 'skip' ? 'applicationForm.skipDiscard' : 'applicationForm.discard')}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="secondary" onClick={() => setDiscard(null)}>{t('applicationForm.keep')}</Button>
          <Button type="button" variant="danger" onClick={discard === 'skip' ? sequence?.advance : onClose}>{t('applicationForm.exit')}</Button>
        </div>
      </div> : memory ? <AnswerMemory onReturn={() => setMemory(false)} onChange={memoryChanged} /> : <>
        <div ref={content} className="min-h-0 overflow-y-auto px-4 py-4 sm:px-6">
          {busy === 'load' ? <p role="status">{t('applicationForm.waiting')}</p> : failed
            ? <Button type="button" onClick={() => void load()}>{t('applicationForm.retry')}</Button> : <>
            <fieldset disabled={!!busy} className="min-w-0 space-y-4">
              {!rows.length ? <p role="status" className="text-sm leading-6 text-text-muted">{t(needsPaste ? 'applicationForm.pasteHelp' : 'applicationForm.intro')}</p> :
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <p className="font-semibold">{t('applicationForm.progress', { ready, total: rows.length })}</p>
                  {pending >= 0 ? <button type="button" className="hidden min-h-11 text-sm font-semibold underline underline-offset-4 sm:block" onClick={() => focusRow(pending)}>
                    {t('applicationForm.pending')}
                  </button> : <p className="text-sm text-text-muted">{t(manual ? 'applicationForm.manual' : 'applicationForm.all')}</p>}
                </div>}
              {showInput && <div className="space-y-3">
                {url && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button type="button" variant="secondary" onClick={() => void prepare(true)} loading={busy === 'read' || reading}>
                    <ScanText className="h-4 w-4" aria-hidden="true" />
                    {t(busy === 'read' || reading ? 'applicationForm.reading' : 'applicationForm.read')}
                  </Button>
                  <a className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold hover:underline" href={url} target="_blank" rel="noopener noreferrer">
                    {t('applicationForm.visit')}<ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                </div>}
                <div>
                  <label htmlFor="application-questions" className="text-sm font-bold">{t('applicationForm.paste')}</label>
                  <p className="mb-2 mt-1 text-sm text-text-muted">{t('applicationForm.hint')}</p>
                  <textarea id="application-questions" autoComplete="off" ref={paste} rows={5} className={inputClass} value={text} maxLength={MAX_PASTE}
                    onChange={event => { setText(event.target.value); setIssue(''); setNotice(''); }} placeholder={t('applicationForm.example')} />
                  <p className="mt-2 text-xs leading-5 text-text-muted">{t('applicationForm.privacy')}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {rows.length > 0 && <Button type="button" variant="ghost" onClick={() => { setAdding(false); setText(''); setIssue(''); }}>{t('applicationForm.cancel')}</Button>}
                  <Button type="button" loading={busy === 'prepare'} disabled={!text.trim()} onClick={() => void prepare(false)}>
                    {t(rows.length ? 'applicationForm.add' : 'applicationForm.prepare')}
                  </Button>
                </div>
              </div>}
              {draftable.length > 0 && <div className="space-y-2 rounded-xl bg-ai-surface p-3">
                <Button type="button" variant="ai" loading={busy === 'draft'} onClick={() => void draft()}>
                  <Sparkles aria-hidden="true" className="h-4 w-4" />{t('applicationForm.ai')}
                </Button>
                <p className="text-xs leading-5 text-ai-text">{t('applicationForm.aiHelp')}</p><InlineAllowance />
              </div>}
              {displayRows.map(({ row, index }, position) => <AnswerEditor key={questionKey(row.question)} row={row} index={index} position={position} copied={copied === String(index)}
                update={patch => update(index, patch)} remove={() => update(index, null)}
                copy={() => void copy(row.answer, String(index))} />)}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={() => setMemory(true)}>
                  <Bookmark className="h-4 w-4" aria-hidden="true" />{t('applicationForm.memory')}
                </Button>
                {!showInput && rows.length < MAX_QUESTIONS && <Button type="button" variant="secondary" onClick={() => {
                  setAdding(true); requestAnimationFrame(() => paste.current?.focus());
                }}><ListPlus className="h-4 w-4" aria-hidden="true" />{t('applicationForm.add')}</Button>}
              </div>
            </fieldset>
          </>}
        </div>
        {(sequence || issue || notice || rows.length > 0 || (dirty && revision > 0)) && <footer className="max-h-[42dvh] shrink-0 space-y-2 overflow-y-auto border-t border-subtle px-3 py-3 sm:px-6">
          {portalQuestions && !dirty && ready > 0 && !issue && <p className="text-sm text-text-muted">{t('applicationForm.returnToPortal')}</p>}
          {issue && <p role="alert" className="text-sm text-danger-text">{issue}</p>}
          {notice && <p role="status" className="text-sm font-medium text-success-text">{notice}</p>}
          {rows.length > 0 && !notice && !issue && <p className="text-xs leading-5 text-text-muted">{t(dirty && rows.some(r => r.remember) ? 'applicationForm.reuse' : 'applicationForm.unsent')}</p>}
          {(sequence || rows.length > 0 || (dirty && revision > 0)) && <div className="flex flex-wrap justify-end gap-2">
            {sequence && !saveAndContinue && (hasNext || !dirty) &&
              <Button type="button" variant="ghost" disabled={!!busy} className="mr-auto px-2" onClick={() => {
                if (dirty || text.trim()) setDiscard(hasNext ? 'skip' : 'close');
                else sequence.advance();
              }}>{t(!hasNext ? 'applicationForm.finish' : !dirty && ready ? 'applicationForm.nextOffer' : 'applicationForm.skip')}</Button>}
            {ready > 0 && <Button type="button" className="min-w-11 px-2 sm:px-4" aria-label={t(copied === 'all' ? 'applicationForm.copied' : 'applicationForm.copyAll')} disabled={!!busy} variant="secondary" onClick={() => void copy(
              rows.filter(row => row.answer.trim()).map(row => row.question + '\n' + row.answer).join('\n\n'), 'all')}>
              {copied === 'all' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              <span className="hidden sm:inline">{t(copied === 'all' ? 'applicationForm.copied' : 'applicationForm.copyAll')}</span>
            </Button>}
            {dirty ? <Button type="button" className="flex-1 px-2 sm:flex-initial sm:px-4" loading={busy === 'save'} disabled={!!busy || !!text.trim()} onClick={() => void save()}>
              {t(saveAndContinue ? 'applicationForm.saveNext' : rows.length ? 'applicationForm.save' : 'applicationForm.clear')}
            </Button> : url && rows.length > 0 ? <a href={url} target="_blank" rel="noopener noreferrer" className="btn-raised flex-1 sm:flex-initial">
              {t('applicationForm.visit')}<ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a> : !sequence && <Button type="button" className="flex-1 sm:flex-initial" onClick={close}>{t('common.close')}</Button>}
          </div>}
        </footer>}
      </>}
    </div>
  </dialog>, document.body);
}
