import { useEffect, useRef, useState } from 'react';

import { Link } from 'react-router-dom';

import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import Modal from '@/components/Common/Modal/Modal';
import { useLocaleStore } from '@/stores/localeStore';

import { InvoiceBankTransfer } from './InvoiceBankTransfer';
import { debtPaymentApi, type DebtPayment } from '../api/debtPaymentApi';

export type DebtPaymentAction = { mode: 'create'; operationKey: string } | { mode: 'latest' };
type BillRequest = DebtPaymentAction | { mode: 'read'; id: string };

export function DebtBillLines({
  bill,
  money,
}: {
  bill: DebtPayment;
  money: (amount: string) => string;
}) {
  const t = useTranslations('DebtPayment');
  const invoices = useTranslations('Invoices');
  const payouts = useTranslations('Payouts');
  function label(line: DebtPayment['lines'][number]) {
    if (line.kind === 'INVOICE') {
      return invoices(`kinds.${line.sourceType === 'ONBOARDING_PLAN_FEE' ? 'ONBOARDING' : 'PLAN'}`);
    }
    if (line.sourceType === 'OPERATING_OVERPAYMENT') return t('overpayment');
    if (['COD_CREDIT', 'PAYMENT', 'CLAIM_CREDIT', 'DEPOSIT_OFFSET'].includes(line.description)) {
      return payouts(`entry.${line.description}`);
    }
    if (/^[A-Z0-9_]+$/.test(line.sourceType)) {
      if (invoices.has(`feeTypes.${line.sourceType}`)) {
        return invoices(`feeTypes.${line.sourceType}`);
      }
      if (payouts.has(`sourceType.${line.sourceType}`)) {
        return payouts(`sourceType.${line.sourceType}`);
      }
    }
    if (/^[A-Z0-9_]+$/.test(line.description) && payouts.has(`entry.${line.description}`)) {
      return payouts(`entry.${line.description}`);
    }
    return line.description;
  }
  return (
    <table className="w-full text-left text-sm" aria-label={t('breakdown')}>
      <thead className="border-b border-[var(--sc-border-default)] text-xs text-[var(--sc-text-secondary)]">
        <tr>
          <th className="py-2">{t('item')}</th>
          <th className="py-2 text-right">{t('amount')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--sc-border-default)]">
        {bill.lines.map((line) => (
          <tr key={line.lineId}>
            <td className="py-2 pr-3">
              <strong>{label(line)}</strong>
              <div className="break-all text-xs text-[var(--sc-text-secondary)]">
                {line.invoiceNo || line.sourceId}
                {line.period && ` · ${line.period}`}
              </div>
            </td>
            <td className="whitespace-nowrap text-right tabular-nums">{money(line.amountVnd)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t border-[var(--sc-border-default)] font-semibold">
        <tr>
          <th className="py-3">{bill.status === 'POSTED' ? t('received') : t('total')}</th>
          <td className="text-right tabular-nums">{money(bill.amountVnd)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export function DebtPaymentDialog({
  action,
  onClose,
  onRecorded,
}: {
  action: DebtPaymentAction;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const t = useTranslations('DebtPayment');
  const locale = useLocaleStore((state) => state.locale);
  const [request, setRequest] = useState<BillRequest>(action);
  const [revision, setRevision] = useState(0);
  const [bill, setBill] = useState<DebtPayment | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const announced = useRef<string | null>(null);
  const refreshParent = useRef(onRecorded);
  useEffect(() => {
    refreshParent.current = onRecorded;
  }, [onRecorded]);
  const money = (value: string) =>
    BigInt(value).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US') + ' VND';

  useEffect(() => {
    const abort = new AbortController();
    setBusy(true);
    setFailed(false);
    const query =
      request.mode === 'create'
        ? debtPaymentApi.create(request.operationKey, abort.signal)
        : request.mode === 'read'
          ? debtPaymentApi.get(request.id, abort.signal)
          : debtPaymentApi.latest(abort.signal);
    void query
      .then((result) => {
        if (abort.signal.aborted) return;
        setBill(result);
        if (result && (result.status === 'POSTED' || result.status === 'CLEAR')) {
          const event = result.receiptId ?? 'CLEAR';
          if (announced.current !== event) {
            announced.current = event;
            refreshParent.current();
          }
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!abort.signal.aborted) setBusy(false);
      });
    return () => abort.abort();
  }, [request, revision]);

  function refresh() {
    if (bill?.id) setRequest({ mode: 'read', id: bill.id });
    else setRevision((value) => value + 1);
  }
  const showQr = bill?.status === 'PENDING' && bill.amountVnd === bill.currentDebtVnd;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={bill?.status === 'POSTED' ? t('receipt') : t('title')}
      width="740px"
    >
      <div className="space-y-4">
        {busy && <p role="status">{t('loading')}</p>}
        {failed && <Alert variant="error">{t('error')}</Alert>}
        {failed && <Button onClick={refresh}>{t('retry')}</Button>}
        {!failed && !busy && !bill && <p>{t('empty')}</p>}
        {!failed && bill && (
          <>
            <Alert variant={bill.status === 'REVIEW' ? 'warning' : 'info'}>
              {t(`status.${bill.status}`)}
            </Alert>
            {bill.reference && (
              <p className="break-all text-xs">{t('reference', { reference: bill.reference })}</p>
            )}
            {bill.receiptId && (
              <p className="break-all text-xs">{t('receiptId', { id: bill.receiptId })}</p>
            )}
            {bill.lines.length > 0 && <DebtBillLines bill={bill} money={money} />}
            <p className="text-sm">{t('current', { amount: money(bill.currentDebtVnd) })}</p>
            {!busy && showQr && bill.reference && bill.bankTransfer && (
              <InvoiceBankTransfer
                payment={{
                  amountVnd: bill.amountVnd,
                  reference: bill.reference,
                  bankTransfer: bill.bankTransfer,
                }}
                title={t('transfer')}
                qrAlt={t('qrAlt')}
                busy={busy}
                onRefresh={refresh}
              />
            )}
            {showQr && !bill.bankTransfer && <Alert variant="warning">{t('unavailable')}</Alert>}
            {!showQr && bill.status === 'PENDING' && (
              <Alert variant="warning">{t('changed')}</Alert>
            )}
            {(!showQr || !bill.bankTransfer) && bill.id && (
              <Button disabled={busy} variant="outline" onClick={refresh}>
                {t('refresh')}
              </Button>
            )}
            {(bill.status === 'SUPERSEDED' || (bill.status === 'PENDING' && !showQr)) &&
              bill.currentDebtVnd !== '0' && (
                <Button
                  disabled={busy}
                  onClick={() => setRequest({ mode: 'create', operationKey: crypto.randomUUID() })}
                >
                  {t('update')}
                </Button>
              )}
            {(bill.status === 'POSTED' || bill.status === 'CLEAR') &&
              bill.currentDebtVnd === '0' && (
                <Link
                  className="inline-flex rounded-lg bg-[var(--sc-primary)] px-4 py-2 text-sm font-semibold text-[var(--sc-text-on-primary)]"
                  to="/orders?action=withdrawal"
                >
                  {t('withdraw')}
                </Link>
              )}
          </>
        )}
      </div>
    </Modal>
  );
}
