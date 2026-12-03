import { useState } from 'react';

import { ChevronDown, Clock, Package, Warehouse } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Tabs } from '@/components/Common';

import { OrderPaymentSummary } from './OrderPaymentSummary';
import { orderHistoryReasonKey, orderReasonKey } from '../lib/orderFeedback';
import { formatOrderDate, formatOrderMoney } from '../lib/orderPresentation';
import {
  OrderDetailFreightSection,
  OrderLifecycleBadge,
  WaybillTrackingChip,
} from '../seller-freight/order-selection';

import type { SellerOrderDetail } from '../api/ordersApi';
import type { OrderFreightRow } from '../seller-freight/shared';

type FulfillmentOrder = SellerOrderDetail['fulfillmentOrders'][number];
type ShipmentItem = FulfillmentOrder['shipments'][number];

const CARRIER_PROGRESSED_STATUSES = new Set([
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'DELIVERY_FAILED',
  'RETURNING',
  'RETURNED',
]);

function resolveFulfillmentDisplayStatus(child: FulfillmentOrder): string {
  if (child.status !== 'HANDED_OVER' && child.status !== 'DISPATCHED') {
    return child.status;
  }
  const activeShipments = child.shipments.filter((s) => s.active);
  const hasActiveReturn = activeShipments.some((s) => s.direction === 'RETURN');
  const activeOutbound = activeShipments.find((s) => s.direction === 'OUTBOUND');
  if (
    !hasActiveReturn &&
    activeOutbound &&
    CARRIER_PROGRESSED_STATUSES.has(activeOutbound.status)
  ) {
    return activeOutbound.status;
  }
  return child.status;
}

function resolveShipmentBadgeStatus(shipment: ShipmentItem): string {
  if (shipment.bookingState === 'FAILED') {
    return 'BOOKING_FAILED';
  }
  if (shipment.bookingState === 'CANCELLED') {
    return 'CANCELLED';
  }
  return shipment.status;
}

function isTrackingPending(shipment: ShipmentItem): boolean {
  return (
    shipment.active && shipment.bookingState !== 'FAILED' && shipment.bookingState !== 'CANCELLED'
  );
}

