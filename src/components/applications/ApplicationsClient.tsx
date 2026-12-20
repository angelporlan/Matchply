"use client";

import { useMemo, useState, useEffect, useDeferredValue, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import NextLink from 'next/link';
import dynamic from 'next/dynamic';
import { JobOffer } from '@/db/schema';
import { CvListItem, ApplicationSummary, CompanyLookupItem } from '@/lib/job-offer-queries';
import CompanyLookupInput from '@/components/companies/CompanyLookupInput';
import ApplicationsTable from './ApplicationsTable';
import LinkedInExtensionGuide from './LinkedInExtensionGuide';
import ApplicationViewsMenu, { type ApplicationViewOption } from './ApplicationViewsMenu';
import { setRowsFavoriteAction } from '@/app/dashboard/applications/crm-actions';
import { RecordFeedback, type RecordNotice } from '@/components/crm/RecordFeedback';
import { CrmPagination } from '@/components/crm/CrmControls';
import ApplicationColumnHeaderMenu from './ApplicationColumnHeaderMenu';
import ApplicationColumnsMenu from './ApplicationColumnsMenu';
import { ApplicationBulkStatusSelect, APPLICATION_STATUS_STYLES, ApplicationStatusIcon } from './ApplicationStatusSelect';
import AlertModal from '@/components/ui/AlertModal';
import { Button } from '@/components/ui/Button';
import { ModalScrim } from '@/components/ui/ModalScrim';
import { createJobOffer, updateJobOfferStatus, deleteJobOffer, getOwnedJobOffer } from '@/app/dashboard/applications/actions';
import { queryApplicationIdsAction, queryApplicationsAction, querySelectedApplicationsAction } from '@/app/dashboard/applications/query-actions';
import { createApplicationView, deleteApplicationView, setDefaultApplicationView, updateApplicationView } from '@/app/dashboard/applications/view-actions';
import { replaceUrlQuery } from '@/lib/client-url';
import { EXPORT_OFFER_ID_LIMIT } from '@/lib/application-filter-bounds';
import { reportPlanRestriction } from '@/lib/plan-presentation';
import {
  APPLICATION_COLUMN_IDS,
  DEFAULT_VIEW_CONFIG,
  SYSTEM_VIEWS,
  normalizeViewConfig,
  viewConfigsEqual,
  type ApplicationColumnFilter,
  type ApplicationColumnId,
  type ApplicationColumnWidth,
  type ApplicationColumnWidths,
  type ApplicationGrouping,
  type ApplicationSortDirection,
  type ApplicationSortKey,
  type ApplicationSortState,
  type ApplicationStatus,
  type ApplicationQuickCounts,
  type ApplicationViewConfig,
  type ApplicationViewFilters,
} from '@/lib/application-views';
import { ArrowDownWideNarrow, Plus, X, Briefcase, Building2, Link, FileText, CheckCircle2, Info, Search, ChevronLeft, ChevronRight, CalendarClock, Sparkles, Download, Star, Filter } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { useAiPromptDebug } from '@/components/ai/AiPromptDebugContext';
import { OfferDetailsModalSkeleton } from '@/components/skeletons';

const CurateWithAiModal = dynamic(() => import('./CurateWithAiModal'), { ssr: false });
const DiscoverOffersModal = dynamic(() => import('./DiscoverOffersModal'), { ssr: false });
const JobOfferDetailsModal = dynamic(() => import('./JobOfferDetailsModal'), { ssr: false });
const ExportApplicationsModal = dynamic(() => import('./ExportApplicationsModal'), { ssr: false });

function hydrateOffers(items: ApplicationSummary[]): ApplicationSummary[] {
  return items.map((offer) => ({
    ...offer,
    createdAt: new Date(offer.createdAt),
    updatedAt: new Date(offer.updatedAt),
    nextFollowupDate: offer.nextFollowupDate ? new Date(offer.nextFollowupDate) : null,
    status: offer.status.startsWith('archived:') ? 'archived' : offer.status,
  }));
}

interface SavedApplicationView {
  id: string;
  name: string;
  isDefault: boolean;
  config: ApplicationViewConfig;
}

interface ApplicationsClientProps {
  offers: ApplicationSummary[];
  filteredTotal: number;
  quickCounts: ApplicationQuickCounts;
  userCvs: CvListItem[];
  companies: CompanyLookupItem[];
  savedViews: SavedApplicationView[];
  initialViewId: string;
  initialCompanyId?: string;
  extensionStoreUrl: string | null;
}

export default function ApplicationsClient({
  offers: rawOffers,
  filteredTotal: initialFilteredTotal,
  quickCounts: initialQuickCounts,
  userCvs,
  companies,
  savedViews: initialSavedViews,
  initialViewId,
  initialCompanyId,
  extensionStoreUrl,
}: ApplicationsClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t, language } = useLanguage();
  const { inspectOrExecutePrompt } = useAiPromptDebug();
  const offers = useMemo(() => {
    const icons = new Map(companies.map((company) => [company.id, company.iconHash]));
    return rawOffers.map((offer) => ({
      ...offer,
      companyIconHash: offer.companyId ? icons.get(offer.companyId) ?? null : null,
    }));
  }, [rawOffers, companies]);

  const initialConfig = (() => {
    const saved = initialSavedViews.find((view) => view.id === initialViewId);
    if (saved) return saved.config;
    const system = SYSTEM_VIEWS.find((view) => view.id === initialViewId);
    return system ? system.config : DEFAULT_VIEW_CONFIG;
  })();

  const [savedViews, setSavedViews] = useState<SavedApplicationView[]>(initialSavedViews);
  const [activeViewId, setActiveViewId] = useState(initialViewId);
  const [columns, setColumns] = useState<ApplicationColumnId[]>(initialConfig.columns);
  const [sort, setSort] = useState<ApplicationSortState>(initialConfig.sort);
  const [grouping, setGrouping] = useState<ApplicationGrouping | null>(initialConfig.grouping);
  const [columnFilters, setColumnFilters] = useState<ApplicationColumnFilter[]>(() => {
    const filters = initialConfig.filters.columnFilters ?? [];
    if (!initialCompanyId) return filters;
    return [
      ...filters.filter((filter) => filter.column !== 'company'),
      { column: 'company', operator: 'in', value: '', values: [initialCompanyId] },
    ];
  });
  const [columnWidths, setColumnWidths] = useState<ApplicationColumnWidths>(initialConfig.columnWidths);
  const [actionsIndex, setActionsIndex] = useState<number | null>(initialConfig.actionsIndex);
  const [pageSize, setPageSize] = useState(initialConfig.pageSize);
  const [statusFilter, setStatusFilter] = useState<string>(initialConfig.filters.status || 'all');
  const [excludedStatuses, setExcludedStatuses] = useState<ApplicationStatus[]>(initialConfig.filters.excludedStatuses ?? []);
  const [followupFilter, setFollowupFilter] = useState<'all' | 'withDate' | 'overdue'>(initialConfig.filters.followup || 'all');
  const [page, setPage] = useState(1);
  const [favoritesOnly, setFavoritesOnly] = useState(!!initialConfig.filters.favoritesOnly);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pendingFavoriteIds, setPendingFavoriteIds] = useState<Set<string>>(new Set());
  const [favoriteReload, setFavoriteReload] = useState(0);
  const favoriteBusy = useRef(false);
  const favoriteEpoch = useRef(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingStatusIds, setPendingStatusIds] = useState<string[]>([]);
  const statusBusy = useRef(false);
  const [statusNotice, setStatusNotice] = useState<RecordNotice | null>(null);
  const [isSavingView, setIsSavingView] = useState(false);
  const [offerToDelete, setOfferToDelete] = useState<ApplicationSummary | null>(null);
  const [isDeletingOffer, setIsDeletingOffer] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedOfferForDetails, setSelectedOfferForDetails] = useState<JobOffer | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState(initialConfig.filters.search || '');
  const deferredSearch = useDeferredValue(searchQuery);
  const [cvFilter, setCvFilter] = useState<'all' | 'linked' | 'unlinked'>(initialConfig.filters.cv || 'all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7days' | 'custom'>(initialConfig.filters.date || 'all');
  const [startDate, setStartDate] = useState(initialConfig.filters.startDate || '');
  const [endDate, setEndDate] = useState(initialConfig.filters.endDate || '');
  const [isCurateModalOpen, setIsCurateModalOpen] = useState(false);
  const [isPreparingMatch, setIsPreparingMatch] = useState(false);
  const [curateTargetOffers, setCurateTargetOffers] = useState<ApplicationSummary[] | null>(null);
  const [curationToast, setCurationToast] = useState<{ message: string; type: 'success' | 'info' } | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isDiscoveryModalOpen, setIsDiscoveryModalOpen] = useState(false);
  const [discoveryMounted, setDiscoveryMounted] = useState(false);


  // Vistas guardadas, columnas y orden de la tabla
  const viewOptions = useMemo<ApplicationViewOption[]>(() => [
    ...SYSTEM_VIEWS.map((view) => ({ id: view.id, name: t(view.nameKey), isDefault: false, isSystem: true })),
    ...savedViews.map((view) => ({ id: view.id, name: view.name, isDefault: view.isDefault, isSystem: false })),
  ], [savedViews, t]);

  const activeViewConfig = useMemo<ApplicationViewConfig>(() => {
    const system = SYSTEM_VIEWS.find((view) => view.id === activeViewId);
    if (system) return system.config;
    return savedViews.find((view) => view.id === activeViewId)?.config || DEFAULT_VIEW_CONFIG;
  }, [activeViewId, savedViews]);

  const activeViewOption = viewOptions.find((view) => view.id === activeViewId);

  const viewFilters = useMemo<ApplicationViewFilters>(() => ({
    favoritesOnly,
    search: deferredSearch,
    status: statusFilter,
    cv: cvFilter,
    date: dateFilter,
    startDate,
    endDate,
    followup: followupFilter,
    columnFilters,
    excludedStatuses,
  }), [favoritesOnly, deferredSearch, statusFilter, cvFilter, dateFilter, startDate, endDate, followupFilter, columnFilters, excludedStatuses]);

  const currentConfig = useMemo<ApplicationViewConfig>(() => normalizeViewConfig({
    columns,
    filters: viewFilters,
    sort,
    pageSize,
    grouping,
    columnWidths,
    actionsIndex,
  }), [columns, viewFilters, sort, pageSize, grouping, columnWidths, actionsIndex]);

  const isDirty = useMemo(
    () => !viewConfigsEqual(currentConfig, normalizeViewConfig(activeViewConfig)),
    [currentConfig, activeViewConfig],
  );

  const resetPageAndSelection = () => {
    setPage(1);
    setSelectedIds(new Set());
  };

  const applyViewConfig = (viewConfig: ApplicationViewConfig) => {
    const normalized = normalizeViewConfig(viewConfig);
    setFavoritesOnly(!!normalized.filters.favoritesOnly);
    setColumns(normalized.columns);
    setSort(normalized.sort);
    setGrouping(normalized.grouping);
    setColumnFilters(normalized.filters.columnFilters ?? []);
    setColumnWidths(normalized.columnWidths);
    setActionsIndex(normalized.actionsIndex);
    setPageSize(normalized.pageSize);
    setStatusFilter(normalized.filters.status || 'all');
    setExcludedStatuses(normalized.filters.excludedStatuses ?? []);
    setFollowupFilter(normalized.filters.followup || 'all');
    setSearchQuery(normalized.filters.search || '');
    setCvFilter(normalized.filters.cv || 'all');
    setDateFilter(normalized.filters.date || 'all');
    setStartDate(normalized.filters.startDate || '');
    setEndDate(normalized.filters.endDate || '');
    resetPageAndSelection();
  };

  const syncUrl = (patch: { view?: string }) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('layout');
    if (patch.view) params.set('view', patch.view);
    replaceUrlQuery(pathname, params);
  };

  const handleSelectView = (id: string, sync = true) => {
    const system = SYSTEM_VIEWS.find((view) => view.id === id);
    const saved = savedViews.find((view) => view.id === id);
    const viewConfig = system?.config || saved?.config;
    if (!viewConfig) return;
    applyViewConfig(viewConfig);
    setActiveViewId(id);
    try {
      window.localStorage.setItem('applications.view', id);
      document.cookie = `applications_view=${id}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}
    if (sync) syncUrl({ view: id });
  };

  useEffect(() => {
    const urlView = searchParams.get('view');
    if (urlView && urlView !== activeViewId) {
      handleSelectView(urlView, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!searchParams.get('view')) {
      try {
        const storedView = window.localStorage.getItem('applications.view');
        if (
          storedView &&
          storedView !== activeViewId &&
          (savedViews.some((v) => v.id === storedView) || SYSTEM_VIEWS.some((v) => v.id === storedView))
        ) {
          handleSelectView(storedView, true);
        } else if (activeViewId) {
          window.localStorage.setItem('applications.view', activeViewId);
          document.cookie = `applications_view=${activeViewId}; path=/; max-age=31536000; SameSite=Lax`;
        }
      } catch {}
    } else {
      const urlView = searchParams.get('view');
      if (urlView) {
        try {
          window.localStorage.setItem('applications.view', urlView);
          document.cookie = `applications_view=${urlView}; path=/; max-age=31536000; SameSite=Lax`;
        } catch {}
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showToast = (message: string, type: 'success' | 'info' = 'success') => {
    setCurationToast({ message, type });
    setTimeout(() => setCurationToast(null), 5000);
  };

  const handleSaveView = async () => {
    if (activeViewOption?.isSystem) return;
    setIsSavingView(true);
    const result = await updateApplicationView(activeViewId, { config: currentConfig });
    setIsSavingView(false);
    if (result.error || !result.view) {
      showToast(t('applications.views.toasts.error'), 'info');
      return;
    }
    setSavedViews((prev) => prev.map((view) => view.id === result.view!.id
      ? { ...view, name: result.view!.name, config: normalizeViewConfig(result.view!.config) }
      : view));
    showToast(t('applications.views.toasts.saved'));
  };

  const handleSaveViewAs = async (name: string) => {
    setIsSavingView(true);
    const result = await createApplicationView(name, currentConfig);
    setIsSavingView(false);
    if (result.error === 'DUPLICATE_NAME') {
      showToast(t('applications.views.toasts.duplicate'), 'info');
      return;
    }
    if (result.error || !result.view) {
      showToast(t('applications.views.toasts.error'), 'info');
      return;
    }
    const created: SavedApplicationView = {
      id: result.view.id,
      name: result.view.name,
      isDefault: result.view.isDefault,
      config: normalizeViewConfig(result.view.config),
    };
    setSavedViews((prev) => [...prev, created]);
    setActiveViewId(created.id);
    try {
      window.localStorage.setItem('applications.view', created.id);
      document.cookie = `applications_view=${created.id}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}
    syncUrl({ view: created.id });
    showToast(t('applications.views.toasts.saved'));
  };

  const handleRenameView = async (newName: string) => {
    if (activeViewOption?.isSystem) return;
    const cleanName = newName.trim();
    if (!cleanName || cleanName === activeViewOption?.name) return;

    setIsSavingView(true);
    const result = await updateApplicationView(activeViewId, { name: cleanName });
    setIsSavingView(false);

    if (result.error === 'DUPLICATE_NAME') {
      showToast(t('applications.views.toasts.duplicate'), 'info');
      return;
    }
    if (result.error || !result.view) {
      showToast(t('applications.views.toasts.error'), 'info');
      return;
    }
    setSavedViews((prev) => prev.map((view) => view.id === result.view!.id
      ? { ...view, name: result.view!.name }
      : view));
    showToast(t('applications.views.toasts.renamed'));
  };

  const handleSetDefaultView = async () => {
    const result = await setDefaultApplicationView(activeViewId);
    if (result.error) {
      showToast(t('applications.views.toasts.error'), 'info');
      return;
    }
    setSavedViews((prev) => prev.map((view) => ({ ...view, isDefault: view.id === activeViewId })));
    try {
      window.localStorage.setItem('applications.view', activeViewId);
      document.cookie = `applications_view=${activeViewId}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}
    showToast(t('applications.views.toasts.defaultUpdated'));
  };

  const handleDeleteView = async () => {
    if (!window.confirm(t('applications.views.deleteConfirm'))) return;
    const result = await deleteApplicationView(activeViewId);
    if (result.error) {
      showToast(t('applications.views.toasts.error'), 'info');
      return;
    }
    setSavedViews((prev) => prev.filter((view) => view.id !== activeViewId));
    try {
      window.localStorage.removeItem('applications.view');
      document.cookie = 'applications_view=; path=/; max-age=0; SameSite=Lax';
    } catch {}
    handleSelectView('active');
    showToast(t('applications.views.toasts.deleted'));
  };

  const handleRevertView = () => {
    applyViewConfig(activeViewConfig);
  };

  const clearFilters = () => {
    setFavoritesOnly(false);
    setSearchQuery('');
    setCvFilter('all');
    setDateFilter('all');
    setStartDate('');
    setEndDate('');
    setStatusFilter('all');
    setFollowupFilter('all');
    setColumnFilters([]);
    resetPageAndSelection();
  };

  const handleSetSort = (key: ApplicationSortKey, direction: ApplicationSortDirection) => {
    setSort({ key, direction });
    setPage(1);
  };

  const handleSetGrouping = (next: ApplicationGrouping | null) => {
    setGrouping(next);
    resetPageAndSelection();
  };

  const handleSetColumnFilter = (column: ApplicationColumnId, filter: ApplicationColumnFilter | null) => {
    setColumnFilters((prev) => {
      const next = prev.filter((item) => item.column !== column);
      if (filter) next.push(filter);
      return next;
    });
    setPage(1);
  };

  const handleSetColumnWidth = (column: ApplicationColumnId | 'actions', width: ApplicationColumnWidth) => {
    setColumnWidths((prev) => {
      const next = { ...prev };
      if (width === 'auto') delete next[column];
      else next[column] = width;
      return next;
    });
  };

  const handleMoveColumn = (column: ApplicationColumnId, direction: -1 | 1) => {
    setColumns((prev) => {
      const index = prev.indexOf(column);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setPage(1);
  };

  const handleMoveActions = (direction: -1 | 1) => {
    setActionsIndex((prev) => {
      const max = columns.length;
      const current = prev === null ? max : Math.min(Math.max(0, prev), max);
      const next = Math.min(Math.max(0, current + direction), max);
      return next >= max ? null : next;
    });
    setPage(1);
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = async (_ids: string[], checked: boolean) => {
    if (!checked) {
      setSelectedIds(prev => _ids.length ? new Set(Array.from(prev).filter(id => !_ids.includes(id))) : new Set());
      return;
    }
    if (_ids.length) {
      setSelectedIds(prev => { const next = new Set(prev); _ids.forEach(id => checked ? next.add(id) : next.delete(id)); return next; });
      return;
    }
    const result = await queryApplicationIdsAction({ filters: viewFilters, sort });
    if ('error' in result) return;
    setSelectedIds(new Set(result.ids));
    if (result.ids.length > EXPORT_OFFER_ID_LIMIT) {
      showToast(t('applications.table.export.toasts.limit').replace('{limit}', String(EXPORT_OFFER_ID_LIMIT)), 'info');
    }
  };

  const changeStatuses = async (ids: string[], status: string, offer?: ApplicationSummary) => {
    if (statusBusy.current || !ids.length || !status) return;
    statusBusy.current = true;
    setPendingStatusIds(ids);
    setStatusNotice(null);
    const results = await Promise.allSettled(ids.map(id => updateJobOfferStatus(id, status)));
    const failed = ids.filter((_, index) => {
      const result = results[index];
      return result.status === 'rejected' || Boolean(result.value.error);
    });
    const successful = new Set(ids.filter(id => !failed.includes(id)));
    const es = language === 'es';
    if (successful.size) {
      setLocalOffers(previous => previous.map(item =>
        successful.has(item.id) ? { ...item, status, updatedAt: new Date() } : item,
      ));
      setFavoriteReload(count => count + 1);
      router.refresh();
    }
    const label = t(`applications.columns.${status}.title`);
    setStatusNotice({
      id: offer?.id,
      kind: failed.length ? 'error' : 'success',
      message: failed.length
        ? offer
          ? (es ? `No se pudo cambiar el estado de «${offer.title}».` : `Could not update the status of “${offer.title}”.`)
          : (es ? `${successful.size} actualizadas. ${failed.length} pendientes de guardar.` : `${successful.size} updated. ${failed.length} could not be saved.`)
        : offer ? `${offer.title} · ${label}` : t('applications.table.bulkStatusUpdated').replace('{count}', String(successful.size)),
      retry: failed.length ? () => { void changeStatuses(failed, status, offer); } : undefined,
    });
    statusBusy.current = false;
    setPendingStatusIds([]);
    if (!offer) setSelectedIds(current => new Set(Array.from(current).filter(id => !successful.has(id))));
  };

  const handleConfirmDeleteOffer = async () => {
    if (!offerToDelete) return;
    setIsDeletingOffer(true);
    const result = await deleteJobOffer(offerToDelete.id);
    setIsDeletingOffer(false);
    if (result.error) {
      showToast(t('applications.table.deleteError'), 'info');
      return;
    }
    setLocalOffers((prev) => prev.filter((item) => item.id !== offerToDelete.id));
    setOfferToDelete(null);
    showToast(t('applications.table.deleted'));
    setFavoriteReload(count => count + 1);
  };

  const handleCurateSelected = async () => {
    if (selectedIds.size === 0 || isPreparingMatch) return;
    const ids = Array.from(selectedIds);
    setIsPreparingMatch(true);
    try {
      const result = await querySelectedApplicationsAction(ids);
      if ('error' in result) { reportPlanRestriction(result, 'match-batch'); showToast(result.error, 'info'); return; }
      const proceed = await inspectOrExecutePrompt({
        action: 'curate_offers',
        title: `Curar y calcular Match con IA (${result.offers.length} ofertas)`,
        data: { targetThreshold: 65, offerIds: ids },
      });
      if (!proceed) return;
      setCurateTargetOffers(result.offers);
      setIsCurateModalOpen(true);
    } catch { showToast('No se pudieron cargar las ofertas seleccionadas. Vuelve a intentarlo.', 'info'); }
    finally { setIsPreparingMatch(false); }
  };

  const handleOpenDetails = async (offer: ApplicationSummary) => {
    setDetailsLoading(true);
    setSelectedOfferForDetails(null);
    try {
      const result = await getOwnedJobOffer(offer.id);
      if (result.offer) {
        setSelectedOfferForDetails(result.offer);
      }
    } finally {
      setDetailsLoading(false);
    }
  };

  const [localOffers, setLocalOffers] = useState(() => hydrateOffers(offers));
  const [filteredTotal, setFilteredTotal] = useState(initialFilteredTotal);
  const [quickCounts, setQuickCounts] = useState(initialQuickCounts);
  const [listLoading, setListLoading] = useState(false);
  const skipListFetch = useRef(true);

  useEffect(() => {
    setLocalOffers(hydrateOffers(offers));
    setFilteredTotal(initialFilteredTotal);
    setQuickCounts(initialQuickCounts);
  }, [offers, initialFilteredTotal, initialQuickCounts]);

  // Form State
  const [formData, setFormData] = useState({
    title: '',
    company: '',
    url: '',
    platform: 'linkedin',
    description: '',
  });

  const pagination = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    return {
      items: localOffers,
      page: safePage,
      pageSize,
      totalPages,
      total: filteredTotal,
      start,
      end: Math.min(start + localOffers.length, filteredTotal),
    };
  }, [localOffers, filteredTotal, page, pageSize]);

  const noticeInRow = statusNotice?.id && !grouping
    && localOffers.some(offer => offer.id === statusNotice.id);

  const areAllSelectedFavorites = useMemo(() => {
    if (selectedIds.size === 0) return false;
    const selectedList = localOffers.filter(offer => selectedIds.has(offer.id));
    if (selectedList.length === 0) return false;
    return selectedList.every(offer => !!offer.isFavorite);
  }, [localOffers, selectedIds]);

  const hasActiveFilters = favoritesOnly || Boolean(searchQuery.trim()) || cvFilter !== 'all' || dateFilter !== 'all' || statusFilter !== 'all' || followupFilter !== 'all' || columnFilters.length > 0;

  useEffect(() => {
    if (skipListFetch.current) {
      skipListFetch.current = false;
      return;
    }
    let cancelled = false;
    const epoch = favoriteEpoch.current;
    setListLoading(true);
    queryApplicationsAction({
      filters: viewFilters,
      sort,
      page,
      pageSize,
    }).then((result) => {
      if (cancelled || epoch !== favoriteEpoch.current) return;
      if (!('error' in result)) {
        setLocalOffers(hydrateOffers(result.data.items));
        setFilteredTotal(result.data.total);
        setQuickCounts(result.data.quickCounts);
        if (result.data.page !== page) setPage(result.data.page);
      }
      setListLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [viewFilters, sort, page, pageSize, favoriteReload, offers]);

  const handleFavoriteChange = async (ids: string[], value: boolean) => {
    if (!ids.length || favoriteBusy.current) return;
    favoriteBusy.current = true;
    favoriteEpoch.current++;
    setPendingFavoriteIds(new Set(ids));
    const previous = new Map(localOffers.filter(row => ids.includes(row.id)).map(row => [row.id, !!row.isFavorite]));
    setLocalOffers(prev => prev.map(row => ids.includes(row.id) ? { ...row, isFavorite: value } : row));
    try {
      const result = await setRowsFavoriteAction('applications', ids, value);
      if ('error' in result) throw new Error(result.error);
      if (favoritesOnly && !value) setSelectedIds(prev => new Set(Array.from(prev).filter(id => !ids.includes(id))));
    } catch {
      setLocalOffers(prev => prev.map(row => previous.has(row.id) ? { ...row, isFavorite: previous.get(row.id) } : row));
      showToast(t('applications.views.toasts.error'), 'info');
    } finally {
      favoriteBusy.current = false;
      setPendingFavoriteIds(new Set());
      setFavoriteReload(count => count + 1);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!formData.title || !formData.company) {
      setError(t('applications.modal.requiredError'));
      return;
    }

    setLoading(true);
    const result = await createJobOffer(formData);
    setLoading(false);

    if (result.error) {
      setError(result.error);
    } else {
      skipListFetch.current = false;
      const refreshed = await queryApplicationsAction({
        filters: viewFilters,
        sort,
        page: 1,
        pageSize,
      });
      if (!('error' in refreshed)) {
        setLocalOffers(hydrateOffers(refreshed.data.items));
        setFilteredTotal(refreshed.data.total);
        setQuickCounts(refreshed.data.quickCounts);
        setPage(1);
      }
      setIsModalOpen(false);
      setFormData({
        title: '',
        company: '',
        url: '',
        platform: 'linkedin',
        description: '',
      });
    }
  };

  const firstOffer = activeViewId === 'active' && !hasActiveFilters && !isDirty
    && !listLoading && !deferredSearch && quickCounts.all === 0 && filteredTotal === 0 && !localOffers.length;
  const byMatch = sort.key === 'score' && sort.direction === 'desc';
  const actions = (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <Button type="button" onClick={() => { setDiscoveryMounted(true); setIsDiscoveryModalOpen(true); }}>
        <Search className="h-4 w-4 stroke-[1.75]" aria-hidden="true" />
        {t('offerDiscovery.button')}
      </Button>
      <Button type="button" variant="secondary" onClick={() => setIsModalOpen(true)}>
        <Plus className="h-4 w-4 stroke-[1.75]" aria-hidden="true" />
        {t('applications.board.newApplicationBtn')}
      </Button>
    </div>
  );

  return (
    <div className="w-full" aria-busy={listLoading || undefined}>
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-text">
            <Briefcase className="h-6 w-6 stroke-[1.75]" aria-hidden="true" />
            {t('applications.title')}
          </h1>
          {!firstOffer && <p className="mt-1 text-sm text-text-muted">{t('applications.subtitle')}</p>}
        </div>
        {!firstOffer && actions}
      </div>

      {firstOffer && (
        <section className="mb-5 rounded-xl border border-subtle bg-surface p-5 shadow-sm sm:p-8" aria-labelledby="first-offer-title">
          <h2 id="first-offer-title" className="font-display text-xl font-bold text-text">
            {language === 'es' ? 'Encuentra tu primera oferta' : 'Find your first job opening'}
          </h2>
          <p className="mb-5 mt-2 max-w-xl text-sm leading-relaxed text-text-muted">
            {language === 'es'
              ? 'Busca ofertas según tu CV o añade una que ya tengas con su enlace o descripción. Puedes hacerlo sin instalar la extensión.'
              : 'Search for jobs based on your resume or add a job with its link or description. No extension needed.'}
          </p>
          {actions}
          {!userCvs.length && <NextLink href="/dashboard" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">
            {language === 'es' ? 'Añadir mi CV para comparar ofertas' : 'Add my resume to compare jobs'}
          </NextLink>}
        </section>
      )}

      {!firstOffer && (
      <div role="group" aria-label={language === 'es' ? 'Filtros rápidos de candidaturas' : 'Quick application filters'} className="mb-5 flex flex-wrap gap-2">
        {(['all', 'today', 'interested', 'applied', 'interview', 'offer', 'rejected'] as const).map(key => {
          const selected = !columnFilters.some(filter => filter.column === 'status') && (key === 'today' ? dateFilter === 'today' && statusFilter === 'all' : dateFilter === 'all' && statusFilter === key);
          const label = key === 'all' ? (language === 'es' ? 'Activas' : 'Active') : key === 'today' ? (language === 'es' ? 'Ofertas hoy' : 'Added today') : key === 'interested' ? (language === 'es' ? 'Guardadas' : 'Saved') : t(`applications.columns.${key}.title`);
          const style = key === 'all' || key === 'today' ? 'bg-surface-muted text-text border-control' : `${APPLICATION_STATUS_STYLES[key].color} ${APPLICATION_STATUS_STYLES[key].border}`;
          return <button key={key} type="button" aria-pressed={selected} onClick={() => {
            setStatusFilter(key === 'today' ? 'all' : key); setDateFilter(key === 'today' ? 'today' : 'all');
            setStartDate(''); setEndDate(''); setExcludedStatuses(['archived']);
            setColumnFilters(previous => previous.filter(filter => filter.column !== 'status')); resetPageAndSelection();
          }} className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${style} ${selected ? 'ring-2 ring-focus ring-offset-2 ring-offset-canvas' : 'hover:brightness-95 dark:hover:brightness-110'}`}>
            {key === 'today' ? <CalendarClock className="h-4 w-4" aria-hidden="true" /> : key !== 'all' ? <span aria-hidden="true"><ApplicationStatusIcon status={key} className="h-4 w-4" /></span> : null}
            {label}<span className="rounded-full bg-surface px-1.5 py-0.5 text-xs tabular-nums">{quickCounts[key]}</span>
          </button>;
        })}
      </div>
      )}

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <ApplicationViewsMenu
            views={viewOptions}
            activeViewId={activeViewId}
            isDirty={isDirty}
            saving={isSavingView}
            onSelect={handleSelectView}
            onSave={handleSaveView}
            onSaveAs={handleSaveViewAs}
            onRename={handleRenameView}
            onSetDefault={handleSetDefaultView}
            onDelete={handleDeleteView}
            onRevert={handleRevertView}
          />

          {!firstOffer && (
            <button type="button" aria-pressed={byMatch} onClick={() => {
              if (!byMatch && !columns.includes('score')) setColumns(current => [...current, 'score']);
              handleSetSort(byMatch ? 'updatedAt' : 'score', 'desc');
            }} className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${byMatch ? 'border-control bg-surface-muted text-text' : 'border-subtle bg-surface text-text-muted hover:text-text'}`}>
              <ArrowDownWideNarrow className="h-4 w-4 stroke-[1.75]" aria-hidden="true" />
              {language === 'es' ? 'Mejor encaje' : 'Best match'}
            </button>
          )}
          {followupFilter !== 'all' && (
            <button
              type="button"
              onClick={() => {
                setFollowupFilter('all');
                resetPageAndSelection();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border border-amber-500/30 bg-amber-500/10 text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 transition-colors"
            >
              <CalendarClock className="w-3.5 h-3.5 stroke-[1.75]" />
              {t(`applications.filters.followup.${followupFilter}`)}
              <X className="w-3 h-3 stroke-[2]" />
            </button>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center justify-start gap-2 lg:w-auto">
          <LinkedInExtensionGuide storeUrl={extensionStoreUrl} />
          {!firstOffer && <>
          <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)} className="md:hidden inline-flex items-center gap-2 px-3 py-2.5 border border-subtle rounded-[8px] bg-surface text-xs font-bold text-text-muted"><Filter className="w-3.5 h-3.5" />{t('applications.columns.headerMenu.filterBy')}</button>
          <ApplicationColumnsMenu
            visibleColumns={columns}
            onChange={(nextColumns) => {
              setColumns(nextColumns);
              setPage(1);
            }}
          />

          <div className="relative flex-1 basis-full sm:basis-auto sm:w-64 xl:w-72 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-text-muted stroke-[1.75]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              aria-label={t('applications.board.searchPlaceholder')}
              placeholder={t('applications.board.searchPlaceholder')}
              className="w-full bg-canvas border border-control rounded-[8px] pl-10 pr-10 py-3 text-sm text-text placeholder-text-muted focus:outline-none focus:border-ai dark:focus:border-ai transition-all font-sans"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[8px] text-text-muted hover:text-text dark:hover:text-white hover:bg-canvas dark:hover:bg-surface-muted transition-colors"
                aria-label={t('applications.board.clearSearch')}
                title={t('applications.board.clearSearch')}
              >
                <X className="w-3.5 h-3.5 stroke-[1.75]" />
              </button>
            )}
          </div>
          </>}
        </div>
      </div>

      {!firstOffer && filtersOpen && <div className="md:hidden flex flex-wrap gap-3 p-3 mb-3 rounded-[12px] border border-subtle bg-surface">
        <label className="flex gap-2 items-center text-sm text-text"><input type="checkbox" checked={favoritesOnly} onChange={event => { setFavoritesOnly(event.target.checked); resetPageAndSelection(); }} />{t('applications.views.system.favorites')}</label>
        {APPLICATION_COLUMN_IDS.map(column => <ApplicationColumnHeaderMenu key={column} column={column} label={t(`applications.columns.labels.${column}`)} sortable={['title', 'company', 'status', 'score', 'followup', 'createdAt', 'updatedAt'].includes(column)} groupable filterable sort={sort} grouping={grouping} columnFilter={columnFilters.find(filter => filter.column === column)} width={columnWidths[column] || 'auto'} canMoveLeft={false} canMoveRight={false} onSetSort={handleSetSort} onSetGrouping={handleSetGrouping} onSetColumnFilter={filter => handleSetColumnFilter(column, filter)} onSetWidth={width => handleSetColumnWidth(column, width)} onMove={() => {}} lookupOptions={column === 'company' ? companies : undefined} />)}
      </div>}

      <div className="w-full">
          {statusNotice && !noticeInRow && <div className="mb-3"><RecordFeedback notice={statusNotice} /></div>}
          {selectedIds.size > 0 && (
            <div className="mb-3 flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-[12px] border border-ai/20 bg-ai/5 px-4 py-2.5 shadow-sm">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-ai/15 text-ai text-xs font-bold font-display">
                  {selectedIds.size === filteredTotal
                    ? t('applications.table.bulk.allSelected').replace('{count}', String(filteredTotal))
                    : t('applications.table.bulk.selected').replace('{count}', String(selectedIds.size))}
                </span>
                {selectedIds.size < filteredTotal && (
                  <button
                    type="button"
                    onClick={() => void handleToggleAll([], true)}
                    className="text-xs font-semibold text-ai hover:underline underline-offset-2"
                  >
                    {t('applications.table.bulk.selectAllCount').replace('{count}', String(filteredTotal))}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCurateSelected}
                  disabled={isPreparingMatch}
                  aria-busy={isPreparingMatch}
                  className="btn-raised btn-raised--ai btn-raised--sm"
                >
                  <Sparkles className="w-3.5 h-3.5 stroke-[1.75]" />
                  <span>{t('applications.table.bulk.matchWithAi')}</span>
                </button>

                <ApplicationBulkStatusSelect
                  disabled={pendingStatusIds.length > 0}
                  saving={pendingStatusIds.length > 0}
                  onChange={status => void changeStatuses(Array.from(selectedIds), status)}
                />

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pendingFavoriteIds.size > 0}
                  onClick={() => void handleFavoriteChange(Array.from(selectedIds), !areAllSelectedFavorites)}
                  title={areAllSelectedFavorites ? t('applications.table.bulk.removeFavorites') : t('applications.table.bulk.markFavorites')}
                >
                  <Star className={`w-3.5 h-3.5 ${areAllSelectedFavorites ? 'fill-current text-ai' : ''}`} />
                  <span>{areAllSelectedFavorites ? t('applications.table.bulk.unfavorite') : t('applications.table.bulk.favorite')}</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsExportModalOpen(true)}
                  title={t('applications.table.bulk.exportData')}
                >
                  <Download className="w-3.5 h-3.5 stroke-[1.75]" />
                  <span>{t('applications.table.bulk.export')}</span>
                </Button>

                <div className="hidden sm:block h-4 w-px bg-subtle mx-0.5" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  aria-label={t('applications.table.bulk.clear')}
                  title={t('applications.table.bulk.clear')}
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[8px] text-xs font-medium text-text-muted hover:text-text hover:bg-canvas transition-colors"
                >
                  <X className="w-3.5 h-3.5 stroke-[1.75]" />
                  <span className="hidden sm:inline">{t('applications.table.bulk.clear')}</span>
                </button>
              </div>
            </div>
          )}

          {!firstOffer && <ApplicationsTable
            offers={pagination.items}
            allSelectableIds={pagination.items.map(offer => offer.id)}
            pendingFavoriteIds={pendingFavoriteIds}
            onFavoriteChange={(ids, value) => void handleFavoriteChange(ids, value)}
            companies={companies}
            userCvs={userCvs}
            columns={columns}
            sort={sort}
            onSetSort={handleSetSort}
            grouping={grouping}
            onSetGrouping={handleSetGrouping}
            columnFilters={columnFilters}
            onSetColumnFilter={handleSetColumnFilter}
            columnWidths={columnWidths}
            onSetColumnWidth={handleSetColumnWidth}
            onMoveColumn={handleMoveColumn}
            actionsIndex={actionsIndex}
            onMoveActions={handleMoveActions}
            selectedIds={selectedIds}
            onToggleRow={handleToggleRow}
            onToggleAll={handleToggleAll}
            onOpenDetails={handleOpenDetails}
            onDelete={setOfferToDelete}
            onStatusChange={(offer, status) => void changeStatuses([offer.id], status, offer)}
            pendingStatusIds={pendingStatusIds}
            statusNotice={noticeInRow ? statusNotice : null}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearFilters}
            onNewApplication={() => setIsModalOpen(true)}
            attachedFooter={localOffers.length > 0}
          />}

          {localOffers.length > 0 && <CrmPagination total={pagination.total} page={pagination.page} pageSize={pageSize} itemsCount={localOffers.length} onPage={setPage} onPageSize={size => { setPageSize(size); resetPageAndSelection(); }} />}

        </div>

      {/* Modal Premium para crear Candidatura */}
      {isModalOpen && (
        <ModalScrim>
          <div className="relative w-full max-w-lg bg-surface border border-subtle rounded-2xl p-6 md:p-8 shadow-dialog overflow-hidden">
            
            {/* Adornos visuales */}
            <div className="absolute top-0 right-0 w-64 h-64 bg-ai/3 dark:bg-ai/5 rounded-full filter blur-3xl pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-64 h-64 bg-ai/3 dark:bg-ai/5 rounded-full filter blur-3xl pointer-events-none" />

            <div className="flex justify-between items-start mb-6 relative z-10">
              <div>
                <h3 className="text-lg font-bold text-text flex items-center gap-2 font-display">
                  <Briefcase className="w-5 h-5 text-ai stroke-[1.75]" />
                  {t('applications.modal.addTitle')}
                </h3>
                <p className="text-xs text-text-muted mt-1 font-sans">
                  {t('applications.modal.addDesc')}
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-text-muted hover:text-text dark:hover:text-white p-1 rounded-[8px] hover:bg-canvas dark:hover:bg-canvas/45 transition-all"
              >
                <X className="w-5 h-5 stroke-[1.75]" />
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3.5 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs rounded-[8px] font-medium font-sans">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 relative z-10">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-text-muted dark:text-text flex items-center gap-1.5 font-display">
                    <FileText className="w-3.5 h-3.5 text-text-muted stroke-[1.75]" />
                    {t('applications.modal.jobField')}
                  </label>
                  <input
                    type="text"
                    name="title"
                    required
                    value={formData.title}
                    onChange={handleInputChange}
                    placeholder={t('applications.modal.jobPlaceholder')}
                    className="w-full bg-canvas border border-control rounded-[8px] px-3.5 py-2.5 text-sm text-text placeholder-text-muted focus:outline-none focus:border-ai dark:focus:border-ai transition-all font-sans"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-text-muted dark:text-text flex items-center gap-1.5 font-display">
                    <Building2 className="w-3.5 h-3.5 text-text-muted stroke-[1.75]" />
                    {t('applications.modal.companyField')}
                  </label>
                  <CompanyLookupInput
                    name="company"
                    required
                    value={formData.company}
                    companies={companies}
                    placeholder={t('applications.modal.companyPlaceholder')}
                    onChange={(company) => setFormData((prev) => ({ ...prev, company }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-text-muted dark:text-text flex items-center gap-1.5 font-display">
                    <Link className="w-3.5 h-3.5 text-text-muted stroke-[1.75]" />
                    {t('applications.modal.linkField')}
                  </label>
                  <input
                    type="url"
                    name="url"
                    value={formData.url}
                    onChange={handleInputChange}
                    placeholder="https://..."
                    className="w-full bg-canvas border border-control rounded-[8px] px-3.5 py-2.5 text-sm text-text placeholder-text-muted focus:outline-none focus:border-ai dark:focus:border-ai transition-all font-sans"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-text-muted dark:text-text font-display">{t('applications.modal.platformField')}</label>
                  <select
                    name="platform"
                    value={formData.platform}
                    onChange={handleInputChange}
                    className="w-full bg-canvas border border-control rounded-[8px] px-3.5 py-2.5 text-sm text-text focus:outline-none focus:border-ai dark:focus:border-ai transition-all cursor-pointer font-sans"
                  >
                    <option value="linkedin">LinkedIn</option>
                    <option value="infojobs">InfoJobs</option>
                    <option value="indeed">Indeed</option>
                    <option value="other">{t('applications.modal.platformOther')}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-text-muted dark:text-text font-display">
                  {t('applications.modal.descField')}
                </label>
                <textarea
                  name="description"
                  value={formData.description}
                  onChange={handleInputChange}
                  rows={4}
                  placeholder={t('applications.modal.descPlaceholder')}
                  className="w-full bg-canvas border border-control rounded-[8px] px-3.5 py-2.5 text-sm text-text placeholder-text-muted focus:outline-none focus:border-ai dark:focus:border-ai transition-all resize-none font-sans"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-subtle font-display">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-semibold text-text-muted hover:text-text dark:hover:text-white transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <Button type="submit" disabled={loading} loading={loading}>
                  {loading ? t('applications.modal.savingBtn') : t('applications.modal.saveBtn')}
                </Button>
              </div>
            </form>
          </div>
        </ModalScrim>
      )}

      {detailsLoading && <OfferDetailsModalSkeleton />}

      {selectedOfferForDetails && (
        <JobOfferDetailsModal
          isOpen={!!selectedOfferForDetails}
          onClose={() => setSelectedOfferForDetails(null)}
          offer={selectedOfferForDetails}
          userCvs={userCvs}
          companies={companies}
        />
      )}

      <AlertModal
        isOpen={Boolean(offerToDelete)}
        onClose={() => setOfferToDelete(null)}
        title={t('applications.table.deleteTitle')}
        message={offerToDelete
          ? t('applications.table.deleteMessage')
            .replace('{title}', offerToDelete.title)
            .replace('{company}', offerToDelete.company)
          : ''}
        type="danger"
        confirmLabel={t('applications.table.deleteConfirm')}
        onConfirm={handleConfirmDeleteOffer}
        isPending={isDeletingOffer}
      />

      {discoveryMounted && <DiscoverOffersModal
        isOpen={isDiscoveryModalOpen}
        onClose={() => setIsDiscoveryModalOpen(false)}
        onCompleted={(result) => {
          setFavoriteReload(count => count + 1);
          router.refresh();
          showToast(result.added.length ? t(result.added.length === 1 ? 'offerDiscovery.completedOne' : 'offerDiscovery.completed', { count: result.added.length }) : t('offerDiscovery.empty'), result.added.length ? 'success' : 'info');
        }}
      />}

      {/* Modal de Curación Inteligente de Candidaturas con IA (Efecto Mazo de Cartas) */}
      <CurateWithAiModal
        isOpen={isCurateModalOpen}
        skipDebugPrompt={true}
        onClose={() => {
          setIsCurateModalOpen(false);
          setCurateTargetOffers(null);
        }}
        onSuccess={(summary) => {
          setSelectedIds(new Set());
          setCurateTargetOffers(null);
          router.refresh();
          if (summary) {
            const count = summary.total;
            const message = count === 1
              ? `1 candidatura actualizada.`
              : `${count} candidaturas actualizadas.`;
            setCurationToast({
              message,
              type: 'success',
            });
            setTimeout(() => setCurationToast(null), 6000);
          }
        }}
        onScoresUpdated={(newScores) => {
          const scoreMap = new Map(newScores.map((s) => [s.id, s.score]));
          setLocalOffers((prev) =>
            prev.map((o) => {
              const updatedScore = scoreMap.get(o.id);
              return updatedScore !== undefined ? { ...o, scoreOverall: updatedScore } : o;
            })
          );
        }}
        onScoresInvalidated={(ids) => {
          const outdated = new Set(ids);
          setLocalOffers((previous) => previous.map((offer) =>
            outdated.has(offer.id) ? { ...offer, scoreOverall: null } : offer,
          ));
        }}
        offersCount={curateTargetOffers?.length ?? 0}
        offers={curateTargetOffers ?? []}
      />

      {/* Toast Flotante tras Curación Exitosa */}
      {curationToast && typeof document !== 'undefined' && createPortal(
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 motion-safe:animate-[workspace-fade-in_140ms_ease-out]">
          <div className="bg-text dark:bg-white text-canvas px-5 py-3 rounded-2xl shadow-2xl border border-white/10 dark:border-black/10 flex items-center gap-3 font-display text-xs font-bold">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-text">
              {curationToast.type === 'success' ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Info className="h-4 w-4" aria-hidden="true" />}
            </div>
            <span role="status">{curationToast.message}</span>
            <button
              aria-label={t('common.close')}
              onClick={() => setCurationToast(null)}
              className="ml-2 text-white/50 dark:text-black/50 hover:text-white dark:hover:text-black"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>,
        document.body,
      )}

      {/* Modal de Exportación de Datos */}
      {isExportModalOpen && (
        <ExportApplicationsModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          selectedOfferIds={Array.from(selectedIds)}
          visibleColumns={columns}
          onToast={showToast}
        />
      )}

    </div>
  );
}
