import { useId, useState, type FormEventHandler } from 'react';

import { useWatch, type UseFormReturn } from 'react-hook-form';

import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  Clock,
  FileX2,
  Info,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Badge } from '@/components/Common/Badge/Badge';
import { Button } from '@/components/Common/Button/Button';
import Modal from '@/components/Common/Modal/Modal';
import { Select } from '@/components/Common/Select/Select';
import type { Warehouse as CatalogWarehouse } from '@/features/catalog';
import { cn } from '@/lib/utils';

import { PlanIncludedServices } from './PlanIncludedServices';
import { PlanWarehousePicker } from './PlanWarehousePicker';

import type { CommercialPlan, CommercialQuota, SellerCommercialState } from '../api/commercialApi';

interface ContractLifecycleActionsProps {
  quota: CommercialQuota | null;
  contract: SellerCommercialState['contracts'][number];
  plans: CommercialPlan[];
  targetPlan?: CommercialPlan;
  busy: boolean;
  pendingChange: boolean;
  changeForm: UseFormReturn<{ planVersionId: string }>;
  closeForm: UseFormReturn<{ reason: string }>;
  onSubmitChange: FormEventHandler<HTMLFormElement>;
  onConfirmClose: (reason: string) => Promise<boolean>;
  onInvalidClose: () => void;
  requiresWarehouseSelection: boolean;
  warehouses: CatalogWarehouse[];
  warehousesLoading: boolean;
  warehousesError: string | null;
  selectedWarehouseIds: string[];
  warehousesConfirmed: boolean;
  warehouseChangeReady: boolean;
  onChangeWarehouseIds: (ids: string[]) => void;
  onChangeWarehousesConfirmed: (confirmed: boolean) => void;
  onRetryWarehouses: () => void;
}

function formatVnd(value?: string | null): string {
  if (!value) return '—';
  return `${BigInt(value).toLocaleString('vi-VN')} VND`;
}

