import { useCallback, useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import { Input } from '@/components/Common/Input/Input';
import Modal from '@/components/Common/Modal/Modal';
import { localDateTimeInput } from '@/lib/dateValidation';
import { useAuthStore } from '@/stores/authStore';
import { useLocaleStore } from '@/stores/localeStore';

import { carrierSettlementApi } from '../api/carrierSettlementApi';
import { remittanceSchema, type RemittanceValues } from '../schemas/remittanceSchema';

interface Props {
  batchId: string;
  onClose: () => void;
  onChanged: () => void;
}

export function SettlementRemittancesModal({ batchId, onClose, onChanged }: Props) {
  const t = useTranslations('SettlementMoney');
  const dateText = useTranslations('DateValidation');
  const revision = useAuthStore((state) => state.revision);
  const locale = useLocaleStore((state) => state.locale);
  const localeTag = locale === 'vi' ? 'vi-VN' : 'en-US';
  const controller = useRef<AbortController | null>(null);
  const [receipts, setReceipts] = useState<
    Awaited<ReturnType<typeof carrierSettlementApi.remittances>>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const {
    register,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RemittanceValues>({
    resolver: zodResolver(remittanceSchema),
    defaultValues: {
      source: 'MANUAL',
      bankReference: '',
      amountVnd: '',
      receivedAt: '',
      evidenceRef: '',
    },
  });
  const fallback = t('error');
  const load = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setError(null);
    setReceiptsError(null);
    setIsLoading(true);
    setReceipts([]);
    try {
      const links = await carrierSettlementApi.remittances(batchId, abort.signal);
      if (abort.signal.aborted || revision !== useAuthStore.getState().revision) return;
      setReceipts(links);
    } catch (failure) {
      if (!abort.signal.aborted) {
        setReceiptsError(failure instanceof Error ? failure.message : fallback);
      }
    } finally {
      if (!abort.signal.aborted) setIsLoading(false);
    }
  }, [batchId, fallback, revision]);
  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  const submit = handleSubmit(async (values) => {
    setError(null);
    setSaved(false);
    try {
      if (values.source !== 'MANUAL') return;
      // The API owns the fallback when evidence is blank or too short; do not duplicate it here.
      await carrierSettlementApi.linkRemittance(
        batchId,
        {
          bankReference: values.bankReference,
          amountVnd: values.amountVnd,
          receivedAt: new Date(values.receivedAt).toISOString(),
          evidenceRef: values.evidenceRef,
        },
        controller.current?.signal,
      );
      if (controller.current?.signal.aborted || revision !== useAuthStore.getState().revision) {
        return;
      }
      setSaved(true);
      // Clear the form so the same transfer is not submitted a second time by accident.
      reset();
      onChanged();
      await load();
    } catch (failure) {
      if (!controller.current?.signal.aborted && revision === useAuthStore.getState().revision) {
        setError(failure instanceof Error ? failure.message : fallback);
      }
    }
  });
  return (
    <Modal isOpen onClose={onClose} title={t('title')} width="700px">
      <div className="space-y-4">
        <Alert variant="info">{t('help')}</Alert>
        {error && (
          <Alert variant="error">
            {error}
            <Button variant="ghost" onClick={() => void load()}>
              {t('retry')}
            </Button>
          </Alert>
        )}
        {saved && <Alert variant="success">{t('saved')}</Alert>}
        {receiptsError && (
          <Alert variant="error">
            {receiptsError}
            <Button variant="ghost" onClick={() => void load()}>
              {t('retry')}
            </Button>
          </Alert>
        )}
        {isLoading ? (
          <p>{t('loading')}</p>
        ) : !receiptsError ? (
          <div className="space-y-2">
            <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--sc-text-secondary)]">
              {t('linked')} ({receipts.length})
            </h3>
            <ul className="space-y-2 text-sm" aria-label={t('linked')}>
              {receipts.length === 0 && (
                <li className="text-[var(--sc-text-secondary)]">{t('empty')}</li>
              )}
              {receipts.map((receipt) => (
                <li
                  key={receipt.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 px-3 py-2"
                >
                  <div className="min-w-0 space-y-0.5 text-xs">
                    <div className="break-all">
                      <span className="text-[var(--sc-text-secondary)]">{t('reference')}: </span>
                      <span className="font-mono font-medium text-[var(--sc-text-primary)]">
                        {receipt.bankReference}
                      </span>
                    </div>
                    <div className="break-all">
                      <span className="text-[var(--sc-text-secondary)]">{t('evidence')}: </span>
                      <span className="text-[var(--sc-text-primary)]">{receipt.evidenceRef}</span>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--sc-success-dark)]">
                    {BigInt(receipt.amountVnd).toLocaleString(localeTag)} VND
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <form
          onSubmit={submit}
          className="grid gap-3 border-t border-[var(--sc-border-default)] pt-4 md:grid-cols-2"
          noValidate
        >
          <Input
            isRequired
            label={t('reference')}
            {...register('bankReference')}
            error={'bankReference' in errors ? t('invalid') : undefined}
          />
          <Input
            isRequired
            label={t('amount')}
            inputMode="numeric"
            {...register('amountVnd')}
            error={'amountVnd' in errors ? t('invalid') : undefined}
          />
          <Input
            isRequired
            label={t('receivedAt')}
            type="datetime-local"
            {...register('receivedAt')}
            max={localDateTimeInput(new Date())}
            error={'receivedAt' in errors ? dateText('recordedTime') : undefined}
          />
          <Input
            label={t('evidence')}
            {...register('evidenceRef')}
            error={'evidenceRef' in errors ? t('invalid') : undefined}
          />
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" isLoading={isSubmitting} disabled={isLoading}>
              {t('link')}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
