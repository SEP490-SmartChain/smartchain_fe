import { Suspense, useEffect, useId, useRef, useState } from 'react';

import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { PackageCheck, PackageSearch, Store, Truck, Warehouse } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert, Button, Card, PageHeader, Select, Tabs } from '@/components/Common';
import { WAREHOUSE_OUTBOUND_TABS } from '@/lib/accessPolicy';
import { useAuthStore } from '@/stores/authStore';

import { pickingApi } from '../api/pickingApi';

import type {
  OutboundSeller,
  OutboundWarehouse,
  OutboundWarehouseScope,
} from '../types/outboundWarehouse.types';

type Principal = ReturnType<typeof useAuthStore.getState>['user'];

const HANDOFF_PARAM_KEYS = [
  'warehouse',
  'seller',
  'wave',
  'line',
  'fulfillment',
  'exception',
  'intent',
] as const;

const TAB_ICONS = {
  warehouse_picking: PackageSearch,
  warehouse_packing: PackageCheck,
  warehouse_handover: Truck,
};

/**
 * Pick, pack and carrier handover as one workspace. Each tab keeps its own screen and API
 * contract; the tabs only remove page switching for an operator who runs the whole flow, while
 * the header selectors keep the working warehouse and shop across all three tabs.
 */
export function OutboundWorkspace() {
  const t = useTranslations('WarehouseOutbound');
  const pickingT = useTranslations('Picking');
  const sidebar = useTranslations('Sidebar');
  const user = useAuthStore((state) => state.user);
  const revision = useAuthStore((state) => state.revision);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabId = useId();
  const [directory, setDirectory] = useState<{
    owner: Principal;
    revision: number;
    items: OutboundWarehouse[];
  } | null>(null);
  const [error, setError] = useState<{ owner: Principal; revision: number } | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [sellerDirectory, setSellerDirectory] = useState<{
    owner: Principal;
    revision: number;
    warehouseId: string;
    items: OutboundSeller[];
  } | null>(null);
  const [sellerError, setSellerError] = useState<{
    owner: Principal;
    revision: number;
    warehouseId: string;
  } | null>(null);
  const [sellerId, setSellerId] = useState('');
  const [isLocked, setLocked] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [sellerRefresh, setSellerRefresh] = useState(0);

  const handoffWarehouse = searchParams.get('warehouse');
  const handoffSeller = searchParams.get('seller');
  const hasChildHandoffParams = Boolean(
    searchParams.get('wave') ||
    searchParams.get('line') ||
    searchParams.get('fulfillment') ||
    searchParams.get('exception') ||
    searchParams.get('intent'),
  );
  const handoffWarehouseRef = useRef(handoffWarehouse);
  handoffWarehouseRef.current = handoffWarehouse;
  const handoffSellerRef = useRef(handoffSeller);
  handoffSellerRef.current = handoffSeller;

  const isCurrentDirectory = directory?.owner === user && directory.revision === revision;
  const warehouses = isCurrentDirectory ? directory.items : [];
  const hasError = error?.owner === user && error.revision === revision;
  const isLoading = !isCurrentDirectory && !hasError;

  const authorizedHandoff = handoffWarehouse
    ? warehouses.find((item) => item.id === handoffWarehouse)
    : undefined;
  const selectedWarehouse = warehouses.find((item) => item.id === warehouseId);
  const warehouse = authorizedHandoff ?? selectedWarehouse;
  const activeWarehouseId = warehouse?.id ?? '';

  const isCurrentSellers = Boolean(
    activeWarehouseId &&
    sellerDirectory?.owner === user &&
    sellerDirectory.revision === revision &&
    sellerDirectory.warehouseId === activeWarehouseId,
  );
  const sellers = isCurrentSellers && sellerDirectory ? sellerDirectory.items : [];
  const hasSellerError = Boolean(
    activeWarehouseId &&
    sellerError?.owner === user &&
    sellerError.revision === revision &&
    sellerError.warehouseId === activeWarehouseId,
  );
  const isLoadingSellers = Boolean(activeWarehouseId) && !isCurrentSellers && !hasSellerError;

  const authorizedHandoffSeller = handoffSeller
    ? sellers.find((item) => item.id === handoffSeller)
    : undefined;
  const selectedSeller = sellers.find((item) => item.id === sellerId);
  const seller = authorizedHandoffSeller ?? selectedSeller;

  const activeTab =
    WAREHOUSE_OUTBOUND_TABS.find((tab) => tab.href === pathname.replace(/\/+$/, '')) ??
    WAREHOUSE_OUTBOUND_TABS[0];

  useEffect(() => {
    const controller = new AbortController();
    setDirectory(null);
    setError(null);
    setWarehouseId('');
    setSellerDirectory(null);
    setSellerError(null);
    setSellerId('');
    setLocked(false);
    void pickingApi
      .warehouses(controller.signal)
      .then((items) => {
        const currentState = useAuthStore.getState();
        if (
          !controller.signal.aborted &&
          user === currentState.user &&
          revision === currentState.revision
        ) {
          setDirectory({ owner: user, revision, items });
          const target = handoffWarehouseRef.current
            ? items.find((item) => item.id === handoffWarehouseRef.current)
            : undefined;
          if (target) setWarehouseId(target.id);
          else if (items.length === 1 && items[0]) setWarehouseId(items[0].id);
        }
      })
      .catch(() => {
        const currentState = useAuthStore.getState();
        if (
          !controller.signal.aborted &&
          user === currentState.user &&
          revision === currentState.revision
        ) {
          setError({ owner: user, revision });
        }
      });
    return () => controller.abort();
  }, [user, revision, refresh]);

  useEffect(() => {
    setSellerDirectory(null);
    setSellerError(null);
    setSellerId('');
    if (!activeWarehouseId) return;
    const controller = new AbortController();
    void pickingApi
      .sellers(activeWarehouseId, controller.signal)
      .then((items) => {
        const currentState = useAuthStore.getState();
        if (
          !controller.signal.aborted &&
          user === currentState.user &&
          revision === currentState.revision
        ) {
          setSellerDirectory({
            owner: user,
            revision,
            warehouseId: activeWarehouseId,
            items,
          });
          const target = handoffSellerRef.current
            ? items.find((item) => item.id === handoffSellerRef.current)
            : undefined;
          if (target) setSellerId(target.id);
        }
      })
      .catch(() => {
        const currentState = useAuthStore.getState();
        if (
          !controller.signal.aborted &&
          user === currentState.user &&
          revision === currentState.revision
        ) {
          setSellerError({ owner: user, revision, warehouseId: activeWarehouseId });
        }
      });
    return () => controller.abort();
  }, [activeWarehouseId, user, revision, sellerRefresh]);

  useEffect(() => {
    if (!authorizedHandoff && !authorizedHandoffSeller) return;
    if (authorizedHandoff && warehouseId !== authorizedHandoff.id) {
      setWarehouseId(authorizedHandoff.id);
    }
    if (authorizedHandoffSeller && sellerId !== authorizedHandoffSeller.id) {
      setSellerId(authorizedHandoffSeller.id);
    }
    if (!hasChildHandoffParams) {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (authorizedHandoff) next.delete('warehouse');
          if (authorizedHandoffSeller) next.delete('seller');
          return next;
        },
        { replace: true },
      );
    }
  }, [
    authorizedHandoff,
    authorizedHandoffSeller,
    hasChildHandoffParams,
    sellerId,
    setSearchParams,
    warehouseId,
  ]);

  const clearHandoffParams = (preserveChildHandoff = false) => {
    const keys = preserveChildHandoff ? (['seller'] as const) : HANDOFF_PARAM_KEYS;
    if (keys.some((key) => searchParams.has(key))) {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const key of keys) {
            next.delete(key);
          }
          return next;
        },
        { replace: true },
      );
    }
  };

  const handleWarehouseChange = (nextId: string) => {
    setWarehouseId(nextId);
    setSellerId('');
    clearHandoffParams(false);
  };

  const handleSellerChange = (nextId: string) => {
    const completingPendingHandoff = Boolean(
      !seller &&
      nextId &&
      hasChildHandoffParams &&
      (!handoffWarehouse || handoffWarehouse === activeWarehouseId),
    );
    setSellerId(nextId);
    clearHandoffParams(completingPendingHandoff);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={sidebar('warehouse_outbound')}
        description={t('description')}
        actionsClassName="grid w-full gap-3 sm:w-auto sm:grid-cols-2 lg:min-w-[30rem]"
        actions={
          <>
            <Select
              label={t('warehouseLabel')}
              placeholder={pickingT('chooseWarehouse')}
              value={warehouse?.id ?? ''}
              disabled={isLocked || isLoading || !warehouses.length}
              options={warehouses.map((item) => ({
                value: item.id,
                label: `${item.code} — ${item.name}`,
              }))}
              onChange={(event) => handleWarehouseChange(event.target.value)}
            />
            <Select
              label={t('sellerLabel')}
              placeholder={t('selectSeller')}
              value={seller?.id ?? ''}
              disabled={isLocked || isLoading || !warehouse || isLoadingSellers || !sellers.length}
              options={sellers.map((item) => ({
                value: item.id,
                label: item.name,
              }))}
              onChange={(event) => handleSellerChange(event.target.value)}
            />
          </>
        }
      />
      <Card padding="none" className="min-w-0 overflow-hidden">
        <div className="px-4 pt-4 sm:px-6">
          <Tabs
            id={tabId}
            label={sidebar('warehouse_outbound')}
            className="flex-nowrap gap-5 overflow-x-auto overflow-y-hidden [&>button]:shrink-0 [&>button]:whitespace-nowrap sm:gap-6"
            tabs={WAREHOUSE_OUTBOUND_TABS.map((tab) => {
              const Icon = TAB_ICONS[tab.key];
              return {
                id: tab.key,
                label: sidebar(tab.key),
                icon: <Icon size={18} aria-hidden="true" className="hidden sm:block" />,
              };
            })}
            activeId={activeTab.key}
            disabled={isLocked}
            onChange={(key) => {
              const tab = WAREHOUSE_OUTBOUND_TABS.find((item) => item.key === key);
              if (tab && !isLocked) void navigate(tab.href);
            }}
          />
        </div>
        <section
          role="tabpanel"
          id={`${tabId}-panel-${activeTab.key}`}
          aria-labelledby={`${tabId}-${activeTab.key}`}
          className="min-w-0 p-4 sm:p-6"
        >
          {hasError && (
            <Alert variant="error" title={pickingT('loadError')}>
              <Button variant="outline" onClick={() => setRefresh((value) => value + 1)}>
                {pickingT('reload')}
              </Button>
            </Alert>
          )}
          {isLoading && (
            <div className="flex min-h-60 items-center justify-center">
              <p role="status" className="text-sm text-[var(--sc-text-secondary)]">
                {t('loading')}
              </p>
            </div>
          )}
          {!isLoading && !hasError && !warehouse && (
            <div className="flex min-h-60 flex-col items-center justify-center py-6 text-center">
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]">
                <Warehouse size={24} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <h2 className="text-lg font-semibold">
                {t(warehouses.length ? 'selectTitle' : 'noWarehouseTitle')}
              </h2>
              <p className="mt-2 max-w-sm text-sm leading-6 text-[var(--sc-text-secondary)]">
                {warehouses.length ? t('selectDescription') : pickingT('noWarehouse')}
              </p>
            </div>
          )}
          {!isLoading && !hasError && warehouse && hasSellerError && (
            <Alert variant="error" title={t('sellerLoadError')}>
              <Button variant="outline" onClick={() => setSellerRefresh((value) => value + 1)}>
                {pickingT('reload')}
              </Button>
            </Alert>
          )}
          {!isLoading && !hasError && warehouse && isLoadingSellers && (
            <div className="flex min-h-60 items-center justify-center">
              <p role="status" className="text-sm text-[var(--sc-text-secondary)]">
                {t('loading')}
              </p>
            </div>
          )}
          {!isLoading &&
            !hasError &&
            warehouse &&
            !isLoadingSellers &&
            !hasSellerError &&
            !seller && (
              <div className="flex min-h-60 flex-col items-center justify-center py-6 text-center">
                <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]">
                  <Store size={24} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <h2 className="text-lg font-semibold">
                  {t(sellers.length ? 'selectSellerTitle' : 'noSellerTitle')}
                </h2>
                <p className="mt-2 max-w-sm text-sm leading-6 text-[var(--sc-text-secondary)]">
                  {t(sellers.length ? 'selectSellerDescription' : 'noSellerDescription')}
                </p>
              </div>
            )}
          {warehouse && seller && (
            <Suspense fallback={<p role="status">{t('loading')}</p>}>
              <Outlet
                key={`${warehouse.id}:${seller.id}`}
                context={
                  {
                    warehouse,
                    seller,
                    warehouseCount: warehouses.length,
                    onNavigationLockChange: setLocked,
                  } satisfies OutboundWarehouseScope
                }
              />
            </Suspense>
          )}
        </section>
      </Card>
    </div>
  );
}
