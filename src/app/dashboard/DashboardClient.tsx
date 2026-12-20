"use client";
import { userError, userErrorMessage } from '@/lib/user-errors';

import { fetchOptimizationResponse } from '@/lib/cv-optimization/client';

import { shouldResetAiOperation } from '@/lib/ai-operation-retry';

import { useCallback, useState, useTransition, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { filterCvLibrary } from '@/lib/cv-library';
import { CvListItem, CvTargetSummary } from '@/lib/job-offer-queries';
import {
  Sparkles, Plus, FileText, ArrowRight, Star, X, Filter,
  Briefcase, RefreshCw, AlertCircle,
  Crown, Lock, Upload, Clipboard, Search, LayoutGrid, List, ChevronLeft, ChevronRight
} from 'lucide-react';
import { createBaseCv, deleteCv, setPrincipalCv, renameCv, duplicateCv } from './actions';
import OfferUrlImport from '@/components/ai/OfferUrlImport';
import type { ImportedOffer } from '@/lib/offer-import/types';
import AlertModal from '@/components/ui/AlertModal';
import { Button } from '@/components/ui/Button';
import { ModalScrim } from '@/components/ui/ModalScrim';
import CvCard from '@/components/dashboard/CvCard';
import { UsagePanel } from '@/components/subscription/UsagePanel';
import { ActiveCvSelector } from '@/components/subscription/ActiveCvSelector';
import { usePlanUsage } from '@/components/subscription/PlanUsageProvider';
import { UpgradePaywall } from '@/components/subscription/UpgradePaywall';
import { CvReplacementDialog } from '@/components/subscription/CvReplacementDialog';
import { isQuotaExhausted, reportPlanRestriction, refreshPlanUsage } from '@/lib/plan-presentation';
import { consumeCvAiStream } from '@/lib/cv-ai-stream';
import dynamic from 'next/dynamic';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';

const CvQuickPreviewModal = dynamic(() => import('@/components/dashboard/CvQuickPreviewModal'), { ssr: false });

interface DashboardClientProps {
  extensionStoreUrl?: string | null;
  returnOfferId?: string;
  importOfferMissing?: boolean;
  initialCvs: CvListItem[];
  cvTargets: CvTargetSummary[];
  isPremium: boolean;
  isGuest?: boolean;
  guestCanDownloadPdf?: boolean;
  availablePrompts: {
    id: string;
    name: string;
    nameEn?: string | null;
    isActive: boolean;
    description?: string | null;
    descriptionEn?: string | null;
    color?: string | null;
  }[];
}

export default function DashboardClient({
  initialCvs,
  extensionStoreUrl,
  returnOfferId,
  importOfferMissing = false,
  cvTargets,
  isPremium,
  isGuest = false,
  guestCanDownloadPdf = false,
  availablePrompts
}: DashboardClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [userCvs, setUserCvs] = useState<CvListItem[]>(initialCvs);
  const [guestCanDownload, setGuestCanDownload] = useState(guestCanDownloadPdf);

  const { t, language } = useLanguage();
  const { data: planUsage } = usePlanUsage();
  const [replacement, setReplacement] = useState<{ choices: Array<{ id: string; title: string }>; retry: (cvId: string) => void } | null>(null);

  const targetByCvId = useMemo(() => {
    const map = new Map<string, CvTargetSummary>();
    for (const target of cvTargets) {
      if (target.cvId) map.set(target.cvId, target);
    }
    return map;
  }, [cvTargets]);

  // Sincronizar el estado local cuando el servidor envíe una lista nueva (tras revalidatePath / router.refresh).
  useEffect(() => {
    setUserCvs(initialCvs);
  }, [initialCvs]);

  // Estados de control de modals
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [previewCv, setPreviewCv] = useState<CvListItem | null>(null);
  const previewTrigger = useRef<HTMLElement | null>(null);
  const openPreview = (cv: CvListItem, trigger?: HTMLElement) => {
    previewTrigger.current = trigger ?? (document.activeElement as HTMLElement | null);
    setPreviewCv(cv);
  };
  const closePreview = useCallback(() => setPreviewCv(null), []);
  const [cvToDelete, setCvToDelete] = useState<string | null>(null);

  // Búsqueda y filtros del listado de CVs
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'base' | 'optimized'>('all');

  const [companyFilter, setCompanyFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [libraryFiltersOpen, setLibraryFiltersOpen] = useState(false);
  const filterCount = Number(Boolean(companyFilter)) + Number(Boolean(roleFilter));
  const hasFilters = Boolean(searchQuery || filterCount || activeFilter !== 'all');
  const searchInput = useRef<HTMLInputElement>(null);
  const clearLibraryFilters = () => {
    setSearchQuery('');
    setCompanyFilter('');
    setRoleFilter('');
    setActiveFilter('all');
    setLibraryPage(1);
    searchInput.current?.focus({ preventScroll: true });
  };
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [libraryPage, setLibraryPage] = useState(1);
  useEffect(() => {
    try { if (localStorage.getItem('matchply:cv-view') === 'table') setViewMode('table'); } catch { /* Storage may be disabled. */ }
  }, []);
  const changeView = (view: 'cards' | 'table') => {
    setViewMode(view);
    try { localStorage.setItem('matchply:cv-view', view); } catch { /* The view remains usable without storage. */ }
  };
  const filterOptions = useMemo(() => ({
    companies: Array.from(new Set(cvTargets.map(target => target.company).filter(Boolean))).sort((a, b) => a.localeCompare(b, language)),
    roles: Array.from(new Set(cvTargets.filter(target => !companyFilter || target.company === companyFilter).map(target => target.title).filter(Boolean))).sort((a, b) => a.localeCompare(b, language)),
  }), [cvTargets, companyFilter, language]);

  // Estados de IA
  const [aiLoading, setAiLoading] = useState(false);
  const adaptPending = useRef(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiStep, setAiStep] = useState<string>('');
  const [aiStreamContent, setAiStreamContent] = useState('');
  const [importedOffer, setImportedOffer] = useState<ImportedOffer | null>(null);
  const aiDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isAiOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => aiDialogRef.current?.querySelector<HTMLInputElement>('input[type="url"]')?.focus(), 0);
    return () => { clearTimeout(timer); previousFocus?.focus(); };
  }, [isAiOpen]);
  const [aiFormData, setAiFormData] = useState({
    promptId: availablePrompts.find(p => p.isActive)?.id || '',
    addToApplications: 'true',
  });

  // Estado para creación rápida de CV
  const [newCvTitle, setNewCvTitle] = useState('');
  const [createLoading, setCreateLoading] = useState(false);

  // Estados para Onboarding de importación de CV
  const [onboardingMode, setOnboardingMode] = useState<'select' | 'pdf' | 'text'>('select');
  const [dragActive, setDragActive] = useState(false);
  const [dragActiveDirect, setDragActiveDirect] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importStep, setImportStep] = useState('');
  const [importStreamContent, setImportStreamContent] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Drag and drop handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDragDirect = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActiveDirect(true);
    } else if (e.type === "dragleave") {
      setDragActiveDirect(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type === "application/pdf") {
        setSelectedFile(file);
        setImportError(null);
      } else {
        setImportError(language === 'es' ? 'Solo se admiten archivos PDF.' : 'Only PDF files are supported.');
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.type === "application/pdf") {
        setSelectedFile(file);
        setImportError(null);
      } else {
        setImportError(language === 'es' ? 'Solo se admiten archivos PDF.' : 'Only PDF files are supported.');
      }
    }
  };

  // Importar reservando el destino y la cuota en el servidor.
  const cvRequest = useRef<{ signature: string; id: string } | null>(null);
  const requestForCv = (input: unknown) => {
    const signature = JSON.stringify(input);
    if (cvRequest.current?.signature !== signature) cvRequest.current = { signature, id: crypto.randomUUID() };
    return cvRequest.current.id;
  };
  const handleImportSubmit = async (e?: React.FormEvent, confirmed = false, replacementCvId?: string) => {
    e?.preventDefault();
    if (importLoading) return;

    setImportError(null);
    if (isQuotaExhausted(planUsage?.usage.general)) { reportPlanRestriction({ code: 'QUOTA_EXCEEDED', bucket: 'general' }, 'cv-import'); return; }
    const baseCount = userCvs.filter(item => item.isBase).length;
    if (!replacementCvId && planUsage && ((planUsage.limits.maxBaseCvs !== null && baseCount >= planUsage.limits.maxBaseCvs) || (planUsage.limits.maxCvs !== null && userCvs.length >= planUsage.limits.maxCvs))) {
      const choices = userCvs.filter(item => item.isBase && planUsage.cv.activeIds.includes(item.id));
      if (choices.length) setReplacement({ choices, retry: id => { void handleImportSubmit(undefined, true, id); } });
      else reportPlanRestriction({ code: 'CV_LIMIT' }, 'cv-import');
      return;
    }
    setImportLoading(true);
    setImportStep(t('dashboard.cvs.import.stepExtract'));

    try {
      let cvText = '';
      let cvTitle = language === 'es' ? 'Mi Currículum Base' : 'My Base CV';

      if (onboardingMode === 'pdf') {
        if (!selectedFile) {
          throw new Error(language === 'es' ? 'Debe seleccionar un archivo PDF.' : 'Please select a PDF file.');
        }
        cvTitle = selectedFile.name.replace(/\.[^/.]+$/, "");

        // 1. Extraer texto del PDF
        const parseFormData = new FormData();
        parseFormData.append('file', selectedFile);

        const parseResponse = await fetch('/api/cv/parse-pdf', {
          method: 'POST',
          body: parseFormData
        });

        if (!parseResponse.ok) {
          throw new Error(language === 'es' ? 'Error al leer el archivo PDF.' : 'Error reading the PDF file.');
        }

        const parseData = await parseResponse.json();
        if (!parseData.success || !parseData.text) {
          throw new Error(parseData.error || (language === 'es' ? 'No se pudo extraer texto del PDF.' : 'Could not extract text from the PDF.'));
        }
        cvText = parseData.text;
      } else {
        cvText = pastedText.trim();
        if (!cvText) {
          throw new Error(language === 'es' ? 'Debe pegar el texto de su currículum.' : 'Please paste your resume text.');
        }
      }

      const form = new FormData();
      form.append('text', cvText);
      if (replacementCvId) form.append('targetCvId', replacementCvId);
      if (confirmed) form.append('confirmOverwrite', 'true');
      form.append('requestId', requestForCv({ action: 'import', cvText, replacementCvId, confirmed }));
      setImportStep(t('dashboard.cvs.import.stepExtract'));
      const response = await fetch(`/api/cv/import?lang=${language}`, { method: 'POST', body: form });
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        if (shouldResetAiOperation(problem)) cvRequest.current = null;
        reportPlanRestriction(problem, 'cv-import');
        throw new Error(problem.error || t('dashboard.errors.unexpected'));
      }
      const result = await consumeCvAiStream(response);
      cvRequest.current = null;
      refreshPlanUsage();
      trackUmamiConversion('cv_imported', { method: onboardingMode === 'pdf' ? 'pdf' : 'text' });
      router.refresh();
      router.push(returnOfferId ? `/dashboard/applications/offer/${returnOfferId}?continue=1` : `/editor/${result.cvId}`);

    } catch (err: any) {
      trackUmamiConversion('cv_import_failed', { method: onboardingMode === 'pdf' ? 'pdf' : 'text', error_code: userError(err, language, 'CV_IMPORT_FAILED').code });
      setImportError(userErrorMessage(err, language, 'CV_IMPORT_FAILED'));
      setImportLoading(false);
    }
  };

  // Buscar el CV principal actual
  const principalCv = userCvs.find(cv => cv.id === planUsage?.cv.baseCvId) || userCvs.find(cv => cv.isPrincipal && !planUsage?.cv.readOnlyIds.includes(cv.id));

  // Manejar creación rápida
  const handleCreateQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCvTitle.trim() || createLoading) return;

    setCreateLoading(true);
    try {
      const res = await createBaseCv(newCvTitle.trim());
      if (res.success && res.cvId) {
        setIsCreateOpen(false);
        router.push(`/editor/${res.cvId}`);
      } else {
        if (!reportPlanRestriction(res, 'cv-create')) alert(userErrorMessage(res, language));
      }
    } catch (err) {
      console.error(err);
      alert(t('dashboard.errors.unexpected'));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleRename = (cvId: string, title: string) => {
    startTransition(async () => {
      const previousTitle = userCvs.find(cv => cv.id === cvId)?.title;
      setUserCvs(prev => prev.map(cv => (cv.id === cvId ? { ...cv, title } : cv)));

      const res = await renameCv(cvId, title);
      if (res.error) {
        setUserCvs(prev => prev.map(cv => (cv.id === cvId && previousTitle ? { ...cv, title: previousTitle } : cv)));
        if (!reportPlanRestriction(res, 'cv-rename')) alert(userErrorMessage(res, language));
      }
    });
  };

  const handleDuplicate = (cvId: string) => {
    startTransition(async () => {
      const res = await duplicateCv(cvId);
      if (res.error) {
        if (!reportPlanRestriction(res, 'cv-duplicate')) alert(userErrorMessage(res, language));
        return;
      }
      router.refresh();
    });
  };

  const filteredCvs = useMemo(() => filterCvLibrary(userCvs, targetByCvId, {
    search: searchQuery, type: activeFilter, company: companyFilter, role: roleFilter,
  }), [userCvs, searchQuery, activeFilter, companyFilter, roleFilter, targetByCvId]);
  const pageSize = 24;
  const totalLibraryPages = Math.max(1, Math.ceil(filteredCvs.length / pageSize));
  const currentLibraryPage = Math.min(libraryPage, totalLibraryPages);
  const visibleCvs = filteredCvs.slice((currentLibraryPage - 1) * pageSize, currentLibraryPage * pageSize);

  // Manejar marcar principal
  const handleMarkAsPrincipal = (cvId: string) => {
    startTransition(async () => {
      // Optimistic update
      setUserCvs(prev => prev.map(cv => ({
        ...cv,
        isPrincipal: cv.id === cvId
      })));

      const res = await setPrincipalCv(cvId);
      if (res.error) {
        // Revertir si falla
        setUserCvs(initialCvs);
        alert(userErrorMessage(res, language));
      }
    });
  };

  // Confirmar eliminación de CV
  const triggerDelete = (cvId: string) => {
    setCvToDelete(cvId);
    setIsDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!cvToDelete) return;

    setIsDeleteOpen(false);
    const targetId = cvToDelete;
    setCvToDelete(null);

    startTransition(async () => {
      // Optimistic update
      setUserCvs(prev => prev.filter(cv => cv.id !== targetId));

      const res = await deleteCv(targetId);
      if (res.error) {
        setUserCvs(initialCvs);
        alert(userErrorMessage(res, language));
      }
    });
  };

  // Acción del botón Generar con IA
  const handleAiButtonClick = () => {
    if (!principalCv) {
      setIsAlertOpen(true);
    } else {
      setIsAiOpen(true);
    }
  };

  // Adaptar y abrir el CV confirmado por el servidor.
  const handleAiOptimize = async (e?: React.FormEvent, confirmed = false, replacementCvId?: string) => {
    e?.preventDefault();
    if (adaptPending.current) return;
    adaptPending.current = true; setAiLoading(true);
    try {
      setAiError(null);

      if (!principalCv) {
        setAiError(t('dashboard.errors.noPrimary'));
        return;
      }

      if (!importedOffer?.jobDescription.trim()) {
        setAiError(t('dashboard.errors.required'));
        return;
      }
      const identity = importedOffer;

      if (isQuotaExhausted(planUsage?.usage.general)) { reportPlanRestriction({ code: 'QUOTA_EXCEEDED', bucket: 'general' }, 'cv-adapt'); return; }
      const adaptedCount = userCvs.filter(item => !item.isBase).length;
      if (!replacementCvId && planUsage && ((planUsage.limits.maxAdaptedCvs !== null && adaptedCount >= planUsage.limits.maxAdaptedCvs) || (planUsage.limits.maxCvs !== null && userCvs.length >= planUsage.limits.maxCvs))) {
        const choices = userCvs.filter(item => !item.isBase && planUsage.cv.activeIds.includes(item.id));
        if (choices.length) setReplacement({ choices, retry: id => { void handleAiOptimize(undefined, true, id); } });
        else reportPlanRestriction({ code: 'CV_LIMIT' }, 'cv-adapt');
        return;
      }
      setAiLoading(true);
      setAiStep(t('dashboard.steps.keywords'));

      try {
        const params = {
          baseCvId: principalCv.id,
          jobTitle: identity.jobTitle,
          company: identity.company,
          url: identity.url,
          platform: identity.platform,
          jobDescription: identity.jobDescription,
          promptId: aiFormData.promptId,
          addToApplications: aiFormData.addToApplications === 'true',
          ...(replacementCvId ? { targetCvId: replacementCvId } : {}),
          confirmOverwrite: confirmed,
        };
        const requestId = requestForCv(params);
        sessionStorage.setItem('matchply_optimize_params', JSON.stringify({ ...params, requestId, origin: 'dashboard' }));
        const response = await fetchOptimizationResponse('/api/ai/optimize', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestId },
          body: JSON.stringify({ ...params, requestId }),
        });
        if (!response.ok) {
          const problem = await response.json().catch(() => ({}));
          if (response.status < 500 && response.status !== 429) sessionStorage.removeItem('matchply_optimize_params');
          if (shouldResetAiOperation(problem)) cvRequest.current = null;
          reportPlanRestriction(problem, 'cv-adapt');
          throw new Error(problem.error || t('dashboard.errors.unexpected'));
        }
        const admission = await response.clone().json();
        sessionStorage.setItem('matchply_optimize_params', JSON.stringify({ ...params, requestId, origin: 'dashboard', jobId: admission.jobId, resultCvId: admission.cvId }));
        cvRequest.current = null;
        refreshPlanUsage();
        setIsAiOpen(false);
        setAiLoading(false);
        router.push(`/editor/${admission.cvId}`);

      } catch (err: any) {
        setAiError(userErrorMessage(err, language, 'AI_UNAVAILABLE'));
        setAiLoading(false);
      }
    } finally { adaptPending.current = false; setAiLoading(false); }
  };

  useEffect(() => {
    try {
      const pending = JSON.parse(sessionStorage.getItem('matchply_optimize_params') || '{}');
      if (pending.origin === 'dashboard' && pending.baseCvId) router.replace(`/editor/${pending.resultCvId || pending.baseCvId}?optimize=true`);
    } catch { /* An invalid local draft cannot start another request. */ }
  }, [router]);

  return (
    <div>
      {replacement && <CvReplacementDialog choices={replacement.choices} onClose={() => setReplacement(null)} onReplace={cvId => { const retry = replacement.retry; setReplacement(null); retry(cvId); }} />}

      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="font-display text-[1.75rem] font-semibold leading-tight text-text lg:text-[2rem]">
          {t('sidebar.menu.cvs')}
        </h1>
        {/* Acciones principales */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setIsCreateOpen(true)}
            className="shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[1.75]" />
            {t('dashboard.cvs.create')}
          </Button>

          {/* Botón premium de Generar con IA */}
          <Button
            onClick={handleAiButtonClick}
            variant={principalCv ? 'ai' : 'secondary'}
            disabled={!principalCv}
            className="shrink-0"
          >
            {principalCv ? (
              <Sparkles className="w-4 h-4 stroke-[1.75]" />
            ) : (
              <Lock className="w-3.5 h-3.5 stroke-[1.75]" />
            )}
            <span>{t('dashboard.cvs.generateAi')}</span>
          </Button>
        </div>
      </header>

      <ActiveCvSelector cvs={userCvs} />

      {principalCv?.isBase && !returnOfferId && (
        <section aria-labelledby="principal-base-title" className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-subtle bg-surface px-3 py-1.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Star className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
            <h2 id="principal-base-title" className="text-xs font-medium text-text-muted">{language === 'es' ? 'CV Principal Base' : 'Primary base CV'}</h2>
          </div>
          <Link href={`/editor/${principalCv.id}`} className="inline-flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-sm font-semibold text-text hover:underline underline-offset-4">
            <span className="min-w-0 [overflow-wrap:anywhere]">{principalCv.title}</span><ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link href="/dashboard/applications?discover=1" prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-text hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-focus">
            <Search className="h-4 w-4" aria-hidden="true" />{t('offerDiscovery.withCv')}
          </Link>
        </section>
      )}

      {userCvs.length > 0 && !returnOfferId && (
        <div className="cv-library-controls mb-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('dashboard.cvs.filters.label')}>
              {([
                { key: 'all', label: t('dashboard.cvs.filters.all') },
                { key: 'base', label: t('dashboard.cvs.filters.base') },
                { key: 'optimized', label: t('dashboard.cvs.filters.optimized') },
              ] as const).map(filter => <button key={filter.key} type="button" onClick={() => { setActiveFilter(filter.key); setLibraryPage(1); }} aria-pressed={activeFilter === filter.key} className="pill-tab min-h-11">{filter.label}</button>)}
            </div>
            <div className="segmented" role="group" aria-label={language === 'es' ? 'Vista de CVs' : 'CV view'}>
              <button type="button" className="segmented__item min-h-11" aria-pressed={viewMode === 'cards'} onClick={() => changeView('cards')}><LayoutGrid className="h-4 w-4" aria-hidden="true" />{language === 'es' ? 'Tarjetas' : 'Cards'}</button>
              <button type="button" className="segmented__item min-h-11" aria-pressed={viewMode === 'table'} onClick={() => changeView('table')}><List className="h-4 w-4" aria-hidden="true" />{language === 'es' ? 'Tabla compacta' : 'Compact table'}</button>
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 lg:grid-cols-3">
            <label className="min-w-0 text-sm font-medium text-text">
              <span className="sr-only lg:not-sr-only">{language === 'es' ? 'Buscar CV' : 'Find a CV'}</span>
              <span className="relative block lg:mt-1.5"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                <input ref={searchInput} type="search" value={searchQuery} onChange={event => { setSearchQuery(event.target.value); setLibraryPage(1); }} placeholder={language === 'es' ? 'Buscar CV' : 'Find a CV'} className="min-h-11 w-full rounded-lg border border-control bg-surface pl-9 pr-3 text-base text-text focus-visible:ring-2 focus-visible:ring-focus" />
              </span>
            </label>
            <button type="button" aria-expanded={libraryFiltersOpen} aria-controls="cv-library-filters"
              onClick={() => setLibraryFiltersOpen(value => !value)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-control bg-surface px-2.5 text-sm font-medium text-text lg:hidden">
              <Filter className="h-4 w-4" aria-hidden="true" />
              {language === 'es' ? 'Filtros' : 'Filters'}{filterCount > 0 && ` (${filterCount})`}
            </button>
            <div id="cv-library-filters" className={libraryFiltersOpen ? 'col-span-2 grid grid-cols-2 gap-2' : 'hidden lg:col-span-2 lg:grid lg:grid-cols-2 lg:gap-2'}>
            <label className="min-w-0 text-sm font-medium text-text"><span id="cv-company-label">{language === 'es' ? 'Empresa' : 'Company'}</span>
              <select aria-labelledby="cv-company-label" value={companyFilter} onChange={event => { setCompanyFilter(event.target.value); setRoleFilter(''); setLibraryPage(1); }} className="mt-1.5 min-h-11 w-full rounded-lg border border-control bg-surface px-3 text-base text-text focus-visible:ring-2 focus-visible:ring-focus">
                <option value="">{language === 'es' ? 'Todas las empresas' : 'All companies'}</option>{filterOptions.companies.map(company => <option key={company}>{company}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm font-medium text-text"><span id="cv-role-label">{language === 'es' ? 'Puesto' : 'Role'}</span>
              <select aria-labelledby="cv-role-label" value={roleFilter} onChange={event => { setRoleFilter(event.target.value); setLibraryPage(1); }} className="mt-1.5 min-h-11 w-full rounded-lg border border-control bg-surface px-3 text-base text-text focus-visible:ring-2 focus-visible:ring-focus">
                <option value="">{language === 'es' ? 'Todos los puestos' : 'All roles'}</option>{filterOptions.roles.map(role => <option key={role}>{role}</option>)}
              </select>
            </label>
            </div>
          </div>
          {hasFilters && filteredCvs.length > 0 && <button type="button" className="btn-raised btn-raised--ghost min-h-11" onClick={clearLibraryFilters}>{language === 'es' ? 'Limpiar filtros' : 'Clear filters'}</button>}
        </div>
      )}

      {importOfferMissing && <p role="status" className="mb-6 rounded-xl border border-control bg-surface p-4 text-sm">{language === 'es' ? 'La candidatura ya no está disponible. Puedes continuar desde tu biblioteca de CVs.' : 'The application is no longer available. You can continue from your CV library.'}</p>}
      {returnOfferId && <div className="mb-6 rounded-xl border border-control bg-surface p-4 text-sm"><p>{language === 'es' ? 'Importa tu CV para continuar con la oferta seleccionada. Tu candidatura se conserva.' : 'Import your CV to continue with the selected job. Your application is preserved.'}</p><a className="mt-2 inline-flex min-h-11 items-center underline" href={`/dashboard/applications/offer/${returnOfferId}`}>{language === 'es' ? 'Volver a la candidatura' : 'Back to the application'}</a></div>}
      {userCvs.length === 0 || returnOfferId ? (
        <div className="bg-surface border border-subtle rounded-[12px] p-6 md:p-8 shadow-sm max-w-4xl mx-auto relative overflow-hidden">
          {/* Glowing background decor */}
          <div className="absolute top-[-20%] right-[-20%] w-80 h-80 bg-ai/5 dark:bg-ai/8 rounded-full filter blur-3xl pointer-events-none" />
          <div className="absolute bottom-[-20%] left-[-20%] w-80 h-80 bg-ai/5 dark:bg-ai/8 rounded-full filter blur-3xl pointer-events-none" />

          {importLoading ? (
            /* Loader premium del onboarding de importación */
            <div className="py-12 flex flex-col items-center justify-center text-center relative z-10">
              <div className="relative mb-6">
                <div className="w-20 h-20 rounded-full border border-ai/20 flex items-center justify-center bg-ai/5 shadow-sm">
                  <RefreshCw className="w-8 h-8 text-ai animate-spin stroke-[1.75]" />
                </div>
                <div className="absolute inset-0 w-20 h-20 rounded-full border-t border-ai animate-ping opacity-30" />
              </div>
              <h4 className="text-base font-bold text-text mb-2 font-display">{t('dashboard.cvs.import.processing')}</h4>
              <p className="text-xs text-text-muted font-light max-w-sm h-12 flex items-center justify-center animate-pulse font-sans">
                {importStep}
              </p>
            </div>
          ) : (
            <div className="relative z-10">
              {/* Encabezado */}
              <div className="text-center max-w-2xl mx-auto mb-8">
                <div className="inline-flex p-3 bg-ai/10 dark:bg-ai/20 rounded-xl text-ai mb-3.5 shadow-sm">
                  <Sparkles className="w-6 h-6 stroke-[1.75]" />
                </div>
                <h3 className="text-xl font-bold font-display text-text leading-tight">
                  {t('dashboard.cvs.import.title')}
                </h3>
                <p className="text-xs text-text-muted mt-2 font-sans">
                  {t('dashboard.cvs.import.subtitle')}
                </p>
              </div>

              {importError && (
                <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-450 text-xs rounded-[8px] font-medium font-sans flex items-start gap-2.5 max-w-2xl mx-auto">
                  <AlertCircle className="w-4 h-4 shrink-0 stroke-[1.75]" />
                  <span>{importError}</span>
                </div>
              )}

              {onboardingMode === 'select' && (
                /* 1. Pantalla de Selección de Modo */
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl mx-auto">
                  {/* Tarjeta Subir PDF */}
                  <div className="relative">
                    <input
                      type="file"
                      id="pdf-upload-direct"
                      accept=".pdf"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          const file = e.target.files[0];
                          if (file.type === "application/pdf") {
                            setSelectedFile(file);
                            setImportError(null);
                            setOnboardingMode('pdf');
                          } else {
                            setImportError(language === 'es' ? 'Solo se admiten archivos PDF.' : 'Only PDF files are supported.');
                          }
                        }
                      }}
                      className="hidden"
                    />
                    <label
                      htmlFor="pdf-upload-direct"
                      onDragEnter={handleDragDirect}
                      onDragOver={handleDragDirect}
                      onDragLeave={handleDragDirect}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragActiveDirect(false);
                        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                          const file = e.dataTransfer.files[0];
                          if (file.type === "application/pdf") {
                            setSelectedFile(file);
                            setImportError(null);
                            setOnboardingMode('pdf');
                          } else {
                            setImportError(language === 'es' ? 'Solo se admiten archivos PDF.' : 'Only PDF files are supported.');
                          }
                        }
                      }}
                      className={`group border block border-subtle hover:border-ai/40 dark:hover:border-ai/45 bg-canvas/35 hover:bg-ai/2 dark:hover:bg-ai/2 p-6 rounded-[12px] cursor-pointer transition-all hover:-translate-y-1 text-center h-full flex flex-col justify-between ${dragActiveDirect ? 'border-ai bg-ai/5 ring-2 ring-ai/20' : ''
                        }`}
                    >
                      <div>
                        <div className="w-12 h-12 bg-surface border border-subtle text-ai rounded-lg flex items-center justify-center mx-auto mb-4 shadow-sm group-hover:scale-105 group-hover:bg-ai-action group-hover:text-on-ai-action transition-all duration-300">
                          <Upload className="w-5 h-5 stroke-[1.75]" />
                        </div>
                        <h4 className="font-bold text-text text-sm font-display mb-2">
                          {t('dashboard.cvs.import.pdfTitle')}
                        </h4>
                        <p className="text-[11px] text-text-muted font-light font-sans leading-relaxed">
                          {dragActiveDirect ? (language === 'es' ? '¡Suelta tu PDF aquí!' : 'Drop your PDF here!') : t('dashboard.cvs.import.pdfDesc')}
                        </p>
                      </div>
                      <span className="text-[11px] font-bold text-ai mt-4 inline-flex items-center justify-center gap-1 font-display">
                        {t('dashboard.cvs.import.startCta')} <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-1" />
                      </span>
                    </label>
                  </div>

                  {/* Tarjeta Pegar Texto */}
                  <div
                    onClick={() => { setOnboardingMode('text'); setImportError(null); }}
                    className="group border border-subtle hover:border-ai/40 dark:hover:border-ai/45 bg-canvas/35 hover:bg-ai/2 dark:hover:bg-ai/2 p-6 rounded-[12px] cursor-pointer transition-all hover:-translate-y-1 text-center flex flex-col justify-between"
                  >
                    <div>
                      <div className="w-12 h-12 bg-surface border border-subtle text-ai rounded-lg flex items-center justify-center mx-auto mb-4 shadow-sm group-hover:scale-105 group-hover:bg-ai-action group-hover:text-on-ai-action transition-all duration-300">
                        <Clipboard className="w-5 h-5 stroke-[1.75]" />
                      </div>
                      <h4 className="font-bold text-text text-sm font-display mb-2">
                        {t('dashboard.cvs.import.pasteTitle')}
                      </h4>
                      <p className="text-[11px] text-text-muted font-light font-sans leading-relaxed">
                        {t('dashboard.cvs.import.pasteDesc')}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-ai mt-4 inline-flex items-center justify-center gap-1 font-display">
                      {t('dashboard.cvs.import.startCta')} <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-1" />
                    </span>
                  </div>
                </div>
              )}

              {onboardingMode === 'pdf' && (
                /* 2. Drag & Drop PDF Dropzone */
                <form onSubmit={handleImportSubmit} className="max-w-2xl mx-auto space-y-5">
                  <div
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-[12px] p-10 text-center transition-all ${dragActive
                        ? 'border-ai bg-ai/5'
                        : selectedFile
                          ? 'border-emerald-500/40 bg-emerald-500/[0.02]'
                          : 'border-subtle bg-canvas/25 hover:border-ai/30'
                      }`}
                  >
                    <input
                      type="file"
                      id="pdf-upload"
                      accept=".pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    {selectedFile ? (
                      <div className="space-y-3">
                        <div className="w-12 h-12 bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-500 rounded-xl flex items-center justify-center mx-auto shadow-sm">
                          <FileText className="w-6 h-6 stroke-[1.75]" />
                        </div>
                        <div>
                          <span className="text-[10px] text-text-muted font-bold uppercase block">{t('dashboard.cvs.import.pdfSelected')}</span>
                          <span className="text-xs font-bold text-text block mt-0.5 max-w-sm mx-auto truncate font-mono">{selectedFile.name}</span>
                          <span className="text-[10px] text-text-muted block mt-0.5">{(selectedFile.size / 1024).toFixed(1)} KB</span>
                        </div>
                      </div>
                    ) : (
                      <label htmlFor="pdf-upload" className="cursor-pointer space-y-3 block">
                        <div className="w-12 h-12 bg-surface border border-subtle text-ai rounded-xl flex items-center justify-center mx-auto shadow-sm hover:scale-105 transition-transform duration-300">
                          <Upload className="w-5 h-5 stroke-[1.75]" />
                        </div>
                        <p className="text-xs font-semibold text-text-muted dark:text-text">
                          {dragActive ? t('dashboard.cvs.import.pdfZoneActive') : t('dashboard.cvs.import.pdfDesc')}
                        </p>
                      </label>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-subtle pt-4">
                    <button
                      type="button"
                      onClick={() => { setOnboardingMode('select'); setSelectedFile(null); setImportError(null); }}
                      className="px-4 py-2.5 text-xs font-semibold text-text-muted hover:text-text dark:hover:text-white transition-colors"
                    >
                      {t('dashboard.cvs.import.cancelCta')}
                    </button>
                    {selectedFile && (
                      <button
                        type="submit"
                        className="px-5 py-2.5 text-xs font-bold text-on-ai-action bg-ai-action hover:bg-ai-hover rounded-[8px] shadow-sm flex items-center gap-1.5 transition-all font-display hover:-translate-y-0.5"
                      >
                        <Sparkles className="w-4 h-4 animate-pulse stroke-[1.75]" />
                        {t('dashboard.cvs.import.submitCta')}
                      </button>
                    )}
                  </div>
                </form>
              )}

              {onboardingMode === 'text' && (
                /* 3. Textarea Input para pegar texto */
                <form onSubmit={handleImportSubmit} className="max-w-2xl mx-auto space-y-4">
                  <div className="space-y-1.5">
                    <textarea
                      required
                      rows={10}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      placeholder={t('dashboard.cvs.import.textareaPlaceholder')}
                      className="w-full bg-canvas border border-control dark:border-white/10 rounded-[8px] px-3.5 py-2.5 text-xs text-text placeholder-text-muted focus:outline-none focus:border-ai dark:focus:border-ai transition-all resize-none font-sans leading-relaxed"
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-subtle pt-4">
                    <button
                      type="button"
                      onClick={() => { setOnboardingMode('select'); setPastedText(''); setImportError(null); }}
                      className="px-4 py-2.5 text-xs font-semibold text-text-muted hover:text-text dark:hover:text-white transition-colors"
                    >
                      {t('dashboard.cvs.import.cancelCta')}
                    </button>
                    <Button
                      type="submit"
                      variant="ai"
                      size="sm"
                      disabled={!pastedText.trim()}
                    >
                      <Sparkles className="w-4 h-4 stroke-[1.75]" />
                      {t('dashboard.cvs.import.submitCta')}
                    </Button>
                  </div>
                </form>
              )}

              {onboardingMode === 'select' && (
                /* 4. Opción secundaria de creación rápida (Crear en Blanco) */
                <div className="mt-10 border-t border-subtle pt-8 text-center">
                  <span className="text-[10px] text-text-muted font-bold uppercase tracking-wider block mb-4">
                    {t('dashboard.cvs.import.orBlank')}
                  </span>
                  <form onSubmit={handleCreateQuick} className="flex flex-col sm:flex-row gap-2 justify-center items-stretch sm:items-center max-w-md mx-auto">
                    <input
                      type="text"
                      required
                      value={newCvTitle}
                      onChange={(e) => setNewCvTitle(e.target.value)}
                      placeholder={t('dashboard.cvs.import.blankPlaceholder')}
                      className="bg-canvas border border-control rounded-[8px] px-4 py-2.5 text-xs text-text placeholder-text-muted focus:outline-none focus:border-ai dark:focus:border-ai transition-all flex-1"
                      disabled={createLoading}
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      size="sm"
                      disabled={createLoading}
                      loading={createLoading}
                      className="shrink-0"
                    >
                      {!createLoading && <Plus className="w-4 h-4 stroke-[1.75]" />}
                      {t('dashboard.cvs.import.blankCta')}
                    </Button>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>
      ) : filteredCvs.length === 0 ? (
        <div className="bg-surface border border-subtle rounded-[12px] p-10 text-center shadow-card">
          <p role="status" className="text-sm text-text-muted">{t('dashboard.cvs.noResults')}</p>
          <button type="button" onClick={clearLibraryFilters} className="btn-raised btn-raised--secondary mt-3">{language === 'es' ? 'Limpiar filtros' : 'Clear filters'}</button>
        </div>
      ) : (
        <>
        <div className={viewMode === 'cards' ? 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4' : 'hidden'}>
          {viewMode === 'cards' && visibleCvs.map((cv) => (
            <CvCard
              key={cv.id}
              cv={cv}
              target={targetByCvId.get(cv.id)}
              isGuest={isGuest}
              guestCanDownload={guestCanDownload}
              onGuestDownloadConsumed={() => setGuestCanDownload(false)}
              isPending={isPending}
              onPreview={openPreview}
              onSetPrincipal={handleMarkAsPrincipal}
              onRename={handleRename}
              onDuplicate={handleDuplicate}
              onDelete={triggerDelete}
            />
          ))}
        </div>
        {viewMode === 'table' && <div role="region" aria-label={language === 'es' ? 'Tabla de CVs' : 'CV table'} className="rounded-xl border border-subtle bg-surface">
          <table role="table" className="block w-full table-fixed text-left text-sm lg:table">
            <caption className="sr-only">{language === 'es' ? 'Biblioteca de currículums' : 'CV library'}</caption>
            <thead className="hidden bg-surface-muted text-text-muted lg:table-header-group"><tr>{(language === 'es' ? ['Currículum', 'Empresa / Puesto', 'Actualizado', 'Acciones'] : ['CV', 'Company / Role', 'Updated', 'Actions']).map((label, index) => <th key={label} scope="col" className={`px-4 py-3 font-semibold ${['w-[36%]', 'w-[32%]', 'w-[16%]', 'w-[16%]'][index]}`}>{label}</th>)}</tr></thead>
            <tbody role="rowgroup" className="block lg:table-row-group">{visibleCvs.map(cv => <CvCard key={cv.id} compact cv={cv} target={targetByCvId.get(cv.id)} isGuest={isGuest} guestCanDownload={guestCanDownload} onGuestDownloadConsumed={() => setGuestCanDownload(false)} isPending={isPending} onPreview={openPreview} onSetPrincipal={handleMarkAsPrincipal} onRename={handleRename} onDuplicate={handleDuplicate} onDelete={triggerDelete} />)}</tbody>
          </table>
        </div>}
        <nav aria-label={language === 'es' ? 'Páginas de CVs' : 'CV pages'} className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-text-muted">
          <p role="status">{(currentLibraryPage - 1) * pageSize + 1}–{Math.min(currentLibraryPage * pageSize, filteredCvs.length)} {language === 'es' ? 'de' : 'of'} {filteredCvs.length} CVs</p>
          <div className="flex items-center gap-2"><button type="button" className="btn-raised btn-raised--ghost" disabled={currentLibraryPage <= 1} onClick={() => setLibraryPage(currentLibraryPage - 1)} aria-label={language === 'es' ? 'Página anterior' : 'Previous page'}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button><span>{currentLibraryPage} / {totalLibraryPages}</span><button type="button" className="btn-raised btn-raised--ghost" disabled={currentLibraryPage >= totalLibraryPages} onClick={() => setLibraryPage(currentLibraryPage + 1)} aria-label={language === 'es' ? 'Página siguiente' : 'Next page'}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button></div>
        </nav>
        </>
      )}

      {/* Cajón Lateral / Modal de Optimización por IA */}
      {isAiOpen && (
        <ModalScrim>
          <div ref={aiDialogRef} role="dialog" aria-modal="true" aria-labelledby="ai-offer-dialog-title"
            onKeyDown={event => {
              if (event.key === 'Escape' && !aiLoading) { event.preventDefault(); setIsAiOpen(false); }
              if (event.key !== 'Tab') return;
              const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),summary'))
                .filter(element => element.getBoundingClientRect().height > 0);
              const first = controls[0]; const last = controls[controls.length - 1];
              if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
              else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }}
            className="w-full max-w-2xl bg-surface border border-subtle rounded-2xl max-h-[90vh] p-6 md:p-8 flex flex-col justify-between shadow-dialog relative overflow-hidden">

            {/* Adornos visuales de fondo */}
            <div className="absolute top-[-10%] right-[-10%] w-72 h-72 bg-ai/3 dark:bg-ai/5 rounded-full filter blur-3xl pointer-events-none" />
            <div className="absolute bottom-[-10%] left-[-10%] w-72 h-72 bg-ai/3 dark:bg-ai/5 rounded-full filter blur-3xl pointer-events-none" />

            <div className="flex justify-between items-start mb-6 shrink-0 relative z-10">
              <div>
                <h3 id="ai-offer-dialog-title" className="text-lg font-bold text-text flex items-center gap-2 font-display">
                  <Sparkles className="w-5 h-5 text-ai animate-pulse stroke-[1.75]" />
                  {t('dashboard.modal.ai.title')}
                </h3>
                <p className="text-xs text-text-muted mt-1 font-sans">
                  {t('dashboard.modal.ai.desc')}<strong className="text-ai font-semibold">{principalCv?.title}</strong>.
                </p>
              </div>
              <button
                type="button"
                aria-label={t('dashboard.modal.ai.close')}
                onClick={() => !aiLoading && setIsAiOpen(false)}
                className="min-h-11 min-w-11 text-text-muted hover:text-text dark:hover:text-white p-1 rounded-[8px] hover:bg-canvas dark:hover:bg-canvas/45 transition-all disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                disabled={aiLoading}
              >
                <X className="w-5 h-5 stroke-[1.75]" />
              </button>
            </div>

            {aiLoading ? (
              /* Loader Premium en Proceso */
              <div className="flex-1 flex flex-col items-center justify-center relative z-10 text-center px-4">
                <div className="relative mb-6">
                  <div className="w-20 h-20 rounded-full border border-ai/20 flex items-center justify-center bg-ai/5 shadow-sm">
                    <RefreshCw className="w-8 h-8 text-ai animate-spin stroke-[1.75]" />
                  </div>
                  <div className="absolute inset-0 w-20 h-20 rounded-full border-t border-ai animate-ping opacity-30" />
                </div>
                <h4 className="text-sm font-bold text-text mb-2 font-display">{t('dashboard.modal.ai.building')}</h4>
                <p className="text-xs text-text-muted font-light max-w-sm h-12 flex items-center justify-center animate-pulse font-sans">
                  {aiStep}
                </p>
              </div>
            ) : (
              /* Formulario */
              <div className="flex-1 overflow-y-auto pr-1 relative z-10 space-y-4 py-2 scrollbar-custom">
                {aiError && (
                  <div className="p-3.5 bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-450 text-xs rounded-[8px] font-medium font-sans">
                    {aiError}
                  </div>
                )}

                <UsagePanel compact />
                {!isPremium && <UpgradePaywall source="adapt-dialog" compact />}

                <form onSubmit={handleAiOptimize} className="space-y-4">
                  <OfferUrlImport value={importedOffer} onChange={setImportedOffer} disabled={aiLoading} extensionStoreUrl={extensionStoreUrl} />

                  <p className="text-sm text-text-muted">{t('variants.generationHelp')}</p>

                  <div className="flex items-center gap-3 bg-canvas/30 p-4 rounded-[8px] border border-subtle">
                    <input
                      type="checkbox"
                      id="addToApplications"
                      checked={aiFormData.addToApplications === 'true'}
                      onChange={(e) => setAiFormData(prev => ({ ...prev, addToApplications: e.target.checked ? 'true' : 'false' }))}
                      className="rounded bg-canvas border-control dark:border-white/20 text-ai focus:ring-ai/20 w-4 h-4 cursor-pointer accent-ai"
                    />
                    <div className="flex flex-col">
                      <label htmlFor="addToApplications" className="text-xs font-bold text-text-muted dark:text-text cursor-pointer select-none flex items-center gap-1.5 font-display">
                        <Briefcase className="w-3.5 h-3.5 text-text-muted stroke-[1.75]" />
                        {t('dashboard.modal.ai.applications')}
                      </label>
                      <span className="text-[10px] text-text-muted font-light mt-0.5 font-sans">
                        {t('dashboard.modal.ai.applicationsDesc')}
                      </span>
                    </div>
                  </div>

                </form>
              </div>
            )}

            {/* Footer */}
            <div className="flex justify-end gap-3 pt-4 border-t border-subtle shrink-0 relative z-10 font-display">
              <button
                type="button"
                onClick={() => setIsAiOpen(false)}
                className="px-4 py-2.5 text-sm font-semibold text-text-muted hover:text-text dark:hover:text-white transition-colors disabled:opacity-50"
                disabled={aiLoading}
              >
                {t('dashboard.modal.ai.close')}
              </button>
              {!aiLoading && (
                <Button type="submit" variant="ai" onClick={handleAiOptimize} disabled={!importedOffer}>
                  <Sparkles className="w-4 h-4 stroke-[1.75]" />
                  {t('dashboard.modal.ai.start')}
                </Button>
              )}
            </div>
          </div>
        </ModalScrim>
      )}

      {/* AlertModal para advertencia de falta de CV Principal */}
      <AlertModal
        isOpen={isAlertOpen}
        onClose={() => setIsAlertOpen(false)}
        title={t('dashboard.alert.primary.title')}
        message={t('dashboard.alert.primary.msg')}
        type="warning"
        confirmLabel={t('common.understood')}
      />

      {/* AlertModal para confirmación de borrado */}
      <AlertModal
        isOpen={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setCvToDelete(null);
        }}
        title={t('dashboard.alert.delete.title')}
        message={t('dashboard.alert.delete.msg')}
        type="danger"
        confirmLabel={t('dashboard.alert.delete.confirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={handleConfirmDelete}
      />

      {/* Modal para crear un CV en blanco */}
      {isCreateOpen && (
        <ModalScrim
          role="dialog"
          aria-modal="true"
          aria-label={t('dashboard.cvs.create')}
          onClick={(event) => {
            if (event.target === event.currentTarget && !createLoading) setIsCreateOpen(false);
          }}
        >
          <div className="w-full max-w-md bg-surface border border-subtle rounded-2xl shadow-dialog p-6 relative overflow-hidden">
            <div className="absolute top-[-20%] right-[-20%] w-56 h-56 bg-ai/5 rounded-full filter blur-3xl pointer-events-none" />

            <div className="relative z-10">
              <div className="flex items-start justify-between gap-4 mb-5">
                <div>
                  <h3 className="text-lg font-bold text-text font-display">
                    {t('dashboard.cvs.create')}
                  </h3>
                  <p className="text-xs text-text-muted mt-1 font-sans">
                    {t('dashboard.cvs.subtitle')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={createLoading}
                  aria-label={t('common.close')}
                  className="p-1.5 rounded-[8px] border border-subtle bg-canvas text-text-muted hover:text-text transition-colors disabled:opacity-50"
                >
                  <X className="w-4 h-4 stroke-[1.75]" />
                </button>
              </div>

              <form onSubmit={handleCreateQuick} className="space-y-4">
                <input
                  autoFocus
                  type="text"
                  required
                  maxLength={120}
                  value={newCvTitle}
                  onChange={(e) => setNewCvTitle(e.target.value)}
                  placeholder={t('dashboard.cvs.placeholder')}
                  className="w-full bg-canvas border border-control rounded-[8px] px-4 py-2.5 text-sm text-text placeholder-text-muted focus:outline-none focus:border-ai transition-colors"
                  disabled={createLoading}
                />
                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(false)}
                    disabled={createLoading}
                    className="px-4 py-2.5 text-sm font-semibold text-text-muted hover:text-text transition-colors disabled:opacity-50"
                  >
                    {t('common.cancel')}
                  </button>
                  <Button
                    type="submit"
                    disabled={createLoading || !newCvTitle.trim()}
                    loading={createLoading}
                  >
                    {!createLoading && <Plus className="w-4 h-4 stroke-[1.75]" />}
                    {t('dashboard.cvs.create')}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </ModalScrim>
      )}

      {previewCv && <CvQuickPreviewModal cv={previewCv} trigger={previewTrigger.current} onClose={closePreview} />}
    </div>
  );
}
