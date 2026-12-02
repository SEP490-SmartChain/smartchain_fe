import { Link } from 'react-router-dom';

import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/Common/Badge/Badge';
import { Button } from '@/components/Common/Button/Button';
import { mapFulfillmentStatusToStageKey } from '@/features/shipments';
import { cn } from '@/lib/utils';

import styles from './ExceptionWorklist.module.css';
import {
  formatVietnamTimestamp,
  getOverdueElapsedForItem,
  isOverdueActiveItem,
  resolveWorklistPrimaryAction,
  type ViewerCapabilities,
} from '../lib/worklistPresenter';

import type { ExceptionWorklistItem } from '../schemas/exceptionWorklistSchema';

const KNOWN_OPERATIONS_REASONS = new Set([
  'QUEUE_FAILED',
  'ORDER_FAILED',
  'ALLOCATION_FAILED',
  'DISPATCH_FAILED',
  'VALIDATION_FAILED',
  'ORDERS_INVALID_ADDRESS',
  'PARCEL_LIMIT',
  'PICK_QUEUE_FAILED',
  'ORDER_MANUAL_REVIEW',
]);

const KNOWN_SOURCE_STATUSES = new Set([
  'FAILED',
  'PENDING',
  'PROCESSING',
  'HANDED_OVER',
  'CONFIRMED',
  'COMPLETED',
]);

interface ExceptionWorklistRowProps {
  readonly item: ExceptionWorklistItem;
  readonly capabilities: ViewerCapabilities;
  readonly locale: string;
  readonly nowMs: number;
  readonly isHighlighted: boolean;
  readonly isUncertainPending?: boolean;
  readonly isMutating: boolean;
  readonly isAnyMutating: boolean;
  readonly onOpenDetail: (item: ExceptionWorklistItem, mode: 'DETAIL' | 'ADDRESS') => void;
  readonly onClaimSla: (item: ExceptionWorklistItem) => void;
  readonly onRetryLabel: (item: ExceptionWorklistItem) => void;
  readonly onSaveScroll: () => void;
}

