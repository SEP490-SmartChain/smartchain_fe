import { useEffect, useState } from 'react';

import {
  Clock,
  FileText,
  Image as ImageIcon,
  Mail,
  MessageSquareText,
  Package,
  RefreshCw,
  RotateCcw,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Badge, Button, Input, PageHeader, Select } from '@/components/Common';
import { SellerWithdrawalForm, orderScope } from '@/features/orders';
import { getCarrierDisplayInfo, LabelPreview } from '@/features/shipments';
import { useAccess } from '@/hooks/useAccess';
import { createUuid } from '@/lib/uuid';
import { useAuthStore } from '@/stores/authStore';

import { InventoryWorkflowAction, type WorkflowAction } from './InventoryWorkflowAction';
import { ReturnActionForm, type ReturnAction } from './ReturnActionForm';
import { ReturnProgressStepper } from './ReturnProgressStepper';
import { ReturnRequestForm } from './ReturnRequestForm';
import { returnWorkflowApi, type ReturnLine, type ReturnRecord } from '../api/returnWorkflowApi';
import { useWarehouseOptions } from '../hooks/useWarehouseOptions';
import {
  countReturnGroups,
  filterReturnRecords,
  type ReturnStatusGroup,
} from '../lib/returnDisplay';

const CLASSIFICATION_STATUS: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  ACCEPTED: 'success',
  DAMAGED: 'error',
  UNKNOWN: 'warning',
  PENDING: 'default',
};
const INSPECTION_OPEN = ['ARRIVED', 'INSPECTING', 'REVIEW_PENDING'];

function showDue(r: ReturnRecord): boolean {
  return Boolean(r.inspectionDueAt) && INSPECTION_OPEN.includes(r.status);
}

function getSellerHintKey(
  status: string,
): 'hintRequested' | 'hintInTransit' | 'hintInspecting' | null {
  if (status === 'REQUESTED') return 'hintRequested';
  if (status === 'IN_TRANSIT') return 'hintInTransit';
  if (INSPECTION_OPEN.includes(status)) return 'hintInspecting';
  return null;
}

export function ReturnsWorkspace() {
  const revision = useAuthStore((s) => s.revision);
  return <ReturnsContent key={revision} />;
}

