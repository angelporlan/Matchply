'use client';

import { useEffect, useState } from 'react';
import { Copy, Download, FileText, Save, Sparkles } from 'lucide-react';
import type { JobOffer } from '@/db/schema';
import { saveApplicationPreparation } from '@/app/dashboard/applications/form-actions';
import { Button } from '@/components/ui/Button';
import { LETTER_LIMIT, practicePrompts, type PreparationEdit } from '@/lib/application-prep';
import { downloadPdf } from '@/lib/pdf-download';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { currentMatchEvidence } from '@/lib/match-display';
import { userErrorMessage } from '@/lib/user-errors';
import InterviewPractice from './InterviewPractice';

type Saved = Pick<JobOffer, 'interviewPractice' | 'coverLetter'>;
type Props = {
  offer: JobOffer; questions: unknown; report?: string; generating: boolean;
  onGenerate: () => void; onSaved: (saved: Saved) => void;
};
const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const heading = 'font-display text-xl font-bold tracking-tight';
const note = 'max-w-prose text-sm leading-6 text-text-muted';

export default function ApplicationPreparation({ offer, questions, report, generating, onGenerate, onSaved }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [draft, setDraft] = useState<PreparationEdit | null>(null);
  const [busy, setBusy] = useState<'save' | 'pdf' | null>(null);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const current = draft ?? {
    offerId: offer.id, expectedLetter: offer.coverLetter, letter: offer.coverLetter ?? '',
    practice: offer.interviewPractice ?? { revision: 0, stories: [] },
  };
  const prompts = practicePrompts(offer.title, questions, currentMatchEvidence(offer), es);
  const generated = Boolean(offer.coverLetter || offer.outreachMessage || (Array.isArray(questions) && questions.length));
  const pending = Boolean(busy || generating);
  const stale = current.expectedLetter !== offer.coverLetter || current.practice.revision !== (offer.interviewPractice?.revision ?? 0);
  const change = (next: PreparationEdit) => {
    setDraft(next); setMessage(''); setProblem('');
  };
  const dirty = Boolean(draft);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const copy = async (value: string) => {
    setProblem(''); setMessage('');
    try {
      await navigator.clipboard.writeText(value);
      setMessage(es ? 'Texto copiado.' : 'Text copied.');
    } catch { setProblem(es ? 'No se pudo copiar. Selecciona el texto para copiarlo.' : 'Could not copy. Select the text to copy it.'); }
  };
  const save = async () => {
    if (!draft || pending || stale) return;
    setBusy('save'); setMessage(''); setProblem('');
    try {
      const result = await saveApplicationPreparation(draft);
      if (!result.success) { setProblem(userErrorMessage(result, language)); return; }
      onSaved(result.value);
      setDraft(null);
      setMessage(es ? 'Preparación guardada.' : 'Preparation saved.');
    } catch (error) { setProblem(userErrorMessage(error, language)); }
    finally { setBusy(null); }
  };
  const download = async () => {
    if (!offer.coverLetter || pending || draft) return;
    setBusy('pdf'); setMessage(''); setProblem('');
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(offer.id + '\n' + offer.coverLetter));
      const version = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      let failure: unknown;
      const result = await downloadPdf({
        url: '/api/offers/letter?' + new URLSearchParams({ offerId: offer.id, version }),
        filename: es ? 'Carta-de-presentacion.pdf' : 'Cover-letter.pdf',
        onError: error => { failure = error; },
      });
      if (result === 'downloaded') setMessage(es ? 'Descarga iniciada.' : 'Download started.');
      else setProblem(userErrorMessage(failure, language, 'PDF_DOWNLOAD_FAILED'));
    } catch (error) { setProblem(userErrorMessage(error, language, 'PDF_DOWNLOAD_FAILED')); }
    finally { setBusy(null); }
  };
  const generate = () => {
    if (generated && !window.confirm(es ? 'Se reemplazarán la carta, el mensaje y las preguntas sugeridas. Tus respuestas se conservarán. ¿Continuar?'
      : 'This replaces the letter, message and suggested questions. Your answers will be kept. Continue?')) return;
    setProblem(''); setMessage(''); onGenerate();
  };
  return <div className="min-w-0 space-y-5 font-sans text-text">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className={heading}>{es ? 'Contacto y entrevista' : 'Outreach and interview'}</h2>
        <p className={note}>{es ? 'Puedes escribir aquí o pedir una carta, un mensaje y preguntas por una acción de IA. Tú decides qué enviar.'
          : 'Write your own drafts or use one AI action for a letter, message and questions. You decide what to send.'}</p>
      </div>
      <Button type="button" variant="ai" size="sm" onClick={generate} disabled={Boolean(draft || busy)} loading={generating}>
        {!generating && <Sparkles aria-hidden className={icon} />}
        {generating ? (es ? 'Generando…' : 'Generating…') : generated ? (es ? 'Regenerar con IA' : 'Regenerate with AI') : (es ? 'Generar con IA' : 'Generate with AI')}
      </Button>
    </div>
    {offer.outreachMessage && <section className="space-y-2 border-t border-subtle pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{es ? 'Mensaje de contacto' : 'Outreach message'}</h3>
        <Button type="button" size="sm" variant="secondary" onClick={() => copy(offer.outreachMessage!)}>
          <Copy aria-hidden className={icon} />{es ? 'Copiar mensaje' : 'Copy message'}
        </Button>
      </div>
      <p className="max-w-prose whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{offer.outreachMessage}</p>
    </section>}
    <fieldset disabled={pending} className="min-w-0 space-y-5">
      <div className="space-y-3 border-t border-subtle pt-5">
        <label className="block space-y-2">
          <span className="flex items-center gap-2 font-semibold"><FileText aria-hidden className={icon} />{es ? 'Carta de presentación' : 'Cover letter'}</span>
          <textarea maxLength={LETTER_LIMIT} rows={current.letter ? 11 : 5} value={current.letter}
            className="block w-full min-w-0 rounded-lg border border-control bg-canvas p-3 text-base leading-6 focus-visible:ring-2 focus-visible:ring-focus sm:text-sm sm:leading-6"
            onChange={event => change({ ...current, letter: event.target.value })} />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted">
          <span>{current.letter.length} / {LETTER_LIMIT}</span>
          <span>{es ? 'Revisa nombres, fechas y logros antes de descargar.' : 'Check names, dates and accomplishments before downloading.'}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={download} loading={busy === 'pdf'} disabled={Boolean(draft) || !offer.coverLetter?.trim()}>
            <Download aria-hidden className={icon} />{es ? 'Descargar carta PDF' : 'Download letter PDF'}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => copy(current.letter)} disabled={!current.letter.trim()}>
            <Copy aria-hidden className={icon} />{es ? 'Copiar carta' : 'Copy letter'}
          </Button>
        </div>
      </div>
      <InterviewPractice offerId={offer.id} prompts={prompts} stories={current.practice.stories} es={es} onCopy={copy}
        onChange={stories => change({ ...current, practice: { ...current.practice, stories } })} />
      {report && <details>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{es ? 'Preguntas del informe' : 'Questions from your report'}</summary>
        <p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{report}</p>
      </details>}
    </fieldset>
    <div className="sticky bottom-2 z-10 rounded-xl border border-subtle bg-surface p-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={note} role="status">{message || (draft ? (es ? 'Guarda los cambios antes de descargar o regenerar.' : 'Save your edits before downloading or regenerating.')
          : (es ? 'Guardar y descargar no consume IA.' : 'Saving and downloading use no AI.'))}</p>
        <div className="flex flex-wrap items-center gap-2">
          {draft && <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => {
            if (window.confirm(es ? '¿Descartar los cambios sin guardar?' : 'Discard unsaved edits?')) { setDraft(null); setMessage(''); setProblem(''); }
          }}>{es ? 'Descartar' : 'Discard'}</Button>}
          <Button type="button" variant="strong" size="sm" disabled={!draft || pending || stale || current.letter.length > LETTER_LIMIT} loading={busy === 'save'} onClick={save}>
            <Save aria-hidden className={icon} />{es ? 'Guardar preparación' : 'Save preparation'}
          </Button>
        </div>
      </div>
      {(problem || stale) && <p role="alert" className="mt-2 text-sm text-danger-text">{stale ? userErrorMessage('FORM_CHANGED', language) : problem}</p>}
    </div>
  </div>;
}
