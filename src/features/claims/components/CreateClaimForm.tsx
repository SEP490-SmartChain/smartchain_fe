import { useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { z } from 'zod';

import { Alert, Button, Input, Select } from '@/components/Common';
import Modal from '@/components/Common/Modal/Modal';
import { useAccess } from '@/hooks/useAccess';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { createUuid } from '@/lib/uuid';
import { ApiError } from '@/services/apiClient';

import { ClaimSourceDropdown } from './ClaimSourceDropdown';
import { getPendingClaim, retryClaimCommand, sendClaimCommand } from '../api/claimCommands';
import { claimsApi, type ClaimScope, type ClaimSource } from '../api/claimsApi';
import { soleClaimSource } from '../lib/claimSourceSelection';

const schema = z.object({
  fulfillmentItemId: z.string().uuid(),
  affectedQty: z.number().int().min(1).max(2147483647),
  incidentType: z.enum(['LOST', 'DAMAGED']),
  declaredCostVnd: z.string().regex(/^(0|[1-9]\d{0,19})?$/),
  note: z.string().trim().min(5).max(2000),
});
type Values = z.infer<typeof schema>;
export function CreateClaimForm({
  scope,
  signal,
  onClose,
  onCreated,
}: {
  scope: ClaimScope;
  signal: AbortSignal;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const t = useTranslations('Claims');
  const { can } = useAccess();
  const [sources, setSources] = useState<ClaimSource[]>([]),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [searchVersion, setSearchVersion] = useState(0),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [loadingMore, setLoadingMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [files, setFiles] = useState<File[]>([]),
    [pending, setPending] = useState(() => getPendingClaim('create', 'new', scope));
  const restore = pending?.kind === 'create' ? pending.input : undefined;
  const pageRequest = useRef<AbortController | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      fulfillmentItemId: restore?.fulfillmentItemId ?? '',
      affectedQty: restore?.affectedQty ?? 1,
      incidentType: restore?.incidentType ?? 'DAMAGED',
      declaredCostVnd: restore?.declaredCostVnd ?? '',
      note: restore?.note ?? '',
    },
  });
  const selected = sources.find((s) => s.fulfillmentItemId === form.watch('fulfillmentItemId'));
  const soleSource = soleClaimSource(sources, cursor);
  const eligibleCount = sources.filter((s) => s.remainingQty > 0).length;
  const selectSource = (source: ClaimSource) => {
    if (source.fulfillmentItemId !== form.getValues('fulfillmentItemId')) {
      form.resetField('declaredCostVnd', { defaultValue: '' });
      form.resetField('affectedQty', { defaultValue: 1 });
    }
    form.setValue('fulfillmentItemId', source.fulfillmentItemId, {
      shouldValidate: true,
      shouldDirty: true,
    });
  };
  const loadMoreSources = () => {
    const current = pageRequest.current;
    if (!current || current.signal.aborted || !cursor || loadingMore) return;
    setLoadingMore(true);
    void claimsApi
      .sources(scope, current.signal, filter, cursor)
      .then((page) => {
        if (!current.signal.aborted) {
          setSources((old) => [
            ...old,
            ...page.items.filter(
              (item) => !old.some((o) => o.fulfillmentItemId === item.fulfillmentItemId),
            ),
          ]);
          setCursor(page.nextCursor);
        }
      })
      .catch((e) => {
        if (!current.signal.aborted) fail(e);
      })
      .finally(() => {
        if (!current.signal.aborted) setLoadingMore(false);
      });
  };
  const searchSources = () => {
    form.resetField('fulfillmentItemId', { defaultValue: '' });
    form.resetField('declaredCostVnd', { defaultValue: '' });
    form.resetField('affectedQty', { defaultValue: 1 });
    setLoading(true);
    setFilter(search.trim());
    setSearchVersion((n) => n + 1);
  };
  const clearSearch = () => {
    setSearch('');
    if (!filter && searchVersion === 0) return;
    form.resetField('fulfillmentItemId', { defaultValue: '' });
    form.resetField('declaredCostVnd', { defaultValue: '' });
    form.resetField('affectedQty', { defaultValue: 1 });
    setLoading(true);
    setFilter('');
    setSearchVersion(0);
  };
  const fail = (failure: unknown) => {
    const code =
      failure instanceof ApiError
        ? failure.code.replace(/^(CLAIM|UPLOAD)\./, '')
        : failure instanceof Error
          ? failure.message.replace(/^(CLAIM|UPLOAD)\./, '')
          : '';
    setError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
  };
  useEffect(() => {
    const controller = new AbortController(),
      abort = () => controller.abort();
    pageRequest.current = controller;
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    setLoading(true);
    setError('');
    setSources([]);
    setCursor(null);
    claimsApi
      .sources(scope, controller.signal, filter)
      .then((page) => {
        if (!controller.signal.aborted) {
          setSources(page.items);
          setCursor(page.nextCursor);
          if (searchVersion > 0 && filter.trim() && !pending) {
            form.setValue(
              'fulfillmentItemId',
              soleClaimSource(page.items, page.nextCursor)?.fulfillmentItemId ?? '',
              { shouldValidate: false },
            );
          }
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      signal.removeEventListener('abort', abort);
    };
    // scope changes remount this form; search requests independently cancel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, scope.warehouseId, signal, searchVersion]);
  const submit = form.handleSubmit(
    async (values) => {
      if (!selected || values.affectedQty > selected.remainingQty) {
        setError(t('errors.QUANTITY_EXCEEDED'));
        return;
      }
      if (selected.declaredCostVnd === null && !values.declaredCostVnd) {
        form.setError('declaredCostVnd', { message: t('errors.DECLARED_COST_REQUIRED') });
        return;
      }
      setBusy(true);
      setError('');
      try {
        const result = await sendClaimCommand(
          {
            kind: 'create',
            id: 'new',
            scope,
            input: {
              fulfillmentItemId: values.fulfillmentItemId,
              affectedQty: values.affectedQty,
              incidentType: values.incidentType,
              note: values.note,
              ...(selected.declaredCostVnd !== null
                ? { declaredCostVnd: selected.declaredCostVnd }
                : values.declaredCostVnd
                  ? { declaredCostVnd: values.declaredCostVnd }
                  : {}),
            },
          },
          signal,
        );
        if (!signal.aborted) {
          if (files.length > 0 && can('claims.evidence.add')) {
            for (const file of files) {
              try {
                const fresh = await claimsApi.get(result.id, scope, signal);
                await claimsApi.upload(result.id, fresh.version, file, createUuid(), scope, signal);
              } catch {
                // Keep the created claim and let the user retry/inspect any failed photo on detail view.
              }
            }
          }
          if (!signal.aborted) onCreated(result.id);
        }
      } catch (e) {
        if (!signal.aborted) {
          fail(e);
          setPending(getPendingClaim('create', 'new', scope));
        }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    },
    () => notifyInvalidForm(),
  );
  const retry = async () => {
    if (!pending) return;
    setBusy(true);
    setError('');
    try {
      const result = await retryClaimCommand(pending, signal, scope);
      if (!signal.aborted) onCreated(result.id);
    } catch (e) {
      if (!signal.aborted) {
        fail(e);
        setPending(getPendingClaim('create', 'new', scope));
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      title={t('newClaim')}
      onClose={() => {
        if (!busy) onClose();
      }}
      width="680px"
    >
      <div className="space-y-4">
        <Alert variant="info" compact>
          {t('scopeNotice')}
        </Alert>
        {error && !pending && <Alert variant="error">{error}</Alert>}
        {pending && (
          <Alert variant="warning">
            <p>{t('pendingRequest')}</p>
            <Button type="button" onClick={() => void retry()} isLoading={busy}>
              {t('retrySame')}
            </Button>
          </Alert>
        )}
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={busy || Boolean(pending)} className="space-y-4">
            <div className="flex items-end gap-3">
              <Input
                label={t('searchParcel')}
                placeholder={t('searchParcelPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    searchSources();
                  }
                }}
                maxLength={100}
              />
              <Button type="button" variant="secondary" onClick={searchSources}>
                {t('search')}
              </Button>
              {(search.trim().length > 0 || filter.length > 0) && (
                <Button type="button" variant="ghost" onClick={clearSearch}>
                  {t('clearSearch')}
                </Button>
              )}
            </div>
            {!loading && !error && !pending && searchVersion > 0 && (
              <p role="status" className="text-sm text-[var(--sc-text-secondary)]">
                {t(
                  soleSource && selected?.fulfillmentItemId === soleSource.fulfillmentItemId
                    ? 'searchSelected'
                    : cursor
                      ? 'searchMore'
                      : eligibleCount > 0
                        ? 'searchChoose'
                        : 'noSources',
                  { count: eligibleCount },
                )}
              </p>
            )}
            <ClaimSourceDropdown
              sources={sources}
              selected={selected}
              loading={loading}
              disabled={busy || Boolean(pending)}
              hasMore={Boolean(cursor)}
              loadingMore={loadingMore}
              error={form.formState.errors.fulfillmentItemId ? t('required') : undefined}
              onSelect={selectSource}
              onLoadMore={loadMoreSources}
            />
            {!loading && !error && searchVersion === 0 && sources.length === 0 && (
              <p className="text-sm text-[var(--sc-text-secondary)]">{t('noSources')}</p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                isRequired
                type="number"
                min={1}
                max={selected?.remainingQty ?? 2147483647}
                label={t('affectedQty')}
                {...form.register('affectedQty', { valueAsNumber: true })}
                error={form.formState.errors.affectedQty ? t('invalidQuantity') : undefined}
              />
              <Select
                isRequired
                label={t('incident')}
                options={[
                  { value: 'DAMAGED', label: t('incidents.DAMAGED') },
                  { value: 'LOST', label: t('incidents.LOST') },
                ]}
                {...form.register('incidentType')}
                error={form.formState.errors?.incidentType?.message}
              />
            </div>
            {!selected ? (
              <Input
                key="unselected-cost"
                label={t('declaredCost')}
                value=""
                disabled
                helperText={t('selectParcelFirst')}
              />
            ) : selected.declaredCostVnd !== null ? (
              <Input
                key="snapshot-cost"
                label={t('declaredCost')}
                value={selected.declaredCostVnd}
                readOnly
                helperText={t('source.ORDER_SNAPSHOT')}
              />
            ) : (
              <Input
                isRequired
                key="declared-cost"
                label={t('declaredCost')}
                inputMode="numeric"
                {...form.register('declaredCostVnd')}
                error={form.formState.errors.declaredCostVnd ? t('wholeVnd') : undefined}
                helperText={t('manualCostReview')}
              />
            )}
            <label className="block text-sm font-medium">
              {t('description')}
              <span aria-hidden="true" className="ml-1 text-[var(--sc-error)]">
                *
              </span>
              <textarea
                rows={4}
                maxLength={2000}
                className="mt-2 w-full rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] p-3"
                {...form.register('note')}
              />
            </label>
            {form.formState.errors.note && (
              <Alert variant="error" compact>
                {t('noteLength')}
              </Alert>
            )}
            {can('claims.evidence.add') && (
              <div className="space-y-1.5">
                <label
                  htmlFor="create-claim-evidence"
                  className="block text-sm font-medium text-[var(--sc-text-primary)]"
                >
                  {t('optionalEvidence')}
                </label>
                <input
                  id="create-claim-evidence"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(event) => {
                    const picked = Array.from(event.target.files ?? []).slice(0, 10);
                    setFiles(picked);
                  }}
                  className="block w-full rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-[var(--sc-primary-lighter)] file:px-3 file:py-1 file:text-xs file:font-medium file:text-[var(--sc-primary-dark)]"
                />
                <p className="text-xs text-[var(--sc-text-secondary)]">
                  {files.length > 0
                    ? files.map((file) => file.name).join(', ')
                    : t('optionalEvidenceHint')}
                </p>
              </div>
            )}
            <p className="text-sm text-[var(--sc-text-secondary)]">{t('createHint')}</p>
            <div className="flex justify-end gap-2 border-t border-[var(--sc-border-default)] pt-4">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                isLoading={busy}
                disabled={loading || !selected || selected.remainingQty === 0}
              >
                {t('create')}
              </Button>
            </div>
          </fieldset>
        </form>
      </div>
    </Modal>
  );
}
