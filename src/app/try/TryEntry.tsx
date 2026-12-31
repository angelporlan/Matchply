'use client';
import { userError, userErrorMessage } from '@/lib/user-errors';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  UploadCloud, 
  Sparkles, 
  CheckCircle2, 
  ArrowRight, 
  ArrowLeft, 
  AlertCircle,
  FileCheck, Search
} from 'lucide-react';
import { createTryBaseCv } from '@/app/dashboard/actions';
import Logo from '@/components/ui/Logo';
import { Button } from '@/components/ui/Button';
import OnboardingStage from '@/components/landing/OnboardingStage';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import OfferUrlImport from '@/components/ai/OfferUrlImport';
import type { ImportedOffer } from '@/lib/offer-import/types';
import { trialCvMarkdown } from '@/lib/try-entry';
import { COMPARISON_PATHS } from '@/lib/acquisition';
import { keepNextJob, takeComparison } from '@/lib/job-comparison-draft';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';
import { InlineAllowance } from '@/components/subscription/InlineAllowance';
import { saveOffer } from '@/components/applications/saveOffer';
import { useLinkedInDraft } from '@/components/applications/useLinkedInDraft';

type TrialAction = 'create' | 'adapt' | 'match' | 'discover';

export default function TryEntry({ extensionStoreUrl = null, fromComparison = false }: { extensionStoreUrl?: string | null; fromComparison?: boolean }) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [interactive, setInteractive] = useState(false);

  // Wizard step state (1: CV, 2: Offer)
  const [step, setStep] = useState<1 | 2>(1);
  const [showRawText, setShowRawText] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const processPending = useRef(false);
  const sourceDraft = useRef<{ id: string; title: string; content: string } | null>(null);

  // Form fields state
  const [cvText, setCvText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [importedOffer, setImportedOffer] = useState<ImportedOffer | null>(null);
  const [otherJob, setOtherJob] = useState<string | null>(null);
  const [comparisonMissing, setComparisonMissing] = useState(false);
  const comparisonRead = useRef(false);
  useEffect(() => {
    if (fromComparison && !comparisonRead.current) {
      comparisonRead.current = true;
      const selection = takeComparison();
      if (selection) {
        setImportedOffer(selection.offer);
        setOtherJob(selection.other);
      } else {
        setComparisonMissing(true);
      }
    }
    setInteractive(true);
  }, [fromComparison]);
  const [loading, setLoading] = useState(false);
  const [loadingMode, setLoadingMode] = useState<TrialAction>('adapt');
  const matchRequest = useRef<string | null>(null);
  const [savedOfferId, setSavedOfferId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileSizeKb = file ? Math.round(file.size / 1024) : 0;
  const hasCv = Boolean(file || cvText.trim());
  const hasJob = Boolean(importedOffer?.jobDescription.trim());
  const [linkedInUrl, setLinkedInUrl] = useState('');
  const reviewSelection = fromComparison && hasJob && !linkedInUrl;
  useLinkedInDraft(interactive && step === 1 && !linkedInUrl && !hasCv && !loading && !importedOffer, (url, offer) => {
    setLinkedInUrl(url);
    setImportedOffer(offer);
  });

  const handleFile = (selectedFile: File | null) => {
    if (selectedFile && selectedFile.type !== 'application/pdf') {
      setError(t('try.entry.errors.pdfType'));
      setFile(null);
      return;
    }
    setError(null);
    setFile(selectedFile);
    if (selectedFile) setShowRawText(false);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] || null;
    handleFile(next);
  };

  const handleFileDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const next = event.dataTransfer.files?.[0] || null;
    handleFile(next);
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = () => {
    setIsDragging(false);
  };

  const handleNextStep = () => {
    if (!hasCv) {
      setError(t('try.entry.errors.cv'));
      return;
    }
    setError(null);
    setStep(2);
  };

  const handlePrevStep = () => {
    setError(null);
    setStep(1);
  };

  const handleProcess = async (action: TrialAction) => {
    if (loading || processPending.current) return;
    setError(null);

    if (!file && !cvText.trim()) {
      setError(t('try.entry.errors.cv'));
      setStep(1);
      return;
    }

    const description = importedOffer?.jobDescription.trim() || '';
    if ((action === 'match' || action === 'adapt') && !description) return;

    processPending.current = true;
    setLoading(true);
    setLoadingMode(action);

    try {
      let raw = cvText;
      if (file) {
        const body = new FormData();
        body.append('file', file);
        const response = await fetch('/api/cv/parse-pdf', { method: 'POST', body });
        const parsed = await response.json().catch(() => null);
        if (!response.ok || !parsed?.success || !parsed.text?.trim()) {
          throw new Error(parsed?.error || t('try.entry.errors.pdf'));
        }
        raw = parsed.text;
      }

      const markdown = trialCvMarkdown(raw, t('try.entry.untitledSection'));
      if (!markdown) throw new Error(t('try.entry.errors.cv'));

      const title = t('try.entry.baseTitle');
      if (!sourceDraft.current || sourceDraft.current.content !== markdown || sourceDraft.current.title !== title) {
        sourceDraft.current = { id: crypto.randomUUID(), title, content: markdown };
      }
      const base = await createTryBaseCv(sourceDraft.current);
      if (!base.success || !base.cvId) throw new Error(base.error || t('try.entry.errors.generic'));
      trackUmamiConversion('cv_imported', { method: file ? 'pdf' : 'text' }, sourceDraft.current.id);

      if (action === 'create' || action === 'discover') {
        sessionStorage.removeItem('matchply_optimize_params');
        router.push(action === 'discover' ? '/dashboard/applications?discover=1' : `/editor/${base.cvId}`);
        return;
      }

      const identity = importedOffer!;
      if (action === 'match') {
        sessionStorage.removeItem('matchply_optimize_params');
        const result = await saveOffer({
          title: identity.jobTitle, company: identity.company, description, url: identity.url, platform: identity.platform,
        }, matchRequest.current ??= crypto.randomUUID(), true, savedOfferId, false);
        if (result.status === 'failed') {
          setSavedOfferId(result.id);
          setError(userErrorMessage(result.code, language, 'SAVE_FAILED'));
          processPending.current = false;
          setLoading(false);
          return;
        }
        router.push(result.status === 'analyzing' ? result.href : `/dashboard/applications/offer/${result.id}`);
        return;
      }

      const requestId = crypto.randomUUID();
      sessionStorage.setItem('matchply_optimize_params', JSON.stringify({
        baseCvId: base.cvId,
        requestId,
        jobTitle: identity.jobTitle,
        company: identity.company,
        url: identity.url,
        platform: identity.platform,
        jobDescription: description,
        addToApplications: true,
      }));
      if (otherJob && otherJob.trim() !== description && !keepNextJob(base.cvId, requestId, otherJob)) {
        sessionStorage.removeItem('matchply_optimize_params');
        setError(language === 'es'
          ? 'No se pudo conservar la segunda oferta en esta pestaña. Copia el texto antes de continuar con la primera.'
          : 'This tab could not keep the second job. Copy its text before continuing with the first one.');
        setOtherJob(null);
        processPending.current = false;
        setLoading(false);
        return;
      }
      router.push(`/editor/${base.cvId}?optimize=true`);
    } catch (err: unknown) {
      trackUmamiConversion('cv_import_failed', { method: file ? 'pdf' : 'text', error_code: userError(err, language, 'CV_IMPORT_FAILED').code });
      setError(userErrorMessage(err, language, 'CV_IMPORT_FAILED'));
      processPending.current = false;
      setLoading(false);
    }
  };

  return (
    <OnboardingStage maxWidth="xl">
      <fieldset disabled={!interactive} aria-busy={!interactive} className="w-full min-w-0 mx-auto border-0 p-0">
        {/* Cabecera superior y Progreso del Asistente */}
        <div className="text-center mb-6">
          <Link href="/" className="inline-flex items-center gap-2 mb-3 rounded-lg">
            <Logo iconSize="md" textSize="md" />
          </Link>
          <h1 className="font-display text-3xl font-bold tracking-tight text-text">
            {t('try.entry.title')}
          </h1>

          {/* Stepper Progress Indicator */}
          <div className="mt-4 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setStep(1)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                step === 1
                  ? 'bg-ai-action text-white shadow-xs'
                  : 'bg-success-surface text-success-text border border-action/40'
              }`}
            >
              {step === 2 && hasCv ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> : null}
              <span>{t('try.entry.cvStep')}</span>
            </button>

            <div className="w-6 h-0.5 bg-[#1f3fd6]/20 dark:bg-[#94a3ff]/25" aria-hidden="true" />

            <button
              type="button"
              onClick={() => hasCv && setStep(2)}
              disabled={!hasCv}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                step === 2
                  ? 'bg-ai-action text-white shadow-xs'
                  : 'bg-white/85 dark:bg-[#182348] text-text-muted border border-[#1f3fd6]/20 dark:border-[#94a3ff]/25 cursor-not-allowed'
              }`}
            >
              <span>{t('try.entry.offerStep')}</span>
              <span className="text-[11px] opacity-80">{t('try.entry.optional')}</span>
            </button>
          </div>
        </div>

        {/* Paso 1: Selección del CV */}
        {step === 1 && (
          <div className="fl-onboarding-card p-6 sm:p-8">
            <div className="mb-5">
              <h2 className="font-display text-lg font-bold text-text">
                {t('try.entry.chooseCv')}
              </h2>
              <p className="text-sm text-text-muted mt-1 leading-relaxed">
                {language === 'es'
                  ? 'Añade tu CV y una oferta. Revisa los cambios y descarga un PDF sin crear cuenta.'
                  : 'Add your resume and a job listing. Review the changes and download one PDF without signing up.'}
              </p>
            </div>

            {comparisonMissing && <p className="mb-4 text-sm text-text-muted" role="status">
              {language === 'es' ? 'La selección ya no está disponible. Puedes pegar la oferta en el segundo paso.' : 'Your selection is no longer available. You can paste the job in step two.'}
            </p>}
            {fromComparison && importedOffer && !linkedInUrl && <div className="mb-4 rounded-lg border border-subtle bg-success-surface p-3 text-sm leading-6 text-success-text [overflow-wrap:anywhere]">
              <p role="status">{language === 'es' ? 'Oferta elegida. Podrás revisarla en el paso 2.' : 'Job selected. Review it in step 2.'}</p>
              <strong className="block">{importedOffer.jobDescription.split('\n')[0].slice(0, 100)}</strong>
              {otherJob && <p>{language === 'es' ? 'Al adaptar tu CV, podrás revisar la segunda oferta en esta pestaña durante 30 minutos.' : 'After tailoring, you can review the second job in this tab for 30 minutes.'}</p>}
              <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={() => {
                setImportedOffer(null); setOtherJob(null); setSavedOfferId(null); matchRequest.current = null;
              }}>{language === 'es' ? 'Quitar selección' : 'Remove selection'}</button>
            </div>}
            {linkedInUrl && <p role="status" className="mb-4 rounded-lg border border-subtle bg-surface-muted p-3 text-sm [overflow-wrap:anywhere]">
              <strong className="mb-1 block">{importedOffer ? [importedOffer.jobTitle, importedOffer.company].join(' · ') : 'LinkedIn'}</strong>
              {t(importedOffer ? 'offerImport.fromLinkedIn' : 'offerImport.linkFromLinkedIn')}
            </p>}
            {!linkedInUrl && !hasCv && !importedOffer && <details className="mb-4 rounded-lg border border-subtle bg-surface-muted px-4 text-sm text-text"
              onToggle={event => { if (event.currentTarget.open) trackUmamiConversion('example_viewed', {}, 'try'); }}>
              <summary className="cursor-pointer py-3 font-semibold leading-5">{language === 'es' ? 'Ver un ejemplo antes de subir mi CV' : 'See an example before uploading'}</summary>
              <div className="space-y-2 pb-4 leading-5">
                <p className="text-text-muted">{language === 'es' ? 'Ejemplo ficticio para una oferta de frontend con React' : 'Illustration for a React frontend role'}</p>
                <p><strong>{language === 'es' ? 'Antes' : 'Before'}</strong> · {language === 'es' ? 'Proyecto de clase en equipo. Hice los filtros de búsqueda en React para una tienda.' : 'Group coursework. I built search filters in React for a store.'}</p>
                <p><strong>{language === 'es' ? 'Adaptado' : 'Tailored'}</strong> · {language === 'es' ? 'Desarrollé filtros de búsqueda con React para una tienda en un proyecto académico en equipo.' : 'Built React search filters for an online store as part of a team course project.'}</p>
                <a className="inline-flex min-h-11 items-center font-semibold text-ai-action underline underline-offset-4" href={COMPARISON_PATHS[language]}>
                  {language === 'es' ? 'Comparar dos ofertas antes de elegir' : 'Compare two jobs before choosing'}
                </a>
              </div>
            </details>}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              onChange={handleFileChange}
              className="hidden"
            />

            {!file ? (
              <div
                role="button"
                tabIndex={interactive ? 0 : -1}
                aria-disabled={!interactive}
                aria-label={t('try.entry.upload')}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInputRef.current?.click(); } }}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={handleFileDrop}
                className={`cursor-pointer border-2 border-dashed rounded-xl p-8 text-center transition-all group ${
                  isDragging
                    ? 'border-ai-action bg-ai-surface/50 scale-[0.99]'
                    : 'border-ai-accent/45 hover:border-ai-action bg-[#eef2ff]/65 dark:bg-[#1a254d]/55'
                }`}
              >
                <div className="w-14 h-14 mx-auto rounded-2xl bg-surface shadow-xs flex items-center justify-center text-ai-action mb-3 group-hover:scale-105 transition-transform">
                  <UploadCloud className="w-7 h-7" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-text">
                  {t('try.entry.upload')}
                </p>
                <p className="text-xs text-text-muted mt-1">
                  {t('try.entry.uploadHelp')}
                </p>
              </div>
            ) : (
              <div className="p-4 bg-success-surface border border-action/40 rounded-xl mb-4 flex items-center justify-between">
                <div className="flex items-center gap-3 overflow-hidden">
                  <div className="w-10 h-10 rounded-lg bg-action/20 text-on-action flex items-center justify-center font-bold text-xs shrink-0">
                    PDF
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-sm font-semibold text-text truncate max-w-[200px] sm:max-w-xs">
                      {file.name}
                    </p>
                    <p className="text-xs text-success-text flex items-center gap-1 font-medium mt-0.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {t('try.entry.selectedPdf', { size: fileSizeKb })}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="text-xs text-danger-text hover:underline px-2.5 py-1 rounded"
                >
                  {t('try.entry.change')}
                </button>
              </div>
            )}

            {/* Botones de acción cuando hay un PDF seleccionado */}
            {file && (
              <div className="mt-5 space-y-2.5">
                <Button
                  type="button"
                  variant="ai"
                  onClick={handleNextStep}
                  disabled={loading}
                  className="w-full"
                >
                  <span>{reviewSelection ? t('try.entry.review') : t('try.entry.next')}</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>

                <button
                  type="button"
                  onClick={() => handleProcess('create')}
                  disabled={loading}
                  className="w-full text-xs font-semibold text-text-muted hover:text-text py-2 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileCheck className="w-4 h-4 text-action" />
                  <span>{t('try.entry.skip')}</span>
                </button>
              </div>
            )}

            {/* Alternativa: Pegar texto directo */}
            <div className="mt-5 pt-4 border-t border-subtle">
              <button
                type="button"
                aria-expanded={showRawText}
                onClick={() => {
                  if (!showRawText && file) {
                    setFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }
                  setShowRawText(!showRawText);
                }}
                className="min-h-11 text-sm font-semibold text-text-muted hover:text-text flex items-center gap-1.5 mx-auto transition-colors"
              >
                <span>
                  {file ? (language === 'es' ? 'Quitar el PDF y pegar texto' : 'Remove PDF and paste text') : t(showRawText ? 'try.entry.hideText' : 'try.entry.showText')}
                </span>
              </button>

              {showRawText && (
                <div className="mt-3 space-y-2.5">
                  <label htmlFor="trial-cv-text" className="block text-sm font-medium">{t('try.entry.cvLabel')}</label>
                  <textarea
                    id="trial-cv-text"
                    value={cvText}
                    onChange={(e) => setCvText(e.target.value)}
                    rows={5}
                    aria-label={t('try.entry.cvLabel')}
                    placeholder={t('try.entry.cvPlaceholder')}
                    className="w-full bg-canvas border border-control rounded-xl p-3 text-base sm:text-sm text-text placeholder-text-muted focus:outline-none focus:border-ai-action focus:ring-2 focus:ring-ai/20 resize-none"
                  />
                  {cvText.trim() && (
                    <div className="space-y-2">
                      <Button
                        type="button"
                        variant="ai"
                        onClick={handleNextStep}
                        disabled={loading}
                        className="w-full text-xs"
                      >
                        <span>{reviewSelection ? t('try.entry.review') : t('try.entry.next')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                      <button
                        type="button"
                        onClick={() => handleProcess('create')}
                        disabled={loading}
                        className="w-full text-xs font-semibold text-text-muted hover:text-text py-1.5 flex items-center justify-center gap-1.5"
                      >
                        <FileCheck className="w-3.5 h-3.5 text-action" />
                        <span>{t('try.entry.skip')}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {error && (
              <div role="alert" className="mt-4 p-3 rounded-xl bg-danger-surface border border-danger-text/30 flex items-center gap-2 text-xs text-danger-text">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
          </div>
        )}

        {/* Paso 2: Descripción de la Oferta (Opcional) */}
        {step === 2 && (
          <div className="fl-onboarding-card p-6 sm:p-8">
            {/* Chip resumen del CV activo */}
            <div className="mb-5 p-3 bg-success-surface border border-action/40 rounded-xl flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 overflow-hidden">
                <span className="text-success-text font-bold">✓ {t('try.entry.ready')}</span>
                <span className="text-text font-medium truncate max-w-[200px] sm:max-w-xs">
                  {file ? file.name : t('try.entry.pasted', { words: cvText.trim().split(/\s+/).length })}
                </span>
              </div>
              <button
                type="button"
                onClick={handlePrevStep}
                className="text-[11px] text-text-muted underline hover:text-text shrink-0"
              >
                {t('try.entry.change')}
              </button>
            </div>

            <div className="mb-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-text">
                    {t('offerImport.stepTitle')}
                  </h2>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-surface-muted text-text-muted font-medium border border-subtle">
                    {t('offerImport.optional')}
                  </span>
                </div>
              </div>
              <p className="text-xs text-text-muted mt-1 leading-relaxed">
                {t('offerImport.tryHelp')}
              </p>
            </div>

            <div className="mb-5">
              <div className="mb-3"><InlineAllowance compact /></div>
              <OfferUrlImport value={importedOffer} initialUrl={linkedInUrl} onChange={offer => {
                setLinkedInUrl('');
                matchRequest.current = null;
                setSavedOfferId(null);
                setError(null);
                setImportedOffer(offer);
              }} disabled={loading} extensionStoreUrl={extensionStoreUrl} />
            </div>

            {error && (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-surface border border-danger-text/30 flex items-center gap-2 text-xs text-danger-text">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {savedOfferId && <Link className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold underline" href={`/dashboard/applications/offer/${savedOfferId}`}>
              {t('applications.table.actions.openOffer')}
            </Link>}
            {hasJob && <div className="mb-4 space-y-2 border-b border-subtle pb-4">
              <Button type="button" className="w-full" variant="secondary" disabled={loading}
                loading={loading && loadingMode === 'match'} onClick={() => handleProcess('match')}>
                <Search className="h-4 w-4" aria-hidden="true" />
                {t('offerImport.match')}
              </Button>
              <p className="text-xs leading-5 text-text-muted">{t('offerImport.matchHelp')}</p>
              <InlineAllowance bucket="matching" compact />
            </div>}
            {hasJob && <p className="mb-3 text-xs text-text-muted">{t('variants.generationHelp')}</p>}
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handlePrevStep}
                  disabled={loading}
                  className="px-4"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{t('try.entry.back')}</span>
                </Button>

                {hasJob ? (
                  <Button
                    type="button"
                    variant="ai"
                    onClick={() => handleProcess('adapt')}
                    disabled={loading}
                    loading={loading && loadingMode === 'adapt'}
                    className="flex-1"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{loading && loadingMode === 'adapt' ? t('try.entry.working') : t('try.entry.submit')}</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => handleProcess('create')}
                    disabled={loading}
                    loading={loading && loadingMode === 'create'}
                    className="flex-1"
                  >
                    <FileCheck className="w-4 h-4" />
                    <span>{loading && loadingMode === 'create' ? t('offerImport.creating') : t('offerImport.createWithout')}</span>
                  </Button>
                )}
              </div>

              {!hasJob && <Button type="button" variant="secondary" className="w-full" disabled={loading} loading={loading && loadingMode === 'discover'} onClick={() => handleProcess('discover')}>
                <Search className="h-4 w-4" aria-hidden="true" />
                {t('offerDiscovery.withCv')}
              </Button>}

              {/* Enlace explícito para saltar la oferta si el usuario ya escribió texto pero decide no adaptarla */}
              {hasJob && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => handleProcess('create')}
                    disabled={loading}
                    className="min-h-11 text-xs text-text-muted hover:text-text hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  >
                    {t('offerImport.skip')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Enlace inferior de sesión */}
        <p className="text-center text-xs text-text-muted mt-6">
          {t('auth.register.alreadyHaveAccount')}{' '}
          <Link href="/login" className="text-ai-action font-semibold hover:underline">
            {t('auth.register.logInHere')}
          </Link>
        </p>
      </fieldset>
    </OnboardingStage>
  );
}
