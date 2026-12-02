import { useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';

import { Alert, Button, Checkbox, Input, Select } from '@/components/Common';
import Modal from '@/components/Common/Modal/Modal';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { createUuid } from '@/lib/uuid';
import { ApiError } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';

import { withdrawalApi, type WithdrawalItem, type WithdrawalOptions } from '../api/withdrawalApi';
import { isRejectedOperation } from '../lib/fulfillmentRetry';
import { orderScope, sellerWithdrawalAccess } from '../lib/orderScope';
import {
  runWithdrawalBatchQueue,
  type PendingWithdrawalBatch,
  type WithdrawalBatchRow,
  type WithdrawalBatchSuccess,
} from '../lib/withdrawalBatch';
import {
  readPendingWithdrawal,
  persistPendingWithdrawal,
  clearPendingWithdrawal,
} from '../lib/withdrawalPending';
import {
  buildSuggestedAddressDraft,
  withdrawalAddressLine,
  withdrawalBatchReviewError,
  withdrawalItemKey,
  withdrawalStockLabel,
} from '../lib/withdrawalReview';
import {
  withdrawalAddressFormSchema,
  type withdrawalCommandSchema,
  withdrawalFormSchema,
} from '../schemas/withdrawalSchema';

import type { z } from 'zod';

type AddressInput = z.infer<typeof withdrawalAddressFormSchema>;
type Pending =
  | { kind: 'ADDRESS'; input: AddressInput & { expectedVersion: number } }
  | { kind: 'WITHDRAWAL'; input: z.infer<typeof withdrawalCommandSchema> };
type RowSelection = { checked: boolean; qty: number };
type BatchRow = WithdrawalBatchRow;

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function deduplicateItems(items: WithdrawalItem[]): WithdrawalItem[] {
  const seen = new Set<string>();
  const result: WithdrawalItem[] = [];
  for (const item of items) {
    const key = withdrawalItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export function SellerWithdrawalForm({
  scope,
  isOpen,
  onClose,
  onAccepted,
  onOrderCreated,
  initialLot,
}: {
  initialLot?: { warehouseId: string; lotId: string };
  scope: string;
  isOpen: boolean;
  onClose: () => void;
  onAccepted: (id: string, code: string) => void;
  onOrderCreated?: () => void;
}) {
  const t = useTranslations('Withdrawal');
  const [data, setData] = useState<WithdrawalOptions | null>(null),
    [locations, setLocations] = useState<Awaited<ReturnType<typeof withdrawalApi.locations>>>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Pending | null>(() => {
      const input = readPendingWithdrawal();
      return input ? { kind: 'WITHDRAWAL', input } : null;
    }),
    [reload, setReload] = useState(0),
    [prefilledFromShop, setPrefilledFromShop] = useState(false),
    [rowSelections, setRowSelections] = useState<Record<string, RowSelection>>({}),
    [searchQuery, setSearchQuery] = useState(''),
    [submittedKeys, setSubmittedKeys] = useState<Record<string, { orderId: string; code: string }>>(
      {},
    ),
    [rowErrors, setRowErrors] = useState<Record<string, string>>({}),
    [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null),
    [pendingBatch, setPendingBatch] = useState<PendingWithdrawalBatch | null>(null);
  const running = useRef(false),
    abort = useRef(new AbortController()),
    wasOpenRef = useRef(false);
  const address = useForm<AddressInput>({
    resolver: zodResolver(withdrawalAddressFormSchema),
    defaultValues: {
      recipientName: '',
      recipientPhone: '',
      address: '',
      provinceCode: '',
      wardCode: '',
    },
  });
  const form = useForm<z.infer<typeof withdrawalFormSchema>>({
    resolver: zodResolver(withdrawalFormSchema),
    defaultValues:
      pending?.kind === 'WITHDRAWAL'
        ? {
            selection: [
              pending.input.warehouseId,
              pending.input.productId,
              pending.input.lotId,
            ].join(':'),
            qty: pending.input.qty,
            reason: pending.input.reason,
          }
        : { reason: undefined, selection: '', qty: 1 },
  });
  const province = address.watch('provinceCode'),
    addressDraft = address.watch();
  const choices = initialLot
    ? (data?.items ?? []).filter(
        (item) => item.warehouseId === initialLot.warehouseId && item.lotId === initialLot.lotId,
      )
    : (data?.items ?? []);
  const disabled = busy || !!pending;
  const normalizedSearch = normalizeSearchText(searchQuery);
  const filteredChoices = normalizedSearch
    ? choices.filter((item) =>
        normalizeSearchText(
          `${item.productName} ${item.sku} ${item.warehouseName} ${item.lotCode}`,
        ).includes(normalizedSearch),
      )
    : choices;
  const unsubmittedChoices = choices.filter((item) => !submittedKeys[withdrawalItemKey(item)]);
  const visibleUnsubmittedKeys = filteredChoices
    .map((item) => withdrawalItemKey(item))
    .filter((key) => !submittedKeys[key]);
  const allVisibleSelected =
    visibleUnsubmittedKeys.length > 0 &&
    visibleUnsubmittedKeys.every((key) => Boolean(rowSelections[key]?.checked));
  const selectedRows: BatchRow[] = [];
  for (const item of unsubmittedChoices) {
    const key = withdrawalItemKey(item);
    const entry = rowSelections[key];
    if (entry?.checked) {
      selectedRows.push({ key, item, qty: entry.qty });
    }
  }
  const totalSelectedUnits = selectedRows.reduce(
    (sum, row) => sum + (Number.isInteger(row.qty) && row.qty > 0 ? row.qty : 0),
    0,
  );
  const batchError = withdrawalBatchReviewError(data?.address, addressDraft, selectedRows);
  const unsavedAddress = batchError === 'ADDRESS_UNSAVED';
  function resetAddress(saved: NonNullable<WithdrawalOptions['address']>) {
    address.reset({
      recipientName: saved.recipientName,
      recipientPhone: saved.recipientPhone,
      address: saved.address,
      provinceCode: saved.provinceCode,
      wardCode: saved.wardCode,
    });
  }
  useEffect(() => {
    abort.current = new AbortController();
    const unsubscribe = useAuthStore.subscribe(() => {
      if (orderScope() !== scope) abort.current.abort();
    });
    return () => {
      unsubscribe();
      abort.current.abort();
    };
  }, [scope]);
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const freshOpen = !wasOpenRef.current;
    wasOpenRef.current = true;
    const controller = new AbortController();
    setBusy(true);
    setError('');
    if (freshOpen) {
      setNotice('');
      setSearchQuery('');
    }
    setSubmittedKeys({});
    setRowErrors({});
    setBatchProgress(null);
    if (!pending) setPendingBatch(null);
    void Promise.all([
      (async () => {
        let options = await withdrawalApi.options(controller.signal);
        for (let page = 0; page < 20 && options.nextCursor; page++) {
          const next = await withdrawalApi.options(controller.signal, options.nextCursor);
          options = {
            ...options,
            items: deduplicateItems([...options.items, ...next.items]),
            nextCursor: next.nextCursor,
          };
        }
        return {
          ...options,
          items: deduplicateItems(options.items),
        };
      })(),
      withdrawalApi.locations(controller.signal),
    ])
      .then(([options, divisions]) => {
        if (controller.signal.aborted || orderScope() !== scope) return;
        setData(options);
        setLocations(divisions);
        const visibleItems = initialLot
          ? options.items.filter(
              (item) =>
                item.warehouseId === initialLot.warehouseId && item.lotId === initialLot.lotId,
            )
          : options.items;
        const nextSelections: Record<string, RowSelection> = {};
        for (const item of visibleItems) {
          nextSelections[withdrawalItemKey(item)] = {
            checked: true,
            qty: item.availableQty,
          };
        }
        setRowSelections(nextSelections);
        if (options.address) {
          setPrefilledFromShop(false);
          address.reset(
            withdrawalAddressFormSchema.parse({
              recipientName: options.address.recipientName,
              recipientPhone: options.address.recipientPhone,
              address: options.address.address,
              provinceCode: options.address.provinceCode,
              wardCode: options.address.wardCode,
            }),
          );
        } else {
          const draft = buildSuggestedAddressDraft(
            options.suggestedAddress,
            useAuthStore.getState().user,
            divisions,
          );
          const hasDraftValues = Boolean(
            draft.recipientName ||
            draft.recipientPhone ||
            draft.address ||
            draft.provinceCode ||
            draft.wardCode,
          );
          if (freshOpen || !address.formState.isDirty) {
            address.reset(draft);
            setPrefilledFromShop(hasDraftValues);
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(t('loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [isOpen, reload, scope, address, t, initialLot]);
  async function execute(command: Pending) {
    if (running.current || orderScope() !== scope || !sellerWithdrawalAccess()) return;
    running.current = true;
    setBusy(true);
    setPending(command);
    setError('');
    setNotice('');
    try {
      if (command.kind === 'ADDRESS') {
        const saved = await withdrawalApi.register(command.input, abort.current.signal);
        if (orderScope() !== scope || abort.current.signal.aborted) return;
        setData((previous) => (previous ? { ...previous, address: saved } : previous));
        resetAddress(saved);
        setPrefilledFromShop(false);
        setNotice(t('addressSaved'));
      } else {
        try {
          persistPendingWithdrawal(command.input);
        } catch {
          setPending(null);
          setError(t('recoveryUnavailable'));
          return;
        }
        const saved = await withdrawalApi.create(command.input, abort.current.signal);
        if (orderScope() !== scope || abort.current.signal.aborted) return;
        clearPendingWithdrawal(command.input.clientRequestId);
        form.reset({ selection: '', qty: 1 });
        onAccepted(saved.orderId, `WD-${command.input.clientRequestId}`);
        setNotice(t(saved.replayed ? 'recovered' : 'accepted'));
      }
      setPending(null);
    } catch (failure) {
      if (orderScope() !== scope || abort.current.signal.aborted) return;
      if (
        isRejectedOperation(failure) &&
        failure instanceof ApiError &&
        (command.kind !== 'WITHDRAWAL' || ![401, 403, 404, 429].includes(failure.status))
      ) {
        if (command.kind === 'WITHDRAWAL') clearPendingWithdrawal(command.input.clientRequestId);
        setPending(null);
        const code = failure.code.split('.').at(-1) ?? '';
        setError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t('rejected'));
      } else setError(t('unknown'));
    } finally {
      running.current = false;
      if (orderScope() === scope && !abort.current.signal.aborted) setBusy(false);
    }
  }
  function batchDeps() {
    return {
      createUuid,
      isActive: () => orderScope() === scope && !abort.current.signal.aborted,
      persistPendingWithdrawal,
      clearPendingWithdrawal,
      createWithdrawal: (cmd: z.infer<typeof withdrawalCommandSchema>) =>
        withdrawalApi.create(cmd, abort.current.signal),
      translateError: (code: string) =>
        t.has(`errors.${code}`) ? t(`errors.${code}`) : t('rejected'),
      setProgress: setBatchProgress,
      setPendingCommand: (input: z.infer<typeof withdrawalCommandSchema> | null) =>
        setPending(input ? { kind: 'WITHDRAWAL', input } : null),
      setPendingBatch,
      onRowSucceeded: (entry: WithdrawalBatchSuccess) => {
        setSubmittedKeys((prev) => ({
          ...prev,
          [entry.key]: { orderId: entry.orderId, code: entry.code },
        }));
        setRowSelections((prev) => {
          const currentQty = prev[entry.key]?.qty ?? 1;
          return {
            ...prev,
            [entry.key]: { checked: false, qty: currentQty },
          };
        });
        onOrderCreated?.();
      },
      onRowFailed: (key: string, message: string) => {
        setRowErrors((prev) => ({ ...prev, [key]: message }));
      },
      setError,
      setNotice,
      onCompletedAll: (succeeded: readonly WithdrawalBatchSuccess[]) => {
        const first = succeeded[0];
        if (!first) return;
        form.reset({ selection: '', qty: 1, reason: undefined });
        onAccepted(
          first.orderId,
          succeeded.length === 1
            ? first.code
            : t('batchAcceptedCode', { count: succeeded.length, firstCode: first.code }),
        );
        setNotice(
          succeeded.length === 1
            ? t('accepted')
            : t('batchAcceptedNotice', { count: succeeded.length }),
        );
      },
      messages: {
        recoveryUnavailable: t('recoveryUnavailable'),
        unknown: t('unknown'),
        rejected: t('rejected'),
        batchPartialNotice: (succeededCount: number, totalCount: number) =>
          t('batchPartialNotice', { succeeded: succeededCount, total: totalCount }),
        batchPartialError: (failedCount: number) => t('batchPartialError', { failed: failedCount }),
      },
    };
  }

  async function resumePendingBatch(batch: PendingWithdrawalBatch) {
    if (running.current || orderScope() !== scope || !sellerWithdrawalAccess()) return;
    running.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const queue = [batch.currentRow, ...batch.remainingRows];
      await runWithdrawalBatchQueue(
        {
          queue,
          initialCommand: batch.currentCommand,
          initialSucceeded: batch.succeeded,
          initialFailedRows: batch.failedRows,
          reason: batch.reason,
          addressVersion: batch.addressVersion,
          total: batch.total,
          doneOffset: batch.total - queue.length,
        },
        batchDeps(),
      );
    } finally {
      running.current = false;
      setBatchProgress(null);
      if (orderScope() === scope && !abort.current.signal.aborted) setBusy(false);
    }
  }

  async function executeBatch(
    rows: BatchRow[],
    reason: string | undefined,
    initialAddressVersion: number | null,
    addressToRegister?: AddressInput & { expectedVersion: number },
  ) {
    if (running.current || orderScope() !== scope || !sellerWithdrawalAccess()) return;
    running.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    setRowErrors({});
    try {
      let addressVersion = initialAddressVersion;
      if (addressToRegister) {
        const addrCommand: Pending = { kind: 'ADDRESS', input: addressToRegister };
        setPending(addrCommand);
        setPendingBatch(null);
        try {
          const savedAddr = await withdrawalApi.register(addressToRegister, abort.current.signal);
          if (orderScope() !== scope || abort.current.signal.aborted) return;
          setData((previous) => (previous ? { ...previous, address: savedAddr } : previous));
          resetAddress(savedAddr);
          setPrefilledFromShop(false);
          addressVersion = savedAddr.version;
          setPending(null);
        } catch (failure) {
          if (orderScope() !== scope || abort.current.signal.aborted) return;
          if (isRejectedOperation(failure) && failure instanceof ApiError) {
            setPending(null);
            const code = failure.code.split('.').at(-1) ?? '';
            setError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t('rejected'));
          } else {
            setError(t('unknown'));
          }
          return;
        }
      }

      if (!addressVersion) {
        setError(t('unavailable'));
        return;
      }

      await runWithdrawalBatchQueue(
        {
          queue: rows,
          reason,
          addressVersion,
          total: rows.length,
          doneOffset: 0,
        },
        batchDeps(),
      );
    } finally {
      running.current = false;
      setBatchProgress(null);
      if (orderScope() === scope && !abort.current.signal.aborted) setBusy(false);
    }
  }

  async function handleBatchSubmit() {
    setNotice('');
    setError('');
    const rawReason = form.getValues('reason')?.trim() ?? '';
    if (
      (initialLot && rawReason.length < 3) ||
      (rawReason.length > 0 && rawReason.length < 3) ||
      rawReason.length > 1000
    ) {
      form.setError('reason', { message: t('reasonTooShort') });
      notifyInvalidForm();
      return;
    }
    form.clearErrors('reason');

    const issue = withdrawalBatchReviewError(data?.address, address.getValues(), selectedRows);
    if (issue === 'ADDRESS_UNSAVED') {
      setError(t('unsavedAddress'));
      return;
    }
    if (issue) {
      setError(t('unavailable'));
      return;
    }

    if (!data?.address) {
      const addrOk = await address.trigger();
      if (!addrOk) {
        notifyInvalidForm();
        return;
      }
      const parsedAddr = withdrawalAddressFormSchema.parse(address.getValues());
      await executeBatch(selectedRows, rawReason || undefined, null, {
        ...parsedAddr,
        expectedVersion: 0,
      });
      return;
    }

    if (selectedRows.length === 1) {
      const single = selectedRows[0];
      if (!single) return;
      await execute({
        kind: 'WITHDRAWAL',
        input: {
          clientRequestId: createUuid(),
          ...(rawReason ? { reason: rawReason } : {}),
          warehouseId: single.item.warehouseId,
          productId: single.item.productId,
          lotId: single.item.lotId,
          qty: single.qty,
          addressVersion: data.address.version,
        },
      });
      return;
    }

    await executeBatch(selectedRows, rawReason || undefined, data.address.version);
  }

  async function more() {
    if (!data?.nextCursor || disabled) return;
    setBusy(true);
    try {
      const page = await withdrawalApi.options(abort.current.signal, data.nextCursor);
      if (orderScope() === scope && !abort.current.signal.aborted) {
        const existingKeys = new Set(data.items.map((item) => withdrawalItemKey(item)));
        const appended = page.items.filter((item) => !existingKeys.has(withdrawalItemKey(item)));
        setData((previous) =>
          previous
            ? { ...page, items: deduplicateItems([...previous.items, ...page.items]) }
            : page,
        );
        if (appended.length > 0) {
          setRowSelections((prev) => {
            const next = { ...prev };
            for (const item of appended) {
              const key = withdrawalItemKey(item);
              if (!next[key]) {
                next[key] = { checked: true, qty: item.availableQty };
              }
            }
            return next;
          });
        }
      }
    } catch {
      if (!abort.current.signal.aborted) setError(t('loadError'));
    } finally {
      if (!abort.current.signal.aborted) setBusy(false);
    }
  }

  const submitLabel = !data?.address
    ? selectedRows.length > 1
      ? t('saveAddressAndSubmitBatch', { count: selectedRows.length })
      : t('saveAddressAndSubmit')
    : selectedRows.length > 1
      ? t('submitBatch', { count: selectedRows.length })
      : t('submit');

  return (
    <Modal
      isOpen={isOpen}
      title={t('title')}
      width="920px"
      onClose={() => {
        if (!disabled) onClose();
      }}
    >
      <div className="space-y-5">
        <Alert>{t('description')}</Alert>
        {busy && !batchProgress && <Alert role="status">{t('processing')}</Alert>}
        {batchProgress && (
          <Alert role="status">
            {t('batchProgress', { done: batchProgress.done + 1, total: batchProgress.total })}
          </Alert>
        )}
        {error && (
          <Alert variant="error" role="alert">
            {error}
          </Alert>
        )}
        {error === t('errors.WITHDRAWAL_BLOCKED') && (
          <Alert variant="warning">
            <p>{t('eligibilityGuidance')}</p>
            <div className="mt-2 flex flex-wrap gap-4">
              <Link className="underline" to="/statements">
                {t('reviewBalance')}
              </Link>
              <Link className="underline" to="/settings/contract">
                {t('reviewContract')}
              </Link>
            </div>
          </Alert>
        )}
        {notice && (
          <Alert variant="success" role="status">
            {notice}
          </Alert>
        )}
        {pending?.kind === 'WITHDRAWAL' && (
          <Alert>
            <p>
              {t('pendingReference', {
                code: 'WD-' + pending.input.clientRequestId,
                qty: pending.input.qty,
              })}
            </p>
            {pendingBatch && pendingBatch.remainingRows.length > 0 && (
              <p className="mt-1 text-xs">
                {t('batchPendingRemaining', { remaining: pendingBatch.remainingRows.length })}
              </p>
            )}
          </Alert>
        )}
        {pending && !busy && !error && <Alert>{t('unknown')}</Alert>}
        {pending && (
          <Button
            disabled={busy}
            onClick={() =>
              void (pending.kind === 'WITHDRAWAL' && pendingBatch
                ? resumePendingBatch(pendingBatch)
                : execute(pending))
            }
          >
            {t('retrySame')}
          </Button>
        )}
        {data?.address && (
          <section className="rounded-xl border border-[var(--sc-border-default)] p-4">
            <h3 className="text-base font-semibold">{t('shipTo')}</h3>
            <p>
              {data.address.recipientName} · {data.address.recipientPhone}
            </p>
            <p className="break-words">{withdrawalAddressLine(data.address, locations)}</p>
          </section>
        )}
        <details
          open={!data?.address || unsavedAddress}
          className="rounded-xl border border-[var(--sc-border-default)] p-4"
        >
          <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
            {t(data?.address ? 'editAddress' : 'registeredAddress')}
          </summary>
          {!data?.address && prefilledFromShop && (
            <Alert className="mt-3" role="status">
              {t('shopPrefillHint')}
            </Alert>
          )}
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onChange={() => setNotice('')}
            onInvalidCapture={() => setNotice('')}
            onSubmit={address.handleSubmit(
              (values) =>
                execute({
                  kind: 'ADDRESS',
                  input: { ...values, expectedVersion: data?.address?.version ?? 0 },
                }),
              () => notifyInvalidForm(),
            )}
          >
            {(['recipientName', 'recipientPhone', 'address'] as const).map((name) => (
              <Input
                key={name}
                label={t(name)}
                required
                disabled={disabled || !data}
                {...address.register(name)}
                error={address.formState.errors[name] ? t('invalid') : undefined}
              />
            ))}
            <Select
              label={t('province')}
              required
              disabled={disabled || !data}
              options={locations
                .filter((v) => v.type === 'PROVINCE')
                .map((v) => ({ value: v.code, label: v.name }))}
              {...address.register('provinceCode')}
              onChange={(e) => {
                void address.register('provinceCode').onChange(e);
                address.setValue('wardCode', '');
              }}
              error={address.formState.errors.provinceCode ? t('invalid') : undefined}
            />
            <Select
              label={t('ward')}
              required
              disabled={disabled || !data}
              options={locations
                .filter((v) => v.type === 'WARD' && v.parentCode === province)
                .map((v) => ({ value: v.code, label: v.name }))}
              {...address.register('wardCode')}
              error={address.formState.errors.wardCode ? t('invalid') : undefined}
            />
            <div className="flex items-end">
              <Button type="submit" className="w-full" disabled={disabled || !data}>
                {t('saveAddress')}
              </Button>
            </div>
            {unsavedAddress && (
              <Alert variant="warning" role="status" className="sm:col-span-2">
                <p>{t('unsavedAddress')}</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => {
                    if (data?.address) resetAddress(data.address);
                  }}
                >
                  {t('revertAddress')}
                </Button>
              </Alert>
            )}
          </form>
        </details>
        {data && !busy && !error && !choices.length && !data.nextCursor && !pending && (
          <Alert role="status">{t('noStock')}</Alert>
        )}
        <form
          className="space-y-3"
          onChange={() => setNotice('')}
          onInvalidCapture={() => setNotice('')}
          onSubmit={(event) => {
            event.preventDefault();
            void handleBatchSubmit();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">{t('chooseGoods')}</h3>
              {choices.length > 0 && (
                <p className="m-0 text-xs text-[var(--sc-text-secondary)]">
                  {t('selectionSummary', {
                    selected: selectedRows.length,
                    total: unsubmittedChoices.length,
                    units: totalSelectedUnits,
                  })}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {visibleUnsubmittedKeys.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    setRowSelections((prev) => {
                      const next = { ...prev };
                      for (const key of visibleUnsubmittedKeys) {
                        const existing = next[key];
                        if (existing) {
                          next[key] = { ...existing, checked: !allVisibleSelected };
                        }
                      }
                      return next;
                    });
                  }}
                >
                  {allVisibleSelected ? t('deselectAll') : t('selectAll')}
                </Button>
              )}
              {selectedRows.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    setRowSelections((prev) => {
                      const next = { ...prev };
                      for (const item of unsubmittedChoices) {
                        const key = withdrawalItemKey(item);
                        if (next[key]?.checked) {
                          next[key] = { checked: true, qty: item.availableQty };
                        }
                      }
                      return next;
                    });
                  }}
                >
                  {t('fillMaxQty')}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => setReload((v) => v + 1)}
              >
                {t('reload')}
              </Button>
            </div>
          </div>

          {!initialLot && choices.length > 5 && (
            <Input
              aria-label={t('searchGoods')}
              placeholder={t('searchGoods')}
              value={searchQuery}
              disabled={disabled}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          )}

          {choices.length > 0 && (
            <div className="max-h-72 divide-y divide-[var(--sc-border-default)] overflow-y-auto rounded-xl border border-[var(--sc-border-default)]">
              {filteredChoices.length === 0 ? (
                <p className="p-4 text-sm text-[var(--sc-text-secondary)]">{t('noSearchMatch')}</p>
              ) : (
                filteredChoices.map((item) => {
                  const key = withdrawalItemKey(item);
                  const row = rowSelections[key] ?? { checked: false, qty: item.availableQty };
                  const submitted = submittedKeys[key];
                  const rowError = rowErrors[key];
                  const invalidQty =
                    row.checked &&
                    (!Number.isInteger(row.qty) || row.qty < 1 || row.qty > item.availableQty);

                  return (
                    <div
                      key={key}
                      className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="pt-0.5">
                          <Checkbox
                            aria-label={withdrawalStockLabel(item)}
                            checked={row.checked}
                            disabled={disabled || !!submitted}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setRowSelections((prev) => ({
                                ...prev,
                                [key]: {
                                  checked,
                                  qty: prev[key]?.qty ?? item.availableQty,
                                },
                              }));
                            }}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="m-0 truncate text-sm font-medium text-[var(--sc-text-primary)]">
                            {item.productName}{' '}
                            <span className="font-normal text-[var(--sc-text-secondary)]">
                              · {item.sku}
                            </span>
                          </p>
                          <p className="m-0 break-all text-xs text-[var(--sc-text-secondary)]">
                            {item.warehouseName} · {item.lotCode} ·{' '}
                            {t('availableShort', { available: item.availableQty })}
                          </p>
                          {submitted && (
                            <p className="m-0 text-xs font-medium text-[var(--sc-success-dark)]">
                              {t('rowSubmitted', { code: submitted.code })}
                            </p>
                          )}
                          {rowError && (
                            <p className="m-0 text-xs font-medium text-[var(--sc-error)]">
                              {rowError}
                            </p>
                          )}
                          {invalidQty && (
                            <p className="m-0 text-xs font-medium text-[var(--sc-error)]">
                              {t('qtyInvalidRange', { max: item.availableQty })}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="w-full shrink-0 sm:w-28">
                        <Input
                          type="number"
                          aria-label={`${t('qty')} · ${item.sku} · ${item.lotCode}`}
                          min={1}
                          max={item.availableQty}
                          disabled={disabled || !row.checked || !!submitted}
                          value={Number.isNaN(row.qty) ? '' : row.qty}
                          onChange={(event) => {
                            const raw = event.target.value;
                            const nextQty = raw === '' ? Number.NaN : Number(raw);
                            setRowSelections((prev) => ({
                              ...prev,
                              [key]: { checked: row.checked, qty: nextQty },
                            }));
                          }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          <Input
            label={t('reason')}
            required={!!initialLot}
            maxLength={1000}
            disabled={disabled}
            {...form.register('reason', { setValueAs: (value) => value || undefined })}
            error={
              form.formState.errors.reason
                ? form.formState.errors.reason.message || t('invalid')
                : undefined
            }
          />
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--sc-border-default)] pt-4">
            {data?.nextCursor && (
              <Button
                type="button"
                variant="outline"
                className="mr-auto"
                disabled={disabled}
                onClick={() => void more()}
              >
                {t('more')}
              </Button>
            )}
            <Button
              type="submit"
              disabled={
                disabled ||
                unsavedAddress ||
                !data ||
                !choices.length ||
                selectedRows.length === 0 ||
                batchError === 'INVALID_QTY'
              }
            >
              {submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
