import { useState } from 'react';

import { useForm } from 'react-hook-form';

import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { z } from 'zod';

import { Alert, Button, Select } from '@/components/Common';
import { useAccess } from '@/hooks/useAccess';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { ApiError } from '@/services/apiClient';
import { useLocaleStore } from '@/stores/localeStore';

import { getPendingClaim, retryClaimCommand, sendClaimCommand } from '../api/claimCommands';
import { responsibilitySchema, type Claim, type ClaimScope } from '../api/claimsApi';

const schema = z.object({
  responsibility: z.union([responsibilitySchema, z.literal('')]),
  complete: z.boolean(),
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().min(5).max(2000),
});
type Values = z.infer<typeof schema>;
export function ClaimReviewForm({
  claim,
  mode,
  scope,
  signal,
  onChanged,
}: {
  claim: Claim;
  mode: 'investigate' | 'decide';
  scope: ClaimScope;
  signal: AbortSignal;
  onChanged: () => void;
}) {
  const t = useTranslations('Claims'),
    locale = useLocaleStore((s) => s.locale),
    { can } = useAccess();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [pending, setPending] = useState(() => getPendingClaim(mode, claim.id, scope)),
    [editing, setEditing] = useState(() => !claim.investigationNote),
    [reviewVersion, setReviewVersion] = useState(claim.version),
    [savedVersion, setSavedVersion] = useState<number | null>(null);
  const defaults: Values = {
    responsibility: claim.responsibility ?? '',
    complete: mode === 'investigate' && Boolean(claim.investigationCompletedAt),
    decision: 'REJECT',
    note: mode === 'investigate' ? (claim.investigationNote ?? '') : '',
  };
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const hasVerifiedEvidence = claim.evidence.some((e) => Boolean(e.verifiedAt));
  const ready = Boolean(claim.investigationCompletedAt) && hasVerifiedEvidence;
  const carrierUnavailable =
    claim.hasConfirmedShipment === false && claim.responsibility !== 'CARRIER';
  const selectedDecision = form.watch('decision');
  const formatVnd = (value: string) => `${new Intl.NumberFormat(locale).format(BigInt(value))} ₫`;
  const active = mode === 'investigate' ? claim.canInvestigate : claim.canDecide;
  const permitted = can(mode === 'investigate' ? 'claims.investigate' : 'claims.decide');
  const waiting = savedVersion !== null && claim.version < savedVersion;
  const stale = reviewVersion !== claim.version;
  const startEditing = () => {
    form.reset(defaults);
    setReviewVersion(claim.version);
    setError('');
    setEditing(true);
  };
  const saved = (version: number) => {
    setPending(undefined);
    setSavedVersion(version);
    setEditing(false);
    onChanged();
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
  const submit = form.handleSubmit(
    async (values) => {
      if (stale) return;
      if (mode === 'investigate' && !values.responsibility) {
        form.setError('responsibility', { message: t('required') });
        return;
      }
      setBusy(true);
      setError('');
      try {
        let version: number;
        if (mode === 'investigate' && values.responsibility) {
          const result = await sendClaimCommand(
            {
              kind: 'investigate',
              id: claim.id,
              scope,
              input: {
                expectedVersion: reviewVersion,
                responsibility: values.responsibility,
                complete: values.complete,
                note: values.note,
              },
            },
            signal,
          );
          version = result.version;
        } else {
          const result = await sendClaimCommand(
            {
              kind: 'decide',
              id: claim.id,
              scope,
              input: {
                expectedVersion: reviewVersion,
                decision: values.decision,
                note: values.note,
              },
            },
            signal,
          );
          version = result.version;
        }
        if (!signal.aborted) {
          saved(version);
        }
      } catch (e) {
        if (!signal.aborted) {
          fail(e);
          setPending(getPendingClaim(mode, claim.id, scope));
          onChanged();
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
      if (!signal.aborted) {
        saved(result.version);
      }
    } catch (e) {
      if (!signal.aborted) {
        fail(e);
        setPending(getPendingClaim(mode, claim.id, scope));
        onChanged();
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const summary = mode === 'investigate' && Boolean(claim.investigationNote);
  if (!summary && (!permitted || (!active && !pending))) return null;
  const showForm = permitted && active && !waiting && (mode === 'decide' || editing || pending);
  return (
    <section className="space-y-4 border-t border-[var(--sc-border-default)] pt-5">
      <h3 className="font-semibold">
        {t(mode === 'investigate' ? 'investigate' : 'accountantDecision')}
      </h3>
      {waiting && <p role="status">{t('updatingInvestigation')}</p>}
      {!waiting && summary && !showForm && (
        <div className="space-y-2 text-sm">
          <p className="whitespace-pre-wrap">{claim.investigationNote}</p>
          <p className="text-[var(--sc-text-secondary)]">
            {t(claim.investigationCompletedAt ? 'investigationComplete' : 'investigationPending')}
          </p>
          {claim.investigationCompletedAt && ['OPEN', 'INVESTIGATING'].includes(claim.status) && (
            <Alert variant="info">{t('awaitingAccountant')}</Alert>
          )}
          {permitted && active && (
            <Button type="button" variant="secondary" onClick={startEditing}>
              {t('editInvestigation')}
            </Button>
          )}
        </div>
      )}
      {error && !pending && <Alert variant="error">{error}</Alert>}
      {permitted && pending && (
        <Alert variant="warning">
          <p>{t('pendingRequest')}</p>
          <Button type="button" onClick={() => void retry()} isLoading={busy}>
            {t('retrySame')}
          </Button>
        </Alert>
      )}
      {showForm && (
        <form onSubmit={submit}>
          {stale && !pending && (
            <Alert variant="warning">
              <p>{t('reviewChanged')}</p>
              <Button type="button" variant="secondary" onClick={startEditing}>
                {t('reloadReview')}
              </Button>
            </Alert>
          )}
          <fieldset disabled={busy || Boolean(pending) || stale} className="space-y-4">
            {mode === 'investigate' ? (
              <>
                <div className="space-y-1.5">
                  <Select
                    label={t('responsibility')}
                    placeholder={t('required')}
                    error={form.formState.errors.responsibility ? t('required') : undefined}
                    options={[
                      { value: 'ORCA_WAREHOUSE', label: t('liability.ORCA_WAREHOUSE') },
                      {
                        value: 'CARRIER',
                        label: carrierUnavailable
                          ? `${t('liability.CARRIER')} (${t('carrierUnavailableShort')})`
                          : t('liability.CARRIER'),
                        disabled: carrierUnavailable,
                      },
                      { value: 'SELLER', label: t('liability.SELLER') },
                    ]}
                    {...form.register('responsibility')}
                  />
                  {claim.hasConfirmedShipment === false ? (
                    <p className="m-0 text-xs text-[var(--sc-warning-dark)]">
                      {t('carrierNoShipmentHint')}
                    </p>
                  ) : claim.hasConfirmedShipment === true ? (
                    <p className="m-0 text-xs text-[var(--sc-info-dark)]">
                      {t('carrierHasShipmentHint', {
                        carrier: claim.carrierName ?? t('liability.CARRIER'),
                        tracking: claim.shipmentTrackingNumber ?? '—',
                      })}
                    </p>
                  ) : (
                    <p className="m-0 text-xs text-[var(--sc-text-secondary)]">
                      {t('carrierRequirementHint')}
                    </p>
                  )}
                </div>
                <div className="space-y-1 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 p-3">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      {...form.register('complete')}
                      disabled={!hasVerifiedEvidence || busy || Boolean(pending)}
                    />
                    {t('completeInvestigation')}
                  </label>
                  <p className="m-0 pl-6 text-xs text-[var(--sc-text-secondary)]">
                    {t(hasVerifiedEvidence ? 'completeReadyHint' : 'completeNeedsEvidence')}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 p-3 text-xs">
                  <p className="m-0 font-semibold text-[var(--sc-text-primary)]">
                    {t('decisionReadiness')}
                  </p>
                  <p
                    className={`m-0 ${
                      hasVerifiedEvidence
                        ? 'text-[var(--sc-success-dark)]'
                        : 'text-[var(--sc-warning-dark)]'
                    }`}
                  >
                    {hasVerifiedEvidence ? '✓' : '•'} {t('readinessEvidence')}
                  </p>
                  <p
                    className={`m-0 ${
                      claim.investigationCompletedAt
                        ? 'text-[var(--sc-success-dark)]'
                        : 'text-[var(--sc-warning-dark)]'
                    }`}
                  >
                    {claim.investigationCompletedAt ? '✓' : '•'}{' '}
                    {t('readinessInvestigation', {
                      party: claim.responsibility
                        ? t(`liability.${claim.responsibility}`)
                        : t('unclassified'),
                    })}
                  </p>
                </div>
                <Alert variant="info">{t('approvalHint')}</Alert>
                {!ready && <Alert variant="warning">{t('investigationPending')}</Alert>}
                {claim.responsibility === 'SELLER' && (
                  <Alert variant="warning" compact>
                    {t('sellerLiabilityCannotApprove')}
                  </Alert>
                )}
                <Select
                  isRequired
                  label={t('decision')}
                  options={[
                    { value: 'REJECT', label: t('reject') },
                    {
                      value: 'APPROVE',
                      label: t('approve'),
                      disabled: claim.responsibility === 'SELLER',
                    },
                  ]}
                  {...form.register('decision')}
                  error={form.formState.errors?.decision?.message}
                />
                {selectedDecision === 'APPROVE' &&
                  claim.responsibility !== 'SELLER' &&
                  claim.maximumCreditVnd && (
                    <div className="rounded-lg border border-[var(--sc-info-border)] bg-[var(--sc-info-bg)] px-3 py-2 text-xs font-medium text-[var(--sc-info-dark)]">
                      {t('approvalAmountPreview', {
                        amount: formatVnd(claim.maximumCreditVnd),
                      })}
                    </div>
                  )}
              </>
            )}
            <label className="block text-sm font-medium">
              {t('reviewNote')}
              <span aria-hidden="true" className="ml-1 text-[var(--sc-error)]">
                *
              </span>
              <textarea
                rows={3}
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
            <Button type="submit" isLoading={busy} disabled={mode === 'decide' && !ready}>
              {t(mode === 'investigate' ? 'saveInvestigation' : 'submitDecision')}
            </Button>
          </fieldset>
          {mode === 'investigate' && summary && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy || Boolean(pending)}
              onClick={() => {
                form.reset(defaults);
                setError('');
                setEditing(false);
              }}
            >
              {t('cancelInvestigationEdit')}
            </Button>
          )}
        </form>
      )}
    </section>
  );
}
