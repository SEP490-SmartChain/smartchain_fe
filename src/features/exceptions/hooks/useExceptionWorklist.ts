import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useLocation, useSearchParams } from 'react-router-dom';

import { REALTIME_SYNC_AREAS, useRealtimeSync } from '@/features/realtime-notifications';
import { slaExceptionCommands } from '@/features/shipments';
import { useAccess } from '@/hooks/useAccess';
import { useAuthStore } from '@/stores/authStore';

import { exceptionWorklistApi } from '../api/exceptionWorklistApi';
import {
  DEFAULT_WORKLIST_FILTERS,
  buildBackToOutboundPath,
  buildWorklistQueryParams,
  classifySlaMutationError,
  classifyWorklistLoadError,
  excludeFocusedItem,
  matchesWorklistHighlight,
  mergeWorklistItems,
  parseWorklistUrlParams,
  serializeWorklistUrlParams,
  worklistScopeKey,
  type SlaMutationErrorKind,
  type ViewerCapabilities,
  type WorklistFilters,
  type WorklistLoadErrorKind,
} from '../lib/worklistPresenter';

import type {
  ExceptionWorklistItem,
  WorklistCollectionSummary,
  WorklistCounts,
  WorklistWarehouseOption,
} from '../schemas/exceptionWorklistSchema';

const SCROLL_STORAGE_PREFIX = 'orca.exceptions.scroll:';

export type WorklistMutationNotice =
  | { readonly kind: 'success'; readonly action: 'claim' | 'retryLabel' }
  | {
      readonly kind: 'error';
      readonly errorKind: Exclude<SlaMutationErrorKind, 'aborted'>;
      readonly message: string | null;
    };

export interface WorklistDetailSession {
  readonly item: ExceptionWorklistItem;
  readonly mode: 'DETAIL' | 'ADDRESS';
}

