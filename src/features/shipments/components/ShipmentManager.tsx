import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Package,
  RotateCcw,
  RotateCw,
  Search,
  Store,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Badge, Button, Card, Input, PageHeader, Select } from '@/components/Common';
import DataTable, { type ColumnDef } from '@/components/Common/DataTable/DataTable';
import Modal from '@/components/Common/Modal/Modal';
import { useAccess } from '@/hooks/useAccess';
import { useAuthStore } from '@/stores/authStore';

import LabelPreview from './LabelPreview';
import { ShipmentJourneyStepper } from './ShipmentJourneyStepper';
import { ShipmentTimeline } from './ShipmentTimeline';
import { shipmentApi } from '../api/shipmentApi';
import { getCarrierDisplayInfo, getJourneyBadgeProps } from '../lib/carrierTracking';
import { getDispatchFailureGuidance } from '../lib/dispatchFailureGuidance';

import type { CancelResult, Shipment } from '../schemas/shipmentSchema';

type StatusFilter = 'ALL' | 'CONFIRMED' | 'FAILED' | 'IN_PROGRESS';

/** Booking failure codes from dispatch that an operator can act on; others fall back to a generic hint. */
const FAILURE_REASON_KEYS: Readonly<Record<string, string>> = {
  'DISPATCH.CARRIER_REJECTED': 'carrierRejected',
  'DISPATCH.ADDRESS_MAPPING_REQUIRED': 'addressMapping',
  'DISPATCH.INVALID_ADDRESS_MAPPING': 'addressMapping',
  'DISPATCH.INVALID_SERVICE_MAPPING': 'serviceMapping',
  'DISPATCH.INVALID_PACKED_MEASUREMENTS': 'measurements',
  'DISPATCH.PACKED_EVIDENCE_REQUIRED': 'measurements',
  'DISPATCH.INVALID_DELIVERY_NOTE': 'deliveryNote',
  'DISPATCH.CARRIER_UNAVAILABLE': 'carrierUnavailable',
  'DISPATCH.CIRCUIT_OPEN': 'carrierUnavailable',
  'DISPATCH.BREAKER_UNAVAILABLE': 'carrierUnavailable',
  'DISPATCH.CARRIER_ACCOUNT_UNAVAILABLE': 'carrierAccount',
  'DISPATCH.INVALID_CARRIER_ACCOUNT': 'carrierAccount',
  'DISPATCH.INVALID_CARRIER_CONFIGURATION': 'carrierAccount',
  'DISPATCH.INVALID_GHN_SHOP': 'carrierAccount',
  'DISPATCH.SHOP_ID_MISMATCH': 'carrierAccount',
};

function failureReasonKey(code: string): string {
  return `failureReasons.${FAILURE_REASON_KEYS[code] ?? 'other'}`;
}

function formatVnd(amount: string, locale: string): string {
  try {
    const value = BigInt(amount);
    return `${value.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')} ₫`;
  } catch {
    return `${amount} ₫`;
  }
}

function formatWeightG(weightG: number | null | undefined, locale: string): string | null {
  if (weightG === null || weightG === undefined || weightG <= 0) return null;
  if (weightG >= 1000) {
    const kg = weightG / 1000;
    const formatted = new Intl.NumberFormat(locale === 'vi' ? 'vi-VN' : 'en-US', {
      maximumFractionDigits: 2,
    }).format(kg);
    return `${formatted} kg`;
  }
  return `${weightG} g`;
}

function isInProgressBooking(state: Shipment['bookingState']): boolean {
  return (
    state === 'INTENT' ||
    state === 'REQUESTED' ||
    state === 'UNKNOWN' ||
    state === 'CANCEL_REQUESTED' ||
    state === 'CANCEL_UNKNOWN'
  );
}

export function ShipmentManager() {
  const { can } = useAccess();
  const user = useAuthStore((s) => s.user);
  const revision = useAuthStore((s) => s.revision);
  return can('shipments.view') && user ? (
    <Manager
      key={`${user.userId}:${revision}`}
      isPlatform={user.actorScope === 'PLATFORM'}
      canViewAmounts={can('shipments.amounts.view')}
    />
  ) : null;
}