function ReturnsContent() {
  const t = useTranslations('Returns'),
    { can, actorScope } = useAccess();
  const permitted = can('returns.view') || can('returns.operations.view'),
    isOps = can('returns.operations.view'),
    scopeToContract = actorScope === 'TENANT' && can('contract.sign'),
    {
      warehouses,
      error: warehouseError,
      isLoading: warehouseLoading,
      refetch,
    } = useWarehouseOptions(permitted, {
      scopeToContract,
      includeReturnOriginWarehouses: scopeToContract,
    });
  const [selected, setSelected] = useState(''),
    [cursor, setCursor] = useState<string>(),
    [attempt, setAttempt] = useState(0),
    [requesting, setRequesting] = useState(false),
    [action, setAction] = useState<ReturnAction | null>(null);
  const [disposal, setDisposal] = useState<WorkflowAction | null>(null);
  const [withdrawal, setWithdrawal] = useState<{ warehouseId: string; lotId: string } | null>(null);
  const wh = warehouses.some((w) => w.id === selected)
    ? selected
    : warehouses.length === 1
      ? warehouses[0].id
      : '';
  const hasActiveModal = requesting || !!action || !!disposal || !!withdrawal;
  if (!permitted) return <Alert variant="error" title={t('forbidden')} />;
  return (
    <div className="space-y-5">
      <PageHeader
        title={t('title')}
        description={t(isOps ? 'opsDescription' : 'sellerDescription')}
      />
      <div className="sc-surface flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="w-full sm:max-w-sm">
          {!warehouseLoading && !warehouseError && warehouses.length === 1 ? (
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-primary-alpha-12)] text-[var(--sc-primary)]">
                <Warehouse size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('warehouse')}</p>
                <p className="m-0 truncate text-sm font-semibold text-[var(--sc-text-primary)]">
                  {warehouses[0].code} — {warehouses[0].name}
                </p>
              </div>
            </div>
          ) : (
            <Select
              label={t('warehouse')}
              value={wh}
              disabled={hasActiveModal || warehouseLoading}
              onChange={(e) => {
                setSelected(e.target.value);
                setCursor(undefined);
              }}
              placeholder={t('chooseWarehouse')}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` }))}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!wh || hasActiveModal}
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {t('refresh')}
          </Button>
          {can('returns.request') && wh && (
            <Button
              disabled={!!action || !!disposal || !!withdrawal}
              onClick={() => setRequesting(true)}
            >
              <RotateCcw size={15} aria-hidden="true" />
              {t('request')}
            </Button>
          )}
        </div>
      </div>
      {warehouseLoading && <p role="status">{t('loading')}</p>}
      {warehouseError && (
        <Alert variant="error" title={t('loadError')}>
          <Button onClick={refetch}>{t('retry')}</Button>
        </Alert>
      )}
      {!warehouseLoading && !warehouseError && warehouses.length === 0 && (
        <p>{t('noWarehouses')}</p>
      )}
      {wh && (
        <ReturnQueue
          key={`${wh}:${cursor ?? ''}:${attempt}`}
          onChanged={() => setAttempt((n) => n + 1)}
          warehouseId={wh}
          cursor={cursor}
          onCursor={setCursor}
          onAction={setAction}
          onDisposal={setDisposal}
          onWithdrawal={(lotId) => setWithdrawal({ warehouseId: wh, lotId })}
        />
      )}
      {requesting && (
        <ReturnRequestForm
          warehouseId={wh}
          onClose={() => setRequesting(false)}
          onAccepted={() => {
            setRequesting(false);
            setCursor(undefined);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {action && (
        <ReturnActionForm
          warehouseId={wh}
          action={action}
          onClose={() => setAction(null)}
          onAccepted={() => {
            setAction(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {disposal && (
        <InventoryWorkflowAction
          warehouseId={wh}
          action={disposal}
          onClose={() => setDisposal(null)}
          onAccepted={() => {
            setDisposal(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {withdrawal && (
        <SellerWithdrawalForm
          isOpen
          scope={orderScope()}
          initialLot={withdrawal}
          onClose={() => setWithdrawal(null)}
          onAccepted={() => {
            setWithdrawal(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

function ReturnQueue({
  warehouseId,
  cursor,
  onCursor,
  onAction,
  onDisposal,
  onWithdrawal,
  onChanged,
}: {
  warehouseId: string;
  cursor?: string;
  onCursor: (value: string | undefined) => void;
  onAction: (value: ReturnAction) => void;
  onDisposal: (value: WorkflowAction) => void;
  onWithdrawal: (lotId: string) => void;
  onChanged: () => void;
}) {
  const t = useTranslations('Returns'),
    inventory = useTranslations('InventoryDetail'),
    orders = useTranslations('Orders'),
    locale = useLocale(),
    { can } = useAccess();
  const isOps = can('returns.operations.view');
  const canCancel = can('returns.request') && !isOps;
  const shipments = useTranslations('Shipments');
  const [label, setLabel] = useState<{
    shipmentId: string;
    load: (signal: AbortSignal) => Promise<Blob>;
  } | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null),
    [cancelError, setCancelError] = useState(false),
    [cancelling, setCancelling] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ReturnStatusGroup>('all');
  const [searchQuery, setSearchQuery] = useState('');

  async function cancelRequest(r: ReturnRecord) {
    setCancelling(true);
    setCancelError(false);
    try {
      await returnWorkflowApi.command(warehouseId, `${r.id}/cancel`, {
        operationId: createUuid(),
        expectedVersion: r.version,
      });
      setCancelId(null);
      onChanged();
    } catch {
      setCancelError(true);
    } finally {
      setCancelling(false);
    }
  }

  const timestamp = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
  const [records, setRecords] = useState<ReturnRecord[]>([]),
    [next, setNext] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false),
    [downloadError, setDownloadError] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void returnWorkflowApi
      .list(warehouseId, cursor, abort.signal)
      .then((p) => {
        if (!abort.signal.aborted) {
          setRecords(p.items);
          setNext(p.nextCursor);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [warehouseId, cursor]);

  async function photo(id: string, lineId: string) {
    setDownloadError(false);
    try {
      const { downloadUrl } = await returnWorkflowApi.download(warehouseId, id, lineId);
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    } catch {
      setDownloadError(true);
    }
  }

  const sortedRecords = [...records].sort(
    (a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt),
  );
  const groupCounts = countReturnGroups(records);
  const filteredRecords = filterReturnRecords(sortedRecords, statusFilter, searchQuery);

  const filterTabs: { id: ReturnStatusGroup; label: string; count: number }[] = [
    { id: 'all', label: t('filterAll'), count: groupCounts.all },
    { id: 'active', label: t('filterActive'), count: groupCounts.active },
    { id: 'completed', label: t('filterCompleted'), count: groupCounts.completed },
    ...(groupCounts.cancelled > 0
      ? [{ id: 'cancelled' as const, label: t('filterCancelled'), count: groupCounts.cancelled }]
      : []),
  ];

  function resolveReverseStatusLabel(status: string | null): string {
    if (!status) return inventory('statusUnknown');
    if (t.has(`reverseStatus_${status}`)) return t(`reverseStatus_${status}`);
    if (orders.has(`statuses.${status}`)) return orders(`statuses.${status}`);
    return inventory('statusUnknown');
  }

  return (
    <div className="space-y-4" aria-busy={loading}>
      {loading && <p role="status">{t('loading')}</p>}
      {(error || downloadError) && <Alert variant="error" title={t('loadError')} />}
      {!loading && !error && records.length === 0 && <p>{t('empty')}</p>}

      {!loading && !error && records.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('progressLabel')}>
            {filterTabs.map((item) => {
              const active = statusFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(item.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[var(--sc-primary)] bg-[var(--sc-primary-alpha-12)] text-[var(--sc-primary)]'
                      : 'border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] text-[var(--sc-text-secondary)] hover:border-[var(--sc-primary-light)] hover:text-[var(--sc-text-primary)]'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="tabular-nums opacity-80">{item.count}</span>
                </button>
              );
            })}
          </div>
          <div className="w-full sm:w-72">
            <Input
              type="search"
              placeholder={t('searchReturns')}
              aria-label={t('searchReturns')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      )}

      {!loading && !error && records.length > 0 && filteredRecords.length === 0 && (
        <div className="sc-surface flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="m-0 text-sm text-[var(--sc-text-secondary)]">{t('emptyFiltered')}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setStatusFilter('all');
              setSearchQuery('');
            }}
          >
            {t('clearFilters')}
          </Button>
        </div>
      )}

      {filteredRecords.map((r) => {
        const showReason = Boolean(r.reason) && r.kind !== 'FAILED_DELIVERY';
        const showDueInfo = Boolean(showDue(r) && r.inspectionDueAt);
        const showNotice = Boolean(isOps && r.warehouseNoticeStatus);
        const hasContextInfo =
          showReason || Boolean(r.reverseTrackingNumber) || showDueInfo || showNotice;
        const sellerHintKey = !isOps ? getSellerHintKey(r.status) : null;
        const shipmentId = can('returns.view') && r.reverseLabelShipmentId;
        const { trackingUrl } = getCarrierDisplayInfo(
          r.reverseCarrierCode,
          r.reverseTrackingNumber,
        );
        const trackingCode = trackingUrl ? (
          <a
            href={trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all font-mono text-xs text-[var(--sc-primary)] underline underline-offset-2"
          >
            {r.reverseTrackingNumber}
          </a>
        ) : (
          <span className="break-all font-mono text-xs">{r.reverseTrackingNumber}</span>
        );

        return (
          <section key={r.id} className="sc-surface overflow-hidden">
            {shipmentId && label?.shipmentId === shipmentId && (
              <LabelPreview
                key={shipmentId}
                trackingNumber={r.reverseTrackingNumber}
                load={label.load}
                onClose={() => setLabel(null)}
              />
            )}
            <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/40 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-2 py-0.5 font-mono text-xs text-[var(--sc-text-secondary)]">
                  #{r.id.slice(0, 8).toUpperCase()}
                </span>
                <h2 className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
                  {t(r.kind)}
                </h2>
                <Badge
                  status={
                    r.status === 'COMPLETED' || r.status === 'RESTOCKED'
                      ? 'success'
                      : r.status === 'CANCELLED'
                        ? 'error'
                        : 'info'
                  }
                  label={
                    t.has(`status_${r.status}`)
                      ? t(`status_${r.status}`)
                      : inventory('statusUnknown')
                  }
                />
              </div>
              <time
                dateTime={r.requestedAt}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)] tabular-nums"
              >
                <Clock size={13} aria-hidden="true" />
                {timestamp.format(new Date(r.requestedAt))}
              </time>
            </header>

            <div className="space-y-4 p-5">
              <ReturnProgressStepper
                status={r.status}
                trackingCode={r.reverseTrackingNumber ? trackingCode : null}
              />

              {r.inspectionOverdue && <Alert variant="warning" title={t('overdue')} />}

              {r.kind === 'POST_DELIVERY' && r.status === 'AUTHORIZED' && !r.reverseBookingState ? (
                <Alert variant="info" title={t('reversePending')} />
              ) : (
                sellerHintKey && (
                  <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t(sellerHintKey)}</p>
                )
              )}

              {hasContextInfo && (
                <dl className="m-0 grid gap-3 rounded-[10px] bg-[var(--sc-bg-secondary)]/55 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  {showReason && (
                    <div className="min-w-0">
                      <dt className="flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)]">
                        <MessageSquareText size={13} aria-hidden="true" />
                        {t('reason')}
                      </dt>
                      <dd className="m-0 mt-1 text-sm text-[var(--sc-text-primary)]">{r.reason}</dd>
                    </div>
                  )}
                  {r.reverseTrackingNumber && (
                    <div className="min-w-0">
                      <dt className="flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)]">
                        <Truck size={13} aria-hidden="true" />
                        {t('reverseTracking')}
                      </dt>
                      <dd className="m-0 mt-1 flex flex-wrap items-center gap-2">
                        {trackingCode}
                        {shipmentId && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setLabel({
                                shipmentId,
                                load: (signal) =>
                                  returnWorkflowApi.label(warehouseId, r.id, shipmentId, signal),
                              })
                            }
                          >
                            {shipments('viewLabel')}
                          </Button>
                        )}
                        <Badge
                          size="sm"
                          status={
                            r.reverseShipmentStatus === 'DELIVERED'
                              ? 'success'
                              : r.reverseShipmentStatus === 'CANCELLED'
                                ? 'error'
                                : 'info'
                          }
                          label={resolveReverseStatusLabel(r.reverseShipmentStatus)}
                        />
                      </dd>
                    </div>
                  )}
                  {showDueInfo && r.inspectionDueAt && (
                    <div className="min-w-0">
                      <dt className="flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)]">
                        <Clock size={13} aria-hidden="true" />
                        {t('inspectionDue')}
                      </dt>
                      <dd className="m-0 mt-1 tabular-nums" title={t('inspectionDueHint')}>
                        {timestamp.format(new Date(r.inspectionDueAt))}
                      </dd>
                    </div>
                  )}
                  {showNotice && r.warehouseNoticeStatus && (
                    <div className="min-w-0">
                      <dt className="flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)]">
                        <Mail size={13} aria-hidden="true" />
                        {t('warehouseNotice')}
                      </dt>
                      <dd
                        className={`m-0 mt-1 ${r.warehouseNoticeStatus === 'FAILED' ? 'text-[var(--sc-error)]' : ''}`}
                      >
                        {t.has(`notice_${r.warehouseNoticeStatus}`)
                          ? t(`notice_${r.warehouseNoticeStatus}`)
                          : inventory('statusUnknown')}
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              <div className="flex flex-wrap gap-2 empty:hidden">
                {canCancel &&
                  r.kind === 'POST_DELIVERY' &&
                  !r.arrivedAt &&
                  ['REQUESTED', 'AUTHORIZED'].includes(r.status) &&
                  (cancelId === r.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm">{t('cancelConfirm')}</span>
                      <Button
                        variant="danger"
                        size="sm"
                        isLoading={cancelling}
                        onClick={() => void cancelRequest(r)}
                      >
                        {t('confirmCancel')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={cancelling}
                        onClick={() => setCancelId(null)}
                      >
                        {t('keepRequest')}
                      </Button>
                      {cancelError && <Alert variant="error" title={t('cancelError')} />}
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setCancelError(false);
                        setCancelId(r.id);
                      }}
                    >
                      {t('cancelAction')}
                    </Button>
                  ))}
                {can('returns.authorize') && r.status === 'REQUESTED' && (
                  <Button
                    onClick={() => onAction({ kind: 'authorize', id: r.id, version: r.version })}
                  >
                    {t('authorize')}
                  </Button>
                )}
                {can('returns.receive') && ['AUTHORIZED', 'IN_TRANSIT'].includes(r.status) && (
                  <Button
                    onClick={() =>
                      onAction({
                        kind: 'arrival',
                        id: r.id,
                        version: r.version,
                        label: r.reverseTrackingNumber
                          ? t('waybillLabel', { code: r.reverseTrackingNumber })
                          : undefined,
                      })
                    }
                  >
                    {t('arrival')}
                  </Button>
                )}
              </div>

              <div className="space-y-3">
                {r.lines.map((l) => (
                  <ReturnLineItem
                    key={l.id}
                    record={r}
                    line={l}
                    isOps={isOps}
                    onViewPhoto={() => void photo(r.id, l.id)}
                    onAction={onAction}
                    onDisposal={onDisposal}
                    onWithdrawal={onWithdrawal}
                  />
                ))}
              </div>
            </div>

            <footer className="border-t border-[var(--sc-border-light)] bg-[var(--sc-bg-secondary)]/20 px-5 py-2.5">
              <details className="text-xs text-[var(--sc-text-secondary)]">
                <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
                  {t('technicalDetails')}
                </summary>
                <div className="mt-1.5 space-y-1 font-mono break-all">
                  <p className="m-0">
                    {t('returnReference')}: {r.id}
                  </p>
                  {!isOps &&
                    r.lines.map((l) => (
                      <p key={l.id} className="m-0">
                        {l.sku} · {t('lot')}: {l.lotCode}
                      </p>
                    ))}
                </div>
              </details>
            </footer>
          </section>
        );
      })}

      <div className="flex gap-2">
        {cursor && (
          <Button variant="outline" onClick={() => onCursor(undefined)}>
            {t('first')}
          </Button>
        )}
        {next && (
          <Button variant="outline" onClick={() => onCursor(next)}>
            {t('next')}
          </Button>
        )}
      </div>
    </div>
  );
}

function ReturnLineItem({
  record: r,
  line: l,
  isOps,
  onViewPhoto,
  onAction,
  onDisposal,
  onWithdrawal,
}: {
  record: ReturnRecord;
  line: ReturnLine;
  isOps: boolean;
  onViewPhoto: () => void;
  onAction: (value: ReturnAction) => void;
  onDisposal: (value: WorkflowAction) => void;
  onWithdrawal: (lotId: string) => void;
}) {
  const t = useTranslations('Returns');
  const { can } = useAccess();
  const showReviewBadge = isOps || !l.reviewed || l.restockedQty + l.quarantinedQty === 0;

  return (
    <div className="space-y-3 rounded-[12px] border border-[var(--sc-border-default)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <Package
            size={16}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-[var(--sc-text-secondary)]"
          />
          <div className="min-w-0">
            <p className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">{l.sku}</p>
            {isOps && (
              <p
                className="m-0 truncate font-mono text-xs text-[var(--sc-text-tertiary)]"
                title={l.lotCode}
              >
                {t('lot')}: {l.lotCode}
              </p>
            )}
          </div>
        </div>
        {l.classification !== 'PENDING' && (
          <div className="flex flex-wrap gap-1.5">
            <Badge
              status={CLASSIFICATION_STATUS[l.classification] ?? 'default'}
              label={t(`classification_${l.classification}`)}
            />
            {showReviewBadge && (
              <Badge
                status={l.reviewed ? 'success' : 'warning'}
                variant="outline"
                label={t(l.reviewed ? 'reviewed' : 'pendingReview')}
              />
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[8px] bg-[var(--sc-bg-secondary)]/60 px-3.5 py-2.5 text-sm">
        <span>
          <span className="text-[var(--sc-text-secondary)]">{t('requestedQty')}: </span>
          <strong className="tabular-nums text-[var(--sc-text-primary)]">{l.requestedQty}</strong>
        </span>
        <span aria-hidden="true" className="text-[var(--sc-border-strong)]">
          ·
        </span>
        {!r.arrivedAt && l.receivedQty === 0 ? (
          <span className="text-xs text-[var(--sc-text-tertiary)]">{t('awaitingReceipt')}</span>
        ) : (
          <span>
            <span className="text-[var(--sc-text-secondary)]">{t('receivedQty')}: </span>
            <strong className="tabular-nums text-[var(--sc-text-primary)]">{l.receivedQty}</strong>
          </span>
        )}
        {(l.restockedQty > 0 || l.quarantinedQty > 0 || Boolean(r.arrivedAt)) && (
          <span aria-hidden="true" className="text-[var(--sc-border-strong)]">
            ·
          </span>
        )}
        {l.restockedQty > 0 && (
          <span className="font-semibold text-[var(--sc-success)] tabular-nums">
            {t('restockedQty')}: {l.restockedQty}
          </span>
        )}
        {l.quarantinedQty > 0 && (
          <span className="font-semibold text-[var(--sc-warning)] tabular-nums">
            {t('quarantinedQty')}: {l.quarantinedQty}
          </span>
        )}
        {l.restockedQty === 0 && l.quarantinedQty === 0 && r.arrivedAt && (
          <span className="text-xs text-[var(--sc-text-tertiary)]">{t('awaitingPutaway')}</span>
        )}
      </div>

      {l.reviewReason && (
        <p className="m-0 flex items-start gap-2 rounded-[8px] bg-[var(--sc-bg-secondary)]/35 px-3 py-2 text-xs text-[var(--sc-text-secondary)]">
          <FileText size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            {t('reviewNote')}:{' '}
            <span className="text-[var(--sc-text-primary)]">{l.reviewReason}</span>
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--sc-border-light)] pt-3 empty:hidden">
        {l.hasEvidence && (
          <Button variant="outline" size="sm" onClick={onViewPhoto}>
            <ImageIcon size={14} aria-hidden="true" />
            {t('viewPhoto')}
          </Button>
        )}
        {can('returns.inspect') &&
          r.arrivedAt &&
          !l.reviewed &&
          l.restockedQty + l.quarantinedQty === 0 && (
            <Button
              size="sm"
              onClick={() =>
                onAction({ kind: 'inspection', id: r.id, version: r.version, line: l })
              }
            >
              {t('inspection')}
            </Button>
          )}
        {can('returns.review') &&
          l.classification !== 'PENDING' &&
          l.hasEvidence &&
          !l.reviewed && (
            <Button
              size="sm"
              onClick={() => onAction({ kind: 'review', id: r.id, version: r.version, line: l })}
            >
              {t('review')}
            </Button>
          )}
        {can('returns.restock') && l.reviewed && l.restockedQty + l.quarantinedQty === 0 && (
          <Button
            size="sm"
            onClick={() => onAction({ kind: 'stock', id: r.id, version: r.version, line: l })}
          >
            {t('stock')}
          </Button>
        )}
        {can('returns.disposition') && l.quarantinedQty > 0 && l.targetStockId && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              onDisposal({
                kind: 'disposalRequest',
                stockId: l.targetStockId ?? undefined,
                maxQty: l.quarantinedQty,
              })
            }
          >
            {t('disposal')}
          </Button>
        )}
        {can('orders.withdrawal.create') && l.quarantinedQty > 0 && (
          <Button size="sm" variant="outline" onClick={() => onWithdrawal(l.lotId)}>
            {t('withdraw')}
          </Button>
        )}
      </div>
    </div>
  );
}
