import { useEffect, useRef, useState } from 'react';

import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Badge, Button, Card, Input, PageHeader, Select } from '@/components/Common';
import { claimsApi, type Claim } from '@/features/claims/api/claimsApi';
import { ClaimDetail } from '@/features/claims/components/ClaimDetail';
import { CreateClaimForm } from '@/features/claims/components/CreateClaimForm';
import { claimStatusBadge } from '@/features/claims/lib/claimStatus';
import { useClaimSignal } from '@/features/claims/useClaimSignal';
import { useAccess } from '@/hooks/useAccess';
import { getAuthScopeKey } from '@/lib/authScope';
import { useAuthStore } from '@/stores/authStore';

const NO_WAREHOUSES: readonly string[] = [];

export default function ClaimsPage() {
  const scopeKey = useAuthStore((s) => getAuthScopeKey(s.user));
  return <ClaimsWorkspace key={scopeKey} />;
}
function ClaimsWorkspace() {
  const navigate = useNavigate(),
    [searchParams] = useSearchParams();
  const t = useTranslations('Claims'),
    { roles, actorScope, can } = useAccess();
  const assignments = useAuthStore((s) => s.user?.warehouseIds ?? NO_WAREHOUSES);
  const isOps = roles.includes('OPS_DISPATCHER');
  const needsWarehouse =
    isOps && !roles.some((role) => role === 'ORCA_ACCOUNTANT' || role === 'ORCA_ADMIN');
  const selected = searchParams.get('warehouseId')?.toLowerCase();
  const warehouse =
    selected && assignments.includes(selected)
      ? selected
      : needsWarehouse
        ? (assignments[0] ?? '')
        : '';
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]),
    [warehouseError, setWarehouseError] = useState(false);
  useEffect(() => {
    if (!isOps) return;
    const controller = new AbortController();
    claimsApi
      .warehouses(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setWarehouses(items.filter((w) => assignments.includes(w.id)));
          setWarehouseError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setWarehouseError(true);
      });
    return () => controller.abort();
    // Auth/assignment changes remount the workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOps]);
  return (
    <div className="sc-page space-y-6">
      <PageHeader title={t('title')} description={t('subtitle')} />
      {isOps && (
        <div className="max-w-md">
          <Select
            label={t('warehouse')}
            value={warehouse}
            onChange={(e) => {
              navigate(
                e.target.value
                  ? `/claims?warehouseId=${encodeURIComponent(e.target.value)}`
                  : '/claims',
              );
            }}
            placeholder={t(needsWarehouse ? 'chooseWarehouse' : 'allWarehouses')}
            isPlaceholderDisabled={needsWarehouse}
            options={[...warehouses.map((w) => ({ value: w.id, label: w.name }))]}
          />
          {warehouseError && <Alert variant="error">{t('warehouseError')}</Alert>}
        </div>
      )}
      {needsWarehouse && !warehouse ? (
        <Alert variant="info">{t('chooseWarehouse')}</Alert>
      ) : (
        <ClaimsScope
          key={warehouse}
          warehouse={warehouse}
          canCreate={can('claims.create') && (actorScope === 'TENANT' || Boolean(warehouse))}
        />
      )}
    </div>
  );
}
function ClaimsScope({ warehouse, canCreate }: { warehouse: string; canCreate: boolean }) {
  const t = useTranslations('Claims'),
    signal = useClaimSignal();
  if (!signal || signal.aborted) return <p role="status">{t('loading')}</p>;
  return <ClaimsQueue warehouse={warehouse} canCreate={canCreate} signal={signal} />;
}
function ClaimsQueue({
  warehouse,
  canCreate,
  signal,
}: {
  warehouse: string;
  canCreate: boolean;
  signal: AbortSignal;
}) {
  const t = useTranslations('Claims'),
    navigate = useNavigate(),
    locale = useLocale(),
    { claimId } = useParams();
  const dateFormat = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
  const [items, setItems] = useState<Claim[]>([]),
    [status, setStatus] = useState(''),
    [searchText, setSearchText] = useState(''),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false),
    [tick, setTick] = useState(0),
    [creating, setCreating] = useState(false);
  const scope = warehouse ? { warehouseId: warehouse } : {};
  const pageRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(),
      abort = () => controller.abort();
    pageRequest.current = controller;
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    setLoading(true);
    setItems([]);
    setCursor(null);
    setError(false);
    claimsApi
      .list(scope, controller.signal, undefined, status)
      .then((page) => {
        if (!controller.signal.aborted) {
          setItems(page.items);
          setCursor(page.nextCursor);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      signal.removeEventListener('abort', abort);
    };
    // The warehouse and authentication scope are fixed by the mounted boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouse, status, tick, signal]);
  const changed = () => setTick((n) => n + 1);
  const open = (id: string) => {
    setCreating(false);
    navigate(
      `/claims/${encodeURIComponent(id)}${warehouse ? `?warehouseId=${encodeURIComponent(warehouse)}` : ''}`,
    );
  };
  const needle = searchText.trim().toLowerCase();
  const filteredItems = needle
    ? items.filter((claim) =>
        [
          claim.orderReference,
          claim.sku,
          claim.productName,
          claim.warehouseName,
          claim.shipmentTrackingNumber,
          claim.carrierName,
          claim.id,
        ].some((field) => field?.toLowerCase().includes(needle)),
      )
    : items;
  const formatMoney = (value: string) => `${new Intl.NumberFormat(locale).format(BigInt(value))} ₫`;
  return (
    <>
      <Card className="flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="grid flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
          <Input
            type="search"
            label={t('search')}
            aria-label={t('searchQueuePlaceholder')}
            placeholder={t('searchQueuePlaceholder')}
            value={searchText}
            maxLength={100}
            leftIcon={<Search size={16} aria-hidden="true" />}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <Select
            label={t('status')}
            placeholder={t('allStatuses')}
            isPlaceholderDisabled={false}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              ...['OPEN', 'INVESTIGATING', 'APPROVED', 'REJECTED', 'CREDITED'].map((value) => ({
                value,
                label: t(`statuses.${value}`),
              })),
            ]}
          />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={changed}>
            {t('refresh')}
          </Button>
          {canCreate && (
            <Button
              onClick={() => {
                setCreating(true);
              }}
            >
              {t('newClaim')}
            </Button>
          )}
        </div>
      </Card>
      {creating && canCreate && (
        <CreateClaimForm
          scope={scope}
          signal={signal}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            changed();
            open(id);
          }}
        />
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(280px,0.9fr)_minmax(0,1.6fr)]">
        <Card className="self-start overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--sc-border-default)] px-4 py-3.5">
            <h2 className="m-0 text-base font-semibold leading-6">{t('queue')}</h2>
            {!loading && !error && (
              <span className="rounded-full bg-[var(--sc-bg-secondary)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--sc-text-secondary)]">
                {needle ? `${filteredItems.length}/${items.length}` : items.length}
              </span>
            )}
          </div>
          {loading ? (
            <p className="p-5 text-sm" role="status">
              {t('loading')}
            </p>
          ) : error ? (
            <div className="p-4">
              <Alert variant="error">{t('errors.generic')}</Alert>
            </div>
          ) : items.length === 0 ? (
            <p className="p-5 text-sm text-[var(--sc-text-secondary)]">{t('empty')}</p>
          ) : filteredItems.length === 0 ? (
            <div className="space-y-3 p-5">
              <p className="m-0 text-sm text-[var(--sc-text-secondary)]">{t('noMatchingClaims')}</p>
              <Button size="sm" variant="outline" onClick={() => setSearchText('')}>
                {t('clearQueueSearch')}
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--sc-border-default)]">
              {filteredItems.map((claim) => (
                <li key={claim.id}>
                  <button
                    type="button"
                    className={`w-full space-y-2 border-l-4 p-4 text-left transition-colors hover:bg-[var(--sc-primary-alpha-08)] ${
                      claim.id === claimId
                        ? 'border-l-[var(--sc-primary)] bg-[var(--sc-primary-alpha-08)]'
                        : 'border-l-transparent'
                    }`}
                    onClick={() => open(claim.id)}
                    aria-pressed={claim.id === claimId}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 font-medium break-words">
                        {claim.orderReference}
                        <span className="ml-1 text-xs font-normal text-[var(--sc-text-tertiary)]">
                          #{claim.sequenceNo}
                        </span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        <Badge
                          status={claimStatusBadge(claim.status)}
                          label={t(`statuses.${claim.status}`)}
                        />
                      </span>
                    </div>
                    <p className="m-0 text-sm">
                      {claim.sku ?? claim.productName ?? t('item')} ·{' '}
                      {t('affected', { qty: claim.affectedQty })}
                    </p>
                    <p className="m-0 text-xs text-[var(--sc-text-secondary)]">
                      {claim.responsibility
                        ? t('liabilityShort', { party: t(`liability.${claim.responsibility}`) })
                        : t('unclassified')}{' '}
                      · {claim.warehouseName} ·{' '}
                      {t('openedOn', { date: dateFormat.format(new Date(claim.createdAt)) })}
                    </p>
                    {((claim.approvedAmountVnd !== null &&
                      ['APPROVED', 'CREDITED'].includes(claim.status)) ||
                      claim.carrierName ||
                      claim.shipmentTrackingNumber) && (
                      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        {claim.approvedAmountVnd !== null &&
                          ['APPROVED', 'CREDITED'].includes(claim.status) && (
                            <span className="font-semibold tabular-nums text-[var(--sc-success-dark)]">
                              {t('approvedAmount')}: {formatMoney(claim.approvedAmountVnd)}
                            </span>
                          )}
                        {(claim.carrierName || claim.shipmentTrackingNumber) && (
                          <span className="text-[var(--sc-text-secondary)]">
                            {[claim.carrierName, claim.shipmentTrackingNumber]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </p>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {cursor && !loading && !error && (
            <Button
              variant="ghost"
              className="m-3"
              onClick={() => {
                const current = pageRequest.current;
                if (!current || current.signal.aborted) return;
                void claimsApi
                  .list(scope, current.signal, cursor, status)
                  .then((page) => {
                    if (!current.signal.aborted) {
                      setItems((old) => [
                        ...old,
                        ...page.items.filter((row) => !old.some((item) => item.id === row.id)),
                      ]);
                      setCursor(page.nextCursor);
                    }
                  })
                  .catch(() => {
                    if (!current.signal.aborted) setError(true);
                  });
              }}
            >
              {t('loadMore')}
            </Button>
          )}
        </Card>
        {claimId && !error ? (
          <ClaimDetail
            key={`${warehouse}/${claimId}`}
            id={claimId}
            scope={scope}
            parentSignal={signal}
            onChanged={changed}
            refreshKey={tick}
          />
        ) : (
          <Card className="flex min-h-40 items-center justify-center p-6 text-center text-sm text-[var(--sc-text-secondary)]">
            {t('selectClaim')}
          </Card>
        )}
      </div>
    </>
  );
}
