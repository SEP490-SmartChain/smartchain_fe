import { useEffect, useRef, useState, type ReactNode } from 'react';

import { createPortal } from 'react-dom';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';

import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Button, Card, Input, Select, Tabs } from '@/components/Common';
import {
  clearFulfillmentPending,
  loadFulfillmentPending,
  persistFulfillmentPending,
} from '@/features/orders/lib/fulfillmentPending';
import { useRealtimeSync } from '@/features/realtime-notifications';
import { useAccess } from '@/hooks/useAccess';
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard';
import { notifyInlineError, notifyInvalidForm } from '@/lib/errorNotifications';
import { createUuid } from '@/lib/uuid';
import { ApiError } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';

import styles from './PackingWorkspace.module.css';
import { downloadHandoverEvidence, uploadHandoverEvidence } from '../api/handoverEvidenceApi';
import {
  packingApi,
  manifestCommandSchema,
  type HandoverOptions,
  type ManifestCommand,
  type PutbackTask,
} from '../api/packingApi';
import { pickingApi } from '../api/pickingApi';
import { isRejectedOperation } from '../lib/fulfillmentRetry';
import { createHandoverSignRecovery } from '../lib/handoverSignRecovery';
import { carrierPickupRecorded } from '../lib/handoverTracking';
import { handoverAckSchema, putbackFormSchema } from '../schemas/packingSchema';

