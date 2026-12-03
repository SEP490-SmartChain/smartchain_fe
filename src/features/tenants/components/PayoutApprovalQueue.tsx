import { useEffect, useState } from 'react';

import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import { Card } from '@/components/Common/Card/Card';
import { useAccess } from '@/hooks/useAccess';
import { useAuthStore } from '@/stores/authStore';

import { CashWithdrawalReview, type CashWithdrawalTarget } from './CashWithdrawalReview';
import { CashBankAccount, CashWithdrawalRow } from './CashWithdrawalRows';
import { cashWithdrawalApi } from '../api/cashWithdrawalApi';
import { commercialApi } from '../api/commercialApi';
import { useCashWithdrawalPage } from '../hooks/useCashWithdrawalPage';

function CashWithdrawalQueue() {
  const t = useTranslations('CashWithdrawals');
  const { page, loading, error, refresh, more } = useCashWithdrawalPage(cashWithdrawalApi.queue);
  const [target, setTarget] = useState<CashWithdrawalTarget | null>(null);
  const [sellerNames, setSellerNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    const current = new AbortController();
    void commercialApi
      .financialSellers(current.signal)
      .then((rows) => {
        if (!current.signal.aborted) setSellerNames(new Map(rows.map((row) => [row.id, row.name])));
      })
      .catch(() => undefined);
    return () => current.abort();
  }, []);

  const sellerName = (tenantId: string) =>
    sellerNames.get(tenantId) ?? t('shopReference', { id: tenantId.slice(0, 8).toUpperCase() });

  return (
    <div className="space-y-4" aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-medium">{t('queueTitle')}</h1>
          <p className="mb-0 mt-1 text-sm text-[var(--sc-text-secondary)]">{t('queueHelp')}</p>
        </div>
        <Button variant="outline" onClick={refresh} disabled={loading}>
          {t('refresh')}
        </Button>
      </div>
      {loading && !page && <p role="status">{t('loading')}</p>}
      {error && <Alert variant="error">{t('loadError')}</Alert>}
      {updated && <Alert variant="success">{t('updated')}</Alert>}
      {page && (
        <>
          <Card>
            <h2 className="m-0 text-lg font-semibold">{t('bankQueue')}</h2>
            {page.accounts.length ? (
              <ul className="m-0 list-none divide-y divide-[var(--sc-border-default)] p-0">
                {page.accounts.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="mb-1 mt-0 text-sm font-semibold">{sellerName(row.tenantId)}</p>
                      <CashBankAccount row={row} />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={loading || error}
                      onClick={() => {
                        setUpdated(false);
                        setTarget({ kind: 'bank', row });
                      }}
                    >
                      {t('verifyBank')}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--sc-text-secondary)]">{t('noPendingBanks')}</p>
            )}
          </Card>
          <Card>
            <h2 className="m-0 text-lg font-semibold">{t('requestQueue')}</h2>
            {page.requests.length ? (
              <ul className="m-0 list-none divide-y divide-[var(--sc-border-default)] p-0">
                {page.requests.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="mb-1 mt-0 text-sm font-semibold">{sellerName(row.tenantId)}</p>
                      <CashWithdrawalRow row={row} />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={loading || error}
                      onClick={() => {
                        setUpdated(false);
                        setTarget({ kind: 'cash', row });
                      }}
                    >
                      {t('reviewRequest')}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--sc-text-secondary)]">{t('noPendingRequests')}</p>
            )}
            {page.nextCursor && (
              <Button size="sm" variant="outline" onClick={() => void more()} disabled={loading}>
                {t('more')}
              </Button>
            )}
          </Card>
        </>
      )}
      {target && (
        <CashWithdrawalReview
          key={target.row.id}
          target={target}
          seller={sellerName(target.row.tenantId)}
          onClose={() => {
            setTarget(null);
            refresh();
          }}
          onChanged={() => {
            setTarget(null);
            setUpdated(true);
            refresh();
          }}
        />
      )}
    </div>
  );
}

export function PayoutApprovalQueue() {
  const revision = useAuthStore((state) => state.revision);
  const { can } = useAccess();
  const t = useTranslations('Payouts');
  return can('payout.manage') ? (
    <CashWithdrawalQueue key={revision} />
  ) : (
    <Alert variant="error">{t('forbidden')}</Alert>
  );
}
