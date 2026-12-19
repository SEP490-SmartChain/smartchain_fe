import { useEffect, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import { Card } from '@/components/Common/Card/Card';
import { Input } from '@/components/Common/Input/Input';
import Modal from '@/components/Common/Modal/Modal';
import { Select } from '@/components/Common/Select/Select';
import { ApiError } from '@/services/apiClient';

import { CashBankAccount, CashWithdrawalRow, formatCashAmount } from './CashWithdrawalRows';
import { cashWithdrawalApi, isUncertainWithdrawal } from '../api/cashWithdrawalApi';
import { useCashWithdrawalPage } from '../hooks/useCashWithdrawalPage';
import {
  bankRegistrationSchema,
  newCashWithdrawalSchema,
  type BankRegistration,
  type NewCashWithdrawal,
} from '../schemas/cashWithdrawalSchema';

type Intent =
  | { kind: 'bank'; values: BankRegistration; key: string }
  | { kind: 'cash'; values: NewCashWithdrawal; key: string };

export function SellerCashWithdrawals() {
  const t = useTranslations('CashWithdrawals');
  const locale = useLocale();
  const { page, loading, error, refresh, more } = useCashWithdrawalPage(cashWithdrawalApi.mine);
  const [form, setForm] = useState<Intent['kind'] | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState<Intent['kind'] | null>(null);
  const action = useRef<AbortController | null>(null);
  const pending = useRef<Intent | null>(null);
  const bank = useForm<BankRegistration>({
    resolver: zodResolver(bankRegistrationSchema),
    defaultValues: { bankName: '', accountHolder: '', accountNumber: '' },
  });
  const cash = useForm<NewCashWithdrawal>({
    resolver: zodResolver(newCashWithdrawalSchema),
    defaultValues: { bankAccountId: '', amountVnd: '' },
  });

  useEffect(() => () => action.current?.abort(), []);

  const verified = page?.accounts.filter((row) => row.status === 'VERIFIED') ?? [];
  const canRequest =
    !loading && !error && verified.length > 0 && BigInt(page?.availableVnd ?? '0') > BigInt(0);
  const locked = busy || uncertain;

  const open = (kind: Intent['kind']) => {
    setSubmissionError(null);
    setNotice(null);
    setForm(kind);
  };

  const close = () => {
    if (action.current) return;
    if (!pending.current) {
      bank.reset();
      cash.reset();
    }
    setForm(null);
  };

  const submit = async (intent: Intent) => {
    if (action.current || (pending.current && pending.current !== intent)) return;
    if (
      intent.kind === 'cash' &&
      !pending.current &&
      (!canRequest || BigInt(intent.values.amountVnd) > BigInt(page?.availableVnd ?? '0'))
    ) {
      cash.setError('amountVnd', { message: 'available' });
      return;
    }
    const current = new AbortController();
    action.current = current;
    pending.current = intent;
    setBusy(true);
    setSubmissionError(null);
    try {
      if (intent.kind === 'bank') {
        await cashWithdrawalApi.register(
          { ...intent.values, operationKey: intent.key },
          current.signal,
        );
      } else {
        await cashWithdrawalApi.request(
          { ...intent.values, operationKey: intent.key },
          current.signal,
        );
      }
      if (current.signal.aborted) return;
      pending.current = null;
      setUncertain(false);
      setNotice(intent.kind);
      setForm(null);
      bank.reset();
      cash.reset();
      refresh();
    } catch (failure) {
      if (current.signal.aborted) return;
      const retryable = isUncertainWithdrawal(failure);
      if (!retryable) pending.current = null;
      setUncertain(retryable);
      setSubmissionError(failure instanceof ApiError ? failure.message : t('submitError'));
      if (!retryable) refresh();
    } finally {
      if (!current.signal.aborted) {
        action.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <Card
      id="seller-payout-accounts"
      className="flex scroll-mt-24 flex-col gap-4"
      aria-busy={loading}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-lg font-semibold">{t('title')}</h2>
          <p className="mb-0 mt-1 text-sm text-[var(--sc-text-secondary)]">{t('sellerHelp')}</p>
        </div>
        <Button size="sm" variant="outline" onClick={refresh} disabled={loading}>
          {t('refresh')}
        </Button>
      </div>
      {loading && !page && <p role="status">{t('loading')}</p>}
      {error && <Alert variant="error">{t('loadError')}</Alert>}
      {notice && (
        <Alert variant="success">{t(notice === 'bank' ? 'bankRegistered' : 'requestSent')}</Alert>
      )}
      {uncertain && !form && (
        <Alert variant="warning">
          {t('uncertain')}{' '}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setForm(pending.current?.kind ?? null)}
          >
            {t('retrySame')}
          </Button>
        </Alert>
      )}
      {page && (
        <>
          <dl className="m-0 grid gap-3 rounded-lg bg-[var(--sc-bg-secondary)] p-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-[var(--sc-text-secondary)]">{t('available')}</dt>
              <dd className="m-0 mt-1 text-lg font-semibold tabular-nums text-[var(--sc-primary)]">
                {formatCashAmount(page.availableVnd, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-[var(--sc-text-secondary)]">{t('held')}</dt>
              <dd className="m-0 mt-1 text-lg font-semibold tabular-nums">
                {formatCashAmount(page.heldVnd, locale)}
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-3">
            <Button size="sm" onClick={() => open('cash')} disabled={locked || !canRequest}>
              {t('request')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => open('bank')}
              disabled={locked || loading || error}
            >
              {t('addBank')}
            </Button>
          </div>
          {!verified.length && (
            <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('needVerified')}</p>
          )}
          <div className="grid gap-5 border-t border-[var(--sc-border-default)] pt-4 lg:grid-cols-2">
            <section>
              <h3 className="m-0 text-sm font-semibold">{t('bankAccounts')}</h3>
              {page.accounts.length ? (
                <ul className="m-0 list-none divide-y divide-[var(--sc-border-default)] p-0">
                  {page.accounts.map((row) => (
                    <li key={row.id} className="py-3">
                      <CashBankAccount row={row} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--sc-text-secondary)]">{t('noBanks')}</p>
              )}
            </section>
            <section>
              <h3 className="m-0 text-sm font-semibold">{t('history')}</h3>
              {page.requests.length ? (
                <ul className="m-0 list-none divide-y divide-[var(--sc-border-default)] p-0">
                  {page.requests.map((row) => (
                    <li key={row.id} className="py-3">
                      <CashWithdrawalRow row={row} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--sc-text-secondary)]">{t('noRequests')}</p>
              )}
              {page.nextCursor && (
                <Button size="sm" variant="outline" onClick={() => void more()} disabled={loading}>
                  {t('more')}
                </Button>
              )}
            </section>
          </div>
        </>
      )}
      {form && (
        <Modal isOpen title={t(form === 'bank' ? 'addBank' : 'request')} onClose={close}>
          <div className="space-y-3">
            {submissionError && <Alert variant="error">{submissionError}</Alert>}
            {uncertain && <Alert variant="warning">{t('uncertain')}</Alert>}
            {form === 'bank' ? (
              <form
                noValidate
                className="space-y-3"
                onSubmit={bank.handleSubmit((values) =>
                  submit({ kind: 'bank', values, key: crypto.randomUUID() }),
                )}
              >
                <p className="m-0 text-sm text-[var(--sc-text-secondary)]">{t('bankHelp')}</p>
                <Input
                  isRequired
                  label={t('bankName')}
                  maxLength={100}
                  disabled={locked}
                  {...bank.register('bankName')}
                  error={bank.formState.errors.bankName && t('invalidBankName')}
                />
                <Input
                  isRequired
                  label={t('accountHolder')}
                  maxLength={150}
                  disabled={locked}
                  {...bank.register('accountHolder')}
                  error={bank.formState.errors.accountHolder && t('invalidHolder')}
                />
                <Input
                  isRequired
                  label={t('accountNumber')}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={34}
                  disabled={locked}
                  {...bank.register('accountNumber')}
                  error={bank.formState.errors.accountNumber && t('invalidAccount')}
                />
                {!uncertain && (
                  <Button type="submit" isLoading={busy}>
                    {t('submitBank')}
                  </Button>
                )}
              </form>
            ) : (
              <form
                noValidate
                className="space-y-3"
                onSubmit={cash.handleSubmit((values) =>
                  submit({ kind: 'cash', values, key: crypto.randomUUID() }),
                )}
              >
                <p className="m-0 text-sm text-[var(--sc-text-secondary)]">{t('holdHelp')}</p>
                <Select
                  isRequired
                  label={t('bankAccounts')}
                  placeholder={t('selectBank')}
                  disabled={locked}
                  {...cash.register('bankAccountId')}
                  options={verified.map((row) => ({
                    value: row.id,
                    label: row.bankName + ' · •••• ' + row.accountLast4 + ' · ' + row.accountHolder,
                  }))}
                  error={cash.formState.errors.bankAccountId && t('selectBank')}
                />
                <Input
                  isRequired
                  label={t('amount')}
                  inputMode="numeric"
                  maxLength={20}
                  disabled={locked}
                  {...cash.register('amountVnd')}
                  error={
                    cash.formState.errors.amountVnd &&
                    t(
                      cash.formState.errors.amountVnd.message === 'available'
                        ? 'tooHigh'
                        : 'invalidAmount',
                    )
                  }
                />
                {!uncertain && (
                  <Button type="submit" isLoading={busy} disabled={!canRequest}>
                    {t('submitRequest')}
                  </Button>
                )}
              </form>
            )}
            {uncertain && (
              <Button
                isLoading={busy}
                onClick={() => {
                  if (pending.current) void submit(pending.current);
                }}
              >
                {t('retrySame')}
              </Button>
            )}
          </div>
        </Modal>
      )}
    </Card>
  );
}
