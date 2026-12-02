import { Link } from 'react-router-dom';

import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import Modal from '@/components/Common/Modal/Modal';
import { ExceptionAddressCorrection, ExceptionInvestigation } from '@/features/orders';
import { mapFulfillmentStatusToStageKey } from '@/features/shipments';

import styles from './ExceptionWorklist.module.css';
import {
  buildWarehouseStepHref,
  canViewerOpenWorkflowStep,
  formatVietnamTimestamp,
  type ViewerCapabilities,
} from '../lib/worklistPresenter';

import type { ExceptionWorklistItem } from '../schemas/exceptionWorklistSchema';

interface ExceptionWorklistDetailModalProps {
  readonly item: ExceptionWorklistItem | null;
  readonly mode: 'DETAIL' | 'ADDRESS';
  readonly capabilities: ViewerCapabilities;
  readonly locale: string;
  readonly isMutating: boolean;
  readonly onClose: () => void;
  readonly onSwitchMode: (mode: 'DETAIL' | 'ADDRESS') => void;
  readonly onOperationsCompleted: () => void;
  readonly onClaimSla: (item: ExceptionWorklistItem) => void;
  readonly onRetryLabel: (item: ExceptionWorklistItem) => void;
  readonly onSaveScroll: () => void;
}

export function ExceptionWorklistDetailModal({
  item,
  mode,
  capabilities,
  locale,
  isMutating,
  onClose,
  onSwitchMode,
  onOperationsCompleted,
  onClaimSla,
  onRetryLabel,
  onSaveScroll,
}: ExceptionWorklistDetailModalProps) {
  const t = useTranslations('ExceptionWorklist');

  if (!item) return null;

  const isAddressMode =
    mode === 'ADDRESS' &&
    item.hasOperationsDetail &&
    item.hasAddressErrorEvidence &&
    item.actions.canCorrectAddress &&
    capabilities.canManageOperations;

  const stageKey = mapFulfillmentStatusToStageKey(item.fulfillmentStatus);
  const warehouseDisplay = item.warehouseName ?? item.warehouseCode ?? '—';
  const deadlineText = formatVietnamTimestamp(item.deadline, locale);
  const lastProgressText = formatVietnamTimestamp(item.lastProgressAt, locale);
  const updatedAtText = formatVietnamTimestamp(item.updatedAt, locale) ?? '—';

  const statusText =
    item.status === 'RESOLVED'
      ? t('detailModal.statusResolved')
      : item.status === 'ASSIGNED'
        ? t('detailModal.statusAssigned')
        : t('detailModal.statusOpen');

  const canClaimSlaInsideModal =
    item.source === 'SLA' &&
    item.status === 'OPEN' &&
    !item.isAssigned &&
    item.actions.canClaimSla &&
    capabilities.canClaimSla;

  const canRetryLabelInsideModal =
    item.source === 'SLA' &&
    item.reasonCode === 'DISPATCH.LABEL_RETRIES_EXHAUSTED' &&
    item.status === 'ASSIGNED' &&
    !item.isLabelRetryScheduled &&
    item.isAssignedToMe &&
    item.actions.canRetryLabel &&
    capabilities.canRetryLabel;

  const workflowStepHref =
    item.reasonCode === 'SLA.HANDOVER_OVERDUE' &&
    item.status !== 'RESOLVED' &&
    item.actions.workflowStep &&
    item.warehouseId &&
    item.fulfillmentOrderId &&
    canViewerOpenWorkflowStep(item.actions.workflowStep, capabilities)
      ? buildWarehouseStepHref(
          item.actions.workflowStep,
          item.warehouseId,
          item.fulfillmentOrderId,
          item.sellerId,
        )
      : null;

  return (
    <Modal
      isOpen={Boolean(item)}
      onClose={onClose}
      title={isAddressMode ? t('detailModal.addressTitle') : t('detailModal.title')}
      width="lg"
    >
      <div className={styles.modalStack}>
        {isAddressMode ? (
          <>
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onSwitchMode('DETAIL')}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>{t('detailModal.backToSummary')}</span>
              </Button>
            </div>
            <ExceptionAddressCorrection
              id={item.id}
              onCompleted={() => {
                onClose();
                onOperationsCompleted();
              }}
              onCancel={() => onSwitchMode('DETAIL')}
            />
          </>
        ) : (
          <>
            <dl className={styles.modalSummaryGrid}>
              <div className={styles.modalSummaryItem}>
                <dt className={styles.modalSummaryTerm}>{t('detailModal.sourceLabel')}</dt>
                <dd className={styles.modalSummaryDesc}>{t(`filters.sources.${item.source}`)}</dd>
              </div>
              <div className={styles.modalSummaryItem}>
                <dt className={styles.modalSummaryTerm}>{t('detailModal.statusLabel')}</dt>
                <dd className={styles.modalSummaryDesc}>{statusText}</dd>
              </div>
              <div className={styles.modalSummaryItem}>
                <dt className={styles.modalSummaryTerm}>{t('detailModal.referenceLabel')}</dt>
                <dd className={styles.modalSummaryDesc}>
                  {item.orderCode
                    ? item.parcelNo !== null
                      ? `${item.orderCode} · #${item.parcelNo}`
                      : item.orderCode
                    : item.reference}
                </dd>
              </div>
              <div className={styles.modalSummaryItem}>
                <dt className={styles.modalSummaryTerm}>{t('detailModal.warehouseLabel')}</dt>
                <dd className={styles.modalSummaryDesc}>{warehouseDisplay}</dd>
              </div>
              <div className={styles.modalSummaryItem}>
                <dt className={styles.modalSummaryTerm}>{t('detailModal.ownershipLabel')}</dt>
                <dd className={styles.modalSummaryDesc}>{t(`row.ownership.${item.ownership}`)}</dd>
              </div>
              <div className={styles.modalSummaryItem}>
                <dt className={styles.modalSummaryTerm}>{t('detailModal.updatedAtLabel')}</dt>
                <dd className={styles.modalSummaryDesc}>{updatedAtText}</dd>
              </div>
              {stageKey ? (
                <div className={styles.modalSummaryItem}>
                  <dt className={styles.modalSummaryTerm}>{t('detailModal.stageLabel')}</dt>
                  <dd className={styles.modalSummaryDesc}>{t(`row.stages.${stageKey}`)}</dd>
                </div>
              ) : null}
              {deadlineText ? (
                <div className={styles.modalSummaryItem}>
                  <dt className={styles.modalSummaryTerm}>{t('detailModal.deadlineLabel')}</dt>
                  <dd className={styles.modalSummaryDesc}>{deadlineText}</dd>
                </div>
              ) : null}
              {lastProgressText ? (
                <div className={styles.modalSummaryItem}>
                  <dt className={styles.modalSummaryTerm}>{t('detailModal.lastProgressLabel')}</dt>
                  <dd className={styles.modalSummaryDesc}>{lastProgressText}</dd>
                </div>
              ) : null}
              {item.trackingNumber ? (
                <div className={styles.modalSummaryItem}>
                  <dt className={styles.modalSummaryTerm}>{t('detailModal.trackingLabel')}</dt>
                  <dd className={styles.modalSummaryDesc}>{item.trackingNumber}</dd>
                </div>
              ) : null}
            </dl>

            {item.source === 'SLA' ? (
              <section className={styles.modalSection}>
                <h3 className={styles.modalSectionTitle}>{t('detailModal.slaSectionTitle')}</h3>
                {item.reasonCode === 'SLA.HANDOVER_OVERDUE' &&
                !workflowStepHref &&
                item.status !== 'RESOLVED' ? (
                  <Alert variant="info" compact notify={false}>
                    {t('detailModal.openHandoverHint')}
                  </Alert>
                ) : null}
                {item.reasonCode === 'SLA.TRACKING_STALLED' ? (
                  <Alert variant="info" compact notify={false}>
                    {t('detailModal.trackingGuidance')}
                  </Alert>
                ) : null}
                <div className={styles.modalActionRow}>
                  {workflowStepHref && item.actions.workflowStep ? (
                    <Link
                      to={workflowStepHref}
                      onClick={onSaveScroll}
                      className={styles.primaryActionLink}
                    >
                      <span>
                        {item.actions.workflowStep === 'PICKING'
                          ? t('row.actions.openPicking')
                          : item.actions.workflowStep === 'PACKING'
                            ? t('row.actions.openPacking')
                            : t('row.actions.openHandover')}
                      </span>
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </Link>
                  ) : null}
                  {canClaimSlaInsideModal ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      isLoading={isMutating}
                      disabled={isMutating}
                      onClick={() => onClaimSla(item)}
                    >
                      {isMutating ? t('row.actions.claiming') : t('row.actions.claim')}
                    </Button>
                  ) : null}
                  {canRetryLabelInsideModal ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      isLoading={isMutating}
                      disabled={isMutating}
                      onClick={() => onRetryLabel(item)}
                    >
                      {isMutating ? t('row.actions.retryingLabel') : t('row.actions.retryLabel')}
                    </Button>
                  ) : null}
                  {!workflowStepHref &&
                  !canClaimSlaInsideModal &&
                  !canRetryLabelInsideModal &&
                  item.status !== 'RESOLVED' ? (
                    <span className={styles.footerNote}>{t('detailModal.slaReadOnlyHint')}</span>
                  ) : null}
                </div>
              </section>
            ) : null}

            {item.hasOperationsDetail ? (
              <section className={styles.modalSection}>
                <h3 className={styles.modalSectionTitle}>
                  {t('detailModal.operationsSectionTitle')}
                </h3>
                {item.hasAddressErrorEvidence &&
                item.actions.canCorrectAddress &&
                capabilities.canManageOperations ? (
                  <div>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => onSwitchMode('ADDRESS')}
                    >
                      {t('row.actions.correctAddress')}
                    </Button>
                  </div>
                ) : null}
                <ExceptionInvestigation
                  id={item.id}
                  mutable={capabilities.canManageOperations}
                  onCompleted={() => {
                    onClose();
                    onOperationsCompleted();
                  }}
                />
              </section>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}
