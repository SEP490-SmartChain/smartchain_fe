import { useCallback, useEffect, useState, type SetStateAction } from 'react';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { listTenantDirectoryPage, tenantManagementApi } from '../api/tenantManagementApi';

import type {
  SystemDashboardOverview,
  TenantDetail,
  TenantListQuery,
  TenantSummary,
  UpdateTenantStatusPayload,
} from '../types/tenant.types';

const FIRST_PAGE_REFRESH_MS = 30_000;

export function useTenantManagement(initialQuery: TenantListQuery = {}) {
  const t = useTranslations('AdminTenants');
  const [query, setListQuery] = useState<TenantListQuery>(initialQuery);
  const [selectedPlan, setPlan] = useState('ALL');
  const [previousCursors, setPreviousCursors] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [overview, setOverview] = useState<SystemDashboardOverview | null>(null);
  const [selectedTenant, setSelectedTenant] = useState<TenantDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const cursor = previousCursors.at(-1) ?? query.cursor;

  useEffect(() => {
    const controller = new AbortController();
    void tenantManagementApi.getOverview(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setOverview(data);
      },
      () => {
        if (!controller.signal.aborted) setOverview(null);
      },
    );
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    let isPending = false;
    const load = async (isBackground = false) => {
      if (isPending) return;
      isPending = true;
      if (!isBackground) {
        setIsLoading(true);
        setError(null);
        setNextCursor(null);
      }
      try {
        const page = await listTenantDirectoryPage(
          { ...query, cursor },
          selectedPlan,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setTenants(page.items);
        setNextCursor(page.pagination.hasNext ? page.pagination.nextCursor : null);
        setError(null);
      } catch (err) {
        if (!isBackground && !controller.signal.aborted) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setTenants([]);
        }
      } finally {
        isPending = false;
        if (!isBackground && !controller.signal.aborted) setIsLoading(false);
      }
    };
    void load();
    const refreshVisibleFirstPage = () => {
      if (document.visibilityState === 'visible') void load(true);
    };
    if (cursor || selectedPlan !== 'ALL') return () => controller.abort();
    const timer = window.setInterval(refreshVisibleFirstPage, FIRST_PAGE_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshVisibleFirstPage);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisibleFirstPage);
    };
  }, [cursor, query, refresh, selectedPlan]);

  const [detailErrorRef, setDetailErrorRef] = useState<string>();
  const selectTenant = useCallback(async (idOrSlug: string) => {
    setDetailErrorRef(undefined);
    setIsLoadingDetail(true);
    try {
      const detail = await tenantManagementApi.getDetail(idOrSlug);
      setSelectedTenant(detail);
    } catch {
      setDetailErrorRef(idOrSlug);
      setSelectedTenant(null);
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  const updateStatus = useCallback(
    async (id: string, payload: UpdateTenantStatusPayload) => {
      setIsUpdatingStatus(true);
      try {
        const updated = await tenantManagementApi.updateStatus(id, payload);

        toast.success(
          payload.status === 'SUSPENDED'
            ? t('suspend_success', { name: updated.name })
            : t('activate_success', { name: updated.name }),
        );

        if (selectedTenant?.id === id) {
          setSelectedTenant(updated);
        }
        setRefresh((value) => value + 1);
        return updated;
      } finally {
        setIsUpdatingStatus(false);
      }
    },
    [selectedTenant, t],
  );

  const setQuery = (update: SetStateAction<TenantListQuery>) => {
    setPreviousCursors([]);
    setListQuery((current) => ({
      ...(typeof update === 'function' ? update(current) : update),
      cursor: undefined,
    }));
  };

  const setSelectedPlan = (plan: string) => {
    if (plan === selectedPlan) return;
    setPreviousCursors([]);
    setPlan(plan);
  };

  return {
    query,
    setQuery,
    selectedPlan,
    setSelectedPlan,
    tenants,
    overview,
    selectedTenant,
    setSelectedTenant,
    selectTenant,
    detailErrorRef,
    updateStatus,
    isLoading,
    isLoadingDetail,
    isUpdatingStatus,
    error,
    currentPage: previousCursors.length + 1,
    hasNextPage: Boolean(nextCursor),
    goToNextPage: () => {
      if (isLoading || !nextCursor) return;
      setIsLoading(true);
      setPreviousCursors((previous) => [...previous, nextCursor]);
    },
    goToPreviousPage: () => {
      if (isLoading || previousCursors.length === 0) return;
      setIsLoading(true);
      setPreviousCursors((previous) => previous.slice(0, -1));
    },
    refetch: () => {
      setPreviousCursors([]);
      setRefresh((value) => value + 1);
    },
  };
}