export function OrderDetail({
  order,
  freightRow,
  dispatchEstimateAmountVnd,
  freightLoading = false,
  canQuoteFreight = false,
  onLookupFreight,
  headerAction,
  priorityActions,
}: {
  order: SellerOrderDetail;
  freightRow?: OrderFreightRow;
  dispatchEstimateAmountVnd?: string;
  freightLoading?: boolean;
  canQuoteFreight?: boolean;
  onLookupFreight?: () => void;
  headerAction?: React.ReactNode;
  priorityActions?: React.ReactNode;
}) {
  const t = useTranslations('Orders');
  const locale = useLocale();
  const [detailTab, setDetailTab] = useState('overview');
  const status = (value: string) =>
    t.has(`statuses.${value}`) ? t(`statuses.${value}`) : t('processing');
  const shipmentStatus = (value: string, direction: string) =>
    direction === 'RETURN' && t.has(`returnStatuses.${value}`)
      ? t(`returnStatuses.${value}`)
      : status(value);
  const owner = order.codAmount !== undefined;
  const allocationCost = order.fulfillmentOrders.find(
    (child) => child.allocationCost,
  )?.allocationCost;
  const direct = order.collectionMode === 'DIRECT' || order.kind === 'WITHDRAWAL';
  const heading = 'text-base font-semibold';
  const history = [...order.statusHistory].sort(
    (a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt),
  );
  const latest = history[0];
  const renderShipmentCard = (shipment: ShipmentItem) => {
    const badgeStatus = resolveShipmentBadgeStatus(shipment);
    const cardTone = !shipment.active
      ? shipment.direction === 'RETURN'
        ? 'border-[var(--sc-warning-border)]/50 bg-[var(--sc-bg-surface)]/70'
        : 'border-[var(--sc-border-default)]/80 bg-[var(--sc-bg-surface)]/70'
      : shipment.direction === 'RETURN'
        ? 'border-[var(--sc-warning-border)]/70 bg-[var(--sc-warning-bg)]/20'
        : 'border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/35';

    return (
      <div key={shipment.id} className={`rounded-lg border p-3 text-sm ${cardTone}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[var(--sc-text-secondary)]">
              {t(shipment.direction === 'RETURN' ? 'returnTracking' : 'trackingLabel')}
            </span>
            {shipment.trackingNumber ? (
              <WaybillTrackingChip trackingNumber={shipment.trackingNumber} />
            ) : (
              <span className="text-xs text-[var(--sc-text-secondary)]">
                {isTrackingPending(shipment) ? t('tracking_pending') : t('trackingUnavailable')}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <OrderLifecycleBadge
              status={badgeStatus}
              label={shipmentStatus(badgeStatus, shipment.direction)}
            />
            {!shipment.active && (
              <span className="inline-flex items-center rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--sc-text-secondary)]">
                {t('inactiveShipment')}
              </span>
            )}
          </div>
        </div>
        {['UNKNOWN', 'CANCEL_UNKNOWN', 'CANCEL_REQUESTED'].includes(shipment.bookingState) && (
          <p className="mt-2 text-xs font-medium text-[var(--sc-warning-dark)]">
            {t.has(`bookingStates.${shipment.bookingState}`)
              ? t(`bookingStates.${shipment.bookingState}`)
              : t('processing')}
          </p>
        )}
        {shipment.latestEvent && (
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--sc-text-secondary)]">
            <Clock size={12} aria-hidden="true" className="shrink-0" />
            <span>{t('lastCarrierUpdate')}:</span>
            <span className="font-medium text-[var(--sc-text-primary)]">
              {shipmentStatus(shipment.latestEvent.standardStatus, shipment.direction)}
            </span>
            <span aria-hidden="true">·</span>
            <time dateTime={shipment.latestEvent.eventTime} className="tabular-nums">
              {formatOrderDate(shipment.latestEvent.eventTime, locale)}
            </time>
            {!shipment.latestEvent.isApplied && <span>· {t('trackingRecordedOnly')}</span>}
          </p>
        )}
      </div>
    );
  };
  return (
    <div className="min-w-0 space-y-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 break-words text-xl font-semibold">{order.externalOrderCode}</h3>
          {headerAction}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <OrderLifecycleBadge status={order.status} label={status(order.status)} />
          <span className="text-[var(--sc-text-secondary)]">
            {order.kind === 'WITHDRAWAL'
              ? t('withdrawalOrder')
              : order.sourceChannel === 'manual'
                ? t('manual_channel')
                : order.sourceChannel === 'excel'
                  ? t('excel_channel')
                  : order.sourceChannel}
          </span>
        </div>
        <p className="text-xs text-[var(--sc-text-secondary)]">
          {t('created_at')}:{' '}
          <time dateTime={order.createdAt}>{formatOrderDate(order.createdAt, locale)}</time>
        </p>
        <p className="text-xs text-[var(--sc-text-secondary)]">
          {t('lastUpdated')}:{' '}
          <time dateTime={order.updatedAt}>{formatOrderDate(order.updatedAt, locale)}</time>
        </p>
      </header>
      {owner && allocationCost && (
        <Alert>
          <p className="font-semibold">{t('totalCostSummary')}</p>
          {allocationCost.extraShippingFeeVnd === null &&
          allocationCost.savedGoodsValueVnd === null ? (
            <p>{t('totalCostUnknown')}</p>
          ) : allocationCost.extraShippingFeeVnd === '0' &&
            allocationCost.savedGoodsValueVnd === '0' ? (
            <p>{t('totalCostNoDifference')}</p>
          ) : (
            <>
              {allocationCost.extraShippingFeeVnd !== null && (
                <p>
                  {t('totalCostExtraFreight', {
                    amount: formatOrderMoney(allocationCost.extraShippingFeeVnd),
                  })}
                </p>
              )}
              {allocationCost.savedGoodsValueVnd !== null && (
                <p>
                  {t('totalCostSavedGoods', {
                    amount: formatOrderMoney(allocationCost.savedGoodsValueVnd),
                  })}
                </p>
              )}
            </>
          )}
          <p className="mt-2 text-sm">{t('totalCostBoundedHint')}</p>
        </Alert>
      )}
      {order.status === 'VALIDATED' && order.holdReason !== 'CANCEL_PENDING' && (
        <Alert role="status">{t('allocationQueuedHint')}</Alert>
      )}
      {order.status === 'BACKORDER' &&
        !order.backorderReminder &&
        order.holdReason !== 'CANCEL_PENDING' && (
          <Alert variant="warning" role="status">
            {t('backorderHint')}
          </Alert>
        )}
      {order.holdReason && <Alert variant="warning">{t(orderReasonKey(order.holdReason))}</Alert>}
      {order.status === 'BACKORDER' &&
        order.backorderReminder &&
        order.holdReason !== 'CANCEL_PENDING' && (
          <Alert variant="warning" role="status">
            {t('backorderReminder')}
          </Alert>
        )}
      {priorityActions}
      <Tabs
        label={t('detailTabs')}
        tabs={[
          { id: 'overview', label: t('overviewTab') },
          { id: 'allocation', label: t('allocationTab') },
        ]}
        activeId={detailTab}
        onChange={setDetailTab}
      />
      {detailTab === 'allocation' ? (
        <section className="space-y-3" aria-label={t('allocationTab')}>
          {order.fulfillmentOrders.length > 0 && !(owner && allocationCost) && (
            <Alert compact>
              {t(
                order.kind === 'WITHDRAWAL'
                  ? 'withdrawalAllocationExplanation'
                  : order.fulfillmentOrders.some(
                        (child) => child.allocation?.reason === 'TOTAL_COST',
                      )
                    ? 'totalCostAllocationExplanation'
                    : 'allocationExplanation',
              )}
            </Alert>
          )}
          {!order.fulfillmentOrders.length && (
            <p className="text-sm text-[var(--sc-text-secondary)]">{t('allocationNotRecorded')}</p>
          )}
          {order.fulfillmentOrders.map((child) => (
            <article
              key={child.id}
              className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-[var(--sc-text-primary)]">
                    {child.warehouseName ?? t('warehouse_unavailable')}
                  </h4>
                  <span className="rounded-md bg-[var(--sc-bg-secondary)] px-2 py-0.5 text-xs font-medium text-[var(--sc-text-secondary)]">
                    {t('deliveryNumber', { number: child.sequenceNo })}
                  </span>
                </div>
                <OrderLifecycleBadge
                  status={resolveFulfillmentDisplayStatus(child)}
                  label={status(resolveFulfillmentDisplayStatus(child))}
                />
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--sc-text-secondary)]">
                {order.kind === 'WITHDRAWAL'
                  ? t('withdrawalSelection')
                  : child.allocation?.reason === 'EXPIRY_FIRST'
                    ? t('expiryFirst')
                    : child.allocation?.reason === 'TOTAL_COST'
                      ? t('totalCost')
                      : child.allocation?.reason === 'NEAREST_WAREHOUSE'
                        ? t('nearestWarehouse')
                        : t('allocationUnavailable')}
              </p>
              {Boolean(child.allocation?.lots.length) && (
                <ul className="mt-3 divide-y divide-[var(--sc-border-default)] rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/45">
                  {child.allocation?.lots.map((lot) => (
                    <li
                      key={`${lot.sku}-${lot.lotCode}-${lot.binCode}`}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs"
                    >
                      <span className="font-mono font-semibold text-[var(--sc-text-primary)]">
                        {lot.sku}
                      </span>
                      <span className="tabular-nums text-[var(--sc-text-secondary)]">
                        {t('allocationLot', { lot: lot.lotCode, bin: lot.binCode, qty: lot.qty })}
                        {lot.expiresOn && ` · ${lot.expiresOn}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </section>
      ) : (
        <>
          {owner && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <section className="min-w-0 rounded-xl border border-[var(--sc-border-default)] p-4">
                <h4 className={heading}>{t('recipientOverview')}</h4>
                <p className="mt-3 break-words font-medium">{order.recipientName}</p>
                <p className="mt-1 text-sm">{order.recipientPhone}</p>
                <p className="mt-2 break-words text-sm text-[var(--sc-text-secondary)]">
                  {[order.recipientAddress, order.wardName, order.provinceName]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                {order.kind !== 'WITHDRAWAL' && (
                  <p className="mt-3 text-sm">
                    <span className="font-medium">{t('deliveryTier')}: </span>
                    {t(
                      order.deliveryTier === 'EXPRESS'
                        ? 'deliveryTierExpress'
                        : order.deliveryTier === 'BALANCED'
                          ? 'deliveryTierBalanced'
                          : 'deliveryTierEconomy',
                    )}
                  </p>
                )}
                {order.deliveryNote && (
                  <p className="mt-3 break-words text-sm">
                    <span className="font-medium">{t('deliveryNote')}: </span>
                    {order.deliveryNote}
                  </p>
                )}
              </section>
              {order.kind === 'WITHDRAWAL' ? (
                <Alert>{t('withdrawalFees')}</Alert>
              ) : (
                <OrderPaymentSummary payment={order} isSnapshot />
              )}
              {(freightRow || dispatchEstimateAmountVnd !== undefined || onLookupFreight) && (
                <div className="min-w-0 sm:col-span-2">
                  <OrderDetailFreightSection
                    row={freightRow}
                    dispatchEstimateAmountVnd={dispatchEstimateAmountVnd}
                    loading={freightLoading}
                    canQuote={canQuoteFreight && order.dispatchReviewState !== 'AWAITING_INITIAL'}
                    onLookupOrder={() => onLookupFreight?.()}
                  />
                </div>
              )}
            </div>
          )}
          <section>
            {direct && (
              <p className="mb-3 text-sm text-[var(--sc-text-secondary)]">
                {t(order.kind === 'WITHDRAWAL' ? 'withdrawalValueHint' : 'allocationValueHint')}
              </p>
            )}
            <h4 className={`${heading} mb-3`}>
              {t('items')}{' '}
              <span className="font-normal text-[var(--sc-text-secondary)]">
                ({order.items.length})
              </span>
            </h4>
            {order.items.some((item) => item.identitySource === 'CURRENT_CATALOG') && (
              <p className="mb-3 text-sm text-[var(--sc-text-secondary)]">
                {t('legacy_product_identity')}
              </p>
            )}
            {order.items.length ? (
              <>
                <ul aria-label={t('items')} className="space-y-3 sm:hidden">
                  {order.items.map((item) => (
                    <li
                      key={item.productId}
                      className="rounded-lg border border-[var(--sc-border-default)] p-3 text-sm"
                    >
                      <p className="break-words font-medium">
                        {item.productName ?? item.sku ?? t('product_unavailable')}
                      </p>
                      {item.productName && item.sku && (
                        <p className="mt-1 break-all text-xs text-[var(--sc-text-secondary)]">
                          {item.sku}
                        </p>
                      )}
                      <dl className="mt-3 space-y-2">
                        <div className="flex justify-between gap-3">
                          <dt className="text-[var(--sc-text-secondary)]">{t('quantity')}</dt>
                          <dd className="tabular-nums">{item.qty}</dd>
                        </div>
                        {owner && (
                          <>
                            <div className="flex items-baseline justify-between gap-3">
                              <dt className="text-[var(--sc-text-secondary)]">
                                {t(direct ? 'allocationUnitValue' : 'unitPriceShort')}
                              </dt>
                              <dd className="shrink-0 tabular-nums">
                                {item.unitPrice === undefined
                                  ? '—'
                                  : formatOrderMoney(item.unitPrice)}
                              </dd>
                            </div>
                            <div className="flex items-baseline justify-between gap-3">
                              <dt className="text-[var(--sc-text-secondary)]">
                                {t(direct ? 'allocationLineValue' : 'line_total')}
                              </dt>
                              <dd className="shrink-0 font-medium tabular-nums">
                                {item.unitPrice === undefined
                                  ? '—'
                                  : formatOrderMoney(
                                      (BigInt(item.qty) * BigInt(item.unitPrice)).toString(),
                                    )}
                              </dd>
                            </div>
                          </>
                        )}
                      </dl>
                    </li>
                  ))}
                  {owner && order.items.length > 1 && order.totalAmount !== undefined && (
                    <li className="flex items-baseline justify-between gap-3 text-sm font-medium">
                      <span>{t(direct ? 'allocationTotalValue' : 'goods_total')}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatOrderMoney(order.totalAmount)}
                      </span>
                    </li>
                  )}
                </ul>
                <div className="hidden overflow-x-auto rounded-lg border border-[var(--sc-border-default)] sm:block">
                  <table aria-label={t('items')} className="w-full text-sm">
                    <thead className="bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]">
                      <tr>
                        <th scope="col" className="p-3 text-left font-medium">
                          {t('product')}
                        </th>
                        <th scope="col" className="p-3 text-right font-medium">
                          {t('quantity')}
                        </th>
                        {owner && (
                          <>
                            <th scope="col" className="p-3 text-right font-medium">
                              {t(direct ? 'allocationUnitValue' : 'unitPriceShort')}
                            </th>
                            <th scope="col" className="p-3 text-right font-medium">
                              {t(direct ? 'allocationLineValue' : 'line_total')}
                            </th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {order.items.map((item) => (
                        <tr
                          key={item.productId}
                          className="border-t border-[var(--sc-border-default)]"
                        >
                          <td className="min-w-32 p-3">
                            <p className="break-words font-medium">
                              {item.productName ?? item.sku ?? t('product_unavailable')}
                            </p>
                            {item.productName && item.sku && (
                              <p className="mt-1 break-all text-xs text-[var(--sc-text-secondary)]">
                                {item.sku}
                              </p>
                            )}
                          </td>
                          <td className="p-3 text-right tabular-nums">{item.qty}</td>
                          {owner && (
                            <>
                              <td className="whitespace-nowrap p-3 text-right tabular-nums">
                                {item.unitPrice === undefined
                                  ? '—'
                                  : formatOrderMoney(item.unitPrice)}
                              </td>
                              <td className="whitespace-nowrap p-3 text-right tabular-nums">
                                {item.unitPrice === undefined
                                  ? '—'
                                  : formatOrderMoney(
                                      (BigInt(item.qty) * BigInt(item.unitPrice)).toString(),
                                    )}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    {owner && order.items.length > 1 && order.totalAmount !== undefined && (
                      <tfoot className="border-t border-[var(--sc-border-default)]">
                        <tr>
                          <th scope="row" colSpan={3} className="p-3 text-left font-medium">
                            {t(direct ? 'allocationTotalValue' : 'goods_total')}
                          </th>
                          <td className="whitespace-nowrap p-3 text-right font-semibold tabular-nums">
                            {formatOrderMoney(order.totalAmount)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--sc-text-secondary)]">{t('itemsUnavailable')}</p>
            )}
          </section>
          <section>
            <h4 className={`${heading} mb-2`}>{t('deliveryOverview')}</h4>
            {!order.fulfillmentOrders.length && (
              <p className="text-sm text-[var(--sc-text-secondary)]">
                {t(
                  [
                    'RECEIVED',
                    'VALIDATING',
                    'VALIDATED',
                    'ALLOCATING',
                    'MANUAL_REVIEW',
                    'ON_HOLD',
                    'BACKORDER',
                  ].includes(order.status)
                    ? 'deliveryPending'
                    : 'noDeliveryRecorded',
                )}
              </p>
            )}
            <div className="space-y-3">
              {order.fulfillmentOrders.map((child) => {
                const displayStatus = resolveFulfillmentDisplayStatus(child);
                const activeShipments = child.shipments
                  .filter((s) => s.active)
                  .sort(
                    (a, b) =>
                      (a.direction === 'RETURN' ? 1 : 0) - (b.direction === 'RETURN' ? 1 : 0),
                  );
                const inactiveShipments = child.shipments.filter((s) => !s.active);
                return (
                  <article
                    key={child.id}
                    className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--sc-border-default)] pb-3">
                      <div className="min-w-0 space-y-1">
                        <h5 className="text-sm font-semibold text-[var(--sc-text-primary)]">
                          {t('deliveryNumber', { number: child.sequenceNo })}
                        </h5>
                        <p className="flex items-center gap-1.5 break-words text-xs text-[var(--sc-text-secondary)]">
                          <Warehouse size={13} aria-hidden="true" className="shrink-0" />
                          <span>
                            {t('warehouse')}:{' '}
                            <span className="font-medium text-[var(--sc-text-primary)]">
                              {child.warehouseName ?? t('warehouse_pending')}
                            </span>
                          </span>
                        </p>
                      </div>
                      <OrderLifecycleBadge status={displayStatus} label={status(displayStatus)} />
                    </div>
                    {activeShipments.length ? (
                      <div className="mt-3 space-y-2.5">
                        {activeShipments.map(renderShipmentCard)}
                        {inactiveShipments.length > 0 && (
                          <details className="group overflow-hidden rounded-lg border border-dashed border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/20 text-sm">
                            <summary className="flex list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--sc-text-secondary)] transition-colors hover:bg-[var(--sc-bg-secondary)]/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--sc-primary)] [&::-webkit-details-marker]:hidden">
                              <span className="flex items-center gap-2">
                                <span>{t('previousShipments')}</span>
                                <span className="inline-flex items-center rounded-full bg-[var(--sc-bg-secondary)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--sc-text-secondary)]">
                                  {inactiveShipments.length}
                                </span>
                              </span>
                              <ChevronDown
                                size={14}
                                aria-hidden="true"
                                className="shrink-0 text-[var(--sc-text-secondary)] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                              />
                            </summary>
                            <div className="space-y-2 border-t border-[var(--sc-border-default)] p-2.5">
                              {inactiveShipments.map(renderShipmentCard)}
                            </div>
                          </details>
                        )}
                      </div>
                    ) : inactiveShipments.length ? (
                      <div className="mt-3 space-y-2.5">
                        {inactiveShipments.map(renderShipmentCard)}
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-[var(--sc-text-secondary)]">
                        {t('tracking_pending')}
                      </p>
                    )}
                    {child.autoCod && (
                      <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/55 px-3 py-2.5 text-sm">
                        <dt className="text-[var(--sc-text-secondary)]">{t('goodsDueShort')}</dt>
                        <dd className="text-right tabular-nums">
                          {formatOrderMoney(child.autoCod.goodsDueVnd)}
                        </dd>
                        <dt className="text-[var(--sc-text-secondary)]">
                          {t('excelShipping.quotedFee')}
                        </dt>
                        <dd className="text-right tabular-nums">
                          {child.autoCod.quotedFeeVnd === null
                            ? t('excelShipping.awaitingQuote')
                            : formatOrderMoney(child.autoCod.quotedFeeVnd)}
                        </dd>
                        {child.autoCod.finalCodVnd !== null && (
                          <>
                            <dt
                              className={`mt-1 border-t border-[var(--sc-border-default)] pt-1.5 font-medium ${
                                child.autoCod.approvalShipmentId
                                  ? 'text-[var(--sc-warning-dark)]'
                                  : 'text-[var(--sc-text-primary)]'
                              }`}
                            >
                              {t(
                                child.autoCod.approvalShipmentId
                                  ? 'excelShipping.childCodApproval'
                                  : 'excelShipping.childFixedCod',
                              )}
                            </dt>
                            <dd
                              className={`mt-1 border-t border-[var(--sc-border-default)] pt-1.5 text-right font-semibold tabular-nums ${
                                child.autoCod.approvalShipmentId
                                  ? 'text-[var(--sc-warning-dark)]'
                                  : 'text-[var(--sc-primary-dark)]'
                              }`}
                            >
                              {formatOrderMoney(child.autoCod.finalCodVnd)}
                            </dd>
                          </>
                        )}
                      </dl>
                    )}
                    <details className="group mt-3 overflow-hidden rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/25 text-sm">
                      <summary className="flex list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium text-[var(--sc-text-primary)] transition-colors hover:bg-[var(--sc-bg-secondary)]/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--sc-primary)] [&::-webkit-details-marker]:hidden">
                        <span>{t('deliveryDetails')}</span>
                        <ChevronDown
                          size={16}
                          aria-hidden="true"
                          className="shrink-0 text-[var(--sc-text-secondary)] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                        />
                      </summary>
                      <div className="flex flex-col gap-3 border-t border-[var(--sc-border-default)] p-3">
                        {order.excelShipPolicy?.mode !== 'CUSTOMER_CARRIER_QUOTE' &&
                          child.codAmount !== undefined && (
                            <div className="flex items-baseline justify-between gap-3 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-3 py-2 text-xs">
                              <span className="text-[var(--sc-text-secondary)]">
                                {t('childCod')}
                              </span>
                              <span className="font-semibold tabular-nums text-[var(--sc-text-primary)]">
                                {formatOrderMoney(child.codAmount)}
                              </span>
                            </div>
                          )}
                        {child.items.length > 0 && (
                          <ul className="divide-y divide-[var(--sc-border-default)] overflow-hidden rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)]">
                            {child.items.map((item) => (
                              <li
                                key={item.productId}
                                className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
                              >
                                <div className="min-w-0">
                                  <p className="break-words font-medium text-[var(--sc-text-primary)]">
                                    {item.productName ?? item.sku ?? t('product_unavailable')}
                                  </p>
                                  {item.productName && item.sku && (
                                    <p className="mt-0.5 break-all font-mono text-xs text-[var(--sc-text-secondary)]">
                                      {item.sku}
                                    </p>
                                  )}
                                </div>
                                <span className="shrink-0 rounded-md bg-[var(--sc-bg-secondary)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--sc-text-secondary)]">
                                  × {item.qty}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="space-y-1.5">
                          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--sc-text-secondary)]">
                            <Package size={13} aria-hidden="true" className="shrink-0" />
                            <span>{t('parcels')}</span>
                          </p>
                          {!child.parcels.length ? (
                            <p className="text-xs text-[var(--sc-text-secondary)]">
                              {t('packing_pending')}
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {child.parcels.map((parcel, index) => (
                                <span
                                  key={parcel.id}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-2.5 py-1 text-xs font-medium tabular-nums text-[var(--sc-text-primary)]"
                                >
                                  {t('parcel_number', { number: index + 1 })}
                                  <span
                                    aria-hidden="true"
                                    className="text-[var(--sc-text-tertiary)]"
                                  >
                                    ·
                                  </span>
                                  <span className="text-[var(--sc-text-secondary)]">
                                    {parcel.actualWeightG === null
                                      ? t('weight_pending')
                                      : `${parcel.actualWeightG} g`}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </details>
                  </article>
                );
              })}
            </div>
          </section>
          <details className="group overflow-hidden rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)]">
            <summary className="flex list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-[var(--sc-text-primary)] transition-colors hover:bg-[var(--sc-bg-secondary)]/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--sc-primary)] [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <span>{t('history')}</span>
                <span className="inline-flex items-center rounded-full bg-[var(--sc-bg-secondary)] px-2 py-0.5 text-xs font-medium tabular-nums text-[var(--sc-text-secondary)]">
                  {history.length}
                </span>
              </span>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="shrink-0 text-[var(--sc-text-secondary)] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="border-t border-[var(--sc-border-default)] px-4 py-4">
              <ol className="flex flex-col gap-4">
                {history.map((entry, index) => {
                  const reasonKey = orderHistoryReasonKey(entry.reason);
                  const isSavedCorrection =
                    entry.reason === 'CORRECTION' &&
                    entry.fromStatus === 'FAILED' &&
                    entry.toStatus === 'FAILED';
                  return (
                    <li
                      key={`${entry.changedAt}-${entry.fromStatus}-${entry.toStatus}-${entry.reason}`}
                      className="relative pl-6 text-sm"
                    >
                      {index < history.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-[22px] left-[4.5px] top-4 w-px bg-[var(--sc-border-default)]"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full border-2 ${
                          index === 0
                            ? 'border-[var(--sc-primary)] bg-[var(--sc-primary)]'
                            : 'border-[var(--sc-border-strong)] bg-[var(--sc-bg-surface)]'
                        }`}
                      />
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <p className="font-medium text-[var(--sc-text-primary)]">
                          {isSavedCorrection
                            ? t('history_correction_saved')
                            : `${entry.fromStatus ? `${status(entry.fromStatus)} → ` : ''}${status(entry.toStatus)}`}
                        </p>
                        <time
                          dateTime={entry.changedAt}
                          className="text-xs tabular-nums text-[var(--sc-text-secondary)]"
                        >
                          {formatOrderDate(entry.changedAt, locale)}
                        </time>
                      </div>
                      {reasonKey && (
                        <p className="mt-1 text-xs leading-relaxed text-[var(--sc-text-secondary)]">
                          {t(reasonKey)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
              {!history.length && (
                <p className="text-sm text-[var(--sc-text-secondary)]">{t('history_empty')}</p>
              )}
            </div>
          </details>
          {latest && history.length > 1 && (
            <p className="text-xs text-[var(--sc-text-secondary)]">
              {t('latestUpdate')}: {formatOrderDate(latest.changedAt, locale)}
            </p>
          )}
        </>
      )}
    </div>
  );
}
