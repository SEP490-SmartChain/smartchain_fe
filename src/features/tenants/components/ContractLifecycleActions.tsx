import { useId, useState, type FormEventHandler } from 'react';

import { useWatch, type UseFormReturn } from 'react-hook-form';

import { ArrowRight, ArrowRightLeft, FileX2 } from 'lucide-react';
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
  const canRequestChange = quota?.serviceStatus === 'ACTIVE';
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
      <div
        className={cn(
          'grid divide-y divide-[var(--sc-border-default)] border-b border-[var(--sc-border-default)]',
          canRequestChange && 'lg:grid-cols-2 lg:divide-x lg:divide-y-0',
        )}
      >
        {canRequestChange && (
          <form
            onSubmit={onSubmitChange}
            className="flex flex-col justify-between gap-4 px-5 py-5 sm:px-6"
          >
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-primary-alpha-08)] text-[var(--sc-primary)]">
                    <ArrowRightLeft size={16} aria-hidden="true" />
                  </span>
                  <h3 className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
                    {t('requestChange')}
                  </h3>
                </div>
                {pendingChange && <Badge status="warning" size="sm" label={t('pendingBadge')} />}
              </div>

              {pendingChange && (
                <Alert variant="info" compact>
                  {t('pendingHint')}
                </Alert>
              )}

              {availablePlans.length === 0 ? (
                <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('noOtherPlans')}</p>
              ) : (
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
              )}

              {targetPlan && currentPlan && (
                <div className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/35 p-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <p className="m-0 text-[11px] text-[var(--sc-text-secondary)]">
                        {t('monthlyFeeLabel')}
                      </p>
                      <p className="mb-0 mt-0.5 text-xs font-semibold tabular-nums text-[var(--sc-primary)]">
                        {formatVnd(targetPlan.monthlyFeeVnd)}
                      </p>
                    </div>

                    <div>
                      <p className="m-0 text-[11px] text-[var(--sc-text-secondary)]">
                        {t('warehousesAllowanceLabel')}
                      </p>
                      <p className="mb-0 mt-0.5 flex items-center gap-1 text-xs font-semibold tabular-nums text-[var(--sc-text-primary)]">
                        <span className="font-normal text-[var(--sc-text-secondary)]">
                          {currentPlan.warehouseAllowance}
                        </span>
                        <ArrowRight
                          size={11}
                          className="text-[var(--sc-text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--sc-primary)]">
                          {targetPlan.warehouseAllowance}
                        </span>
                      </p>
                    </div>

                    <div>
                      <p className="m-0 text-[11px] text-[var(--sc-text-secondary)]">
                        {t('ordersAllowanceLabel')}
                      </p>
                      <p className="mb-0 mt-0.5 flex items-center gap-1 text-xs font-semibold tabular-nums text-[var(--sc-text-primary)]">
                        <span className="font-normal text-[var(--sc-text-secondary)]">
                          {currentPlan.salesOrderAllowance.toLocaleString('vi-VN')}
                        </span>
                        <ArrowRight
                          size={11}
                          className="text-[var(--sc-text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--sc-primary)]">
                          {targetPlan.salesOrderAllowance.toLocaleString('vi-VN')}
                        </span>
                      </p>
                    </div>

                    <div>
                      <p className="m-0 text-[11px] text-[var(--sc-text-secondary)]">
                        {t('storageAllowanceLabel')}
                      </p>
                      <p className="mb-0 mt-0.5 flex items-center gap-1 text-xs font-semibold tabular-nums text-[var(--sc-text-primary)]">
                        <span className="font-normal text-[var(--sc-text-secondary)]">
                          {currentPlan.storageAllowanceM3} m³
                        </span>
                        <ArrowRight
                          size={11}
                          className="text-[var(--sc-text-tertiary)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--sc-primary)]">
                          {targetPlan.storageAllowanceM3} m³
                        </span>
                      </p>
                    </div>
                  </div>

                  {targetPlan.includedServiceLabels &&
                    targetPlan.includedServiceLabels.length > 0 && (
                      <PlanIncludedServices
                        labels={targetPlan.includedServiceLabels}
                        className="mt-2.5 border-t border-[var(--sc-border-light)] pt-2.5"
                      />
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
            </div>

            <div className="flex flex-col gap-4 pt-1">
              <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('changeShortHint')}</p>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  isLoading={busy}
                  disabled={pendingChange || availablePlans.length === 0 || !warehouseChangeReady}
                >
                  {t('sendChange')}
                </Button>
              </div>
            </div>
          </form>
        )}

        <form
          onSubmit={handleRequestCloseSubmit}
          className="flex flex-col justify-between gap-4 px-5 py-5 sm:px-6"
        >
          <div className="space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-error)]/10 text-[var(--sc-error)]">
                <FileX2 size={16} aria-hidden="true" />
              </span>
              <h3 className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
                {t('requestClose')}
              </h3>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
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
                  'w-full rounded-lg border bg-[var(--sc-bg-surface)] px-3 py-2 text-sm leading-relaxed text-[var(--sc-text-primary)] shadow-[var(--sc-shadow-button)] outline-none',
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
          </div>

          <div className="flex flex-col gap-4 pt-1">
            <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('closeShortHint')}</p>
            <div className="flex justify-end">
              <Button type="submit" variant="danger" isLoading={busy}>
                {t('sendClose')}
              </Button>
            </div>
          </div>
        </form>
      </div>

      <Modal
        isOpen={confirmReason !== null}
        onClose={() => {
          if (!busy) setConfirmReason(null);
        }}
        title={t('closeConfirmTitle')}
        width="460px"
      >
        <div className="space-y-4">
          <Alert variant="warning" compact>
            {t('closeConfirmDescription')}
          </Alert>

          <div className="space-y-2 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 p-3 text-xs">
            <div>
              <span className="text-[var(--sc-text-secondary)]">
                {t('closeConfirmContractLabel')}:{' '}
              </span>
              <span className="font-semibold text-[var(--sc-text-primary)]">
                {contract.planName ?? quota?.plan?.name ?? '—'} · {contract.agreementVersionRef}
              </span>
            </div>
            <div>
              <span className="text-[var(--sc-text-secondary)]">
                {t('closeConfirmReasonLabel')}:{' '}
              </span>
              <span className="whitespace-pre-wrap break-words text-[var(--sc-text-primary)]">
                {confirmReason}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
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