export function ContractLifecycleActions({
  quota,
  contract,
  plans,
  targetPlan,
  busy,
  pendingChange,
  changeForm,
  closeForm,
  onSubmitChange,
  onConfirmClose,
  onInvalidClose,
  requiresWarehouseSelection,
  warehouses,
  warehousesLoading,
  warehousesError,
  selectedWarehouseIds,
  warehousesConfirmed,
  warehouseChangeReady,
  onChangeWarehouseIds,
  onChangeWarehousesConfirmed,
  onRetryWarehouses,
}: ContractLifecycleActionsProps) {
  const t = useTranslations('CommercialQuota');
  const reasonId = useId();
  const reasonErrorId = useId();
  const [confirmReason, setConfirmReason] = useState<string | null>(null);

  const reasonValue = useWatch({ control: closeForm.control, name: 'reason' }) ?? '';
  const availablePlans = plans.filter(
    (item) => ['BASIC', 'STANDARD'].includes(item.code) && item.id !== quota?.plan?.id,
  );
  const currentPlan = quota?.plan ?? null;
  const reasonError = closeForm.formState.errors.reason;

  const handleRequestCloseSubmit = closeForm.handleSubmit(
    (input) => {
      setConfirmReason(input.reason);
    },
    () => {
      onInvalidClose();
    },
  );

  const handleExecuteClose = async () => {
    if (!confirmReason) return;
    const succeeded = await onConfirmClose(confirmReason);
    if (succeeded) {
      closeForm.reset();
    }
    setConfirmReason(null);
  };

  return (
    <>
      <div className="divide-y divide-[var(--sc-border-default)] border-b border-[var(--sc-border-default)]">
        {quota?.serviceStatus === 'ACTIVE' && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-[var(--sc-bg-secondary)]/50 sm:px-6 [&::-webkit-details-marker]:hidden">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-primary-alpha-08)] text-[var(--sc-primary)]">
                  <ArrowRightLeft size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--sc-text-primary)]">
                      {t('requestChange')}
                    </span>
                    {pendingChange && (
                      <Badge status="warning" size="sm" label={t('pendingBadge')} />
                    )}
                  </div>
                  <p className="mb-0 mt-0.5 text-xs text-[var(--sc-text-secondary)]">
                    {t('requestChangeSubtitle')}
                  </p>
                </div>
              </div>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="shrink-0 text-[var(--sc-text-secondary)] transition-transform group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>

            <form
              onSubmit={onSubmitChange}
              className="space-y-4 border-t border-[var(--sc-border-light)] bg-[var(--sc-bg-secondary)]/30 px-5 py-5 sm:px-6"
            >
              {pendingChange && <Alert variant="info">{t('pendingHint')}</Alert>}

              {availablePlans.length === 0 ? (
                <Alert variant="info">{t('noOtherPlans')}</Alert>
              ) : (
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <Select
                    isRequired
                    disabled={busy || pendingChange}
                    label={t('newPlan')}
                    placeholder={t('choose')}
                    options={availablePlans.map((item) => ({
                      value: item.id,
                      label: `${item.name} · ${formatVnd(item.monthlyFeeVnd)}`,
                    }))}
                    error={changeForm.formState.errors.planVersionId ? t('invalid') : undefined}
                    {...changeForm.register('planVersionId')}
                  />
                  <Button
                    type="submit"
                    isLoading={busy}
                    disabled={pendingChange || !warehouseChangeReady}
                  >
                    {t('sendChange')}
                  </Button>
                </div>
              )}

              {targetPlan && currentPlan && (
                <div className="overflow-hidden rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-border-light)] bg-[var(--sc-bg-secondary)]/50 px-4 py-2.5">
                    <span className="text-xs font-semibold text-[var(--sc-text-primary)]">
                      {t('comparisonTitle')}
                    </span>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="rounded bg-[var(--sc-bg-secondary)] px-2 py-0.5 font-medium text-[var(--sc-text-secondary)]">
                        {currentPlan.name}
                      </span>
                      <ArrowRight
                        size={13}
                        className="text-[var(--sc-text-tertiary)]"
                        aria-hidden="true"
                      />
                      <span className="rounded bg-[var(--sc-primary-alpha-08)] px-2 py-0.5 font-semibold text-[var(--sc-primary)]">
                        {targetPlan.name}
                      </span>
                    </div>
                  </div>

                  <div className="grid divide-y divide-[var(--sc-border-light)] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
                    <div className="px-4 py-3">
                      <p className="m-0 text-[11px] font-medium text-[var(--sc-text-secondary)]">
                        {t('monthlyFeeLabel')}
                      </p>
                      <p className="mb-0 mt-1 text-xs text-[var(--sc-text-tertiary)] line-through">
                        {formatVnd(currentPlan.monthlyFeeVnd)}
                      </p>
                      <p className="mb-0 mt-0.5 text-sm font-semibold tabular-nums text-[var(--sc-primary)]">
                        {formatVnd(targetPlan.monthlyFeeVnd)}
                      </p>
                    </div>

                    <div className="px-4 py-3">
                      <p className="m-0 text-[11px] font-medium text-[var(--sc-text-secondary)]">
                        {t('warehousesAllowanceLabel')}
                      </p>
                      <p className="mb-0 mt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[var(--sc-text-primary)]">
                        <span className="text-xs font-normal text-[var(--sc-text-secondary)]">
                          {currentPlan.warehouseAllowance}
                        </span>
                        <ArrowRight
                          size={12}
                          className="text-[var(--sc-text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--sc-primary)]">
                          {targetPlan.warehouseAllowance}
                        </span>
                      </p>
                    </div>

                    <div className="px-4 py-3">
                      <p className="m-0 text-[11px] font-medium text-[var(--sc-text-secondary)]">
                        {t('ordersAllowanceLabel')}
                      </p>
                      <p className="mb-0 mt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[var(--sc-text-primary)]">
                        <span className="text-xs font-normal text-[var(--sc-text-secondary)]">
                          {currentPlan.salesOrderAllowance.toLocaleString('vi-VN')}
                        </span>
                        <ArrowRight
                          size={12}
                          className="text-[var(--sc-text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--sc-primary)]">
                          {targetPlan.salesOrderAllowance.toLocaleString('vi-VN')}
                        </span>
                      </p>
                    </div>

                    <div className="px-4 py-3">
                      <p className="m-0 text-[11px] font-medium text-[var(--sc-text-secondary)]">
                        {t('storageAllowanceLabel')}
                      </p>
                      <p className="mb-0 mt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[var(--sc-text-primary)]">
                        <span className="text-xs font-normal text-[var(--sc-text-secondary)]">
                          {currentPlan.storageAllowanceM3} m³
                        </span>
                        <ArrowRight
                          size={12}
                          className="text-[var(--sc-text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--sc-primary)]">
                          {targetPlan.storageAllowanceM3} m³
                        </span>
                      </p>
                    </div>
                  </div>

                  {(targetPlan.depositRequiredVnd ||
                    targetPlan.creditLimitVnd ||
                    (targetPlan.includedServiceLabels &&
                      targetPlan.includedServiceLabels.length > 0)) && (
                    <div className="space-y-2.5 border-t border-[var(--sc-border-light)] px-4 py-3">
                      {(targetPlan.depositRequiredVnd || targetPlan.creditLimitVnd) && (
                        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-[var(--sc-text-secondary)]">
                          {targetPlan.depositRequiredVnd && (
                            <span>
                              {t('depositLabel')}:{' '}
                              <strong className="font-medium text-[var(--sc-text-primary)]">
                                {formatVnd(targetPlan.depositRequiredVnd)}
                              </strong>
                            </span>
                          )}
                          {targetPlan.creditLimitVnd && (
                            <span>
                              {t('creditLimitLabel')}:{' '}
                              <strong className="font-medium text-[var(--sc-text-primary)]">
                                {formatVnd(targetPlan.creditLimitVnd)}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}
                      {targetPlan.includedServiceLabels &&
                        targetPlan.includedServiceLabels.length > 0 && (
                          <PlanIncludedServices labels={targetPlan.includedServiceLabels} />
                        )}
                    </div>
                  )}
                </div>
              )}

              {requiresWarehouseSelection && targetPlan ? (
                <PlanWarehousePicker
                  plan={targetPlan}
                  warehouses={warehouses}
                  loading={warehousesLoading}
                  errorMessage={warehousesError}
                  selectedIds={selectedWarehouseIds}
                  confirmed={warehousesConfirmed}
                  disabled={busy || pendingChange}
                  currentSelectedIds={quota?.selectedWarehouses?.map((w) => w.id)}
                  onChangeIds={onChangeWarehouseIds}
                  onChangeConfirmed={onChangeWarehousesConfirmed}
                  onRetry={onRetryWarehouses}
                />
              ) : null}

              <div className="flex items-start gap-2 rounded-lg border border-[var(--sc-border-light)] bg-[var(--sc-bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--sc-text-secondary)]">
                <Clock
                  size={15}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--sc-primary)]"
                />
                <p className="m-0 leading-relaxed">
                  {t('changeHint')} {t('enterpriseHint')}
                </p>
              </div>
            </form>
          </details>
        )}

        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-[var(--sc-bg-secondary)]/50 sm:px-6 [&::-webkit-details-marker]:hidden">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-error)]/10 text-[var(--sc-error)]">
                <FileX2 size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <span className="text-sm font-semibold text-[var(--sc-text-primary)]">
                  {t('requestClose')}
                </span>
                <p className="mb-0 mt-0.5 text-xs text-[var(--sc-text-secondary)]">
                  {t('requestCloseSubtitle')}
                </p>
              </div>
            </div>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-[var(--sc-text-secondary)] transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>

          <form
            onSubmit={handleRequestCloseSubmit}
            className="space-y-4 border-t border-[var(--sc-border-light)] bg-[var(--sc-bg-secondary)]/30 px-5 py-5 sm:px-6"
          >
            <div className="rounded-xl border border-[var(--sc-warning)]/30 bg-[var(--sc-warning)]/5 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--sc-text-primary)]">
                <AlertTriangle
                  size={15}
                  aria-hidden="true"
                  className="shrink-0 text-[var(--sc-warning)]"
                />
                <span>{t('closeWarningTitle')}</span>
              </div>
              <ul className="mb-0 mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--sc-text-secondary)]">
                <li>{t('closeStep1')}</li>
                <li>{t('closeStep2')}</li>
                <li>{t('closeStep3')}</li>
              </ul>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor={reasonId}
                  className="block text-sm font-medium text-[var(--sc-text-primary)]"
                >
                  {t('reason')}
                  <span aria-hidden="true" className="ml-1 text-[var(--sc-error)]">
                    *
                  </span>
                </label>
                <span className="text-xs tabular-nums text-[var(--sc-text-tertiary)]">
                  {t('reasonCharCount', { count: reasonValue.length })}
                </span>
              </div>

              <textarea
                id={reasonId}
                rows={3}
                maxLength={500}
                disabled={busy}
                placeholder={t('reasonPlaceholder')}
                aria-required="true"
                aria-invalid={reasonError ? true : undefined}
                aria-describedby={reasonError ? reasonErrorId : undefined}
                className={cn(
                  'w-full rounded-lg border bg-[var(--sc-bg-surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--sc-text-primary)] shadow-[var(--sc-shadow-button)] outline-none',
                  'transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-[var(--sc-text-tertiary)]',
                  'hover:border-[var(--sc-primary-light)] focus:border-[var(--sc-primary)] focus:shadow-[var(--sc-shadow-focus)]',
                  'disabled:cursor-not-allowed disabled:bg-[var(--sc-bg-secondary)] disabled:text-[var(--sc-text-disabled)]',
                  reasonError
                    ? 'border-[var(--sc-error)] focus:border-[var(--sc-error)] focus:shadow-[0_0_0_3px_rgb(222_55_48/20%)]'
                    : 'border-[var(--sc-border-default)]',
                )}
                {...closeForm.register('reason')}
              />

              {reasonError && (
                <div id={reasonErrorId} className="mt-1.5">
                  <Alert variant="error" compact>
                    {t('invalid')}
                  </Alert>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="m-0 flex items-center gap-1.5 text-xs text-[var(--sc-text-secondary)]">
                <Info size={14} aria-hidden="true" className="shrink-0" />
                <span>{t('closeHint')}</span>
              </p>
              <Button type="submit" variant="danger" isLoading={busy}>
                {t('sendClose')}
              </Button>
            </div>
          </form>
        </details>
      </div>

      <Modal
        isOpen={confirmReason !== null}
        onClose={() => {
          if (!busy) setConfirmReason(null);
        }}
        title={t('closeConfirmTitle')}
        width="520px"
      >
        <div className="space-y-4">
          <Alert variant="warning">{t('closeConfirmDescription')}</Alert>

          <div className="space-y-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 p-3.5 text-xs">
            <div>
              <span className="text-[var(--sc-text-secondary)]">
                {t('closeConfirmContractLabel')}:{' '}
              </span>
              <span className="font-semibold text-[var(--sc-text-primary)]">
                {contract.planName ?? quota?.plan?.name ?? '—'} · {contract.agreementVersionRef}
              </span>
            </div>
            <div>
              <p className="m-0 text-[var(--sc-text-secondary)]">{t('closeConfirmReasonLabel')}:</p>
              <p className="mb-0 mt-1 whitespace-pre-wrap break-words rounded-lg border border-[var(--sc-border-light)] bg-[var(--sc-bg-elevated)] px-3 py-2 text-sm text-[var(--sc-text-primary)]">
                {confirmReason}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmReason(null)}
            >
              {t('closeCancelAction')}
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={busy}
              onClick={() => {
                void handleExecuteClose();
              }}
            >
              {t('closeConfirmAction')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