export function ExceptionWorklistRow({
  item,
  capabilities,
  locale,
  nowMs,
  isHighlighted,
  isUncertainPending = false,
  isMutating,
  isAnyMutating,
  onOpenDetail,
  onClaimSla,
  onRetryLabel,
  onSaveScroll,
}: ExceptionWorklistRowProps) {
  const t = useTranslations('ExceptionWorklist');
  const tOps = useTranslations('OperationsExceptions');

  const resolvedAction = resolveWorklistPrimaryAction(item, capabilities);
  const effectivePrimaryAction =
    isUncertainPending &&
    (resolvedAction.kind === 'CLAIM_SLA' || resolvedAction.kind === 'RETRY_LABEL')
      ? ({ kind: 'VIEW_DETAIL' } as const)
      : resolvedAction;
  const stageKey = mapFulfillmentStatusToStageKey(item.fulfillmentStatus);
  const deadlineText = formatVietnamTimestamp(item.deadline, locale);
  const lastProgressText = formatVietnamTimestamp(item.lastProgressAt, locale);
  const updatedAtText = formatVietnamTimestamp(item.updatedAt, locale) ?? '—';

  const formatProblemTitle = () => {
    if (item.reasonCode === 'SLA.HANDOVER_OVERDUE') {
      const elapsed = getOverdueElapsedForItem(item, nowMs);
      if (!elapsed) return t('row.titles.handoverOverdueUnknown');
      switch (elapsed.kind) {
        case 'days_hours':
          return t('row.titles.handoverOverdueDaysHours', {
            days: elapsed.days,
            hours: elapsed.hours,
          });
        case 'hours_minutes':
          return t('row.titles.handoverOverdueHoursMinutes', {
            hours: elapsed.hours,
            minutes: elapsed.minutes,
          });
        case 'minutes':
          return t('row.titles.handoverOverdueMinutes', { minutes: elapsed.minutes });
        case 'under_minute':
          return t('row.titles.handoverOverdueUnderMinute');
      }
    }
    if (item.hasAddressErrorEvidence) {
      return t('row.titles.addressInvalid');
    }
    if (item.reasonCode === 'DISPATCH.LABEL_RETRIES_EXHAUSTED') {
      return t('row.titles.labelMissing');
    }
    if (item.reasonCode === 'SLA.TRACKING_STALLED') {
      return t('row.titles.trackingStalled');
    }
    if (KNOWN_OPERATIONS_REASONS.has(item.reasonCode)) {
      return tOps(`reasonCodes.${item.reasonCode}` as Parameters<typeof tOps>[0]);
    }
    return t('row.titles.otherFallback');
  };

  const formatImpactLine = () => {
    if (item.status === 'RESOLVED') {
      return item.resolution
        ? t('row.impact.resolvedWithResolution', {
            resolution: item.resolution,
            time: updatedAtText,
          })
        : t('row.impact.resolvedNoResolution', { time: updatedAtText });
    }
    if (item.reasonCode === 'SLA.HANDOVER_OVERDUE') {
      if (stageKey && deadlineText) {
        return t('row.impact.handoverWithStage', {
          stage: t(`row.stages.${stageKey}`),
          deadline: deadlineText,
        });
      }
      if (deadlineText) {
        return t('row.impact.handoverFallback', { deadline: deadlineText });
      }
      return t('row.impact.handoverNoDeadline');
    }
    if (item.hasAddressErrorEvidence) {
      return t('row.impact.addressConfirmed');
    }
    if (item.reasonCode === 'DISPATCH.LABEL_RETRIES_EXHAUSTED') {
      if (item.isLabelRetryScheduled) {
        return t('row.impact.labelRetryQueued');
      }
      if (!item.isAssigned) {
        return t('row.impact.labelNeedsClaim');
      }
      if (item.isAssignedToMe) {
        return t('row.impact.labelClaimedReady');
      }
      return t('row.impact.labelOtherAssignee');
    }
    if (item.reasonCode === 'SLA.TRACKING_STALLED') {
      if (lastProgressText) {
        return t('row.impact.trackingWithLastProgress', { time: lastProgressText });
      }
      if (item.stallHours !== null) {
        return t('row.impact.trackingHoursOnly', { hours: item.stallHours });
      }
      return t('row.impact.trackingFallback');
    }
    if (item.sourceStatus) {
      const statusLabel = KNOWN_SOURCE_STATUSES.has(item.sourceStatus)
        ? tOps(`sourceStatuses.${item.sourceStatus}` as Parameters<typeof tOps>[0])
        : item.sourceStatus;
      return t('row.impact.operationsWithStatus', {
        status: statusLabel,
        time: updatedAtText,
      });
    }
    return t('row.impact.operationsNoStatus', { time: updatedAtText });
  };

  const renderPrimaryAction = () => {
    switch (effectivePrimaryAction.kind) {
      case 'OPEN_WORKFLOW_STEP': {
        const label =
          effectivePrimaryAction.workflowStep === 'PICKING'
            ? t('row.actions.openPicking')
            : effectivePrimaryAction.workflowStep === 'PACKING'
              ? t('row.actions.openPacking')
              : t('row.actions.openHandover');
        return (
          <Link
            to={effectivePrimaryAction.href}
            onClick={onSaveScroll}
            className={styles.primaryActionLink}
          >
            <span>{label}</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        );
      }
      case 'CORRECT_ADDRESS':
        return (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onOpenDetail(item, 'ADDRESS')}
          >
            {t('row.actions.correctAddress')}
          </Button>
        );
      case 'CLAIM_SLA':
        return (
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isMutating}
            disabled={isAnyMutating}
            onClick={() => onClaimSla(item)}
          >
            {isMutating ? t('row.actions.claiming') : t('row.actions.claim')}
          </Button>
        );
      case 'RETRY_LABEL':
        return (
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isMutating}
            disabled={isAnyMutating}
            onClick={() => onRetryLabel(item)}
          >
            {isMutating ? t('row.actions.retryingLabel') : t('row.actions.retryLabel')}
          </Button>
        );
      case 'VIEW_DETAIL':
        return (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenDetail(item, 'DETAIL')}
          >
            {t('row.actions.viewDetail')}
          </Button>
        );
    }
  };

  const warehouseDisplay = item.warehouseName ?? item.warehouseCode;
  const ownershipClass =
    item.ownership === 'MINE'
      ? styles.ownershipMine
      : item.ownership === 'UNASSIGNED'
        ? styles.ownershipUnassigned
        : styles.ownershipOther;

  return (
    <li
      data-worklist-item-id={item.id}
      className={cn(
        styles.rowCard,
        isOverdueActiveItem(item) && styles.rowCardOverdue,
        !isOverdueActiveItem(item) &&
          item.status !== 'RESOLVED' &&
          item.priorityTier === 2 &&
          styles.rowCardPriority,
        item.status === 'RESOLVED' && styles.rowCardResolved,
        isHighlighted && styles.rowCardHighlighted,
      )}
    >
      <div className={styles.rowContent}>
        <div className={styles.rowTitleLine}>
          <button
            type="button"
            className={styles.rowTitleButton}
            onClick={() => onOpenDetail(item, 'DETAIL')}
          >
            {formatProblemTitle()}
          </button>
          <span className={styles.rowBadges}>
            {isOverdueActiveItem(item) ? (
              <Badge status="error" label={t('row.badges.overdue')} />
            ) : null}
            {!isOverdueActiveItem(item) && item.status !== 'RESOLVED' && item.priorityTier === 2 ? (
              <Badge status="warning" label={t('row.badges.priorityHigh')} />
            ) : null}
            {item.isLabelRetryScheduled && item.status !== 'RESOLVED' ? (
              <Badge status="info" label={t('row.badges.retryQueued')} />
            ) : null}
            {isUncertainPending && item.status !== 'RESOLVED' ? (
              <Badge status="warning" label={t('row.badges.pendingCheck')} />
            ) : null}
            {item.status === 'RESOLVED' ? (
              <Badge status="success" label={t('row.badges.resolved')} />
            ) : null}
          </span>
        </div>

        <div className={styles.rowMetaLine}>
          {item.orderCode ? (
            <span>{t('row.context.order', { code: item.orderCode })}</span>
          ) : (
            <code className={styles.referenceChip}>{item.reference}</code>
          )}
          {item.parcelNo !== null ? (
            <span>{t('row.context.parcel', { no: item.parcelNo })}</span>
          ) : null}
          {warehouseDisplay ? (
            <span>{t('row.context.warehouse', { name: warehouseDisplay })}</span>
          ) : null}
          {item.sellerName ? (
            <span>{t('row.context.seller', { name: item.sellerName })}</span>
          ) : null}
          {item.trackingNumber && item.reasonCode === 'SLA.TRACKING_STALLED' ? (
            <span>{t('row.context.tracking', { code: item.trackingNumber })}</span>
          ) : null}
          <span className={cn(styles.ownershipTag, ownershipClass)}>
            {t(`row.ownership.${item.ownership}`)}
          </span>
        </div>

        <p className={styles.rowImpactLine}>{formatImpactLine()}</p>
      </div>

      <div className={styles.rowActions}>
        {renderPrimaryAction()}
        {effectivePrimaryAction.kind !== 'VIEW_DETAIL' ? (
          <button
            type="button"
            className={styles.secondaryLinkButton}
            onClick={() => onOpenDetail(item, 'DETAIL')}
          >
            {t('row.actions.viewDetail')}
          </button>
        ) : null}
      </div>
    </li>
  );
}
