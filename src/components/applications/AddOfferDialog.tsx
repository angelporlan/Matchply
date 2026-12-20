'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, FileText, Link2, Sparkles, X } from 'lucide-react';
import { createJobOffer, startOfferMatchAction } from '@/app/dashboard/applications/actions';
import { useOfferLink } from '@/components/ai/useOfferLink';
import CompanyLookupInput from '@/components/companies/CompanyLookupInput';
import { InlineAllowance } from '@/components/subscription/InlineAllowance';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import type { CompanyLookupItem } from '@/lib/job-offer-queries';
import { inferOfferFields, NEUTRAL_COMPANY, NEUTRAL_JOB_TITLE } from '@/lib/offer-fields';
import type { OfferDraft } from '@/lib/offer-import/capture';
import { offerPlatform, usableOfferDescription } from '@/lib/offer-import/types';
import { refreshPlanUsage, reportPlanRestriction } from '@/lib/plan-presentation';
import { userErrorMessage } from '@/lib/user-errors';
import type { NewOfferSource } from './offerPaste';

const empty: OfferDraft = { title: '', company: '', url: '', description: '', platform: 'other' };
const field = 'min-h-11 w-full min-w-0 rounded-lg border border-control bg-canvas px-3 py-2 text-base text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus sm:text-sm';
const label = 'mb-1.5 block text-sm font-semibold text-text';

function initialDraft(source: NewOfferSource): OfferDraft {
  if (source.mode === 'link') return { ...empty, url: source.value, platform: offerPlatform(source.value) };
  const { jobTitle, company } = inferOfferFields(source.value);
  return { ...empty, description: source.value, title: jobTitle || '', company: company || '' };
}

