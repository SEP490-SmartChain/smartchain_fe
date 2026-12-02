import { useCallback, useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  PageHeader,
  Select,
} from '@/components/Common';
import Modal from '@/components/Common/Modal/Modal';
import { useAccess } from '@/hooks/useAccess';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { canStartSellerIntake } from '@/lib/sellerService';
import { ApiError } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';

import { AsnDetail } from './AsnDetail';
import { AsnForm } from './AsnForm';
import { asnApi } from '../api/asnApi';
import { cancelAsnSchema } from '../schemas/asnSchema';

import type { Asn, AsnStatus } from '../types/asn.types';

const statuses: AsnStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'ARRIVED',
  'RECEIVING',
  'DISCREPANCY',
  'READY_FOR_PUTAWAY',
  'COMPLETED',
  'CANCELLED',
];
function tone(status: AsnStatus): 'success' | 'warning' | 'error' | 'info' | 'default' {
  return status === 'COMPLETED'
    ? 'success'
    : status === 'CANCELLED'
      ? 'error'
      : status === 'DISCREPANCY' || status === 'READY_FOR_PUTAWAY'
        ? 'warning'
        : status === 'DRAFT'
          ? 'default'
          : 'info';
}
export function AsnWorkspace() {
  const t = useTranslations('Asns');
  const locale = useLocale();
  const { can } = useAccess();
  const user = useAuthStore((state) => state.user);
  const [items, setItems] = useState<Asn[]>([]);
  const [cursorStack, setCursorStack] = useState<(string | undefined)[]>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AsnStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [form, setForm] = useState<{ draft: Asn | null } | null>(null);
  const [selected, setSelected] = useState<Asn | null>(null);
  const [command, setCommand] = useState<{ asn: Asn; action: 'submit' | 'cancel' } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const generation = useRef(0);
  const canWrite = can('asns.view'); // UC-31–34: the seller page is available to Owner and Staff.
  const currentCursor = cursorStack[pageIndex];
  useEffect(() => {
    const controller = new AbortController();
    const request = ++generation.current;
    setItems([]);
    setNextCursor(null);
    setFailed(false);
    setLoading(true);
    const timer = window.setTimeout(() => {
      void asnApi
        .list(search, status || undefined, currentCursor, controller.signal)
        .then((page) => {
          if (request !== generation.current || user !== useAuthStore.getState().user) return;
          const sorted = [...page.items].sort((left, right) => {
            if (left.status === 'DRAFT' && right.status !== 'DRAFT') return -1;
            if (left.status !== 'DRAFT' && right.status === 'DRAFT') return 1;
            return 0;
          });
          setItems(sorted);
          setNextCursor(page.pagination.hasNext ? page.pagination.nextCursor : null);
        })
        .catch(() => {
          if (!controller.signal.aborted && request === generation.current) setFailed(true);
        })
        .finally(() => {
          if (request === generation.current) setLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      generation.current = request + 1;
    };
  }, [search, status, refresh, user, currentCursor]);
  const [detailError, setDetailError] = useState<{ id: string; message: string }>();
  const resetToFirstPage = () => {
    setPageIndex(0);
    setCursorStack([undefined]);
  };
  const goToPreviousPage = () => {
    if (pageIndex === 0 || loading) return;
    setPageIndex((index) => Math.max(0, index - 1));
  };
  const goToNextPage = () => {
    if (!nextCursor || loading) return;
    setCursorStack((stack) => {
      const next = stack.slice(0, pageIndex + 1);
      next.push(nextCursor);
      return next;
    });
    setPageIndex((index) => index + 1);
  };
  async function open(asn: Asn) {
    const request = generation.current;
    setDetailLoading(true);
    setDetailError(undefined);
    try {
      const detail = await asnApi.get(asn.id);
      if (request === generation.current && user === useAuthStore.getState().user) {
        setSelected(detail);
      }
    } catch (error) {
      if (request === generation.current) {
        setDetailError({
          id: asn.id,
          message: error instanceof ApiError ? error.message : t('loadError'),
        });
      }
    } finally {
      if (request === generation.current) setDetailLoading(false);
    }
  }
  const changed = useCallback(() => {
    setSelected(null);
    setPageIndex(0);
    setCursorStack([undefined]);
    setRefresh((value) => value + 1);
  }, []);
  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--sc-bg-primary)]">
      <PageHeader
        title={t('title')}
        description={t('description')}
        className="px-6 py-5"
        actions={
          canWrite && (
            <Button disabled={!canStartSellerIntake(user)} onClick={() => setForm({ draft: null })}>
              {t('create')}
            </Button>
          )
        }
      />
      <div className="space-y-5 overflow-auto p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            aria-label={t('searchLabel')}
            placeholder={t('searchPlaceholder')}
            value={search}
            onChange={(event) => {
              resetToFirstPage();
              setSearch(event.target.value);
            }}
          />
          <Select
            aria-label={t('statusFilter')}
            placeholder={t('allStatuses')}
            isPlaceholderDisabled={false}
            value={status}
            options={statuses.map((value) => ({ value, label: t(`status.${value}`) }))}
            onChange={(event) => {
              resetToFirstPage();
              setStatus(event.target.value as AsnStatus | '');
            }}
          />
        </div>
        {failed && (
          <Alert variant="error" title={t('loadError')}>
            <Button onClick={changed}>{t('retry')}</Button>
          </Alert>
        )}
        {!loading && !failed && !items.length && (
          <Card>
            <CardContent className="py-12 text-center">{t('empty')}</CardContent>
          </Card>
        )}
        <div className="overflow-auto rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)]">
          <table aria-label={t('title')} className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-[var(--sc-border-default)] text-[var(--sc-text-secondary)]">
              <tr>
                {['code', 'reference', 'quantity', 'statusLabel', 'updated', 'actions'].map(
                  (key) => (
                    <th key={key} className="px-4 py-3">
                      {t(key)}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((asn) => (
                <tr key={asn.id} className="border-b border-[var(--sc-border-default)]">
                  <td className="px-4 py-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={detailLoading}
                      onClick={() => void open(asn)}
                    >
                      {asn.asnCode}
                    </Button>
                    {detailError?.id === asn.id && (
                      <Alert variant="error" compact>
                        {detailError.message}
                      </Alert>
                    )}
                  </td>
                  <td className="px-4 py-3">{asn.externalReference || '—'}</td>
                  <td className="px-4 py-3">
                    {asn.lines
                      .reduce((sum, line) => sum + line.declaredQty, 0)
                      .toLocaleString(locale)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge status={tone(asn.status)} label={t(`status.${asn.status}`)} />
                  </td>
                  <td className="px-4 py-3">{new Date(asn.updatedAt).toLocaleString(locale)}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      {canWrite && asn.status === 'DRAFT' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setForm({ draft: asn })}
                          >
                            {t('editDraft')}
                          </Button>
                          <Button
                            size="sm"
                            disabled={!canStartSellerIntake(user)}
                            onClick={() => setCommand({ asn, action: 'submit' })}
                          >
                            {t('submit')}
                          </Button>
                        </>
                      )}
                      {canWrite &&
                        !asn.arrivedAt &&
                        (asn.status === 'DRAFT' || asn.status === 'SUBMITTED') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setCommand({ asn, action: 'cancel' })}
                          >
                            {t('cancel')}
                          </Button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && <p role="status">{t('loading')}</p>}
        {(pageIndex > 0 || nextCursor) && (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              disabled={pageIndex === 0 || loading}
              onClick={goToPreviousPage}
            >
              {t('previousPage')}
            </Button>
            <span className="px-2 text-sm text-[var(--sc-text-secondary)]">
              {t('pageNumber', { page: pageIndex + 1 })}
            </span>
            <Button variant="outline" disabled={!nextCursor || loading} onClick={goToNextPage}>
              {t('nextPage')}
            </Button>
          </div>
        )}
      </div>
      {form && <AsnForm draft={form.draft} onClose={() => setForm(null)} onSaved={changed} />}
      {command && (
        <AsnCommand
          key={`${command.asn.id}-${command.action}`}
          {...command}
          onClose={() => setCommand(null)}
          onChanged={changed}
        />
      )}
      {selected && (
        <AsnDetail
          asn={selected}
          statusTone={tone(selected.status)}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
function AsnCommand({
  asn,
  action,
  onClose,
  onChanged,
}: {
  readonly asn: Asn;
  readonly action: 'submit' | 'cancel';
  readonly onClose: () => void;
  readonly onChanged: () => void;
}) {
  const t = useTranslations('Asns');
  const [busy, setBusy] = useState(false);
  const [commandError, setCommandError] = useState('');
  const format = useFormatter();
  const user = useAuthStore((state) => state.user);
  const [preview, setPreview] = useState<{
    owner: typeof user;
    value: Awaited<ReturnType<typeof asnApi.submitCheck>> | null;
    errorCode?: string;
    errorMessage?: string;
  }>();
  const check = preview?.owner === user ? preview?.value : undefined;
  const previewBlockedByWarehouse =
    preview?.owner === user && preview?.errorCode === 'INBOUND.ASN_WAREHOUSE_NOT_SELECTED';
  useEffect(() => {
    if (action !== 'submit') return;
    const controller = new AbortController();
    void asnApi
      .submitCheck(asn.id, asn.warehouseId, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted && user === useAuthStore.getState().user) {
          setPreview({ owner: user, value });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && user === useAuthStore.getState().user) {
          setPreview({
            owner: user,
            value: null,
            errorCode: error instanceof ApiError ? error.code : undefined,
            errorMessage: error instanceof ApiError ? error.message : undefined,
          });
        }
      });
    return () => controller.abort();
  }, [action, asn.id, asn.warehouseId, user]);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ reason: string }>({
    resolver: zodResolver(cancelAsnSchema),
    defaultValues: { reason: '' },
  });
  async function run(reason = '') {
    if (busy) return;
    const principal = useAuthStore.getState().user;
    if (action === 'submit' && !canStartSellerIntake(principal)) return;
    setBusy(true);
    setCommandError('');
    try {
      if (action === 'submit') await asnApi.submit(asn.id, asn.version);
      else await asnApi.cancel(asn.id, asn.version, reason);
      if (principal !== useAuthStore.getState().user) return;
      toast.success(t(action === 'submit' ? 'submitted' : 'cancelled'));
      onChanged();
      onClose();
    } catch (error) {
      if (principal === useAuthStore.getState().user) {
        setCommandError(error instanceof ApiError ? error.message : t('saveError'));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t(action)}
      width="540px"
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (action === 'submit') {
            void run();
          } else {
            void handleSubmit(
              (values) => run(values.reason),
              () => notifyInvalidForm(),
            )(event);
          }
        }}
      >
        <p className="break-all font-medium">{asn.asnCode}</p>
        {commandError && <Alert variant="error">{commandError}</Alert>}
        <p className="text-sm">{t(action === 'submit' ? 'submitConfirm' : 'cancelConfirm')}</p>
        {action === 'submit' && (
          <div className="space-y-2 text-sm" role="status">
            {check ? (
              <>
                <p>
                  {t('submitQuota', {
                    used: check.occupiedWarehouseCount,
                    limit: check.warehouseAllowance,
                    remaining: Math.max(0, check.warehouseAllowance - check.occupiedWarehouseCount),
                    projected: check.projectedWarehouseCount,
                  })}
                </p>
                <p>
                  {t('submitVolume', {
                    requested:
                      check.declaredVolumeM3 === null
                        ? t('unknownVolume')
                        : `${format.number(Number(check.declaredVolumeM3), { maximumFractionDigits: 6 })} m³`,
                    available:
                      check.availableVolumeM3 === null
                        ? t('unknownVolume')
                        : `${format.number(Number(check.availableVolumeM3), { maximumFractionDigits: 6 })} m³`,
                  })}
                </p>
                {check.projectedWarehouseCount > check.warehouseAllowance && (
                  <Alert variant="warning">{t('submitQuotaExceeded')}</Alert>
                )}
                {check.volumeFits === false && (
                  <Alert variant="warning">{t('submitVolumeExceeded')}</Alert>
                )}
              </>
            ) : previewBlockedByWarehouse ? (
              <Alert variant="error" notify={false}>
                <p className="m-0 font-medium">
                  {preview?.errorMessage || t('submitWarehouseNotSelected')}
                </p>
                <p className="mt-1 mb-0 text-xs">{t('submitWarehouseNotSelectedGuidance')}</p>
              </Alert>
            ) : (
              <p>{t(check === null ? 'submitCheckUnavailable' : 'submitCheckLoading')}</p>
            )}
          </div>
        )}
        {action === 'submit' && <p className="text-sm">{t('submitLotPolicySnapshot')}</p>}
        {action === 'cancel' && (
          <Input
            isRequired
            label={t('cancelReason')}
            {...register('reason')}
            error={errors.reason ? t('invalidReason') : undefined}
          />
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            {t('close')}
          </Button>
          <Button type="submit" isLoading={busy} disabled={previewBlockedByWarehouse}>
            {t(action)}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
