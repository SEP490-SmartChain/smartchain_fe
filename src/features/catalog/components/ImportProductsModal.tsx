import { useId, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { z } from 'zod';

import { Alert } from '@/components/Common/Alert/Alert';
import { Badge } from '@/components/Common/Badge/Badge';
import { Button } from '@/components/Common/Button/Button';
import Modal from '@/components/Common/Modal/Modal';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { ApiError } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';

import { productApi } from '../api/productApi';
import { readSkuWorkbook } from '../lib/readSkuWorkbook';

const schema = z.object({ file: z.instanceof(File) });
type FormValues = z.infer<typeof schema>;
type ImportResult = Awaited<ReturnType<typeof productApi.importRows>>;
interface Props {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}

export function ImportProductsModal({ isOpen, onClose, onChanged }: Props) {
  const t = useTranslations('ProductCatalog');
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const {
    setValue,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const handleClose = () => {
    if (isSubmitting) return;
    setSelectedFile(null);
    setResult(null);
    setError(null);
    reset();
    if (fileInputRef.current) fileInputRef.current.value = '';
    onClose();
  };

  const handleImport = async ({ file }: FormValues) => {
    setResult(null);
    setError(null);
    const principal = useAuthStore.getState().user;
    try {
      const rows = await readSkuWorkbook(file);
      if (principal !== useAuthStore.getState().user) return;
      const response = await productApi.importRows(rows);
      if (principal !== useAuthStore.getState().user) return;
      setResult(response);
      onChanged();
    } catch (failure) {
      if (principal !== useAuthStore.getState().user) return;
      setError(failure instanceof ApiError ? failure.message : t('workbookError'));
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={t('importTitle')} width="720px">
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => void handleSubmit(handleImport, () => notifyInvalidForm())(event)}
      >
        <div className="space-y-2.5 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
              {t('templateSectionTitle')}
            </p>
            <a
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-3 text-xs font-medium text-[var(--sc-primary-dark)] shadow-[var(--sc-shadow-button)] transition-colors hover:border-[var(--sc-primary)] hover:bg-[var(--sc-primary-alpha-08)]"
              href="/templates/sku-import-template.xlsx"
              download
            >
              <Download size={14} aria-hidden="true" />
              {t('downloadTemplate')}
            </a>
          </div>
          <p className="m-0 text-xs leading-5 text-[var(--sc-text-secondary)]">{t('importHint')}</p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={fileInputId}
            className="block text-sm font-medium text-[var(--sc-text-primary)]"
          >
            {t('workbookFile')}
            <span aria-hidden="true" className="ml-1 text-[var(--sc-error)]">
              *
            </span>
          </label>
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            accept=".xlsx"
            disabled={isSubmitting}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                setSelectedFile(file);
                setValue('file', file, { shouldValidate: true });
              }
              setResult(null);
              setError(null);
            }}
          />
          {selectedFile ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-3.5 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--sc-primary-lighter)] text-[var(--sc-primary-dark)]">
                  <FileSpreadsheet size={18} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="m-0 truncate text-sm font-medium text-[var(--sc-text-primary)]">
                    {selectedFile.name}
                  </p>
                  <p className="m-0 text-xs text-[var(--sc-text-secondary)]">
                    {formatFileSize(selectedFile.size)}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => fileInputRef.current?.click()}
              >
                {t('changeFileAction')}
              </Button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => fileInputRef.current?.click()}
              className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
                errors.file
                  ? 'border-[var(--sc-error)] bg-[var(--sc-error-bg)]/30'
                  : 'border-[var(--sc-border-strong)] bg-[var(--sc-bg-secondary)]/40 hover:border-[var(--sc-primary)] hover:bg-[var(--sc-primary-alpha-08)]'
              } ${isSubmitting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
              <Upload size={20} aria-hidden="true" className="text-[var(--sc-primary)]" />
              <span className="text-sm font-medium text-[var(--sc-text-primary)]">
                {t('chooseFileAction')}
              </span>
              <span className="text-xs text-[var(--sc-text-secondary)]">{t('fileDropHint')}</span>
            </button>
          )}
          {errors.file && (
            <p role="alert" className="m-0 text-xs text-[var(--sc-error)]">
              {t('selectWorkbook')}
            </p>
          )}
        </div>

        {error && <Alert variant="error" title={error} />}

        {result && (
          <div aria-live="polite" className="space-y-3">
            <span className="sr-only">
              {t('importSummary', {
                created: result.created,
                unchanged: result.unchanged,
                rejected: result.rejected,
              })}
            </span>
            <dl className="m-0 grid grid-cols-3 gap-2.5">
              <div
                className={`rounded-xl border px-3 py-2.5 ${
                  result.created > 0
                    ? 'border-[var(--sc-success-border)] bg-[var(--sc-success-bg)]/50'
                    : 'border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50'
                }`}
              >
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('summaryCreated')}</dt>
                <dd className="m-0 mt-0.5 text-base font-bold tabular-nums text-[var(--sc-text-primary)]">
                  {result.created}
                </dd>
              </div>
              <div className="rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 px-3 py-2.5">
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('summaryUnchanged')}</dt>
                <dd className="m-0 mt-0.5 text-base font-bold tabular-nums text-[var(--sc-text-primary)]">
                  {result.unchanged}
                </dd>
              </div>
              <div
                className={`rounded-xl border px-3 py-2.5 ${
                  result.rejected > 0
                    ? 'border-[var(--sc-error-border)] bg-[var(--sc-error-bg)]/50'
                    : 'border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50'
                }`}
              >
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('summaryRejected')}</dt>
                <dd className="m-0 mt-0.5 text-base font-bold tabular-nums text-[var(--sc-text-primary)]">
                  {result.rejected}
                </dd>
              </div>
            </dl>
            <div className="max-h-64 overflow-auto rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)]">
              <table
                className="w-full border-collapse text-left text-sm"
                aria-label={t('importResults')}
              >
                <thead className="sticky top-0 z-10 border-b border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]">
                  <tr>
                    <th className="px-3.5 py-2.5 text-xs font-semibold text-[var(--sc-text-secondary)]">
                      {t('row')}
                    </th>
                    <th className="px-3.5 py-2.5 text-xs font-semibold text-[var(--sc-text-secondary)]">
                      {t('fieldSku')}
                    </th>
                    <th className="px-3.5 py-2.5 text-xs font-semibold text-[var(--sc-text-secondary)]">
                      {t('columnStatus')}
                    </th>
                    <th className="px-3.5 py-2.5 text-xs font-semibold text-[var(--sc-text-secondary)]">
                      {t('invalidFields')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-border-default)]">
                  {result.items.map((item) => (
                    <tr key={item.row} className="hover:bg-[var(--sc-bg-secondary)]/40">
                      <td className="px-3.5 py-2.5 tabular-nums text-[var(--sc-text-secondary)]">
                        {item.row}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-xs font-medium text-[var(--sc-text-primary)]">
                        {item.sku ?? '—'}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <Badge
                          status={
                            item.status === 'CREATED'
                              ? 'success'
                              : item.status === 'UNCHANGED'
                                ? 'default'
                                : 'error'
                          }
                          label={t(`importStatus.${item.status}`)}
                        />
                      </td>
                      <td className="px-3.5 py-2.5 text-xs">
                        {item.fields?.length ? (
                          <span className="font-medium text-[var(--sc-error-dark)]">
                            {item.fields.join(', ')}
                          </span>
                        ) : (
                          <span className="text-[var(--sc-text-secondary)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-3 border-t border-[var(--sc-border-default)] pt-4">
          <Button type="button" variant="outline" onClick={handleClose} disabled={isSubmitting}>
            {t('discard')}
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {t('import')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
