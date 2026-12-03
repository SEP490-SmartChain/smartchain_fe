import { useEffect, useRef, useState } from 'react';

import { CheckCircle2, Clock, MinusCircle, Package, Truck, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert, Badge, Button, Card } from '@/components/Common';
import { useIsRealtimeConnected, useRealtimeSync } from '@/features/realtime-notifications';
import { useAccess } from '@/hooks/useAccess';
import { createUuid } from '@/lib/uuid';
import { ApiError } from '@/services/apiClient';
import { useLocaleStore } from '@/stores/localeStore';

import { ClaimPhotoUpload } from './ClaimPhotoUpload';
import { ClaimReviewForm } from './ClaimReviewForm';
import { claimsApi, type Claim, type ClaimScope } from '../api/claimsApi';
import { claimStatusBadge, deriveClaimProgress } from '../lib/claimStatus';
import { useClaimSignal } from '../useClaimSignal';

export function ClaimDetail({
  id,
  scope,
  parentSignal,
  onChanged,
  refreshKey,
}: {
  id: string;
  scope: ClaimScope;
  parentSignal: AbortSignal;
  onChanged: () => void;
  refreshKey: number;
}) {
  const t = useTranslations('Claims'),
    signal = useClaimSignal(parentSignal);
  if (!signal || signal.aborted) return <p role="status">{t('loading')}</p>;
  return (
    <ClaimDetailContent
      key={id}
      id={id}
      scope={scope}
      signal={signal}
      onChanged={onChanged}
      refreshKey={refreshKey}
    />
  );
}
function ClaimDetailContent({
  id,
  scope,
  signal,
  onChanged,
  refreshKey,
}: {
  id: string;
  scope: ClaimScope;
  signal: AbortSignal;
  onChanged: () => void;
  refreshKey: number;
}) {
  const t = useTranslations('Claims'),
    locale = useLocaleStore((s) => s.locale),
    { can } = useAccess();
  const [claim, setClaim] = useState<Claim | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [tick, setTick] = useState(0),
    [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadIntent = useRef<{ file: File; id: string } | null>(null);
  const isRealtimeConnected = useIsRealtimeConnected();
  const fail = (failure: unknown) => {
    if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
      setClaim(null);
      setPreview(null);
    }
    const code =
      failure instanceof ApiError
        ? failure.code.replace(/^(CLAIM|UPLOAD)\./, '')
        : failure instanceof Error
          ? failure.message.replace(/^(CLAIM|UPLOAD)\./, '')
          : '';
    if (code === 'EVIDENCE_EXPIRED') {
      uploadIntent.current = null;
      if (fileInput.current) fileInput.current.value = '';
    }
    setError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
  };
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => setPreview(null), 300000);
    return () => clearTimeout(timer);
  }, [preview]);
  useEffect(() => {
    const current = new AbortController(),
      abort = () => current.abort();
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    claimsApi
      .get(id, scope, current.signal)
      .then((result) => {
        if (!current.signal.aborted) {
          if (
            uploadIntent.current &&
            result.evidence.some(
              (photo) => photo.id === uploadIntent.current?.id && photo.verifiedAt,
            )
          ) {
            uploadIntent.current = null;
            if (fileInput.current) fileInput.current.value = '';
            setError('');
          }
          setClaim(result);
        }
      })
      .catch((e) => {
        if (!current.signal.aborted) fail(e);
      });
    return () => {
      current.abort();
      signal.removeEventListener('abort', abort);
    };
    // Authentication and warehouse changes remount this boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, scope.warehouseId, signal, tick, refreshKey]);
  useRealtimeSync(['claims.detail'], () => {
    setTick((n) => n + 1);
    onChanged();
  });
  useEffect(() => {
    if (claim?.creditState !== 'PENDING' || isRealtimeConnected) return;
    const timer = setInterval(() => setTick((n) => n + 1), 10000);
    return () => clearInterval(timer);
  }, [claim?.creditState, isRealtimeConnected]);
  const refresh = () => {
    setTick((n) => n + 1);
    onChanged();
  };
  const action = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      if (!signal.aborted) refresh();
    } catch (e) {
      if (!signal.aborted) {
        fail(e);
        refresh();
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const upload = (file: File) => {
    if (!claim) return;
    if (uploadIntent.current?.file !== file) uploadIntent.current = { file, id: createUuid() };
    const evidenceId = uploadIntent.current.id;
    void action(async () => {
      await claimsApi.upload(id, claim.version, file, evidenceId, scope, signal);
      uploadIntent.current = null;
      if (fileInput.current) fileInput.current.value = '';
    });
  };
  if (!claim) {
    return (
      <Card className="p-5">
        {error ? <Alert variant="error">{error}</Alert> : <p role="status">{t('loading')}</p>}
        <Button variant="ghost" onClick={refresh}>
          {t('refresh')}
        </Button>
      </Card>
    );
  }
  const money = (value: string | null) =>
    value === null ? '—' : `${new Intl.NumberFormat(locale).format(BigInt(value))} ₫`;
  const shortRef = (value: string) => value.slice(0, 8).toUpperCase();
  const progress = deriveClaimProgress(claim);
  const rawCostVnd = (BigInt(claim.declaredCostVnd) * BigInt(claim.affectedQty)).toString();
  const shipmentLabel =
    claim.hasConfirmedShipment === true
      ? [claim.carrierName ?? t('liability.CARRIER'), claim.shipmentTrackingNumber]
          .filter(Boolean)
          .join(' · ')
      : claim.hasConfirmedShipment === false
        ? t('noConfirmedShipment')
        : '—';
  const creditBadgeStatus =
    claim.creditState === 'POSTED'
      ? 'success'
      : claim.creditState === 'PENDING'
        ? 'info'
        : claim.creditState === 'NOT_DUE'
          ? 'default'
          : 'warning';

  return (
    <Card className="space-y-5 p-6">
      <header className="space-y-2 border-b border-[var(--sc-border-default)] pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[var(--sc-text-primary)]">
              {claim.orderReference} · #{claim.sequenceNo}
            </h2>
            <p className="mt-0.5 text-sm text-[var(--sc-text-secondary)]">
              {claim.warehouseName} · {claim.sku ?? claim.productName ?? t('item')}
            </p>
          </div>
          <Badge status={claimStatusBadge(claim.status)} label={t(`statuses.${claim.status}`)} />
        </div>
        <div className="flex flex-wrap gap-2 pt-1 text-xs text-[var(--sc-text-secondary)]">
          <span
            className="rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-2 py-0.5"
            title={claim.fulfillmentOrderId}
          >
            {t('fulfillmentOrder')}:{' '}
            <span className="font-mono font-medium">{shortRef(claim.fulfillmentOrderId)}</span>
          </span>
          <span
            className="rounded-md border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-2 py-0.5"
            title={claim.id}
          >
            {t('claimId')}: <span className="font-mono font-medium">{shortRef(claim.id)}</span>
          </span>
          {claim.hasConfirmedShipment === true && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--sc-info-border)] bg-[var(--sc-info-bg)] px-2 py-0.5 font-medium text-[var(--sc-info-dark)]">
              <Truck size={13} aria-hidden="true" />
              {shipmentLabel}
            </span>
          )}
          {claim.hasConfirmedShipment === false && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--sc-warning-border)] bg-[var(--sc-warning-bg)] px-2 py-0.5 font-medium text-[var(--sc-warning-dark)]">
              <Package size={13} aria-hidden="true" />
              {t('noConfirmedShipmentBadge')}
            </span>
          )}
        </div>
      </header>
      {error && <Alert variant="error">{error}</Alert>}
      {!claim.fulfillmentItemId && <Alert variant="info">{t('legacy')}</Alert>}

      <section aria-label={t('nextStepLabel')} className="space-y-3">
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {progress.steps.map((step, index) => {
            const boxClass =
              step.state === 'done'
                ? 'border-[var(--sc-success-border)] bg-[var(--sc-success-bg)] text-[var(--sc-success-dark)]'
                : step.state === 'current'
                  ? 'border-[var(--sc-info-border)] bg-[var(--sc-info-bg)] text-[var(--sc-info-dark)]'
                  : step.state === 'rejected'
                    ? 'border-[var(--sc-error-border)] bg-[var(--sc-error-bg)] text-[var(--sc-error-dark)]'
                    : 'border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]';
            const Icon =
              step.state === 'done'
                ? CheckCircle2
                : step.state === 'current'
                  ? Clock
                  : step.state === 'rejected'
                    ? XCircle
                    : step.state === 'skipped'
                      ? MinusCircle
                      : null;
            return (
              <li
                key={step.key}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${boxClass}`}
              >
                {Icon ? (
                  <Icon size={15} aria-hidden="true" className="shrink-0" />
                ) : (
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-current text-[10px]">
                    {index + 1}
                  </span>
                )}
                <span className="min-w-0 leading-tight">{t(`steps.${step.key}`)}</span>
              </li>
            );
          })}
        </ol>
        <Alert variant={progress.nextStepTone} title={t('nextStepLabel')}>
          {t(`nextStep.${progress.nextStepKey}`)}
        </Alert>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 p-4">
          <h3 className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
            {t('incidentOverview')}
          </h3>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-[var(--sc-text-secondary)]">{t('incident')}</dt>
              <dd className="mt-0.5 font-semibold text-[var(--sc-text-primary)]">
                {claim.incidentType ? t(`incidents.${claim.incidentType}`) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--sc-text-secondary)]">{t('affectedQty')}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-[var(--sc-text-primary)]">
                {claim.affectedQty}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--sc-text-secondary)]">{t('responsibility')}</dt>
              <dd className="mt-0.5 font-semibold text-[var(--sc-text-primary)]">
                {claim.responsibility ? t(`liability.${claim.responsibility}`) : t('unclassified')}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--sc-text-secondary)]">{t('shipmentStatus')}</dt>
              <dd className="mt-0.5 font-semibold text-[var(--sc-text-primary)]">
                {shipmentLabel}
              </dd>
            </div>
          </dl>
          <div className="border-t border-[var(--sc-border-default)] pt-3">
            <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('description')}</p>
            <p className="mb-0 mt-1 whitespace-pre-wrap text-sm text-[var(--sc-text-primary)]">
              {claim.description || '—'}
            </p>
          </div>
        </section>

        <section className="flex flex-col justify-between space-y-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/50 p-4">
          <div className="space-y-2.5">
            <h3 className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
              {t('compensationSummary')}
            </h3>
            <dl className="space-y-2 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-[var(--sc-text-secondary)]">
                  {t('estimatedRawCost', {
                    cost: money(claim.declaredCostVnd),
                    qty: claim.affectedQty,
                  })}
                </dt>
                <dd className="m-0 shrink-0 font-medium tabular-nums text-[var(--sc-text-primary)]">
                  {money(rawCostVnd)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-[var(--sc-text-secondary)]">{t('contractCap')}</dt>
                <dd className="m-0 shrink-0 font-medium tabular-nums text-[var(--sc-text-primary)]">
                  {money(claim.contractCapVnd)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 border-t border-[var(--sc-border-default)] pt-2">
                <div>
                  <dt className="text-xs font-medium text-[var(--sc-text-primary)]">
                    {t('maximumCredit')}
                  </dt>
                  <p className="m-0 text-[11px] text-[var(--sc-text-secondary)]">
                    {t('formulaHint')}
                  </p>
                </div>
                <dd className="m-0 shrink-0 font-semibold tabular-nums text-[var(--sc-text-primary)]">
                  {money(claim.maximumCreditVnd)}
                </dd>
              </div>
            </dl>
            {claim.declaredCostSource && (
              <p className="m-0 text-xs text-[var(--sc-text-secondary)]">
                {t(`source.${claim.declaredCostSource}`)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] px-3 py-2.5">
            <div>
              <p className="m-0 text-xs text-[var(--sc-text-secondary)]">{t('approvedAmount')}</p>
              <p className="m-0 text-base font-bold tabular-nums text-[var(--sc-text-primary)]">
                {money(claim.approvedAmountVnd)}
              </p>
            </div>
            <Badge status={creditBadgeStatus} label={t(`creditStates.${claim.creditState}`)} />
          </div>
        </section>
      </div>

      {claim.creditState === 'PENDING' && <Alert variant="info">{t('creditPending')}</Alert>}
      {claim.carrierDisputeId && (
        <Alert variant="info">
          <p>{t('carrierLinked')}</p>
          <p className="mt-1 font-medium">{t('carrierRecoveryIndependent')}</p>
        </Alert>
      )}
      <section className="space-y-3 border-t border-[var(--sc-border-default)] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 font-semibold">{t('evidence')}</h3>
          <span className="rounded-full bg-[var(--sc-bg-secondary)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--sc-text-secondary)]">
            {progress.verifiedEvidenceCount}/{claim.evidence.length} {t('verified')}
          </span>
        </div>
        <p className="text-sm text-[var(--sc-text-secondary)]">{t('evidenceHint')}</p>
        {claim.evidence.every((photo) => !photo.verifiedAt) && (
          <Alert variant="warning">{t('missingEvidence')}</Alert>
        )}
        <ul className="space-y-2">
          {claim.evidence.map((photo, index) => (
            <li
              key={photo.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--sc-border-default)] p-3"
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{t('photo', { number: index + 1 })}</span>
                <Badge
                  status={photo.verifiedAt ? 'success' : 'warning'}
                  label={t(photo.verifiedAt ? 'verified' : 'unverified')}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {photo.verifiedAt ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        const url = await claimsApi.download(id, photo.id, scope, signal);
                        if (!signal.aborted) setPreview(url);
                      })
                    }
                  >
                    {t('viewPhoto')}
                  </Button>
                ) : photo.canConfirm && can('claims.evidence.add') ? (
                  <>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void action(() =>
                          claimsApi.confirm(id, photo.id, claim.version, scope, signal),
                        )
                      }
                    >
                      {t('confirmPhoto')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void action(() => claimsApi.cancel(id, photo.id, scope, signal))
                      }
                    >
                      {t('cancelPhoto')}
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {claim.investigationCompletedAt && claim.canAddEvidence && can('claims.evidence.add') && (
          <Alert variant="warning">{t('additionalEvidenceWarning')}</Alert>
        )}
        {claim.canAddEvidence && can('claims.evidence.add') && (
          <ClaimPhotoUpload
            id={`claim-photo-${id}`}
            inputRef={fileInput}
            busy={busy}
            fileName={uploadIntent.current?.file.name ?? null}
            onFile={upload}
            onRetry={
              uploadIntent.current
                ? () => {
                    const intent = uploadIntent.current;
                    if (intent) upload(intent.file);
                  }
                : undefined
            }
          />
        )}
      </section>
      {preview && (
        <figure className="rounded-xl border border-[var(--sc-border-default)] p-3">
          <div className="mb-3 flex items-center justify-between gap-3">
            <figcaption className="text-sm font-medium">{t('photoPreview')}</figcaption>
            <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
              {t('closePreview')}
            </Button>
          </div>
          <img
            src={preview}
            alt={t('photoPreview')}
            referrerPolicy="no-referrer"
            className="mx-auto max-h-[520px] max-w-full rounded-lg object-contain"
            onError={() => {
              setPreview(null);
              setError(t('errors.EVIDENCE_NOT_FOUND'));
            }}
          />
        </figure>
      )}
      {claim.decisionNote && (
        <section>
          <h3 className="font-semibold">{t('accountantDecision')}</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm">{claim.decisionNote}</p>
        </section>
      )}
      <ClaimReviewForm
        claim={claim}
        mode="investigate"
        scope={scope}
        signal={signal}
        onChanged={refresh}
      />
      <ClaimReviewForm
        claim={claim}
        mode="decide"
        scope={scope}
        signal={signal}
        onChanged={refresh}
      />
      <section className="border-t border-[var(--sc-border-default)] pt-4">
        <h3 className="font-semibold">{t('history')}</h3>
        <ol className="mt-3 space-y-3 border-l-2 border-[var(--sc-border-default)] pl-4">
          {claim.history.map((event) => (
            <li key={event.operationId} className="text-sm">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <span>{t(`actions.${event.kind}`)}</span>
                <span className="rounded bg-[var(--sc-bg-secondary)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--sc-text-secondary)]">
                  {t(`actorScopes.${event.actorScope}`)}
                </span>
                <span className="text-xs font-normal text-[var(--sc-text-secondary)]">
                  {new Date(event.createdAt).toLocaleString(locale)}
                </span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-[var(--sc-text-secondary)]">
                {event.note}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </Card>
  );
}