interface ManagerProps {
  isPlatform: boolean;
  canViewAmounts: boolean;
}

function Manager({ isPlatform, canViewAmounts }: ManagerProps) {
  const t = useTranslations('Shipments');
  const locale = useLocale();
  const [rows, setRows] = useState<Shipment[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<(string | undefined)[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [carrierFilter, setCarrierFilter] = useState<string>('ALL');
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    setRows([]);
    setNext(null);
    setLoading(true);
    setError(false);
    void shipmentApi
      .list(cursor, abort.signal)
      .then((page) => {
        if (!cancelled) {
          setRows(page.items);
          setNext(page.pagination.nextCursor);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [cursor, revision]);

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }),
    [locale],
  );
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false }),
    [locale],
  );

  const carrierOptions = useMemo(() => {
    const codes = new Set<string>();
    for (const row of rows) {
      if (row.carrierCode) codes.add(row.carrierCode.toUpperCase());
    }
    return [
      { value: 'ALL', label: t('allCarriers') },
      ...Array.from(codes)
        .sort()
        .map((code) => ({
          value: code,
          label: getCarrierDisplayInfo(code, null).code,
        })),
    ];
  }, [rows, t]);

  const stats = useMemo(() => {
    let confirmed = 0;
    let delivered = 0;
    let attention = 0;
    let inProgress = 0;
    let returnCount = 0;
    let totalCod = BigInt(0);
    let totalShip = BigInt(0);

    for (const row of rows) {
      if (row.bookingState === 'CONFIRMED' || row.bookingState === 'COMPLETED') confirmed += 1;
      if (row.status === 'DELIVERED') delivered += 1;
      if (row.bookingState === 'FAILED' || row.bookingState === 'UNKNOWN') attention += 1;
      if (isInProgressBooking(row.bookingState)) inProgress += 1;
      if (row.direction === 'RETURN') returnCount += 1;
      if (canViewAmounts) {
        if (row.codAmountVnd) {
          try {
            totalCod += BigInt(row.codAmountVnd);
          } catch {
            // ignore malformed amount
          }
        }
        if (row.shippingFeeVnd) {
          try {
            totalShip += BigInt(row.shippingFeeVnd);
          } catch {
            // ignore malformed amount
          }
        }
      }
    }

    return {
      total: rows.length,
      confirmed,
      delivered,
      attention,
      inProgress,
      returnCount,
      totalCod: totalCod.toString(),
      totalShip: totalShip.toString(),
    };
  }, [rows, canViewAmounts]);

  const filteredRows = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    return rows.filter((row) => {
      if (
        statusFilter === 'CONFIRMED' &&
        row.bookingState !== 'CONFIRMED' &&
        row.bookingState !== 'COMPLETED'
      ) {
        return false;
      }
      if (statusFilter === 'FAILED' && row.bookingState !== 'FAILED') {
        return false;
      }
      if (statusFilter === 'IN_PROGRESS' && !isInProgressBooking(row.bookingState)) {
        return false;
      }
      if (carrierFilter !== 'ALL' && (row.carrierCode ?? '').toUpperCase() !== carrierFilter) {
        return false;
      }
      if (!needle) return true;
      const fields = [
        row.trackingNumber,
        row.tenantName,
        row.tenantSlug,
        row.warehouseCode,
        row.warehouseName,
        row.carrierCode,
        row.packingRecordId,
      ];
      return fields.some((value) => value?.toLowerCase().includes(needle));
    });
  }, [rows, searchTerm, statusFilter, carrierFilter]);

  const hasActiveFilters =
    searchTerm.trim().length > 0 || statusFilter !== 'ALL' || carrierFilter !== 'ALL';

  const handleCopyRowTracking = async (rowId: string, trackingNumber: string) => {
    try {
      await navigator.clipboard.writeText(trackingNumber);
      setCopiedRowId(rowId);
      setTimeout(() => {
        setCopiedRowId((current) => (current === rowId ? null : current));
      }, 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleClearFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setCarrierFilter('ALL');
  };

  const handlePrevious = () => {
    setCursor(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
  };

  const handleNext = () => {
    if (!next) return;
    setHistory((h) => [...h, cursor]);
    setCursor(next);
  };

  const handleReload = () => {
    setCursor(undefined);
    setHistory([]);
    setRevision((v) => v + 1);
  };

  const columns: ColumnDef<Shipment>[] = useMemo(() => {
    const cols: ColumnDef<Shipment>[] = [
      {
        key: 'trackingNumber',
        label: t('tracking'),
        render: (r) => {
          const weightText = formatWeightG(r.chargeableWeightG, locale);
          const isCopied = copiedRowId === r.id;
          return (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5">
                {r.trackingNumber ? (
                  <>
                    <span className="font-mono text-[13px] font-semibold text-[var(--sc-text-primary)]">
                      {r.trackingNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyRowTracking(r.id, r.trackingNumber ?? '')}
                      aria-label={t('copyTrackingNumber')}
                      title={isCopied ? t('copied') : t('copyTrackingNumber')}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--sc-text-tertiary)] transition-colors hover:bg-[var(--sc-bg-secondary)] hover:text-[var(--sc-text-primary)]"
                    >
                      {isCopied ? (
                        <Check aria-hidden="true" size={12} className="text-[var(--sc-success)]" />
                      ) : (
                        <Copy aria-hidden="true" size={12} />
                      )}
                    </button>
                  </>
                ) : (
                  <span className="text-[13px] font-medium text-[var(--sc-text-tertiary)]">
                    {t('notBooked')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--sc-text-tertiary)]">
                {r.parcelNo && r.parcelNo > 1 ? (
                  <span className="font-medium text-[var(--sc-text-secondary)]">
                    {t('parcelNumber', { no: r.parcelNo })}
                  </span>
                ) : null}
                {r.parcelNo && r.parcelNo > 1 && weightText && <span aria-hidden="true">·</span>}
                {weightText && <span className="tabular-nums">{weightText}</span>}
                {r.direction === 'RETURN' && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-[var(--sc-warning-bg)] px-1.5 py-0.25 text-[10px] font-semibold text-[var(--sc-warning-dark)]">
                    <RotateCcw aria-hidden="true" size={10} />
                    {t('directions.RETURN')}
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        key: 'shopAndWarehouse',
        label: isPlatform ? t('shopAndWarehouse') : t('warehouse'),
        render: (r) => (
          <div className="flex flex-col gap-1">
            {isPlatform && (
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--sc-text-primary)]">
                <Store aria-hidden="true" size={13} className="shrink-0 text-[var(--sc-primary)]" />
                <span className="max-w-[140px] truncate" title={r.tenantName ?? undefined}>
                  {r.tenantName ?? t('unknownShop')}
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)]">
              <Warehouse
                aria-hidden="true"
                size={12}
                className="shrink-0 text-[var(--sc-text-tertiary)]"
              />
              <span
                className="max-w-[140px] truncate"
                title={
                  r.warehouseCode && r.warehouseName
                    ? `${r.warehouseCode} — ${r.warehouseName}`
                    : (r.warehouseName ?? r.warehouseCode ?? undefined)
                }
              >
                {r.warehouseCode ?? r.warehouseName ?? t('unknownWarehouse')}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'carrierAndBooking',
        label: t('carrierAndBooking'),
        render: (r) => {
          const carrierInfo = getCarrierDisplayInfo(r.carrierCode, r.trackingNumber);
          return (
            <div className="flex max-w-[155px] flex-col items-start gap-1">
              <div className="flex flex-wrap items-center gap-1">
                <span
                  className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${carrierInfo.badgeClass}`}
                >
                  {carrierInfo.code}
                </span>
                <BookingStatusBadge row={r} />
              </div>
              {r.bookingState === 'FAILED' && r.failureCode && (
                <span className="text-[11px] leading-tight text-[var(--sc-error-dark)]">
                  {t(failureReasonKey(r.failureCode))}
                </span>
              )}
              {r.bookingState === 'CONFIRMED' && !r.labelAvailable && (
                <span className="text-[11px] leading-tight text-[var(--sc-text-tertiary)]">
                  {t('labelFetching')}
                </span>
              )}
            </div>
          );
        },
      },
    ];

    if (canViewAmounts) {
      cols.push({
        key: 'amounts',
        label: t('codAndShip'),
        align: 'right',
        render: (r) => {
          const isZeroCod = r.codAmountVnd === '0';
          return (
            <div className="flex flex-col items-end gap-0.5 whitespace-nowrap">
              {r.codAmountVnd === null ? (
                <span className="text-xs text-[var(--sc-text-tertiary)]">—</span>
              ) : isZeroCod ? (
                <span className="text-xs text-[var(--sc-text-tertiary)]">{t('noCod')}</span>
              ) : (
                <span className="tabular-nums text-[13px] font-semibold text-[var(--sc-text-primary)]">
                  {formatVnd(r.codAmountVnd, locale)}
                </span>
              )}
              <span
                className="tabular-nums text-[11px] text-[var(--sc-text-secondary)]"
                title={
                  r.shippingFeeSource ? t(`shippingFeeSources.${r.shippingFeeSource}`) : undefined
                }
              >
                {r.shippingFeeVnd !== null
                  ? t('shipPrefix', { amount: formatVnd(r.shippingFeeVnd, locale) })
                  : t('shippingFeeNotReady')}
              </span>
            </div>
          );
        },
      });
    }

    cols.push(
      {
        key: 'status',
        label: t('journey'),
        render: (r) => <JourneyStatusBadge status={r.status} />,
      },
      {
        key: 'createdAt',
        label: t('created'),
        render: (r) => {
          const created = new Date(r.createdAt);
          return (
            <time dateTime={r.createdAt} className="flex flex-col whitespace-nowrap tabular-nums">
              <span className="text-xs font-medium text-[var(--sc-text-primary)]">
                {dateFormat.format(created)}
              </span>
              <span className="text-[11px] text-[var(--sc-text-tertiary)]">
                {timeFormat.format(created)}
              </span>
            </time>
          );
        },
      },
      {
        key: 'actions',
        label: <span className="sr-only">{t('actions')}</span>,
        align: 'right',
        render: (r) => (
          <div className="flex items-center justify-end">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('detailFor', { tracking: r.trackingNumber ?? r.id.slice(0, 8) })}
              title={t('view')}
              onClick={() => setSelected(r.id)}
              className="px-2"
            >
              <Eye aria-hidden="true" size={16} />
            </Button>
          </div>
        ),
      },
    );

    return cols;
  }, [canViewAmounts, copiedRowId, dateFormat, isPlatform, locale, t, timeFormat]);

  const filterTabs: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'ALL', label: t('filterAll'), count: stats.total },
    { key: 'CONFIRMED', label: t('filterConfirmed'), count: stats.confirmed },
    { key: 'FAILED', label: t('filterFailed'), count: stats.attention },
    { key: 'IN_PROGRESS', label: t('filterInProgress'), count: stats.inProgress },
  ];

  return (
    <section className="sc-page-enter space-y-5">
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        actions={
          <Button variant="secondary" disabled={loading} onClick={handleReload}>
            <RotateCw aria-hidden="true" size={16} className={loading ? 'animate-spin' : ''} />
            {t('reload')}
          </Button>
        }
      />

      {error && <Alert variant="error">{t('loadError')}</Alert>}

      {/* Summary KPI Strip */}
      <div
        className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
          canViewAmounts ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
        }`}
      >
        <SummaryStatCard
          label={t('summaryTotal')}
          value={loading ? '—' : String(stats.total)}
          subtext={
            loading
              ? ''
              : stats.returnCount > 0
                ? `${t('summaryActiveCount', { count: stats.confirmed })} · ${t('summaryReturnCount', { count: stats.returnCount })}`
                : t('summaryActiveCount', { count: stats.confirmed })
          }
          icon={<Package aria-hidden="true" size={18} />}
          tone="primary"
        />
        <SummaryStatCard
          label={t('summaryDelivered')}
          value={loading ? '—' : String(stats.delivered)}
          subtext={
            loading || stats.total === 0
              ? ''
              : `${Math.round((stats.delivered / stats.total) * 100)}%`
          }
          icon={<CheckCircle2 aria-hidden="true" size={18} />}
          tone="success"
        />
        <SummaryStatCard
          label={t('summaryAttention')}
          value={loading ? '—' : String(stats.attention)}
          subtext={loading ? '' : stats.attention === 0 ? t('summaryAllClear') : t('filterFailed')}
          icon={<AlertTriangle aria-hidden="true" size={18} />}
          tone={stats.attention > 0 ? 'error' : 'neutral'}
        />
        {canViewAmounts && (
          <SummaryStatCard
            label={t('summaryTotalCod')}
            value={loading ? '—' : formatVnd(stats.totalCod, locale)}
            subtext={
              loading ? '' : t('summaryTotalShip', { amount: formatVnd(stats.totalShip, locale) })
            }
            icon={<Banknote aria-hidden="true" size={18} />}
            tone="primary"
          />
        )}
      </div>
      <p className="m-0 -mt-2 text-xs text-[var(--sc-text-tertiary)]">{t('summaryPageScope')}</p>

      {/* Main Shipments Table Card */}
      <Card padding="none" className="overflow-hidden">
        {/* Toolbar: Search + Quick status filters + Carrier filter */}
        <div className="flex flex-col gap-3 border-b border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterTabs.map((tab) => {
              const isActive = statusFilter === tab.key;
              return (
                <Button
                  key={tab.key}
                  variant={isActive ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setStatusFilter(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.25 text-[11px] font-semibold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </Button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-64">
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('searchPlaceholder')}
                aria-label={t('searchPlaceholder')}
                leftIcon={<Search aria-hidden="true" size={15} />}
                className="h-9 text-xs"
              />
            </div>
            <div className="w-full sm:w-40">
              <Select
                aria-label={t('carrier')}
                value={carrierFilter}
                onChange={(e) => setCarrierFilter(e.target.value)}
                options={carrierOptions}
                className="h-9 text-xs"
              />
            </div>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={handleClearFilters}>
                <X aria-hidden="true" size={14} />
                {t('clearFilters')}
              </Button>
            )}
          </div>
        </div>

        <DataTable
          ariaLabel={t('title')}
          dense
          data={filteredRows}
          isLoading={loading}
          emptyMessage={error ? t('loadError') : hasActiveFilters ? t('filteredEmpty') : t('empty')}
          getRowKey={(r) => r.id}
          columns={columns}
        />

        <nav
          aria-label={t('pagination')}
          className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sc-border-default)] px-4 py-3"
        >
          <p className="m-0 text-[13px] text-[var(--sc-text-secondary)]" aria-live="polite">
            {loading
              ? t('loading')
              : t('pageSummary', { page: history.length + 1, count: filteredRows.length })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || !history.length}
              onClick={handlePrevious}
            >
              <ChevronLeft aria-hidden="true" size={16} />
              {t('previous')}
            </Button>
            <Button variant="secondary" size="sm" disabled={loading || !next} onClick={handleNext}>
              {t('next')}
              <ChevronRight aria-hidden="true" size={16} />
            </Button>
          </div>
        </nav>
      </Card>

      {selected && (
        <ShipmentDetail
          key={selected}
          id={selected}
          isPlatform={isPlatform}
          canViewAmounts={canViewAmounts}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}

interface SummaryStatCardProps {
  label: string;
  value: string;
  subtext: string;
  icon: React.ReactNode;
  tone: 'primary' | 'success' | 'error' | 'neutral';
}

const STAT_TONE_CLASSES: Readonly<Record<SummaryStatCardProps['tone'], string>> = {
  primary: 'bg-[var(--sc-primary-alpha-12)] text-[var(--sc-primary)]',
  success: 'bg-[var(--sc-success-bg)] text-[var(--sc-success-dark)]',
  error: 'bg-[var(--sc-error-bg)] text-[var(--sc-error-dark)]',
  neutral: 'bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]',
};

function SummaryStatCard({ label, value, subtext, icon, tone }: SummaryStatCardProps) {
  return (
    <Card padding="md" className={tone === 'error' ? 'border-[var(--sc-error-border)]' : undefined}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="m-0 text-xs font-medium text-[var(--sc-text-secondary)]">{label}</p>
          <p className="m-0 truncate text-xl font-bold tabular-nums text-[var(--sc-text-primary)]">
            {value}
          </p>
          {subtext && (
            <p className="m-0 truncate text-xs text-[var(--sc-text-tertiary)]">{subtext}</p>
          )}
        </div>
        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${STAT_TONE_CLASSES[tone]}`}
        >
          {icon}
        </span>
      </div>
    </Card>
  );
}

function BookingStatusBadge({ row }: { row: Shipment }) {
  const t = useTranslations('Shipments');
  return (
    <Badge
      status={
        row.bookingState === 'UNKNOWN'
          ? 'warning'
          : row.bookingState === 'FAILED'
            ? 'error'
            : row.bookingState === 'CONFIRMED' || row.bookingState === 'COMPLETED'
              ? 'success'
              : 'info'
      }
      label={t(`states.${row.bookingState}`)}
    />
  );
}

function JourneyStatusBadge({ status }: { status: string }) {
  const t = useTranslations('Shipments');
  const badgeProps = getJourneyBadgeProps(status);
  const label = t.has(`journeyStatuses.${status}`)
    ? t(`journeyStatuses.${status}`)
    : t('journeyUnknown');

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-2.5 py-0.5">
      <span className={`h-2 w-2 rounded-full ${badgeProps.dotColor}`} />
      <span className="text-xs font-medium text-[var(--sc-text-primary)]">{label}</span>
    </span>
  );
}

function ShipmentDetail({
  id,
  isPlatform,
  canViewAmounts,
  onClose,
}: {
  id: string;
  isPlatform: boolean;
  canViewAmounts: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('Shipments');
  const locale = useLocale();
  const { can } = useAccess();
  const [row, setRow] = useState<Shipment | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelResult, setCancelResult] = useState<CancelResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    setRow(null);
    setError(false);
    void shipmentApi
      .detail(id, abort.signal)
      .then((r) => {
        if (!cancelled) setRow(r);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [id, revision]);

  const carrierInfo = useMemo(
    () => (row ? getCarrierDisplayInfo(row.carrierCode, row.trackingNumber) : null),
    [row],
  );

  const notifications = useTranslations('Notifications');
  const [copyErrorId, setCopyErrorId] = useState('');
  const copyTracking = async () => {
    if (!row?.trackingNumber) return;
    setCopyErrorId('');
    try {
      await navigator.clipboard.writeText(row.trackingNumber);
    } catch {
      setCopied(false);
      setCopyErrorId(id);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  async function cancel() {
    const authRevision = useAuthStore.getState().revision;
    setBusy(true);
    setError(false);
    try {
      const result = await shipmentApi.cancel(id);
      if (authRevision !== useAuthStore.getState().revision) return;
      setCancelResult(result);
      setConfirmCancel(false);
      setRevision((v) => v + 1);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const [preview, setPreview] = useState(false);
  const [downloading, setDownloading] = useState(false);
  async function downloadLabel() {
    const authRevision = useAuthStore.getState().revision;
    setDownloading(true);
    setError(false);
    try {
      const pdf = await shipmentApi.label(id);
      if (authRevision !== useAuthStore.getState().revision) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(pdf);
      link.href = url;
      link.download = `shipment-${id}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(true);
    } finally {
      setDownloading(false);
    }
  }
  const loadLabel = useCallback((signal: AbortSignal) => shipmentApi.label(id, signal), [id]);
  if (preview && row?.id === id && can('shipments.label.download')) {
    return (
      <LabelPreview
        key={id}
        trackingNumber={row.trackingNumber}
        load={loadLabel}
        onClose={() => setPreview(false)}
      />
    );
  }

  const weightLabel = row ? formatWeightG(row.chargeableWeightG, locale) : null;

  return (
    <Modal isOpen onClose={onClose} title={t('detail')} width="780px">
      <div className="space-y-5">
        {error && <Alert variant="error">{t('loadError')}</Alert>}
        {row ? (
          <>
            {/* Header info bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] p-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-bold text-[var(--sc-text-primary)]">
                    {row.trackingNumber ?? t('notBooked')}
                  </span>
                  {row.trackingNumber && (
                    <button
                      type="button"
                      onClick={() => void copyTracking()}
                      aria-label={t('copyTrackingNumber')}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--sc-text-secondary)] hover:bg-[var(--sc-bg-surface)]"
                      title={t('copyTrackingNumber')}
                    >
                      {copied ? (
                        <>
                          <Check size={12} className="text-[var(--sc-success)]" />
                          <span className="font-medium text-[var(--sc-success-dark)]">
                            {t('copied')}
                          </span>
                        </>
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>
                  )}
                  {row.direction === 'RETURN' && (
                    <Badge status="warning" label={t('directions.RETURN')} />
                  )}
                </div>
                {copyErrorId === id && (
                  <Alert variant="error" compact>
                    {notifications('copyFailed')}
                  </Alert>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--sc-text-secondary)]">
                  {carrierInfo && (
                    <span
                      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${carrierInfo.badgeClass}`}
                    >
                      {carrierInfo.name}
                    </span>
                  )}
                  {isPlatform && row.tenantName && (
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--sc-text-primary)]">
                      <Store aria-hidden="true" size={12} className="text-[var(--sc-primary)]" />
                      {row.tenantName}
                    </span>
                  )}
                  {(row.warehouseCode || row.warehouseName) && (
                    <span className="inline-flex items-center gap-1">
                      <Warehouse aria-hidden="true" size={12} />
                      {row.warehouseCode ?? row.warehouseName}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <BookingStatusBadge row={row} />
                <JourneyStatusBadge status={row.status} />
              </div>
            </div>

            {/* Financial summary bar for authorized roles */}
            {canViewAmounts && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-4 py-3">
                  <div>
                    <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('cod')}</p>
                    <p className="m-0 mt-0.5 text-lg font-bold tabular-nums text-[var(--sc-text-primary)]">
                      {row.codAmountVnd !== null ? formatVnd(row.codAmountVnd, locale) : '—'}
                    </p>
                  </div>
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--sc-primary-alpha-12)] text-[var(--sc-primary)]">
                    <Banknote aria-hidden="true" size={18} />
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-4 py-3">
                  <div>
                    <p className="m-0 text-xs text-[var(--sc-text-secondary)]">
                      {t('shippingFee')}
                      {row.shippingFeeSource
                        ? ` · ${t(`shippingFeeSources.${row.shippingFeeSource}`)}`
                        : ''}
                    </p>
                    <p className="m-0 mt-0.5 text-lg font-bold tabular-nums text-[var(--sc-text-primary)]">
                      {row.shippingFeeVnd !== null
                        ? formatVnd(row.shippingFeeVnd, locale)
                        : t('shippingFeeNotReady')}
                    </p>
                  </div>
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]">
                    <Truck aria-hidden="true" size={18} />
                  </span>
                </div>
              </div>
            )}

            {/* Visual Stepper */}
            <ShipmentJourneyStepper status={row.status} bookingState={row.bookingState} />

            {/* Alerts */}
            {row.bookingState === 'FAILED' && row.failureCode && (
              <Alert variant="error">
                {t(failureReasonKey(row.failureCode))}
                <span className="mt-1 block font-mono text-xs opacity-75">
                  {t('failureCodeLabel', { code: row.failureCode })}
                </span>
              </Alert>
            )}
            {row.bookingState === 'UNKNOWN' && <Alert variant="warning">{t('verifyNotice')}</Alert>}
            {row.bookingState === 'CONFIRMED' && !row.labelAvailable && (
              <Alert variant="info">{t('confirmedLabelNotice')}</Alert>
            )}
            {can('shipments.sla.view') && row.failureCode && row.bookingState !== 'CONFIRMED' && (
              <Alert variant="warning">
                {t(`dispatchFailures.${getDispatchFailureGuidance(row.failureCode) ?? 'review'}`)}
              </Alert>
            )}

            {/* Details Grid */}
            <dl className="m-0 grid grid-cols-1 gap-3 rounded-xl border border-[var(--sc-border-default)] p-4 text-sm sm:grid-cols-2">
              {isPlatform && (
                <div>
                  <dt className="text-xs text-[var(--sc-text-secondary)]">{t('shop')}</dt>
                  <dd className="m-0 font-medium text-[var(--sc-text-primary)]">
                    {row.tenantName ?? t('unknownShop')}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('warehouse')}</dt>
                <dd className="m-0 font-medium text-[var(--sc-text-primary)]">
                  {row.warehouseCode
                    ? row.warehouseName
                      ? `${row.warehouseCode} — ${row.warehouseName}`
                      : row.warehouseCode
                    : (row.warehouseName ?? t('unknownWarehouse'))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('direction')}</dt>
                <dd className="m-0 font-medium text-[var(--sc-text-primary)]">
                  {t(`directions.${row.direction}`)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('weight')}</dt>
                <dd className="m-0 font-medium tabular-nums text-[var(--sc-text-primary)]">
                  {weightLabel ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('packageId')}</dt>
                <dd className="m-0 break-all font-mono text-xs text-[var(--sc-text-secondary)]">
                  {row.packingRecordId ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('shipmentId')}</dt>
                <dd className="m-0 break-all font-mono text-xs text-[var(--sc-text-secondary)]">
                  {row.id}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sc-border-default)] pt-4">
              <div className="flex flex-wrap items-center gap-2">
                {can('shipments.label.download') && (
                  <>
                    <Button
                      variant="primary"
                      disabled={busy || downloading || !row.labelAvailable}
                      onClick={() => setPreview(true)}
                    >
                      {t('viewLabel')}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy || downloading || !row.labelAvailable}
                      onClick={() => void downloadLabel()}
                    >
                      {downloading ? t('downloading') : t('download')}
                    </Button>
                  </>
                )}
                {can('shipments.cancel') &&
                  (row.bookingState === 'CONFIRMED' || row.bookingState === 'CANCEL_UNKNOWN') &&
                  (confirmCancel ? (
                    <div className="flex items-center gap-2">
                      <Button variant="danger" disabled={busy} onClick={() => void cancel()}>
                        {t('cancelSubmit')}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setConfirmCancel(false)}
                      >
                        {t('cancelDismiss')}
                      </Button>
                    </div>
                  ) : (
                    <Button variant="danger" disabled={busy} onClick={() => setConfirmCancel(true)}>
                      {t('cancelAction')}
                    </Button>
                  ))}
              </div>

              <Button variant="secondary" disabled={busy} onClick={() => setRevision((v) => v + 1)}>
                <RotateCw size={14} className={busy ? 'animate-spin' : ''} />
                {t('reload')}
              </Button>
            </div>

            {cancelResult && <Alert variant="info">{t(`cancelResults.${cancelResult}`)}</Alert>}
            {row.bookingState === 'CANCEL_UNKNOWN' && (
              <Alert variant="warning">{t('cancelUnknownNotice')}</Alert>
            )}

            {/* Timeline */}
            <ShipmentTimeline
              key={`${id}:${revision}`}
              id={id}
              carrierCode={row.carrierCode}
              trackingNumber={row.trackingNumber}
              status={row.status}
            />
          </>
        ) : !error ? (
          <div className="py-12 text-center text-sm text-[var(--sc-text-tertiary)]">
            {t('loading')}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