export default function AddOfferDialog({ source, companies, onClose, onSaved }: {
  source: NewOfferSource; companies: CompanyLookupItem[]; onClose: () => void; onSaved: () => void;
}) {
  const { t, language } = useLanguage();
  const es = language === 'es';
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'link' | 'text' | 'manual' | 'review'>(source.mode);
  const [draft, setDraft] = useState(() => initialDraft(source));
  const [directMatch, setDirectMatch] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saving, setSaving] = useState<'save' | 'match' | null>(null);
  const [discard, setDiscard] = useState(false);
  const requestId = useRef<string | null>(null);
  const submitting = useRef(false);
  const edited = useRef({ title: false, company: false });
  const link = useOfferLink();
  const busy = Boolean(saving || link.stage);

  useEffect(() => {
    const node = dialog.current;
    const overflow = document.body.style.overflow;
    node?.showModal();
    document.body.style.overflow = 'hidden';
    return () => { node?.close(); document.body.style.overflow = overflow; };
  }, []);
  useEffect(() => {
    if (mode === 'text') description.current?.focus();
  }, [mode]);

  const close = () => {
    if (saving) return;
    if (savedId || existingId || (!draft.description && !draft.company && !draft.title)) onClose();
    else setDiscard(true);
  };

  const update = (patch: Partial<OfferDraft>) => {
    requestId.current = null;
    setError(null);
    setExistingId(null);
    setDraft(previous => ({ ...previous, ...patch }));
  };

  const changeDescription = (text: string) => {
    link.clearError();
    const inferred = mode === 'text' ? inferOfferFields(text) : null;
    update({ description: text,
      ...(inferred && !edited.current.title && { title: inferred.jobTitle || '' }),
      ...(inferred && !edited.current.company && { company: inferred.company || '' }),
    });
  };

  const readLink = (analyze: boolean) => {
    if (busy) return;
    setDirectMatch(analyze);
    setError(null);
    void link.read(draft.url, {
      onExisting: setExistingId,
      onFallback: () => setMode('text'),
      onOffer: offer => {
        const imported: OfferDraft = { title: offer.jobTitle === NEUTRAL_JOB_TITLE ? '' : offer.jobTitle,
          company: offer.company === NEUTRAL_COMPANY ? '' : offer.company,
          description: offer.jobDescription, platform: offer.platform, url: offer.url };
        update(imported);
        setMode('review');
        if (analyze && imported.title.trim() && imported.company.trim()) void save(true, imported);
      },
    });
  };

  const save = async (analyze: boolean, input = draft) => {
    if (submitting.current || busy || (savedId && !analyze)) return;
    if (!input.title.trim() || !input.company.trim()) { setError(t('applications.modal.requiredError')); return; }
    submitting.current = true;
    setSaving(analyze ? 'match' : 'save');
    setError(null);
    try {
      let id = savedId;
      if (!id) {
        const result = await createJobOffer(input, requestId.current ??= crypto.randomUUID());
        if (!result.success) { setError(userErrorMessage(result.code, language, 'SAVE_FAILED')); return; }
        if (!result.created && result.id !== requestId.current) { setExistingId(result.id); return; }
        id = result.id;
        setSavedId(id);
      }
      if (!analyze) { onSaved(); return; }
      const result = await startOfferMatchAction(id, requestId.current ??= crypto.randomUUID());
      if (!result.success) {
        requestId.current = null;
        reportPlanRestriction(result, 'match-single');
        setError(userErrorMessage(result.code, language));
        return;
      }
      refreshPlanUsage();
      router.push(`/dashboard/applications/offer/${id}?matchJob=${result.jobId}`);
    } catch { setError(userErrorMessage('NETWORK_ERROR', language)); }
    finally { submitting.current = false; setSaving(null); }
  };

  const urlInput = <div>
    <label htmlFor="add-offer-url" className={label}>{t('offerImport.label')}{mode !== 'link' && (es ? ' (opcional)' : ' (optional)')}</label>
    <input id="add-offer-url" name="url" type="url" inputMode="url" autoComplete="off" maxLength={2000}
      disabled={!!link.stage} required={mode === 'link'} placeholder="https://…" className={field} value={draft.url}
      onChange={event => {
        const url = event.target.value;
        link.reset();
        update({ url, platform: offerPlatform(url) });
      }} />
  </div>;

  const textInput = <div>
    <label htmlFor="add-offer-description" className={label}>{t('offerImport.description')}</label>
    <textarea id="add-offer-description" ref={description} name="description" rows={5} maxLength={120_000}
      className={field} value={draft.description} onChange={event => changeDescription(event.target.value)}
      placeholder={es ? 'Pega el texto completo de la oferta, incluido el puesto y la empresa.' : 'Paste the full posting, including role and company.'} />
    {!usableOfferDescription(draft.description) && <p className="text-xs leading-5 text-text-muted">
      {es ? 'Para calcular el encaje necesitamos al menos 80 caracteres.' : 'Add at least 80 characters to calculate your match.'}
    </p>}
  </div>;

  return createPortal(
    <dialog ref={dialog} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="add-offer-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-subtle bg-surface p-0 text-text shadow-dialog backdrop:bg-black/50">
      <div className="p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="add-offer-title" className="font-display text-xl font-bold">{t('applications.board.newApplicationBtn')}</h2>
          <Button type="button" variant="ghost" className="min-w-11 px-2" onClick={close} disabled={!!saving} aria-label={t('common.close')}>
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>
        {discard ? <div className="space-y-4">
          <p>{es ? '¿Descartar los datos de esta oferta?' : 'Discard this job draft?'}</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setDiscard(false)}>{es ? 'Seguir editando' : 'Keep editing'}</Button>
            <Button variant="danger" onClick={onClose}>{es ? 'Descartar' : 'Discard'}</Button>
          </div>
        </div> : existingId ? <div className="space-y-4">
          <p role="status">{es ? 'Ya tienes esta oferta en Candidaturas. Hemos conservado su estado y tus notas.' : 'This job is already on your board. Its status and notes are unchanged.'}</p>
          <ButtonLink href={`/dashboard/applications/offer/${existingId}`}>{t('applications.table.actions.openOffer')}</ButtonLink>
        </div> : <form onSubmit={event => { event.preventDefault(); if (mode === 'link') readLink(false); else void save(false); }}>
          <fieldset disabled={!!saving || !!savedId} className="min-w-0 space-y-4">
            {mode !== 'review' && <div className="flex w-full rounded-lg bg-surface-muted p-1" role="group" aria-label={es ? 'Origen de la oferta' : 'Job source'}>
              {(['link', 'text', 'manual'] as const).map(item =>
                <button key={item} type="button" aria-pressed={mode === item}
                  onClick={() => { if (item !== mode) { link.reset(); setMode(item); setError(null); } }}
                  className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${mode === item ? 'bg-surface text-text shadow-sm' : 'text-text-muted'}`}>
                  {item === 'link' && <Link2 aria-hidden="true" className="hidden h-4 w-4 sm:block" />}
                  {item === 'text' && <FileText aria-hidden="true" className="hidden h-4 w-4 sm:block" />}
                  {item === 'link' ? (es ? 'Enlace' : 'Link') : item === 'text' ? (es ? 'Pegar texto' : 'Paste text') : (es ? 'A mano' : 'Manual')}
                </button>)}
            </div>}
            {mode === 'link' && <>
              {urlInput}
              <p className="text-sm leading-5 text-text-muted">{es
                ? 'Leer el enlace solo usa una acción si hace falta IA. Pegar el texto es gratis. Calcular el encaje usa una unidad de análisis.'
                : 'Reading a link costs one action only if AI is needed. Pasting text is free. Checking your match uses one match credit.'}</p>
              <div className="space-y-1"><InlineAllowance compact /><InlineAllowance bucket="matching" compact /></div>
            </>}
            {link.error && <p role="alert" className="rounded-lg bg-warning-surface p-3 text-sm text-warning-text">{link.error}</p>}
            {mode === 'review' && !saving && !savedId && <p role="status" className="flex items-center gap-2 text-sm text-success-text">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {es ? 'Oferta leída. Revisa los datos antes de guardar.' : 'Job retrieved. Review the details before saving.'}
            </p>}
            {mode === 'text' && textInput}
            {mode !== 'link' && <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="add-offer-title-input" className={label}>{t('applications.modal.jobField')}</label>
                  <input id="add-offer-title-input" className={field} name="title" type="text" maxLength={240} required
                    value={draft.title} placeholder={t('applications.modal.jobPlaceholder')}
                    onChange={e => { edited.current.title = true; update({ title: e.target.value }); }} />
                </div>
                <div>
                  <label htmlFor="add-offer-company" className={label}>{t('applications.modal.companyField')}</label>
                  <CompanyLookupInput id="add-offer-company" className="min-h-11" name="company" required value={draft.company}
                    companies={companies} placeholder={t('applications.modal.companyPlaceholder')}
                    onChange={company => { edited.current.company = true; update({ company }); }} />
                </div>
              </div>
              {mode === 'manual' ? <>
                {urlInput}
                {!draft.url && <div>
                  <label htmlFor="add-offer-source" className={label}>{t('applications.modal.platformField')}</label>
                  <select id="add-offer-source" value={draft.platform} className={field}
                    onChange={event => update({ platform: event.target.value as OfferDraft['platform'] })}>
                    <option value="other">{t('offerImport.other')}</option>
                    <option value="linkedin">LinkedIn</option><option value="infojobs">InfoJobs</option><option value="indeed">Indeed</option>
                  </select>
                </div>}
                {textInput}
              </> : mode === 'review' ? <details>
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{es ? 'Revisar descripción y enlace' : 'Review description and link'}</summary>
                <div className="space-y-3">{textInput}{urlInput}</div>
              </details> : urlInput}
            </>}
          </fieldset>
          {link.stage && <p role="status" className="mt-4 text-sm text-info-text">{t(`offerImport.${link.stage}`)}</p>}
          {savedId && <p role="status" className="mt-4 text-sm font-semibold text-success-text">{es ? 'Oferta guardada' : 'Job saved'}</p>}
          {error && <p role="alert" className="mt-4 rounded-lg bg-danger-surface p-3 text-sm text-danger-text">{error}</p>}
          {mode === 'link' ? <div className="mt-5 flex flex-col-reverse justify-end gap-3 sm:flex-row sm:flex-wrap">
            <Button type="submit" variant="secondary" disabled={busy || !draft.url.trim()} loading={!!link.stage && !directMatch}>
              {es ? 'Leer oferta' : 'Read job'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button type="button" variant="ai" disabled={busy || !draft.url.trim()} loading={!!link.stage && directMatch}
              onClick={event => { if (event.currentTarget.form?.reportValidity()) readLink(true); }}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {es ? 'Guardar y ver encaje' : 'Save and check match'}
            </Button>
          </div> : <div className="mt-4 space-y-3 border-t border-subtle pt-4">
            {usableOfferDescription(draft.description) && <InlineAllowance bucket="matching" />}
            <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row sm:flex-wrap">
              {savedId ? <ButtonLink variant="secondary" href={`/dashboard/applications/offer/${savedId}`}>{t('applications.table.actions.openOffer')}</ButtonLink>
                : <Button type="submit" variant={usableOfferDescription(draft.description) ? 'secondary' : 'primary'} disabled={busy} loading={saving === 'save'}>
                  {es ? 'Solo guardar' : 'Save only'}
                </Button>}
              {usableOfferDescription(draft.description) && <Button type="button" variant="ai" disabled={busy} loading={saving === 'match'}
                onClick={event => { if (event.currentTarget.form?.reportValidity()) void save(true); }}>
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {savedId ? (es ? 'Reintentar análisis' : 'Retry analysis') : (es ? 'Guardar y ver encaje' : 'Save and check match')}
              </Button>}
            </div>
          </div>}
        </form>}
      </div>
    </dialog>, document.body,
  );
}
