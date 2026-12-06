import { useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Download,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Badge } from '@/components/Common/Badge/Badge';
import { Button } from '@/components/Common/Button/Button';
import DataTable, { type ColumnDef } from '@/components/Common/DataTable/DataTable';
import Modal from '@/components/Common/Modal/Modal';
import { Select } from '@/components/Common/Select/Select';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { ApiError } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { useLocaleStore } from '@/stores/localeStore';

import { CodAgingReport } from './CodAgingReport';
import { SettlementExceptionsModal } from './SettlementExceptionsModal';
import { SettlementFlowGuide } from './SettlementFlowGuide';
import { SettlementRemittancesModal } from './SettlementRemittancesModal';
import { carrierSettlementApi } from '../api/carrierSettlementApi';
import { useSettlementBatches } from '../hooks/useSettlementBatches';
import {
  SETTLEMENT_CARRIERS,
  settlementUploadSchema,
  type SettlementUploadValues,
} from '../schemas/settlementUploadSchema';

import type { SettlementBatch } from '../types/carrierSettlement.types';

interface UploadFormProps {
  onUploaded: (message: string) => Promise<void>;
}

function isBatchReady(batch: SettlementBatch): boolean {
  return (
    batch.status === 'PROCESSING' && batch.totalRows > 0 && batch.processedRows === batch.totalRows
  );
}

function SettlementUploadForm({ onUploaded }: UploadFormProps) {
  const t = useTranslations('CarrierSettlement');
  const authRevision = useAuthStore((state) => state.revision);
  const [error, setError] = useState<string | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SettlementUploadValues>({
    resolver: zodResolver(settlementUploadSchema),
    defaultValues: { carrierCode: 'GHN' },
  });

  const chosenFile = watch('file')?.[0];

  const handleDownloadTemplate = async () => {
    setError(null);
    setDownloadingTemplate(true);
    try {
      const blob = await carrierSettlementApi.downloadTemplate(controller.current?.signal);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'mau-bang-ke-doi-soat-orca.xlsx';
      link.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('templateError'));
    } finally {
      setDownloadingTemplate(false);
    }
  };

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    return () => abort.abort();
  }, []);

  const handleUpload = handleSubmit(
    async ({ carrierCode, file }) => {
      const selected = file[0];
      if (!selected) return;
      setError(null);
      const isCurrent = () =>
        !controller.current?.signal.aborted && authRevision === useAuthStore.getState().revision;
      try {
        const result = await carrierSettlementApi.upload(
          carrierCode,
          selected,
          controller.current?.signal,
        );
        if (!isCurrent()) return;
        reset({ carrierCode });
        await onUploaded(
          result.duplicate ? t('duplicate') : t('uploaded', { rows: result.totalRows }),
        );
      } catch (failure) {
        if (!isCurrent()) return;
        if (failure instanceof ApiError) {
          if (failure.code === 'RECONCILIATION.EMPTY_SETTLEMENT_ROWS') {
            setError(t('emptyRowsError'));
            return;
          }
          if (failure.code === 'RECONCILIATION.INVALID_SETTLEMENT_FILE') {
            setError(t('invalidSchemaError'));
            return;
          }
        }
        setError(failure instanceof Error ? failure.message : t('uploadError'));
      }
    },
    () => notifyInvalidForm(),
  );

  return (
    <form
      onSubmit={handleUpload}
      className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-4 md:grid-cols-[180px_1fr_auto] md:items-start"
      noValidate
    >
      <Select
        isRequired
        label={t('carrier')}
        options={SETTLEMENT_CARRIERS.map((code) => ({ value: code, label: code }))}
        {...register('carrierCode')}
        error={errors?.carrierCode?.message}
      />
      <div className="min-w-0">
        <span
          id="settlement-file-label"
          className="mb-2 block text-sm font-medium text-[var(--sc-text-primary)]"
        >
          {t('file')}
        </span>
        <div className="flex h-[42px] min-w-0 items-center gap-3 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-2">
          <input
            id="settlement-file"
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            className="peer sr-only"
            aria-labelledby="settlement-file-label"
            aria-invalid={errors.file ? true : undefined}
            aria-describedby="settlement-file-help"
            {...register('file')}
          />
          <label
            htmlFor="settlement-file"
            className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-3 text-xs font-medium text-[var(--sc-text-primary)] transition-colors duration-150 hover:bg-[var(--sc-bg-elevated)] peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--sc-primary)]"
          >
            {t('chooseFile')}
          </label>
          <span
            className={`min-w-0 truncate text-sm ${chosenFile ? 'text-[var(--sc-text-primary)]' : 'text-[var(--sc-text-secondary)]'}`}
            title={chosenFile?.name}
          >
            {chosenFile?.name ?? t('noFile')}
          </span>
        </div>
        {errors.file ? (
          <Alert id="settlement-file-help" variant="error" compact className="mt-1.5">
            {t('fileInvalid')}
          </Alert>
        ) : (
          <p id="settlement-file-help" className="mt-1.5 text-xs text-[var(--sc-text-secondary)]">
            {t('fileHelp')}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:pt-7">
        <Button
          type="button"
          variant="outline"
          isLoading={downloadingTemplate}
          onClick={() => void handleDownloadTemplate()}
        >
          <Download className="h-4 w-4" aria-hidden />
          {t('downloadTemplate')}
        </Button>
        <Button type="submit" isLoading={isSubmitting}>
          <Upload className="h-4 w-4" aria-hidden />
          {t('upload')}
        </Button>
      </div>
      {error && (
        <Alert variant="error" className="md:col-span-3">
          {error}
        </Alert>
      )}
    </form>
  );
}