import type {
  OutboundSeller,
  OutboundWarehouse,
  OutboundWarehouseScope,
} from '../types/outboundWarehouse.types';
import type { z } from 'zod';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function HandoverWorkspace({ scope }: { scope?: OutboundWarehouseScope } = {}) {
  const revision = useAuthStore((s) => s.revision),
    user = useAuthStore((s) => s.user);
  const [syncRevision, setSyncRevision] = useState(0);
  useRealtimeSync(['outbound.handover', 'shipments.tracking'], () => {
    setSyncRevision((n) => n + 1);
  });
  return (
    <HandoverSession
      key={`${user?.userId}:${revision}`}
      scopedWarehouse={scope?.warehouse}
      scopedSeller={scope?.seller}
      warehouseCount={scope?.warehouseCount}
      onNavigationLockChange={scope?.onNavigationLockChange}
      syncRevision={syncRevision}
    />
  );
}
function HandoverSession({
  scopedWarehouse,
  scopedSeller,
  warehouseCount,
  onNavigationLockChange,
  syncRevision = 0,
}: {
  scopedWarehouse?: OutboundWarehouse;
  scopedSeller?: OutboundSeller;
  warehouseCount?: number;
  onNavigationLockChange?: (locked: boolean) => void;
  syncRevision?: number;
} = {}) {
  const t = useTranslations('Packing'),
    { can } = useAccess();
  const actorId = useAuthStore((s) => s.user?.userId) ?? '';
  const [warehouses, setWarehouses] = useState<{ id: string; name: string; code: string }[]>([]),
    [localWarehouse, setWarehouse] = useState('');
  const [error, setError] = useState('');
  const [targetFulfillmentId, setTargetFulfillmentId] = useState<string | null>(null);
  const warehouse = scopedWarehouse?.id ?? localWarehouse;
  const warehouseName =
    scopedWarehouse?.name ?? warehouses.find((w) => w.id === warehouse)?.name ?? warehouse;
  const [searchParams, setSearchParams] = useSearchParams();
  const handoffWarehouse = searchParams.get('warehouse');
  const handoffFulfillmentRaw = searchParams.get('fulfillment');
  const handoffFulfillment =
    handoffFulfillmentRaw && UUID_RE.test(handoffFulfillmentRaw) ? handoffFulfillmentRaw : null;
  useEffect(() => {
    if (scopedWarehouse) {
      if (handoffWarehouse && handoffWarehouse === scopedWarehouse.id) {
        if (handoffFulfillment) {
          setTargetFulfillmentId(handoffFulfillment);
        }
        setSearchParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            next.delete('warehouse');
            next.delete('seller');
            next.delete('fulfillment');
            return next;
          },
          { replace: true },
        );
      } else if (!handoffWarehouse && handoffFulfillment && warehouseCount === 1) {
        setTargetFulfillmentId(handoffFulfillment);
        setSearchParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            next.delete('seller');
            next.delete('fulfillment');
            return next;
          },
          { replace: true },
        );
      }
      return;
    }
    const c = new AbortController();
    void pickingApi
      .warehouses(c.signal)
      .then((w) => {
        if (!c.signal.aborted) {
          setWarehouses(w);
          const authorizedTarget = handoffWarehouse
            ? w.find((item) => item.id === handoffWarehouse)
            : undefined;
          if (authorizedTarget) {
            setWarehouse(authorizedTarget.id);
            if (handoffFulfillment) {
              setTargetFulfillmentId(handoffFulfillment);
            }
            setSearchParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.delete('warehouse');
                next.delete('fulfillment');
                return next;
              },
              { replace: true },
            );
          } else if (w.length === 1) {
            setWarehouse(w[0]?.id ?? '');
            if (!handoffWarehouse && handoffFulfillment) {
              setTargetFulfillmentId(handoffFulfillment);
              setSearchParams(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete('fulfillment');
                  return next;
                },
                { replace: true },
              );
            }
          }
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError(t('loadError'));
      });
    return () => c.abort();
  }, [handoffFulfillment, handoffWarehouse, scopedWarehouse, setSearchParams, t, warehouseCount]);
  const warehouseSelector = scopedWarehouse ? undefined : (
    <Select
      label={t('warehouse')}
      value={warehouse}
      onChange={(e) => {
        setWarehouse(e.target.value);
        setTargetFulfillmentId(null);
      }}
      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
    />
  );
  return (
    <div className="space-y-5">
      {!scopedWarehouse && (
        <p className="text-sm text-[var(--sc-text-secondary)]">{t('handoverHint')}</p>
      )}
      {!warehouse && warehouseSelector && <Card>{warehouseSelector}</Card>}
      {error && <Alert variant="error">{error}</Alert>}
      {warehouse && (
        <WarehouseHandover
          key={warehouse}
          actorId={actorId}
          warehouse={warehouse}
          sellerId={scopedSeller?.id}
          warehouseSelector={warehouseSelector}
          warehouseName={warehouseName}
          targetFulfillmentId={targetFulfillmentId}
          create={can('warehouse.handover.create')}
          sign={can('warehouse.handover.confirm')}
          putback={can('warehouse.putback.confirm')}
          syncRevision={syncRevision}
          onNavigationLockChange={onNavigationLockChange}
        />
      )}
    </div>
  );
}
function WarehouseHandover({
  actorId,
  warehouse,
  sellerId,
  warehouseSelector,
  warehouseName,
  targetFulfillmentId,
  create,
  sign,
  putback,
  syncRevision = 0,
  onNavigationLockChange,
}: {
  actorId: string;
  warehouse: string;
  sellerId?: string;
  warehouseName: string;
  warehouseSelector?: ReactNode;
  targetFulfillmentId?: string | null;
  create: boolean;
  sign: boolean;
  putback: boolean;
  syncRevision?: number;
  onNavigationLockChange?: (locked: boolean) => void;
}) {
  const t = useTranslations('Packing');
  const locale = useLocale();
  const [data, setData] = useState<HandoverOptions | null>(null),
    [tasks, setTasks] = useState<PutbackTask[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [reload, setReload] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [cursors, setCursors] = useState<{
      shipments?: string;
      manifests?: string;
      putbacks?: string;
    }>({}),
    [nextPutback, setNextPutback] = useState<string | null>(null),
    [printManifest, setPrintManifest] = useState<HandoverOptions['manifests'][number] | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [expandedManifest, setExpandedManifest] = useState<string | null>(null);
  const [completedPutback, setCompletedPutback] = useState<{ sku: string; qty: number } | null>(
    null,
  );
  const [highlightedFulfillmentId, setHighlightedFulfillmentId] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<'highlighted' | 'not_on_page' | null>(null);
  const resolvedDeepLinkRef = useRef<string | null>(null);
  const draftCount = data?.manifests.filter((m) => m.status === 'DRAFT').length ?? 0;
  const signedCount = data?.manifests.filter((m) => m.status === 'SIGNED').length ?? 0;
  const activeTab =
    tab ??
    (draftCount ? 'drafts' : data?.shipments.length ? 'ready' : signedCount ? 'signed' : 'ready');
  useEffect(() => {
    if (!printManifest) return;
    const clear = () => setPrintManifest(null);
    window.addEventListener('afterprint', clear, { once: true });
    window.print();
    return () => window.removeEventListener('afterprint', clear);
  }, [printManifest]);
  const pendingScope = {
    actorId,
    warehouseId: warehouse,
    operation: 'manifest' as const,
    resourceId: 'active',
  };
  const pending = useRef<ManifestCommand | null>(
      loadFulfillmentPending(pendingScope, manifestCommandSchema),
    ),
    running = useRef(false),
    abort = useRef(new AbortController());
  useEffect(() => {
    const c = new AbortController();
    abort.current = c;
    return () => c.abort();
  }, []);
  useEffect(() => {
    onNavigationLockChange?.(busy || !!pending.current);
    return () => onNavigationLockChange?.(false);
  }, [busy, onNavigationLockChange]);
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setError('');
    void Promise.all([
      packingApi.options(warehouse, c.signal, cursors.shipments, cursors.manifests, sellerId),
      packingApi.putbacks(warehouse, c.signal, cursors.putbacks, sellerId),
    ])
      .then(([d, p]) => {
        if (!c.signal.aborted) {
          setData(d);
          setTasks(p.items);
          setNextPutback(p.nextCursor);
          setSelected([]);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError(t('loadError'));
      });
    return () => c.abort();
  }, [warehouse, sellerId, reload, syncRevision, t, cursors]);
  useEffect(() => {
    if (!targetFulfillmentId || !data) return;
    const match = data.shipments.find((item) => item.fulfillmentOrderId === targetFulfillmentId);
    if (match) {
      resolvedDeepLinkRef.current = targetFulfillmentId;
      setTab('ready');
      setHighlightedFulfillmentId(targetFulfillmentId);
      setDeepLinkNotice('highlighted');
      const frame = window.requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(
          `[data-handover-fulfillment-id="${targetFulfillmentId}"]`,
        );
        if (el) {
          el.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'center',
          });
          el.focus({ preventScroll: true });
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (resolvedDeepLinkRef.current !== targetFulfillmentId && !cursors.shipments) {
      setHighlightedFulfillmentId(null);
      setDeepLinkNotice('not_on_page');
    }
    return undefined;
  }, [cursors.shipments, data, targetFulfillmentId]);
  async function manifest() {
    if (running.current || !create || (!selected.length && !pending.current)) return;
    running.current = true;
    setBusy(true);
    setError('');
    if (!pending.current) {
      const command: ManifestCommand = {
        operationId: createUuid(),
        shipmentIds: [...selected].sort(),
      };
      try {
        persistFulfillmentPending(pendingScope, command);
        pending.current = command;
      } catch {
        setError(t('recoveryUnavailable'));
        running.current = false;
        setBusy(false);
        return;
      }
    }
    try {
      await packingApi.manifest(warehouse, pending.current, abort.current.signal, sellerId);
      if (!abort.current.signal.aborted) {
        clearFulfillmentPending(pendingScope, pending.current);
        pending.current = null;
        setTab('drafts');
        setCursors({});
        setReload((n) => n + 1);
      }
    } catch (error: unknown) {
      if (!abort.current.signal.aborted) {
        const rejected = isRejectedOperation(error);
        if (rejected) {
          if (pending.current) clearFulfillmentPending(pendingScope, pending.current);
          pending.current = null;
        }
        setError(t(rejected ? 'rejectedError' : 'writeError'));
      }
    } finally {
      running.current = false;
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }
  const account = data?.shipments.find((s) => selected.includes(s.id))?.carrierAccountId;
  const shipmentsByAccount = new Map<string | null, HandoverOptions['shipments']>();
  for (const shipment of data?.shipments ?? []) {
    const group = shipmentsByAccount.get(shipment.carrierAccountId);
    if (group) group.push(shipment);
    else shipmentsByAccount.set(shipment.carrierAccountId, [shipment]);
  }
  const carrierGroups = Array.from(shipmentsByAccount, ([carrierAccountId, shipments]) => ({
    carrierAccountId,
    shipments,
    carrierName: shipments.find((shipment) => shipment.carrierName)?.carrierName,
    environment: shipments.find((shipment) => shipment.accountEnvironment)?.accountEnvironment,
  }));
  return (
    <>
      {warehouseSelector ? (
        <Card>
          <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>{warehouseSelector}</div>
            <Button
              variant="outline"
              disabled={busy || !!pending.current}
              onClick={() => {
                setCursors({});
                setReload((n) => n + 1);
              }}
            >
              {t('reload')}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--sc-text-secondary)]">{t('handoverHint')}</p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !!pending.current}
            onClick={() => {
              setCursors({});
              setReload((n) => n + 1);
            }}
          >
            {t('reload')}
          </Button>
        </div>
      )}
      {error && <Alert variant="error">{error}</Alert>}
      {!data && !error && <p role="status">{t('loading')}</p>}
      {data && (
        <div className="space-y-4">
          <Tabs
            id="handover-work"
            label={t('handoverViews')}
            activeId={activeTab}
            onChange={setTab}
            disabled={busy || !!pending.current}
            tabs={[
              { id: 'ready', label: t('readyTab'), badge: data.shipments.length },
              { id: 'drafts', label: t('draftTab'), badge: draftCount },
              { id: 'signed', label: t('signedTab'), badge: signedCount },
            ]}
          />
          {(data.nextShipmentCursor || data.nextManifestCursor) && (
            <p className="text-xs text-[var(--sc-text-secondary)]">{t('pageCountsHint')}</p>
          )}
          {deepLinkNotice && (
            <Alert variant="info">
              {t(
                deepLinkNotice === 'highlighted'
                  ? 'deepLinkShipmentHighlighted'
                  : 'deepLinkShipmentNotOnPage',
              )}
            </Alert>
          )}
          <div
            hidden={activeTab !== 'ready'}
            role="tabpanel"
            id="handover-work-panel-ready"
            aria-labelledby="handover-work-ready"
          >
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--sc-border-default)] pb-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-base font-semibold text-[var(--sc-text-primary)]">
                    {t('readyForHandover')}
                  </h2>
                  {data.shipments.length > 0 && (
                    <p className="text-sm text-[var(--sc-text-secondary)]">
                      {t('manifestSelectionHint')}
                    </p>
                  )}
                </div>
                {data.shipments.length > 0 && (
                  <p
                    role="status"
                    className="inline-flex items-center rounded-full border border-[var(--sc-primary-alpha-20)] bg-[var(--sc-primary-alpha-08)] px-3 py-1 text-xs font-semibold text-[var(--sc-primary-dark)]"
                  >
                    {t('selectedForManifest', { qty: selected.length })}
                  </p>
                )}
              </div>
              {!data.shipments.length ? (
                <div className="rounded-xl border border-dashed border-[var(--sc-border-strong)] bg-[var(--sc-bg-secondary)]/50 px-6 py-8 text-center text-sm text-[var(--sc-text-secondary)]">
                  {t('noWaybills')}
                </div>
              ) : (
                <div className="space-y-3">
                  {carrierGroups.map((group, index) => {
                    const { carrierAccountId, carrierName, environment, shipments } = group;
                    const isOtherCarrier = Boolean(account && carrierAccountId !== account);
                    const headingId = `handover-carrier-group-${index}`;
                    const accountName = t('carrierAccountNumber', { number: index + 1 });
                    const ambiguousAccount = carrierGroups.some(
                      (other) =>
                        other !== group &&
                        other.carrierName === carrierName &&
                        other.environment === environment,
                    );
                    return (
                      <section
                        key={carrierAccountId ?? 'unassigned'}
                        aria-labelledby={headingId}
                        className="overflow-hidden rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)]"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/65 px-4 py-3">
                          <div className="min-w-0">
                            <h3 id={headingId} className="wrap-anywhere text-sm font-semibold">
                              {carrierName ??
                                (carrierAccountId ? accountName : t('missingCarrierAccount'))}
                            </h3>
                            {environment && (
                              <p className="mt-0.5 text-xs text-[var(--sc-text-secondary)]">
                                {t(`accountEnvironments.${environment}`)}
                                {carrierName && ambiguousAccount && ` · ${accountName}`}
                              </p>
                            )}
                            {isOtherCarrier && (
                              <p className="mt-1 text-xs text-[var(--sc-warning-dark)]">
                                {t('differentCarrier')}
                              </p>
                            )}
                          </div>
                          {carrierAccountId && (
                            <details className="min-w-0 text-xs text-[var(--sc-text-secondary)]">
                              <summary className="cursor-pointer rounded font-medium hover:text-[var(--sc-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
                                {t('carrierConnection')}
                              </summary>
                              <p className="mt-1 wrap-anywhere font-mono">{carrierAccountId}</p>
                            </details>
                          )}
                        </div>
                        <div className="divide-y divide-[var(--sc-border-default)]">
                          {shipments.map((s) => {
                            const isChecked = selected.includes(s.id);
                            const isDeepLinked = highlightedFulfillmentId === s.fulfillmentOrderId;
                            const orderReference = [
                              s.orderCode && t('handoverOrder', { code: s.orderCode }),
                              s.sequenceNo && t('parcel', { sequence: s.sequenceNo }),
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            return (
                              <div
                                key={s.id}
                                data-handover-fulfillment-id={s.fulfillmentOrderId}
                                tabIndex={-1}
                                className={`px-4 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sc-primary)] ${
                                  isDeepLinked ? 'ring-2 ring-inset ring-[var(--sc-primary)]' : ''
                                } ${
                                  isChecked || isDeepLinked
                                    ? 'bg-[var(--sc-primary-alpha-08)]'
                                    : isOtherCarrier
                                      ? 'bg-[var(--sc-bg-secondary)]/40'
                                      : 'hover:bg-[var(--sc-bg-secondary)]/40'
                                }`}
                              >
                                <label className="flex cursor-pointer items-start gap-3">
                                  <input
                                    type="checkbox"
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--sc-primary)]"
                                    checked={isChecked}
                                    disabled={
                                      !create ||
                                      busy ||
                                      Boolean(pending.current) ||
                                      isOtherCarrier ||
                                      !carrierAccountId ||
                                      !s.trackingNumber
                                    }
                                    onChange={(e) =>
                                      setSelected((old) =>
                                        e.target.checked
                                          ? [...old, s.id]
                                          : old.filter((id) => id !== s.id),
                                      )
                                    }
                                  />
                                  <span className="min-w-0">
                                    <span className="block wrap-anywhere font-mono text-sm font-semibold">
                                      {s.trackingNumber || t('recordNotAvailable')}
                                    </span>
                                    {orderReference && (
                                      <span className="mt-0.5 block wrap-anywhere text-xs text-[var(--sc-text-secondary)]">
                                        {orderReference}
                                      </span>
                                    )}
                                  </span>
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
              {(create && (selected.length > 0 || !!pending.current)) || data.nextShipmentCursor ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sc-border-default)] pt-3">
                  <div>
                    {create && (selected.length > 0 || !!pending.current) && (
                      <Button
                        disabled={busy || (!selected.length && !pending.current)}
                        onClick={() => void manifest()}
                      >
                        {pending.current ? t('retryOperation') : t('createManifest')}
                      </Button>
                    )}
                  </div>
                  {data.nextShipmentCursor && (
                    <Button
                      variant="outline"
                      disabled={busy || !!pending.current}
                      onClick={() =>
                        setCursors((c) => ({
                          ...c,
                          shipments: data.nextShipmentCursor ?? undefined,
                        }))
                      }
                    >
                      {t('nextPage')}
                    </Button>
                  )}
                </div>
              ) : null}
            </Card>
          </div>
          {(['drafts', 'signed'] as const).map((view) => {
            const viewManifests = data.manifests.filter(
              (m) => m.status === (view === 'drafts' ? 'DRAFT' : 'SIGNED'),
            );
            return (
              <div
                key={view}
                hidden={activeTab !== view}
                role="tabpanel"
                id={`handover-work-panel-${view}`}
                aria-labelledby={`handover-work-${view}`}
              >
                <Card className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-border-default)] pb-3">
                    <h2 className="text-base font-semibold text-[var(--sc-text-primary)]">
                      {t(view === 'drafts' ? 'draftTab' : 'signedTab')}
                    </h2>
                    <span className="inline-flex items-center rounded-full bg-[var(--sc-bg-secondary)] px-2.5 py-0.5 text-xs font-semibold text-[var(--sc-text-secondary)]">
                      {viewManifests.length}
                    </span>
                  </div>
                  {!viewManifests.length ? (
                    <div className="rounded-xl border border-dashed border-[var(--sc-border-strong)] bg-[var(--sc-bg-secondary)]/50 px-6 py-8 text-center text-sm text-[var(--sc-text-secondary)]">
                      {t('noManifestsOnPage')}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {viewManifests.map((m) => {
                        const isSigned = m.status === 'SIGNED';
                        const isMixedSeller = Boolean(m.hasOtherSellerParcels);
                        const isExpanded = expandedManifest === m.id;
                        const signedTime =
                          isSigned && m.signedAt
                            ? new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-GB', {
                                year: 'numeric',
                                month: '2-digit',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Asia/Ho_Chi_Minh',
                              }).format(new Date(m.signedAt))
                            : null;
                        return (
                          <details
                            open={isExpanded}
                            onToggle={(event) => {
                              const opened = event.currentTarget.open;
                              setExpandedManifest((current) =>
                                opened ? m.id : current === m.id ? null : current,
                              );
                            }}
                            key={m.id}
                            className={`overflow-hidden rounded-xl border bg-[var(--sc-bg-surface)] transition-colors ${
                              isExpanded
                                ? 'border-[var(--sc-primary)] shadow-[var(--sc-shadow-section)]'
                                : 'border-[var(--sc-border-default)] hover:border-[var(--sc-border-strong)]'
                            }`}
                          >
                            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3.5 focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)] [&::-webkit-details-marker]:hidden">
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="break-all font-mono text-sm font-semibold text-[var(--sc-text-primary)]">
                                    {m.manifestCode}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                                      isSigned
                                        ? 'border-[var(--sc-success-border)] bg-[var(--sc-success-bg)] text-[var(--sc-success-dark)]'
                                        : 'border-[var(--sc-warning-border)] bg-[var(--sc-warning-bg)] text-[var(--sc-warning-dark)]'
                                    }`}
                                  >
                                    {isSigned ? t('warehouseConfirmed') : t('draft')}
                                  </span>
                                  <span className="inline-flex items-center rounded-full bg-[var(--sc-bg-secondary)] px-2.5 py-0.5 text-xs font-medium text-[var(--sc-text-secondary)]">
                                    {isMixedSeller
                                      ? t('parcelCountMixed', {
                                          shopQty: m.shipments.length,
                                          totalQty: m.parcelCount,
                                        })
                                      : t('parcelCount', { qty: m.parcelCount })}
                                  </span>
                                </div>
                                {isSigned && (m.carrierSignerName || signedTime) && (
                                  <p className="text-xs text-[var(--sc-text-secondary)]">
                                    {[m.carrierSignerName, signedTime].filter(Boolean).join(' · ')}
                                  </p>
                                )}
                              </div>
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--sc-primary-alpha-20)] bg-[var(--sc-primary-alpha-08)] px-3 py-1.5 text-xs font-semibold text-[var(--sc-primary-dark)]">
                                {t(m.status === 'DRAFT' ? 'continueHandover' : 'viewManifest')}
                                <span aria-hidden="true">{isExpanded ? '▴' : '▾'}</span>
                              </span>
                            </summary>
                            <div className="space-y-4 border-t border-[var(--sc-border-default)] bg-[var(--sc-bg-primary)]/50 px-4 py-4">
                              {isSigned &&
                                (m.carrierSignerName || signedTime || m.carrierAckRef) && (
                                  <dl className="grid gap-3 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-3.5 py-3 text-xs sm:grid-cols-3">
                                    <div>
                                      <dt className="text-[var(--sc-text-secondary)]">
                                        {t('carrierSignerName')}
                                      </dt>
                                      <dd className="mt-0.5 font-semibold text-[var(--sc-text-primary)]">
                                        {m.carrierSignerName || t('recordNotAvailable')}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="text-[var(--sc-text-secondary)]">
                                        {t('warehouseConfirmedAt')}
                                      </dt>
                                      <dd className="mt-0.5 font-semibold text-[var(--sc-text-primary)]">
                                        {signedTime || t('recordNotAvailable')}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="text-[var(--sc-text-secondary)]">
                                        {t('carrierAckRef')}
                                      </dt>
                                      <dd className="mt-0.5 break-all font-mono font-semibold text-[var(--sc-text-primary)]">
                                        {m.carrierAckRef || t('notProvided')}
                                      </dd>
                                    </div>
                                  </dl>
                                )}
                              <div className="space-y-2">
                                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--sc-text-secondary)]">
                                  {t('printShipmentList')} ({m.shipments.length})
                                </p>
                                <ul className="divide-y divide-[var(--sc-border-default)] overflow-hidden rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] text-sm">
                                  {m.shipments.map((s, idx) => {
                                    const pickupRecorded = isSigned && carrierPickupRecorded(s);
                                    return (
                                      <li
                                        key={s.id}
                                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                                      >
                                        <div className="flex min-w-0 items-center gap-2.5">
                                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--sc-bg-secondary)] text-xs font-semibold text-[var(--sc-text-secondary)]">
                                            {idx + 1}
                                          </span>
                                          <span className="min-w-0 break-all font-mono text-sm font-medium text-[var(--sc-text-primary)]">
                                            {s.trackingNumber}
                                          </span>
                                        </div>
                                        {isSigned && (
                                          <span
                                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                                              pickupRecorded
                                                ? 'border-[var(--sc-success-border)] bg-[var(--sc-success-bg)] text-[var(--sc-success-dark)]'
                                                : 'border-[var(--sc-info-border)] bg-[var(--sc-info-bg)] text-[var(--sc-info-dark)]'
                                            }`}
                                          >
                                            {pickupRecorded
                                              ? t('carrierPickupConfirmed')
                                              : t('carrierPickupPending')}
                                          </span>
                                        )}
                                        {m.status === 'DRAFT' && create && (
                                          <RemoveDraftParcel
                                            warehouse={warehouse}
                                            sellerId={sellerId}
                                            manifestId={m.id}
                                            shipmentId={s.id}
                                            onDone={() => setReload((n) => n + 1)}
                                          />
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                              <div className="flex flex-wrap items-start gap-2.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={m.status === 'DRAFT' && isMixedSeller}
                                  onClick={() => setPrintManifest(m)}
                                >
                                  {t(isSigned ? 'printSignedManifest' : 'printDraftManifest')}
                                </Button>
                                {isSigned && m.hasHandoverPhoto && (
                                  <HandoverPhoto warehouse={warehouse} id={m.id} />
                                )}
                              </div>
                              {isSigned && !m.hasHandoverPhoto && (
                                <Alert variant="warning">{t('legacyEvidenceHint')}</Alert>
                              )}
                              {isSigned && (
                                <p className="rounded-lg border border-[var(--sc-info-border)] bg-[var(--sc-info-bg)]/45 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--sc-text-secondary)]">
                                  {t('warehouseConfirmationHint')}
                                </p>
                              )}
                              {m.status === 'DRAFT' && isMixedSeller && (
                                <Alert variant="warning">
                                  {t('mixedSellerManifestGuard', {
                                    shopQty: m.shipments.length,
                                    totalQty: m.parcelCount,
                                  })}
                                </Alert>
                              )}
                              {m.status === 'DRAFT' && sign && !isMixedSeller && (
                                <div className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4">
                                  <SignManifest
                                    key={`${m.id}:${sellerId ?? ''}:${m.shipments
                                      .map((s) => s.id)
                                      .sort()
                                      .join(',')}`}
                                    warehouse={warehouse}
                                    sellerId={sellerId}
                                    id={m.id}
                                    parcelCount={m.parcelCount}
                                    onSigned={() => setReload((n) => n + 1)}
                                  />
                                </div>
                              )}
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  )}
                  {data.nextManifestCursor && (
                    <div className="flex justify-end border-t border-[var(--sc-border-default)] pt-3">
                      <Button
                        variant="outline"
                        disabled={busy || !!pending.current}
                        onClick={() =>
                          setCursors((c) => ({
                            ...c,
                            manifests: data.nextManifestCursor ?? undefined,
                          }))
                        }
                      >
                        {t('nextPage')}
                      </Button>
                    </div>
                  )}
                </Card>
              </div>
            );
          })}
        </div>
      )}
      {completedPutback && (
        <Alert variant="success" role="status" aria-live="polite">
          {t('putbackCompleted', completedPutback)}
        </Alert>
      )}
      <details
        open={tasks.length > 0}
        className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-semibold text-[var(--sc-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)] [&::-webkit-details-marker]:hidden">
          <span>{t('putbackTitle')}</span>
          <span className="inline-flex items-center rounded-full bg-[var(--sc-bg-secondary)] px-2.5 py-0.5 text-xs font-semibold text-[var(--sc-text-secondary)]">
            {tasks.length}
          </span>
        </summary>
        <div className="mt-4 space-y-4 border-t border-[var(--sc-border-default)] pt-4">
          {tasks.length > 0 && <Alert>{t('putbackHint')}</Alert>}
          {!tasks.length && (
            <p className="rounded-lg border border-dashed border-[var(--sc-border-strong)] bg-[var(--sc-bg-secondary)]/50 px-4 py-6 text-center text-sm text-[var(--sc-text-secondary)]">
              {t('noPutbacks')}
            </p>
          )}
          {tasks.map((task) => (
            <section
              key={task.id}
              className="space-y-3 rounded-xl border border-[var(--sc-border-default)] p-4"
            >
              <PutbackTaskSummary task={task} />
              {putback && (
                <PutbackForm
                  warehouse={warehouse}
                  task={task}
                  onDone={(qty) => {
                    setCompletedPutback({ sku: task.sku, qty });
                    setReload((n) => n + 1);
                  }}
                />
              )}
            </section>
          ))}
          {nextPutback && (
            <Button
              variant="outline"
              disabled={busy || !!pending.current}
              onClick={() => setCursors((c) => ({ ...c, putbacks: nextPutback }))}
            >
              {t('nextPage')}
            </Button>
          )}
        </div>
      </details>
      {printManifest &&
        createPortal(
          <div className={styles.manifestPrint}>
            <style media="print">
              {
                '@page { size: A4 portrait; margin: 15mm 14mm; } @page:first { margin-top: 0; margin-bottom: 0; }'
              }
            </style>
            <header className={styles.documentHeader}>
              <div className={styles.documentBrand}>
                <span className={styles.documentLogo} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
                <span>ORCA</span>
              </div>
              <div className={styles.documentStatus}>
                {t(printManifest.status === 'SIGNED' ? 'printConfirmedStatus' : 'draft')}
              </div>
            </header>
            <section className={styles.documentHeading}>
              <p className={styles.documentEyebrow}>{t('printDocumentCategory')}</p>
              <h1>
                {t(printManifest.status === 'SIGNED' ? 'signedPrintTitle' : 'draftPrintTitle')}
              </h1>
              <p className={styles.documentReference}>
                <span>{t('printReference')}</span>
                <strong>{printManifest.manifestCode}</strong>
              </p>
            </section>
            <dl className={styles.documentDetails}>
              <div>
                <dt>{t('printWarehouse')}</dt>
                <dd>{warehouseName}</dd>
              </div>
              <div>
                <dt>{t('carrierSignerName')}</dt>
                <dd>
                  {printManifest.status === 'SIGNED'
                    ? printManifest.carrierSignerName || t('recordNotAvailable')
                    : '____________________________'}
                </dd>
              </div>
              <div>
                <dt>
                  {t(printManifest.status === 'SIGNED' ? 'warehouseConfirmedAt' : 'handoverDate')}
                </dt>
                <dd>
                  {printManifest.status === 'SIGNED'
                    ? printManifest.signedAt
                      ? new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-GB', {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'Asia/Ho_Chi_Minh',
                        }).format(new Date(printManifest.signedAt))
                      : t('recordNotAvailable')
                    : '____________________________'}
                </dd>
              </div>
              <div>
                <dt>{t('carrierAckRef')}</dt>
                <dd>
                  {printManifest.carrierAckRef ||
                    (printManifest.status === 'SIGNED'
                      ? t('notProvided')
                      : '____________________________')}
                </dd>
              </div>
            </dl>
            <section className={styles.documentParcels}>
              <div className={styles.documentSectionHeader}>
                <h2>{t('printShipmentList')}</h2>
                <strong>{t('parcelCount', { qty: printManifest.parcelCount })}</strong>
              </div>
              <table aria-label={t('printShipmentList')}>
                <thead>
                  <tr>
                    <th scope="col">{t('printRowNumber')}</th>
                    <th scope="col">{t('printTrackingNumber')}</th>
                  </tr>
                </thead>
                <tbody>
                  {printManifest.shipments.map((shipment, index) => (
                    <tr key={shipment.id}>
                      <td>{index + 1}</td>
                      <td>{shipment.trackingNumber || t('recordNotAvailable')}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>{t('printParcelTotal', { qty: printManifest.parcelCount })}</td>
                  </tr>
                </tfoot>
              </table>
            </section>
            <aside className={styles.documentNote}>
              <h2>
                {t(
                  printManifest.status === 'SIGNED'
                    ? 'printConfirmationNote'
                    : 'printHandoverInstructions',
                )}
              </h2>
              <p>
                {t(printManifest.status === 'SIGNED' ? 'signedPrintEvidence' : 'draftPrintHint')}
              </p>
            </aside>
            {printManifest.status !== 'SIGNED' && (
              <div className={styles.documentSignatures}>
                <section>
                  <h2>{t('warehouseSignature')}</h2>
                  <p>{t('printSignatureHint')}</p>
                  <div>____________________________</div>
                </section>
                <section>
                  <h2>{t('carrierSignature')}</h2>
                  <p>{t('printSignatureHint')}</p>
                  <div>____________________________</div>
                </section>
              </div>
            )}
            <footer className={styles.documentFooter}>
              <strong>ORCA</strong>
              <span>{t('printFooter')}</span>
            </footer>
          </div>,
          document.body,
        )}
    </>
  );
}
function SignManifest({
  warehouse,
  sellerId,
  id,
  parcelCount,
  onSigned,
}: {
  warehouse: string;
  sellerId?: string;
  id: string;
  parcelCount: number;
  onSigned: () => void;
}) {
  const t = useTranslations('Packing'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false),
    [photoName, setPhotoName] = useState('');
  const recovery = useRef<ReturnType<typeof createHandoverSignRecovery> | null>(null);
  recovery.current ??= createHandoverSignRecovery(warehouse, id, undefined, undefined, sellerId);
  const pending = useRef(recovery.current.pending());
  const form = useForm<z.infer<typeof handoverAckSchema>>({
      resolver: zodResolver(handoverAckSchema),
      defaultValues: pending.current ?? {
        carrierAckRef: '',
        carrierSignerName: '',
        evidenceKey: '',
      },
    }),
    running = useRef(false),
    abort = useRef(new AbortController());
  useEffect(() => {
    const c = new AbortController();
    abort.current = c;
    return () => c.abort();
  }, []);
  async function submit(values: z.infer<typeof handoverAckSchema>) {
    if (running.current || uploading) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const signed = await recovery.current?.submit(values, abort.current.signal);
      pending.current = recovery.current?.pending() ?? null;
      if (signed && !abort.current.signal.aborted) onSigned();
    } catch (error: unknown) {
      pending.current = recovery.current?.pending() ?? null;
      if (!abort.current.signal.aborted) {
        const rejected = isRejectedOperation(error);
        setError(
          t(
            error instanceof ApiError && error.code === 'PACK.PARCEL_COUNT_MISMATCH'
              ? 'parcelCountMismatch'
              : rejected
                ? 'rejectedError'
                : 'writeError',
          ),
        );
      }
    } finally {
      running.current = false;
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }
  return (
    <form className="space-y-4" onSubmit={form.handleSubmit(submit, () => notifyInvalidForm())}>
      {error && <Alert variant="error">{error}</Alert>}
      <p className="rounded-lg bg-[var(--sc-bg-secondary)]/70 px-3 py-2 text-sm text-[var(--sc-text-secondary)]">
        {t('signChecklist')}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={t('confirmedParcelCount')}
          type="number"
          required
          helperText={t('expectedParcelCount', { qty: parcelCount })}
          min={1}
          max={100}
          {...form.register('confirmedParcelCount', { valueAsNumber: true })}
          error={form.formState.errors.confirmedParcelCount ? t('invalidInput') : undefined}
          disabled={busy || !!pending.current}
        />
        <Input
          label={t('carrierSignerName')}
          required
          {...form.register('carrierSignerName')}
          error={form.formState.errors.carrierSignerName ? t('invalidInput') : undefined}
          disabled={busy || !!pending.current}
        />
        <Input
          label={t('carrierAckRef')}
          helperText={t('carrierAckRefHint')}
          {...form.register('carrierAckRef')}
          error={form.formState.errors.carrierAckRef ? t('invalidInput') : undefined}
          disabled={busy || !!pending.current}
        />
        <div className="space-y-1.5">
          <Input
            isRequired
            label={t('handoverPhoto')}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            helperText={t('handoverPhotoHint')}
            error={form.formState.errors.evidenceKey ? t('handoverPhotoRequired') : undefined}
            disabled={busy || uploading || !!pending.current}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file || uploading) return;
              setUploading(true);
              setError('');
              setPhotoName('');
              form.setValue('evidenceKey', '');
              void uploadHandoverEvidence(warehouse, id, file, abort.current.signal, sellerId)
                .then((key) => {
                  if (!abort.current.signal.aborted) {
                    form.setValue('evidenceKey', key, { shouldValidate: true });
                    setPhotoName(file.name);
                  }
                })
                .catch(() => {
                  if (!abort.current.signal.aborted) setError(t('handoverPhotoError'));
                })
                .finally(() => {
                  if (!abort.current.signal.aborted) setUploading(false);
                });
              event.target.value = '';
            }}
          />
          {uploading && (
            <p role="status" className="text-xs text-[var(--sc-text-secondary)]">
              {t('uploadingPhoto')}
            </p>
          )}
          {photoName && (
            <p role="status" className="text-xs font-medium text-[var(--sc-success-dark)]">
              {t('handoverPhotoReady', { name: photoName })}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sc-border-default)] pt-3">
        <p className="min-w-0 flex-1 text-xs text-[var(--sc-text-secondary)]">
          {t('signAttestation')}
        </p>
        <Button
          type="submit"
          className="h-auto min-h-[42px] whitespace-normal"
          disabled={busy || uploading}
        >
          {pending.current ? t('retryOperation') : t('signHandover')}
        </Button>
      </div>
    </form>
  );
}
function HandoverPhoto({ warehouse, id }: { warehouse: string; id: string }) {
  const t = useTranslations('Packing'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const abort = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    return () => controller.abort();
  }, []);
  return (
    <div className="inline-flex flex-col gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError('');
          void downloadHandoverEvidence(warehouse, id, abort.current.signal)
            .then((url) => {
              if (!abort.current.signal.aborted) window.open(url, '_blank', 'noopener,noreferrer');
            })
            .catch(() => {
              if (!abort.current.signal.aborted) setError(t('loadError'));
            })
            .finally(() => {
              if (!abort.current.signal.aborted) setBusy(false);
            });
        }}
      >
        {t('viewHandoverPhoto')}
      </Button>
      {error && <Alert variant="error">{error}</Alert>}
    </div>
  );
}
function RemoveDraftParcel({
  warehouse,
  sellerId,
  manifestId,
  shipmentId,
  onDone,
}: {
  warehouse: string;
  sellerId?: string;
  manifestId: string;
  shipmentId: string;
  onDone: () => void;
}) {
  const t = useTranslations('Packing'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef<{ operationId: string; shipmentId: string } | null>(null),
    running = useRef(false),
    abort = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    return () => controller.abort();
  }, []);
  return (
    <div className="inline-flex flex-col items-end gap-1.5">
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => {
          if (running.current) return;
          running.current = true;
          setBusy(true);
          setError('');
          pending.current ??= { operationId: createUuid(), shipmentId };
          void packingApi
            .removeDraftParcel(
              warehouse,
              manifestId,
              pending.current,
              abort.current.signal,
              sellerId,
            )
            .then(() => {
              if (!abort.current.signal.aborted) onDone();
            })
            .catch((error: unknown) => {
              if (!abort.current.signal.aborted) {
                if (isRejectedOperation(error)) pending.current = null;
                setError(t('writeError'));
              }
            })
            .finally(() => {
              running.current = false;
              if (!abort.current.signal.aborted) setBusy(false);
            });
        }}
      >
        {pending.current ? t('retryOperation') : t('removeUnhandedParcel')}
      </Button>
      {error && <Alert variant="error">{error}</Alert>}
    </div>
  );
}
function PutbackTaskSummary({ task }: { task: PutbackTask }) {
  const t = useTranslations('Packing');
  const { isCopied, copy } = useCopyToClipboard();
  const isSystemLot =
    task.lotCode.startsWith('RCV-') && UUID_RE.test(task.lotCode.slice(4).replace(/-L\d+$/i, ''));

  return (
    <div className="space-y-2">
      <dl className="grid gap-x-5 gap-y-2 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-xs text-[var(--sc-text-secondary)]">{t('putbackSku')}</dt>
          <dd className="wrap-anywhere font-mono text-sm font-semibold">{task.sku}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-[var(--sc-text-secondary)]">{t('putbackLocation')}</dt>
          <dd className="wrap-anywhere font-mono text-sm font-semibold">{task.binCode}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--sc-text-secondary)]">{t('putbackQuantity')}</dt>
          <dd className="text-sm font-semibold tabular-nums">{task.qty}</dd>
        </div>
        {!isSystemLot && (
          <div className="min-w-0 sm:col-span-3">
            <dt className="text-xs text-[var(--sc-text-secondary)]">{t('putbackLot')}</dt>
            <dd className="wrap-anywhere font-mono text-sm">{task.lotCode}</dd>
          </div>
        )}
      </dl>
      {isSystemLot && (
        <details className="text-sm text-[var(--sc-text-secondary)]">
          <summary className="cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
            {t('putbackSystemLot')}
          </summary>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
            <code className="min-w-0 wrap-anywhere">{task.lotCode}</code>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-live="polite"
              onClick={async () => {
                if (!(await copy(task.lotCode))) notifyInlineError(t('lotCodeCopyFailed'), false);
              }}
            >
              {t(isCopied ? 'lotCodeCopied' : 'copyLotCode')}
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}

function PutbackForm({
  warehouse,
  task,
  onDone,
}: {
  warehouse: string;
  task: PutbackTask;
  onDone: (qty: number) => void;
}) {
  const t = useTranslations('Packing'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const form = useForm<z.infer<typeof putbackFormSchema>>({
      resolver: zodResolver(putbackFormSchema),
      defaultValues: { binCode: '', sku: '', lotCode: '', qty: 0 },
    }),
    pending = useRef<
      ({ operationId: string; expectedVersion: number } & z.infer<typeof putbackFormSchema>) | null
    >(null),
    running = useRef(false),
    abort = useRef(new AbortController());
  useEffect(() => {
    const c = new AbortController();
    abort.current = c;
    return () => c.abort();
  }, []);
  async function submit(values: z.infer<typeof putbackFormSchema>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    pending.current ??= { operationId: createUuid(), expectedVersion: task.version, ...values };
    try {
      await packingApi.putback(warehouse, task.id, pending.current, abort.current.signal);
      if (!abort.current.signal.aborted) onDone(pending.current.qty);
    } catch (error: unknown) {
      if (!abort.current.signal.aborted) {
        const rejected = isRejectedOperation(error);
        if (rejected) pending.current = null;
        setError(t(rejected ? 'rejectedError' : 'writeError'));
      }
    } finally {
      running.current = false;
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={form.handleSubmit(submit, () => notifyInvalidForm())}
    >
      {error && <Alert variant="error">{error}</Alert>}
      {(['binCode', 'sku', 'lotCode'] as const).map((name) => (
        <Input
          isRequired
          key={name}
          label={t(name)}
          {...form.register(name)}
          error={form.formState.errors[name] ? t('invalidInput') : undefined}
          disabled={busy || !!pending.current}
        />
      ))}
      <Input
        isRequired
        label={t('actualQty')}
        type="number"
        min={1}
        {...form.register('qty', { valueAsNumber: true })}
        error={form.formState.errors.qty ? t('invalidInput') : undefined}
        disabled={busy || !!pending.current}
      />
      <Button type="submit" disabled={busy}>
        {pending.current ? t('retryOperation') : t('confirmPutback')}
      </Button>
    </form>
  );
}
