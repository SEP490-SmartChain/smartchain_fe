import { useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import { Checkbox } from '@/components/Common/Checkbox/Checkbox';
import { Input } from '@/components/Common/Input/Input';
import Modal from '@/components/Common/Modal/Modal';
import { Select } from '@/components/Common/Select/Select';
import { notifyInvalidForm } from '@/lib/errorNotifications';

import {
  zoneFormSchema,
  binFormSchema,
  binWeightInKilograms,
  type BinFormInput,
  type ZoneFormValues,
  type BinFormValues,
} from '../schemas/warehouseLayoutSchema';

import type { Bin, Zone } from '../api/warehouseLayoutApi';

export function ZoneForm({
  zone,
  fixedType,
  onClose,
  onSave,
}: {
  readonly zone: Zone | null;
  readonly fixedType?: Zone['zoneType'];
  readonly onClose: () => void;
  readonly onSave: (values: ZoneFormValues) => Promise<string | undefined>;
}) {
  const t = useTranslations('WarehouseLayout');
  const [saveError, setSaveError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ZoneFormValues>({
    resolver: zodResolver(zoneFormSchema),
    defaultValues: {
      code: zone?.code ?? '',
      zoneType: fixedType ?? zone?.zoneType ?? 'STORAGE',
      isActive: zone?.isActive ?? true,
    },
  });
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={t(zone ? 'editZone' : 'createZone')}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={handleSubmit(
          async (values) => {
            setSaveError('');
            setSaveError((await onSave(values)) ?? '');
          },
          () => notifyInvalidForm(),
        )}
      >
        {saveError && <Alert variant="error">{saveError}</Alert>}
        <Input
          isRequired
          label={t('code')}
          readOnly={zone !== null}
          {...register('code')}
          error={errors.code ? t('invalid') : undefined}
        />
        <Select
          isRequired
          label={t('zoneType')}
          {...register('zoneType')}
          error={errors?.zoneType?.message}
          options={(fixedType
            ? [fixedType]
            : (['RECEIVING', 'STORAGE', 'PACKING', 'QUARANTINE'] as const)
          ).map((value) => ({
            value,
            label: t(`types.${value}`),
          }))}
        />
        <Checkbox label={t('active')} {...register('isActive')} error={errors?.isActive?.message} />
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function BinForm({
  bin,
  storage,
  onClose,
  onSave,
}: {
  readonly bin: Bin | null;
  readonly storage: boolean;
  readonly onClose: () => void;
  readonly onSave: (values: BinFormValues) => Promise<string | undefined>;
}) {
  const t = useTranslations('WarehouseLayout');
  const volumeText = useTranslations('VolumeValidation');
  const [saveError, setSaveError] = useState('');
  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<BinFormInput, unknown, BinFormValues>({
    resolver: zodResolver(binFormSchema),
    defaultValues: {
      code: bin?.code ?? '',
      maxWeightKg: bin ? binWeightInKilograms(bin.maxWeightG) : '100',
      maxVolumeM3: bin?.maxVolumeM3 ?? '1',
      isActive: bin?.isActive ?? true,
      mode: 'single',
      aisleStart: 1,
      aisleCount: 1,
      rackStart: 1,
      rackCount: 1,
      levelStart: 1,
      levelCount: 1,
    },
  });
  const mode = watch('mode');
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={t(bin ? 'editBin' : 'createBin')}
      width="560px"
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={handleSubmit(
          async (values) => {
            setSaveError('');
            setSaveError((await onSave(values)) ?? '');
          },
          () => notifyInvalidForm(),
        )}
      >
        {saveError && <Alert variant="error">{saveError}</Alert>}
        {!bin && storage && (
          <Select
            isRequired
            label={t('mode')}
            {...register('mode')}
            error={errors?.mode?.message}
            options={[
              { value: 'single', label: t('single') },
              { value: 'bulk', label: t('bulk') },
            ]}
          />
        )}
        {mode === 'single' ? (
          <Input
            isRequired={bin === null}
            label={t('code')}
            readOnly={bin !== null}
            {...register('code')}
            error={errors.code ? t('invalid') : undefined}
          />
        ) : (
          <>
            <p className="text-sm text-[var(--sc-text-secondary)]">{t('bulkHint')}</p>
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  'aisleStart',
                  'aisleCount',
                  'rackStart',
                  'rackCount',
                  'levelStart',
                  'levelCount',
                ] as const
              ).map((field) => (
                <Input
                  isRequired
                  key={field}
                  type="number"
                  min={1}
                  max={99}
                  label={t(field)}
                  {...register(field, { valueAsNumber: true })}
                  error={errors[field] ? t('invalidRange') : undefined}
                />
              ))}
            </div>
          </>
        )}
        <Input
          isRequired
          label={t('maxWeightKg')}
          inputMode="decimal"
          {...register('maxWeightKg')}
          error={errors.maxWeightKg ? t('invalidWeightKg') : undefined}
        />
        <Input
          label={t('maxVolumeM3')}
          inputMode="decimal"
          isRequired
          helperText={volumeText('decimalHint')}
          {...register('maxVolumeM3')}
          error={
            errors.maxVolumeM3
              ? volumeText(errors.maxVolumeM3.message === 'positive' ? 'positive' : 'invalid')
              : undefined
          }
        />
        {bin && (
          <Checkbox
            label={t('active')}
            {...register('isActive')}
            error={errors?.isActive?.message}
          />
        )}
        <p className="text-sm text-[var(--sc-text-secondary)]">{t('deactivationHint')}</p>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t('cancel')}
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