export function useExceptionWorklist() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const authRevision = useAuthStore((state) => state.revision);
  const { can, isRouteAllowed } = useAccess();

  const filters = useMemo(() => parseWorklistUrlParams(searchParams), [searchParams]);

  const viewerScope = useMemo(
    () => ({
      userId: user?.userId ?? null,
      tenantId: user?.tenantId ?? null,
      roles: user?.roles ?? [],
      warehouseIds: user?.warehouseIds ?? [],
      revision: authRevision,
    }),
    [authRevision, user?.roles, user?.tenantId, user?.userId, user?.warehouseIds],
  );

  const capabilities: ViewerCapabilities = useMemo(
    () => ({
      canOpenPicking: isRouteAllowed('/warehouse/picking'),
      canOpenPacking: isRouteAllowed('/warehouse/packing'),
      canOpenHandover: isRouteAllowed('/warehouse/handover'),
      canManageOperations: can('exceptions.manage'),
      canClaimSla: can('shipments.sla.assign'),
      canRetryLabel: can('shipments.sla.assign'),
    }),
    [can, isRouteAllowed],
  );

  const scopeKey = useMemo(() => worklistScopeKey(viewerScope, filters), [filters, viewerScope]);
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;

  const [items, setItems] = useState<ExceptionWorklistItem[]>([]);
  const [focusedItem, setFocusedItem] = useState<ExceptionWorklistItem | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [counts, setCounts] = useState<WorklistCounts | null>(null);
  const [warehouses, setWarehouses] = useState<WorklistWarehouseOption[]>([]);
  const [collection, setCollection] = useState<WorklistCollectionSummary | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<Exclude<WorklistLoadErrorKind, 'aborted'> | null>(
    null,
  );
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<boolean>(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [uncertainIds, setUncertainIds] = useState<readonly string[]>([]);
  const [mutationNotice, setMutationNotice] = useState<WorklistMutationNotice | null>(null);
  const [detailSession, setDetailSession] = useState<WorklistDetailSession | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const initialControllerRef = useRef<AbortController | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const scrolledHighlightRef = useRef<string | null>(null);
  const restoredScrollKeyRef = useRef<string | null>(null);
  const worklistRegionRef = useRef<HTMLDivElement | null>(null);

  const clearForbiddenScope = useCallback(() => {
    setItems([]);
    setFocusedItem(null);
    setNextCursor(null);
    setCounts(null);
    setWarehouses([]);
    setCollection(null);
    setUncertainIds([]);
    setDetailSession(null);
    setRefreshError(null);
    setLoadMoreError(false);
    setMutationNotice(null);
    setIsLoadingMore(false);
    setLoadError('forbidden');
  }, []);

  const loadInitial = useCallback(
    async (options?: { readonly preserveItems?: boolean; readonly clearUncertain?: boolean }) => {
      initialControllerRef.current?.abort();
      loadMoreControllerRef.current?.abort();
      loadMoreControllerRef.current = null;
      setIsLoadingMore(false);
      const controller = new AbortController();
      initialControllerRef.current = controller;
      const capturedScope = scopeKeyRef.current;

      if (options?.preserveItems) {
        setIsRefreshing(true);
        setRefreshError(null);
      } else {
        setIsLoading(true);
        setLoadError(null);
        setRefreshError(null);
        setLoadMoreError(false);
      }

      try {
        const response = await exceptionWorklistApi.list(
          buildWorklistQueryParams(filters),
          controller.signal,
        );
        if (controller.signal.aborted || scopeKeyRef.current !== capturedScope) return;
        setItems(response.items);
        setFocusedItem(response.focusedItem);
        setNextCursor(response.nextCursor);
        setCounts(response.counts);
        setWarehouses(response.warehouses);
        setCollection(response.collection);
        setLoadError(null);
        setRefreshError(null);
        setLoadMoreError(false);
        if (options?.clearUncertain) {
          setUncertainIds([]);
        }
        setDetailSession((current) => {
          if (!current) return null;
          const live =
            (response.focusedItem?.id === current.item.id ? response.focusedItem : null) ??
            response.items.find((entry) => entry.id === current.item.id);
          return live ? { ...current, item: live } : current;
        });
      } catch (failure) {
        const kind = classifyWorklistLoadError(failure);
        if (kind === 'aborted' || scopeKeyRef.current !== capturedScope) return;
        if (kind === 'forbidden') {
          clearForbiddenScope();
          return;
        }
        if (options?.preserveItems) {
          setRefreshError(
            failure instanceof Error && failure.message ? failure.message : 'refresh_failed',
          );
        } else {
          setItems([]);
          setFocusedItem(null);
          setNextCursor(null);
          setCounts(null);
          setLoadError(kind);
        }
      } finally {
        if (initialControllerRef.current === controller) {
          initialControllerRef.current = null;
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [clearForbiddenScope, filters],
  );

  // Reset scope state and load fresh rows whenever auth scope or filters change.
  useEffect(() => {
    setItems([]);
    setFocusedItem(null);
    setNextCursor(null);
    setCounts(null);
    setLoadError(null);
    setRefreshError(null);
    setLoadMoreError(false);
    setIsLoadingMore(false);
    setIsRefreshing(false);
    setUncertainIds([]);
    setDetailSession(null);
    void loadInitial({ preserveItems: false });

    return () => {
      const initCtrl = initialControllerRef.current;
      const moreCtrl = loadMoreControllerRef.current;
      initialControllerRef.current = null;
      loadMoreControllerRef.current = null;
      initCtrl?.abort();
      moreCtrl?.abort();
    };
  }, [loadInitial, scopeKey]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || isLoading || isLoadingMore) return;
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    const capturedScope = scopeKeyRef.current;

    setIsLoadingMore(true);
    setLoadMoreError(false);

    try {
      const response = await exceptionWorklistApi.list(
        buildWorklistQueryParams(filters, { cursor: nextCursor }),
        controller.signal,
      );
      if (controller.signal.aborted || scopeKeyRef.current !== capturedScope) return;
      setItems((previous) => mergeWorklistItems(previous, response.items));
      setNextCursor(response.nextCursor);
      setCounts(response.counts);
      setCollection(response.collection);
      if (response.focusedItem) {
        setFocusedItem(response.focusedItem);
      }
    } catch (failure) {
      const kind = classifyWorklistLoadError(failure);
      if (kind === 'aborted' || scopeKeyRef.current !== capturedScope) return;
      if (kind === 'forbidden') {
        const initCtrl = initialControllerRef.current;
        initialControllerRef.current = null;
        initCtrl?.abort();
        clearForbiddenScope();
        return;
      }
      setLoadMoreError(true);
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        setIsLoadingMore(false);
      }
    }
  }, [clearForbiddenScope, filters, isLoading, isLoadingMore, nextCursor]);

  useRealtimeSync(
    [
      REALTIME_SYNC_AREAS.SLA_EXCEPTIONS,
      REALTIME_SYNC_AREAS.SHIPMENTS_TRACKING,
      REALTIME_SYNC_AREAS.OUTBOUND_ORDERS,
      REALTIME_SYNC_AREAS.OUTBOUND_PICKING,
      REALTIME_SYNC_AREAS.OUTBOUND_PACKING,
      REALTIME_SYNC_AREAS.OUTBOUND_HANDOVER,
      REALTIME_SYNC_AREAS.WAREHOUSES_ASSIGNMENTS,
    ],
    () => {
      void loadInitial({ preserveItems: true });
    },
  );

  // Keep overdue elapsed time accurate while the tab stays open.
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const interval = window.setInterval(tick, 60_000);
    const handleVisibility = () => {
      if (document.visibilityState !== 'hidden') tick();
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Restore scroll position when returning from warehouse step or detail navigation.
  useEffect(() => {
    if (isLoading) return;
    const storageKey = `${SCROLL_STORAGE_PREFIX}${location.search}`;
    if (restoredScrollKeyRef.current === storageKey) return;
    restoredScrollKeyRef.current = storageKey;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return;
      window.sessionStorage.removeItem(storageKey);
      const y = Number(raw);
      if (Number.isFinite(y) && y > 0) {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: y, behavior: 'auto' });
        });
      }
    } catch {
      // Ignore storage access errors in restricted frames.
    }
  }, [isLoading, location.search]);

  // Scroll highlighted row into view once loaded.
  useEffect(() => {
    if (isLoading || !filters.highlight) return;
    if (scrolledHighlightRef.current === filters.highlight) return;
    const target =
      (focusedItem && matchesWorklistHighlight(focusedItem, filters.highlight)
        ? focusedItem
        : null) ?? items.find((entry) => matchesWorklistHighlight(entry, filters.highlight));
    if (!target) return;
    scrolledHighlightRef.current = filters.highlight;
    const el = document.querySelector(`[data-worklist-item-id="${target.id}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [filters.highlight, focusedItem, isLoading, items]);

  const saveScrollPosition = useCallback(() => {
    const storageKey = `${SCROLL_STORAGE_PREFIX}${location.search}`;
    try {
      window.sessionStorage.setItem(storageKey, String(Math.round(window.scrollY)));
    } catch {
      // Ignore storage failures.
    }
  }, [location.search]);

  const updateFilters = useCallback(
    (patch: Partial<WorklistFilters>) => {
      setMutationNotice(null);
      setSearchParams(
        (previous) => {
          const current = parseWorklistUrlParams(previous);
          const merged: WorklistFilters = { ...current, ...patch };
          return serializeWorklistUrlParams(merged);
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const clearFilters = useCallback(() => {
    setMutationNotice(null);
    setSearchParams(serializeWorklistUrlParams(DEFAULT_WORKLIST_FILTERS), {
      replace: true,
    });
  }, [setSearchParams]);

  const dismissHighlight = useCallback(() => {
    updateFilters({ highlight: null });
  }, [updateFilters]);

  const runSlaAction = useCallback(
    async (item: ExceptionWorklistItem, action: 'claim' | 'retryLabel') => {
      if (mutatingId) return;
      const capturedScope = scopeKeyRef.current;
      setMutatingId(item.id);
      setMutationNotice(null);

      try {
        if (action === 'claim') {
          await slaExceptionCommands.assign(item.id);
        } else {
          await slaExceptionCommands.retryLabel(item.id);
        }
        if (scopeKeyRef.current !== capturedScope) return;
        setMutationNotice({ kind: 'success', action });
        await loadInitial({ preserveItems: true });
      } catch (failure) {
        const errorKind = classifySlaMutationError(failure);
        if (errorKind === 'aborted' || scopeKeyRef.current !== capturedScope) return;
        const message = failure instanceof Error && failure.message ? failure.message : null;
        setMutationNotice({ kind: 'error', errorKind, message });
        if (errorKind === 'uncertain') {
          setUncertainIds((previous) =>
            previous.includes(item.id) ? previous : [...previous, item.id],
          );
        }
        if (errorKind === 'conflict' || errorKind === 'uncertain' || errorKind === 'forbidden') {
          await loadInitial({ preserveItems: true });
        }
      } finally {
        if (scopeKeyRef.current === capturedScope) {
          setMutatingId(null);
        }
      }
    },
    [loadInitial, mutatingId],
  );

  const openDetailModal = useCallback(
    (item: ExceptionWorklistItem, mode: 'DETAIL' | 'ADDRESS' = 'DETAIL') => {
      setDetailSession({ item, mode });
    },
    [],
  );

  const closeDetailModal = useCallback(() => {
    setDetailSession(null);
    window.requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) {
        worklistRegionRef.current?.focus();
      }
    });
  }, []);

  const switchDetailMode = useCallback((mode: 'DETAIL' | 'ADDRESS') => {
    setDetailSession((current) => (current ? { ...current, mode } : null));
  }, []);

  const mainItems = useMemo(() => excludeFocusedItem(items, focusedItem), [focusedItem, items]);

  const uncertainSlaIds = useMemo(() => new Set(uncertainIds), [uncertainIds]);

  const backToOutboundPath = useMemo(
    () => buildBackToOutboundPath(filters.warehouseId, capabilities.canOpenPicking),
    [capabilities.canOpenPicking, filters.warehouseId],
  );

  return {
    filters,
    capabilities,
    items: mainItems,
    totalLoadedCount: items.length + (focusedItem ? 1 : 0),
    focusedItem,
    nextCursor,
    counts,
    warehouses,
    collection,
    uncertainSlaIds,
    worklistRegionRef,
    backToOutboundPath,
    isLoading,
    isRefreshing,
    isLoadingMore,
    loadError,
    refreshError,
    loadMoreError,
    mutatingId,
    mutationNotice,
    detailSession,
    nowMs,
    loadInitial,
    loadMore,
    updateFilters,
    clearFilters,
    dismissHighlight,
    dismissMutationNotice: () => setMutationNotice(null),
    claimSla: (item: ExceptionWorklistItem) => runSlaAction(item, 'claim'),
    retryLabelSla: (item: ExceptionWorklistItem) => runSlaAction(item, 'retryLabel'),
    openDetailModal,
    closeDetailModal,
    switchDetailMode,
    saveScrollPosition,
  };
}
