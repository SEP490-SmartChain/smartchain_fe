import { useLocale, useTranslations } from 'next-intl';

import { Badge } from '@/components/Common/Badge/Badge';

import type { BankAccount, CashWithdrawal } from '../schemas/cashWithdrawalSchema';

const tones = {
  PENDING: 'warning',
  VERIFIED: 'success',
  REJECTED: 'error',
  REQUESTED: 'warning',
  APPROVED: 'info',
  FAILED: 'error',
  PAID: 'success',
};

export function formatCashAmount(value: string, locale: string) {
  return BigInt(value).toLocaleString(locale) + ' VND';
}

export function CashBankAccount({ row }: { row: BankAccount }) {
  const t = useTranslations('CashWithdrawals');
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="m-0 break-words text-sm font-medium">
          {row.bankName} · •••• {row.accountLast4}
        </p>
        <Badge status={tones[row.status]} label={t(`status.${row.status}`)} />
      </div>
      <p className="mb-0 mt-1 break-words text-xs text-[var(--sc-text-secondary)]">
        {row.accountHolder}
      </p>
    </div>
  );
}

export function CashWithdrawalRow({ row }: { row: CashWithdrawal }) {
  const t = useTranslations('CashWithdrawals');
  const locale = useLocale();
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Ho_Chi_Minh',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm tabular-nums">{formatCashAmount(row.amountVnd, locale)}</strong>
        <Badge status={tones[row.status]} label={t(`status.${row.status}`)} />
      </div>
      <p className="m-0 break-words text-xs text-[var(--sc-text-secondary)]">
        {row.bankName} · •••• {row.accountLast4} · {row.accountHolder}
      </p>
      <p className="m-0 break-words text-xs text-[var(--sc-text-secondary)]">
        {row.id.slice(0, 8).toUpperCase()} · {date(row.createdAt)}
      </p>
      {row.transferredAt && row.bankReference && (
        <p className="m-0 break-all text-xs text-[var(--sc-text-secondary)]">
          {t('transferRecorded', { time: date(row.transferredAt), reference: row.bankReference })}
        </p>
      )}
      {row.reason && <p className="m-0 break-words text-xs">{row.reason}</p>}
    </div>
  );
}