/** SS-1288 / UC-137–141: upload carrier settlement files, review exceptions, complete and lock. */
export function CarrierSettlementBatches() {
  const t = useTranslations('CarrierSettlement');
  const locale = useLocaleStore((state) => state.locale);
  const authRevision = useAuthStore((state) => state.revision);
  const { batches, error, isLoading, isLoadingMore, hasNextPage, refetch, loadMore } =
    useSettlementBatches();
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<SettlementBatch | null>(null);
  const [confirming, setConfirming] = useState<SettlementBatch | null>(null);
  const [moneyBatch, setMoneyBatch] = useState<SettlementBatch | null>(null);
  // null = not known yet (loading or the read failed); the server stays the authority.
  const [linkedMoney, setLinkedMoney] = useState<{ count: number; totalVnd: string } | null>(null);
  const [linkedMoneyFailed, setLinkedMoneyFailed] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const localeTag = locale === 'vi' ? 'vi-VN' : 'en-US';
  const formatMoney = (value: string | null) =>
    value === null ? '—' : `${BigInt(value).toLocaleString(localeTag)} VND`;

  const handleUploaded = async (message: string) => {
    setNotice(message);
    await refetch();
  };

  const handleExport = async (batch: SettlementBatch) => {
    setExportingId(batch.id);
    setActionError(null);
    const revision = authRevision;
    try {
      const blob = await carrierSettlementApi.exportXlsx(batch.id, false);
      if (revision !== useAuthStore.getState().revision) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const datePart = new Date(batch.createdAt).toISOString().slice(0, 10);
      const shortId = batch.id.slice(0, 8);
      link.download = `doi-soat-${batch.carrierCode}-${datePart}-${shortId}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : t('exportError'));
    } finally {
      setExportingId(null);
    }
  };

  useEffect(() => {
    setLinkedMoney(null);
    setLinkedMoneyFailed(false);
    if (!confirming) return;
    const abort = new AbortController();
    void carrierSettlementApi
      .remittances(confirming.id, abort.signal)
      .then((list) => {
        if (abort.signal.aborted) return;
        const total = list.reduce((sum, item) => sum + BigInt(item.amountVnd), BigInt(0));
        setLinkedMoney({ count: list.length, totalVnd: total.toString() });
      })
      .catch(() => {
        if (!abort.signal.aborted) setLinkedMoneyFailed(true);
      });
    return () => abort.abort();
  }, [confirming]);

  const handleComplete = async () => {
    if (!confirming) return;
    setIsCompleting(true);
    setActionError(null);
    const revision = authRevision;
    try {
      // Success is shown only after the server locks the batch and posts COD once.
      const result = await carrierSettlementApi.complete(confirming.id);
      if (revision !== useAuthStore.getState().revision) return;
      setConfirming(null);
      setNotice(
        t('completed', {
          count: result.postedCount,
          amount: formatMoney(result.creditedVnd),
          skipped: result.skippedAlreadyCredited,
        }),
      );
      await refetch();
    } catch (failure) {
      if (failure instanceof ApiError && failure.code?.endsWith('REMITTANCE_NOT_VERIFIED')) {
        setActionError(t('moneyNotEnough'));
        return;
      }
      setActionError(failure instanceof Error ? failure.message : t('completeError'));
    } finally {
      setIsCompleting(false);
    }
  };

  const formatDateParts = (iso: string) => {
    const date = new Date(iso);
    const localeCode = locale === 'vi' ? 'vi-VN' : 'en-US';
    return {
      date: date.toLocaleDateString(localeCode),
      time: date.toLocaleTimeString(localeCode, { hour12: false }),
    };
  };

  const columns: ColumnDef<SettlementBatch>[] = [
    {
      key: 'createdAt',
      label: t('uploadedAt'),
      render: (row) => {
        const { date, time } = formatDateParts(row.createdAt);
        return (
          <div className="whitespace-nowrap tabular-nums">
            <div className="text-xs font-medium text-[var(--sc-text-primary)]">{date}</div>
            <div className="text-xs text-[var(--sc-text-secondary)]">{time}</div>
          </div>
        );
      },
    },
    {
      key: 'carrierCode',
      label: t('carrier'),
      render: (row) => (
        <span className="inline-flex items-center whitespace-nowrap rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-2 py-0.5 text-xs font-semibold text-[var(--sc-text-primary)]">
          {row.carrierCode}
        </span>
      ),
    },
    {
      key: 'fileName',
      label: t('file'),
      render: (row) => (
        <div className="flex max-w-[110px] items-center gap-1.5" title={row.fileName}>
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--sc-primary)]" aria-hidden />
          <span className="truncate text-sm font-medium text-[var(--sc-text-primary)]">
            {row.fileName}
          </span>
        </div>
      ),
    },
    {
      key: 'deadline',
      label: t('deadline'),
      render: (row) => {
        if (!row.reconDeadlineAt) return <span className="text-[var(--sc-text-secondary)]">—</span>;
        const { date, time } = formatDateParts(row.reconDeadlineAt);
        return (
          <div className="space-y-1 whitespace-nowrap tabular-nums">
            <div className="text-xs font-medium text-[var(--sc-text-primary)]">{date}</div>
            <div className="text-xs text-[var(--sc-text-secondary)]">{time}</div>
            {row.isLate && (
              <div className="whitespace-nowrap">
                <Badge status="warning" label={t('late')} />
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'progress',
      label: t('progress'),
      render: (row) => {
        const pct =
          row.totalRows > 0
            ? Math.min(100, Math.round((row.processedRows / row.totalRows) * 100))
            : 0;
        const done = row.totalRows > 0 && row.processedRows === row.totalRows;
        return (
          <div className="space-y-1.5 whitespace-nowrap">
            <div className="text-xs font-semibold tabular-nums text-[var(--sc-text-primary)]">
              {row.processedRows}/{row.totalRows}
            </div>
            <div className="h-1.5 w-12 overflow-hidden rounded-full bg-[var(--sc-bg-secondary)]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  done ? 'bg-[var(--sc-success)]' : 'bg-[var(--sc-primary)]'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'totals',
      label: t('totals'),
      render: (row) => (
        <div className="space-y-0.5 whitespace-nowrap text-xs tabular-nums">
          <div className="font-medium text-[var(--sc-success-dark)]">
            {t('matchedCount', { count: row.matchedRows })}
          </div>
          <div
            className={
              row.exceptionRows > 0
                ? 'font-medium text-[var(--sc-warning-dark)]'
                : 'text-[var(--sc-text-secondary)]'
            }
          >
            {t('reviewCount', { count: row.exceptionRows })}
          </div>
        </div>
      ),
    },
    {
      key: 'fileMoney',
      label: t('fileMoney'),
      render: (row) =>
        row.collectedCodVnd === undefined ? (
          <span className="text-[var(--sc-text-secondary)]">—</span>
        ) : (
          <div className="space-y-0.5 whitespace-nowrap text-xs tabular-nums">
            <div className="text-[var(--sc-text-secondary)]">
              {t('fileCod', { amount: formatMoney(row.collectedCodVnd) })}
            </div>
            <div className="text-[var(--sc-text-secondary)]">
              {t('fileFee', { amount: formatMoney(row.feeVnd ?? null) })}
            </div>
            <div className="font-semibold text-[var(--sc-text-primary)]">
              {t('fileRemitted', { amount: formatMoney(row.remittedVnd ?? null) })}
            </div>
          </div>
        ),
    },
    {
      key: 'status',
      label: t('state'),
      render: (row) => (
        <div className="whitespace-nowrap">
          <Badge
            status={row.status === 'COMPLETED' ? 'success' : isBatchReady(row) ? 'warning' : 'info'}
            label={
              row.status === 'COMPLETED'
                ? t('stateCompleted')
                : isBatchReady(row)
                  ? t('stateReady')
                  : t('stateProcessing')
            }
          />
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('actions'),
      render: (row) => (
        <div className="grid w-max grid-cols-2 gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            className="w-full justify-start whitespace-nowrap px-2.5"
            onClick={() => setMoneyBatch(row)}
          >
            <Banknote className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('bankEvidence')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="w-full justify-start whitespace-nowrap px-2.5"
            onClick={() => setReviewing(row)}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('viewExceptions')}
          </Button>
          {row.totalRows > 0 && row.processedRows === row.totalRows && (
            <Button
              size="sm"
              variant="secondary"
              className="w-full justify-start whitespace-nowrap px-2.5"
              isLoading={exportingId === row.id}
              onClick={() => void handleExport(row)}
            >
              <FileDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t('export')}
            </Button>
          )}
          {isBatchReady(row) && (
            <Button
              size="sm"
              variant="primary"
              className="w-full justify-start whitespace-nowrap px-2.5"
              onClick={() => {
                setActionError(null);
                setConfirming(row);
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t('complete')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <section className="space-y-4" aria-labelledby="carrier-settlement-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="carrier-settlement-title" className="text-lg font-semibold">
            {t('title')}
          </h2>
          <p className="mt-1 text-sm text-[var(--sc-text-secondary)]">{t('description')}</p>
        </div>
        <Button variant="secondary" onClick={() => void refetch()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden />
          {t('refresh')}
        </Button>
      </div>
      <div>
        <SettlementFlowGuide />
      </div>
      <SettlementUploadForm onUploaded={handleUploaded} />
      <CodAgingReport key={authRevision} />
      {batches.some((row) => row.status === 'PROCESSING' || row.exceptionRows > 0) && (
        <Alert variant="warning">{t('batchDueReminder')}</Alert>
      )}
      {notice && (
        <Alert variant="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {actionError && !confirming && <Alert variant="error">{actionError}</Alert>}
      {error ? (
        <Alert variant="error" title={t('loadError')}>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            {t('refresh')}
          </Button>
        </Alert>
      ) : (
        <DataTable
          ariaLabel={t('tableLabel')}
          columns={columns}
          data={batches}
          isLoading={isLoading}
          getRowKey={(row) => row.id}
          emptyMessage={t('empty')}
        />
      )}
      {hasNextPage && !error && (
        <div className="flex justify-center">
          <Button variant="ghost" isLoading={isLoadingMore} onClick={() => void loadMore()}>
            {t('loadMore')}
          </Button>
        </div>
      )}
      {reviewing && (
        <SettlementExceptionsModal
          key={reviewing.id}
          batch={reviewing}
          formatMoney={formatMoney}
          onClose={() => setReviewing(null)}
          onChanged={(message) => {
            setNotice(message);
            void refetch();
          }}
        />
      )}
      {moneyBatch && (
        <SettlementRemittancesModal
          key={`${moneyBatch.id}:${authRevision}`}
          batchId={moneyBatch.id}
          onClose={() => setMoneyBatch(null)}
          onChanged={() => void refetch()}
        />
      )}
      <Modal
        isOpen={confirming !== null}
        onClose={() => setConfirming(null)}
        title={t('completeTitle')}
        width="480px"
      >
        <div className="space-y-4">
          <p className="text-sm">
            {t('completeHelp', {
              file: confirming?.fileName ?? '',
              exceptions: confirming?.exceptionRows ?? 0,
            })}
          </p>
          {linkedMoneyFailed && <Alert variant="warning">{t('moneyUnknown')}</Alert>}
          {!linkedMoney && !linkedMoneyFailed && (
            <p role="status" className="text-sm text-[var(--sc-text-secondary)]">
              {t('moneyChecking')}
            </p>
          )}
          {linkedMoney?.count === 0 && <Alert variant="warning">{t('moneyMissing')}</Alert>}
          {linkedMoney && linkedMoney.count > 0 && (
            <Alert variant="info">
              {t('moneyLinked', {
                count: linkedMoney.count,
                amount: formatMoney(linkedMoney.totalVnd),
              })}
            </Alert>
          )}
          {actionError && <Alert variant="error">{actionError}</Alert>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(null)} disabled={isCompleting}>
              {t('cancel')}
            </Button>
            <Button
              variant="secondary"
              disabled={isCompleting}
              onClick={() => {
                setMoneyBatch(confirming);
                setConfirming(null);
              }}
            >
              {t('openMoney')}
            </Button>
            <Button isLoading={isCompleting} onClick={() => void handleComplete()}>
              {t('confirmComplete')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
