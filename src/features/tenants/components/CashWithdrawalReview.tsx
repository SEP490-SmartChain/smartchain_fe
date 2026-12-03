import { useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import { Input } from '@/components/Common/Input/Input';
import Modal from '@/components/Common/Modal/Modal';
import { ApiError } from '@/services/apiClient';

import { CashBankAccount, CashWithdrawalRow } from './CashWithdrawalRows';
import { cashWithdrawalApi, isUncertainWithdrawal } from '../api/cashWithdrawalApi';
import {
  cashTransferFormSchema,
  vietnamTransferTime,
  withdrawalReasonSchema,
  type BankAccount,
  type BankAccountDetail,
  type CashTransferCommand,
  type CashTransferFormValues,
  type CashWithdrawal,
} from '../schemas/cashWithdrawalSchema';

export type CashWithdrawalTarget =
  | { kind: 'bank'; row: BankAccount }
  | { kind: 'cash'; row: CashWithdrawal };

interface CashWithdrawalReviewProps {
  target: CashWithdrawalTarget;
  seller: string;
  onClose: () => void;
  onChanged: () => void;
}

export function CashWithdrawalReview({
  target,
  seller,
  onClose,
  onChanged,
}: CashWithdrawalReviewProps) {
  const t = useTranslations('CashWithdrawals');
  const bankId = target.kind === 'bank' ? target.row.id : target.row.bankAccountId;
  const withdrawalId = target.kind === 'cash' ? target.row.id : undefined;
  const { tenantId } = target.row;
  const [details, setDetails] = useState<BankAccountDetail | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState<'REJECT' | 'FAIL' | 'TRANSFER' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertainTransfer, setUncertainTransfer] = useState(false);
  const action = useRef<AbortController | null>(null);
  const evidence = useRef<{ file: File; key: string } | null>(null);
  const pendingTransfer = useRef<CashTransferCommand | null>(null);
  const reason = useForm<{ reason: string }>({
    resolver: zodResolver(withdrawalReasonSchema),
    defaultValues: { reason: '' },
  });
  const transfer = useForm<CashTransferFormValues>({
    resolver: zodResolver(cashTransferFormSchema),
    defaultValues: { bankReference: '', transferredAt: '' },
  });

  useEffect(() => {
    const current = new AbortController();
    setDetailsError(false);
    void cashWithdrawalApi
      .account(bankId, tenantId, withdrawalId, current.signal)
      .then((bank) => {
        if (!current.signal.aborted) setDetails(bank);
      })
      .catch(() => {
        if (!current.signal.aborted) setDetailsError(true);
      });
    return () => current.abort();
  }, [bankId, revision, tenantId, withdrawalId]);

  useEffect(() => () => action.current?.abort(), []);

  const run = async (command: (signal: AbortSignal) => Promise<unknown>, isTransfer = false) => {
    if (action.current) return;
    const current = new AbortController();
    action.current = current;
    setBusy(true);
    setError(null);
    try {
      await command(current.signal);
      if (!current.signal.aborted) onChanged();
    } catch (failure) {
      if (!current.signal.aborted) {
        setError(failure instanceof ApiError ? failure.message : t('submitError'));
        const uncertain =
          isTransfer && pendingTransfer.current !== null && isUncertainWithdrawal(failure);
        setUncertainTransfer(uncertain);
        if (!uncertain) pendingTransfer.current = null;
      }
    } finally {
      if (!current.signal.aborted) setBusy(false);
      action.current = null;
    }
  };

  const submitTransfer = async (values?: CashTransferFormValues) => {
    if (target.kind !== 'cash' || !target.row.canRecordTransfer || !details?.accountNumber) return;
    const { row } = target;
    const pending = pendingTransfer.current;
    if (pending) {
      await run(
        (signal) => cashWithdrawalApi.recordTransfer(row.id, tenantId, pending, signal),
        true,
      );
      return;
    }
    if (!values || !row.approvedAt || details?.status !== 'VERIFIED') return;
    const time = vietnamTransferTime(values.transferredAt);
    const file = values.file.item(0);
    if (!time || Date.parse(time) < Date.parse(row.approvedAt) || Date.parse(time) > Date.now()) {
      transfer.setError('transferredAt', { message: 'time' });
      return;
    }
    if (!file) return;
    await run(async (signal) => {
      if (evidence.current?.file !== file) {
        const result = await cashWithdrawalApi.evidence(row.id, tenantId, file, signal);
        evidence.current = { file, key: result.evidenceKey };
      }
      const command = {
        bankReference: values.bankReference,
        transferredAt: time,
        evidenceKey: evidence.current.key,
      };
      pendingTransfer.current = command;
      await cashWithdrawalApi.recordTransfer(row.id, tenantId, command, signal);
    }, true);
  };

  const changeForm = (next: typeof form) => {
    setError(null);
    setForm(next);
  };

  const canApprove = details?.status === 'VERIFIED' && !detailsError;
  const canRecord = canApprove && Boolean(details?.accountNumber);

  return (
    <Modal
      isOpen
      title={t(target.kind === 'bank' ? 'verifyBank' : 'reviewRequest')}
      onClose={() => {
        if (!action.current) onClose();
      }}
    >
      <div className="space-y-4" aria-busy={busy}>
        <p className="m-0 font-semibold">{seller}</p>
        {target.kind === 'bank' ? (
          <CashBankAccount row={target.row} />
        ) : (
          <CashWithdrawalRow row={target.row} />
        )}
        {details?.accountNumber ? (
          <dl className="m-0 rounded-lg bg-[var(--sc-bg-secondary)] p-3">
            <dt className="text-xs text-[var(--sc-text-secondary)]">{t('accountNumber')}</dt>
            <dd className="m-0 break-all font-mono text-sm">{details.accountNumber}</dd>
          </dl>
        ) : detailsError ? (
          <Alert variant="error">
            {t('loadError')}{' '}
            <Button size="sm" variant="ghost" onClick={() => setRevision((value) => value + 1)}>
              {t('refresh')}
            </Button>
          </Alert>
        ) : details ? null : (
          <p role="status">{t('loading')}</p>
        )}
        {error && <Alert variant="error">{error}</Alert>}
        {target.kind === 'bank' ? (
          details?.status === 'PENDING' &&
          details.accountNumber && (
            <div className="space-y-3">
              <p className="m-0 text-sm text-[var(--sc-text-secondary)]">{t('verificationHelp')}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run((signal) =>
                      cashWithdrawalApi.accountDecision(bankId, tenantId, 'VERIFY', signal),
                    )
                  }
                >
                  {t('verify')}
                </Button>
                <Button
                  disabled={busy}
                  variant="softDanger"
                  onClick={() =>
                    void run((signal) =>
                      cashWithdrawalApi.accountDecision(bankId, tenantId, 'REJECT', signal),
                    )
                  }
                >
                  {t('rejectBank')}
                </Button>
              </div>
            </div>
          )
        ) : (
          <>
            {target.row.status === 'REQUESTED' && !form && (
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy || !canApprove}
                  onClick={() =>
                    void run((signal) =>
                      cashWithdrawalApi.decide(
                        target.row.id,
                        tenantId,
                        { decision: 'APPROVE' },
                        signal,
                      ),
                    )
                  }
                >
                  {t('approve')}
                </Button>
                <Button disabled={busy} variant="softDanger" onClick={() => changeForm('REJECT')}>
                  {t('rejectRequest')}
                </Button>
              </div>
            )}
            {target.row.status === 'APPROVED' && !target.row.canRecordTransfer && (
              <p className="m-0 text-sm text-[var(--sc-text-secondary)]">
                {t('assignedAccountant')}
              </p>
            )}
            {target.row.status === 'APPROVED' && target.row.canRecordTransfer && !form && (
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || !canRecord} onClick={() => changeForm('TRANSFER')}>
                  {t('recordTransfer')}
                </Button>
                <Button disabled={busy} variant="softDanger" onClick={() => changeForm('FAIL')}>
                  {t('markFailed')}
                </Button>
              </div>
            )}
            {(form === 'REJECT' || form === 'FAIL') && (
              <form
                noValidate
                className="space-y-3"
                onSubmit={reason.handleSubmit((values) =>
                  run((signal) =>
                    cashWithdrawalApi.decide(
                      target.row.id,
                      tenantId,
                      { decision: form, reason: values.reason },
                      signal,
                    ),
                  ),
                )}
              >
                <p className="m-0 text-sm text-[var(--sc-text-secondary)]">
                  {t(form === 'FAIL' ? 'failureHelp' : 'rejectionHelp')}
                </p>
                <Input
                  isRequired
                  label={t('reason')}
                  maxLength={500}
                  disabled={busy}
                  {...reason.register('reason')}
                  error={reason.formState.errors.reason && t('invalidReason')}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="danger" isLoading={busy}>
                    {t(form === 'FAIL' ? 'markFailed' : 'rejectRequest')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => changeForm(null)}
                  >
                    {t('cancel')}
                  </Button>
                </div>
              </form>
            )}
            {form === 'TRANSFER' && (
              <form
                noValidate
                className="space-y-3"
                onSubmit={transfer.handleSubmit((values) => submitTransfer(values))}
              >
                <p className="m-0 text-sm text-[var(--sc-text-secondary)]">{t('transferHelp')}</p>
                <Input
                  isRequired
                  label={t('bankReference')}
                  maxLength={200}
                  disabled={busy || uncertainTransfer}
                  {...transfer.register('bankReference')}
                  error={transfer.formState.errors.bankReference && t('invalidReference')}
                />
                <Input
                  isRequired
                  label={t('transferTime')}
                  type="datetime-local"
                  step="1"
                  disabled={busy || uncertainTransfer}
                  {...transfer.register('transferredAt')}
                  error={transfer.formState.errors.transferredAt && t('invalidTransferTime')}
                />
                <Input
                  isRequired
                  label={t('evidence')}
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={busy || uncertainTransfer}
                  {...transfer.register('file')}
                  error={transfer.formState.errors.file && t('invalidPdf')}
                />
                {uncertainTransfer ? (
                  <>
                    <Alert variant="warning">{t('uncertain')}</Alert>
                    <Button type="button" isLoading={busy} onClick={() => void submitTransfer()}>
                      {t('retrySame')}
                    </Button>
                  </>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" isLoading={busy} disabled={!canRecord}>
                      {t('recordTransfer')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => changeForm(null)}
                    >
                      {t('cancel')}
                    </Button>
                  </div>
                )}
              </form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
