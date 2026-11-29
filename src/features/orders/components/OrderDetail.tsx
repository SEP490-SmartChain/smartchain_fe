import { useState } from 'react';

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
                <OrderLifecycleBadge status={child.status} label={status(child.status)} />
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
              {order.fulfillmentOrders.map((child) => (
                <article
                  key={child.id}
                  className="rounded-lg border border-[var(--sc-border-default)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h5 className="text-sm font-semibold">
                      {t('deliveryNumber', { number: child.sequenceNo })}
                    </h5>
                    <OrderLifecycleBadge status={child.status} label={status(child.status)} />
                  </div>
                  <p className="mt-2 break-words text-sm">
                    {t('warehouse')}: {child.warehouseName ?? t('warehouse_pending')}
                  </p>
                  {child.shipments.length ? (
                    child.shipments.map((shipment) => (
                      <div key={shipment.id} className="mt-2 break-words text-sm">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="text-[var(--sc-text-secondary)]">
                            {t(
                              shipment.direction === 'RETURN' ? 'returnTracking' : 'trackingLabel',
                            )}
                            :
                          </span>
                          {shipment.trackingNumber ? (
                            <WaybillTrackingChip trackingNumber={shipment.trackingNumber} />
                          ) : (
                            <span>{t('tracking_pending')}</span>
                          )}
                          <span>· {status(shipment.status)}</span>
                          {!shipment.active && <span>· {t('inactiveShipment')}</span>}
                        </div>
                        {['UNKNOWN', 'CANCEL_UNKNOWN', 'FAILED', 'CANCEL_REQUESTED'].includes(
                          shipment.bookingState,
                        ) && (
                          <span className="mt-1 block text-[var(--sc-warning-dark)]">
                            {t.has(`bookingStates.${shipment.bookingState}`)
                              ? t(`bookingStates.${shipment.bookingState}`)
                              : t('processing')}
                          </span>
                        )}
                        {shipment.latestEvent && (
                          <span className="mt-1 block text-[var(--sc-text-secondary)]">
                            {t('lastCarrierUpdate')}:{' '}
                            {t.has(`statuses.${shipment.latestEvent.standardStatus}`)
                              ? t(`statuses.${shipment.latestEvent.standardStatus}`)
                              : t('processing')}{' '}
                            ·{' '}
                            <time dateTime={shipment.latestEvent.eventTime}>
                              {formatOrderDate(shipment.latestEvent.eventTime, locale)}
                            </time>
                            {!shipment.latestEvent.isApplied && ` · ${t('trackingRecordedOnly')}`}
                          </span>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="mt-2 text-sm text-[var(--sc-text-secondary)]">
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
                  <details className="mt-3 text-sm">
                    <summary className="rounded font-medium focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
                      {t('deliveryDetails')}
                    </summary>
                    {order.excelShipPolicy?.mode !== 'CUSTOMER_CARRIER_QUOTE' &&
                      child.codAmount !== undefined && (
                        <p className="mt-3">
                          {t('childCod')}: {formatOrderMoney(child.codAmount)}
                        </p>
                      )}
                    <ul className="mt-2 space-y-1">
                      {child.items.map((item) => (
                        <li key={item.productId} className="break-words">
                          {item.productName ?? item.sku ?? t('product_unavailable')} × {item.qty}
                          {item.productName && item.sku && (
                            <span className="block break-all text-xs text-[var(--sc-text-secondary)]">
                              {item.sku}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 font-medium">{t('parcels')}</p>
                    {!child.parcels.length && <p>{t('packing_pending')}</p>}
                    {child.parcels.map((parcel, index) => (
                      <p key={parcel.id}>
                        {t('parcel_number', { number: index + 1 })} ·{' '}
                        {parcel.actualWeightG === null
                          ? t('weight_pending')
                          : `${parcel.actualWeightG} g`}
                      </p>
                    ))}
                  </details>
                </article>
              ))}
            </div>
          </section>
          <details className="rounded-lg border border-[var(--sc-border-default)] p-4">
            <summary className="rounded text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
              {t('history')} ({history.length})
            </summary>
            <ol className="mt-4 space-y-3">
              {history.map((entry) => {
                const reasonKey = orderHistoryReasonKey(entry.reason);
                const isSavedCorrection =
                  entry.reason === 'CORRECTION' &&
                  entry.fromStatus === 'FAILED' &&
                  entry.toStatus === 'FAILED';
                return (
                  <li
                    key={`${entry.changedAt}-${entry.fromStatus}-${entry.toStatus}-${entry.reason}`}
                    className="border-l-2 border-[var(--sc-primary)] pl-3 text-sm"
                  >
                    <time
                      dateTime={entry.changedAt}
                      className="text-xs text-[var(--sc-text-secondary)]"
                    >
                      {formatOrderDate(entry.changedAt, locale)}
                    </time>
                    <p>
                      {isSavedCorrection
                        ? t('history_correction_saved')
                        : `${entry.fromStatus ? `${status(entry.fromStatus)} → ` : ''}${status(entry.toStatus)}`}
                    </p>
                    {reasonKey && (
                      <p className="mt-1 text-[var(--sc-text-secondary)]">{t(reasonKey)}</p>
                    )}
                  </li>
                );
              })}
            </ol>
            {!history.length && <p className="mt-3 text-sm">{t('history_empty')}</p>}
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
