import { Link } from 'react-router-dom';

import { ArrowLeft, Pin, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/Common/Alert/Alert';
import { Button } from '@/components/Common/Button/Button';
import { PageHeader } from '@/components/Common/PageHeader/PageHeader';
import { Select } from '@/components/Common/Select/Select';
import { pendingExceptionCommand } from '@/features/orders';
import { cn } from '@/lib/utils';
import { useLocaleStore } from '@/stores/localeStore';

import styles from './ExceptionWorklist.module.css';
import { ExceptionWorklistDetailModal } from './ExceptionWorklistDetailModal';
import { ExceptionWorklistRow } from './ExceptionWorklistRow';
import { useExceptionWorklist } from '../hooks/useExceptionWorklist';
import {
  formatVietnamTimestamp,
  hasActiveWorklistFilters,
  matchesWorklistHighlight,
  resolveCollectionNoticeKind,
} from '../lib/worklistPresenter';

import type {
  WorklistOwnershipFilter,
  WorklistSlaReason,
  WorklistSource,
  WorklistStateFilter,
  WorklistType,
} from '../schemas/exceptionWorklistSchema';

export function ExceptionWorklist() {
  const t = useTranslations('ExceptionWorklist');
  const locale = useLocaleStore((state) => state.locale);
  const {
    filters,
    capabilities,
    items,
    totalLoadedCount,
    focusedItem,
    nextCursor,
    counts,
    warehouses,
    collection,
    uncertainSlaIds,
    worklistRegionRef,
    backToOutboundPath,
    isLoading,
    isRefreshing,
    isLoadingMore,
    loadError,
    refreshError,
    loadMoreError,
    mutatingId,
    mutationNotice,
    detailSession,
    nowMs,
    loadInitial,
    loadMore,
    updateFilters,
    clearFilters,
    dismissHighlight,
    dismissMutationNotice,
    claimSla,
    retryLabelSla,
    openDetailModal,
    closeDetailModal,
    switchDetailMode,
    saveScrollPosition,
  } = useExceptionWorklist();

  const collectionNotice = resolveCollectionNoticeKind(collection);
  const showClearFilters = hasActiveWorklistFilters(filters);

  const showTypeFilter = filters.source === 'OPERATIONS' || Boolean(filters.type);
  const showReasonFilter = filters.source === 'SLA' || Boolean(filters.reason);

  const quickTabs: {
    readonly key: WorklistOwnershipFilter;
    readonly countText: string;
  }[] = [
    { key: 'ALL', countText: counts ? String(counts.all) : '—' },
    { key: 'MINE', countText: counts ? String(counts.mine) : '—' },
    { key: 'UNASSIGNED', countText: counts ? String(counts.unassigned) : '—' },
  ];

  const isHighlightMissing = Boolean(
    !isLoading &&
    !loadError &&
    filters.highlight &&
    !focusedItem &&
    !items.some((entry) => matchesWorklistHighlight(entry, filters.highlight)),
  );

  const warehouseOptions = [
    { value: '', label: t('filters.allWarehouses') },
    ...warehouses.map((warehouse) => ({
      value: warehouse.id,
      label: warehouse.code ? `${warehouse.name} (${warehouse.code})` : warehouse.name,
    })),
  ];

  const sourceOptions = [
    { value: '', label: t('filters.allSources') },
    { value: 'OPERATIONS', label: t('filters.sources.OPERATIONS') },
    { value: 'SLA', label: t('filters.sources.SLA') },
  ];

  const typeOptions = [
    { value: '', label: t('filters.allTypes') },
    { value: 'ORDER', label: t('filters.types.ORDER') },
    { value: 'DISPATCH', label: t('filters.types.DISPATCH') },
    { value: 'PICK_WAVE', label: t('filters.types.PICK_WAVE') },
    { value: 'QUEUE', label: t('filters.types.QUEUE') },
    { value: 'OTHER', label: t('filters.types.OTHER') },
  ];

  const reasonOptions = [
    { value: '', label: t('filters.allReasons') },
    { value: 'SLA.HANDOVER_OVERDUE', label: t('filters.reasons.SLA.HANDOVER_OVERDUE') },
    { value: 'SLA.TRACKING_STALLED', label: t('filters.reasons.SLA.TRACKING_STALLED') },
    {
      value: 'DISPATCH.LABEL_RETRIES_EXHAUSTED',
      label: t('filters.reasons.DISPATCH.LABEL_RETRIES_EXHAUSTED'),
    },
  ];

  const stateOptions = [
    { value: 'ACTIVE', label: t('filters.states.ACTIVE') },
    { value: 'OPEN', label: t('filters.states.OPEN') },
    { value: 'ASSIGNED', label: t('filters.states.ASSIGNED') },
    { value: 'RESOLVED', label: t('filters.states.RESOLVED') },
    { value: 'ALL', label: t('filters.states.ALL') },
  ];

  const lastCheckedText = formatVietnamTimestamp(collection?.checkedAt, locale);
  const lastSuccessText = formatVietnamTimestamp(collection?.lastSuccessAt, locale);

  const renderLoadErrorText = () => {
    if (loadError === 'forbidden') return t('states.forbiddenError');
    if (loadError === 'validation') return t('states.validationError');
    return t('states.loadError');
  };

  return (
    <div ref={worklistRegionRef} tabIndex={-1} className={styles.root}>
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        actions={
          <div className={styles.headerActions}>
            {backToOutboundPath ? (
              <Link
                to={backToOutboundPath}
                onClick={saveScrollPosition}
                className={styles.backLink}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span>{t('backToOutbound')}</span>
              </Link>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={isRefreshing}
              disabled={isLoading || isRefreshing}
              onClick={() =>
                void loadInitial({ preserveItems: totalLoadedCount > 0, clearUncertain: true })
              }
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{isRefreshing ? t('refreshing') : t('refresh')}</span>
            </Button>
          </div>
        }
      />

      <section className={styles.statsGrid} aria-label={t('title')}>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>{t('stats.open')}</span>
          <strong className={styles.statValue}>{counts?.all ?? '—'}</strong>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>{t('stats.mine')}</span>
          <strong className={styles.statValue}>{counts?.mine ?? '—'}</strong>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>{t('stats.unassigned')}</span>
          <strong className={styles.statValue}>{counts?.unassigned ?? '—'}</strong>
        </div>
      </section>
      {counts === null && loadError ? (
        <p className={styles.footerNote}>{t('states.countsUnknownHint')}</p>
      ) : null}

      {collectionNotice ? (
        <Alert variant={collectionNotice === 'unavailable' ? 'warning' : 'info'} notify={false}>
          <div>
            {collectionNotice === 'partial'
              ? t('collection.partial', { count: collection?.queuesScanned ?? 0 })
              : collectionNotice === 'unavailable'
                ? t('collection.unavailable')
                : t('collection.notReady')}
          </div>
          {lastCheckedText || lastSuccessText ? (
            <div className={styles.footerNote}>
              {lastCheckedText ? t('collection.lastChecked', { time: lastCheckedText }) : null}
              {lastCheckedText && lastSuccessText ? ' · ' : null}
              {lastSuccessText ? t('collection.lastSuccess', { time: lastSuccessText }) : null}
            </div>
          ) : null}
        </Alert>
      ) : null}

      {refreshError ? (
        <Alert variant="warning" notify={false}>
          {t('states.refreshError', { message: refreshError })}
        </Alert>
      ) : null}

      {mutationNotice ? (
        <Alert
          variant={mutationNotice.kind === 'success' ? 'success' : 'error'}
          onClose={dismissMutationNotice}
          notify={mutationNotice.kind === 'error'}
        >
          {mutationNotice.kind === 'success'
            ? mutationNotice.action === 'claim'
              ? t('mutations.claimSuccess')
              : t('mutations.retrySuccess')
            : mutationNotice.errorKind === 'conflict'
              ? t('mutations.conflictError')
              : mutationNotice.errorKind === 'uncertain'
                ? t('mutations.uncertainError')
                : t('mutations.genericError', {
                    message: mutationNotice.message ?? t('states.loadError'),
                  })}
        </Alert>
      ) : null}

      <section className={styles.toolbarCard} aria-label={t('filters.heading')}>
        <div className={styles.quickTabsRow}>
          <div role="tablist" aria-label={t('quickTabs.ariaLabel')} className={styles.quickTabs}>
            {quickTabs.map((tab) => {
              const isActive = filters.ownership === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={cn(styles.quickTabButton, isActive && styles.quickTabButtonActive)}
                  onClick={() => updateFilters({ ownership: tab.key })}
                >
                  {tab.key === 'ALL'
                    ? filters.state === 'ACTIVE'
                      ? t('quickTabs.ALL_OPEN', { count: tab.countText })
                      : t('quickTabs.ALL', { count: tab.countText })
                    : tab.key === 'MINE'
                      ? t('quickTabs.MINE', { count: tab.countText })
                      : t('quickTabs.UNASSIGNED', { count: tab.countText })}
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.filtersGrid}>
          <Select
            label={t('filters.warehouse')}
            value={filters.warehouseId ?? ''}
            options={warehouseOptions}
            onChange={(event) => updateFilters({ warehouseId: event.target.value || null })}
          />
          <Select
            label={t('filters.source')}
            value={filters.source ?? ''}
            options={sourceOptions}
            onChange={(event) => {
              const nextSource = (event.target.value || null) as WorklistSource | null;
              if (nextSource === null) {
                updateFilters({ source: null, type: null, reason: null });
              } else if (nextSource === 'SLA') {
                updateFilters({ source: 'SLA', type: null });
              } else {
                updateFilters({ source: 'OPERATIONS', reason: null });
              }
            }}
          />
          {showTypeFilter ? (
            <Select
              label={t('filters.type')}
              value={filters.type ?? ''}
              options={typeOptions}
              onChange={(event) => {
                const nextType = (event.target.value || null) as WorklistType | null;
                updateFilters({
                  type: nextType,
                  ...(nextType ? { reason: null } : {}),
                });
              }}
            />
          ) : null}
          {showReasonFilter ? (
            <Select
              label={t('filters.reason')}
              value={filters.reason ?? ''}
              options={reasonOptions}
              onChange={(event) => {
                const nextReason = (event.target.value || null) as WorklistSlaReason | null;
                updateFilters({
                  reason: nextReason,
                  ...(nextReason ? { type: null } : {}),
                });
              }}
            />
          ) : null}
          <Select
            label={t('filters.state')}
            value={filters.state}
            options={stateOptions}
            onChange={(event) =>
              updateFilters({ state: event.target.value as WorklistStateFilter })
            }
          />
          {showClearFilters ? (
            <div className={styles.clearFiltersWrap}>
              <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                {t('filters.clearFilters')}
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      {isHighlightMissing ? (
        <Alert variant="info" notify={false}>
          <div className={styles.focusedHeader}>
            <span>{t('focusedBanner.notFound')}</span>
            <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
              {t('focusedBanner.clearToSearch')}
            </Button>
          </div>
        </Alert>
      ) : null}

      {focusedItem ? (
        <section className={styles.focusedSection} aria-label={t('focusedBanner.label')}>
          <div className={styles.focusedHeader}>
            <span className={styles.focusedLabel}>
              <Pin size={14} aria-hidden="true" />
              <span>{t('focusedBanner.label')}</span>
            </span>
            <button type="button" className={styles.secondaryLinkButton} onClick={dismissHighlight}>
              {t('focusedBanner.dismiss')}
            </button>
          </div>
          <ul className={styles.worklist}>
            <ExceptionWorklistRow
              item={focusedItem}
              capabilities={capabilities}
              locale={locale}
              nowMs={nowMs}
              isHighlighted
              isUncertainPending={
                uncertainSlaIds.has(focusedItem.id) ||
                Boolean(pendingExceptionCommand(focusedItem.id))
              }
              isMutating={mutatingId === focusedItem.id}
              isAnyMutating={Boolean(mutatingId)}
              onOpenDetail={openDetailModal}
              onClaimSla={(target) => void claimSla(target)}
              onRetryLabel={(target) => void retryLabelSla(target)}
              onSaveScroll={saveScrollPosition}
            />
          </ul>
        </section>
      ) : null}

      {isLoading ? (
        <div className={styles.stateBox} role="status">
          <p>{t('states.loading')}</p>
        </div>
      ) : loadError ? (
        <div className={styles.stateBox} role="alert">
          <p>{renderLoadErrorText()}</p>
          <div className={styles.modalActionRow}>
            {loadError === 'validation' ? (
              <Button type="button" variant="primary" size="sm" onClick={clearFilters}>
                {t('filters.clearFilters')}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void loadInitial({ preserveItems: false })}
                >
                  {t('states.retry')}
                </Button>
                {loadError === 'forbidden' && showClearFilters ? (
                  <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                    {t('filters.clearFilters')}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : items.length === 0 && !focusedItem ? (
        <div className={styles.stateBox} role="status">
          <p>{showClearFilters ? t('states.emptyFiltered') : t('states.emptyAll')}</p>
          {showClearFilters ? (
            <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
              {t('filters.clearFilters')}
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className={styles.worklist} aria-label={t('states.listLabel')}>
          {items.map((item) => (
            <ExceptionWorklistRow
              key={item.id}
              item={item}
              capabilities={capabilities}
              locale={locale}
              nowMs={nowMs}
              isHighlighted={matchesWorklistHighlight(item, filters.highlight)}
              isUncertainPending={
                uncertainSlaIds.has(item.id) || Boolean(pendingExceptionCommand(item.id))
              }
              isMutating={mutatingId === item.id}
              isAnyMutating={Boolean(mutatingId)}
              onOpenDetail={openDetailModal}
              onClaimSla={(target) => void claimSla(target)}
              onRetryLabel={(target) => void retryLabelSla(target)}
              onSaveScroll={saveScrollPosition}
            />
          ))}
        </ul>
      )}

      {!isLoading && !loadError && (items.length > 0 || focusedItem) ? (
        <div className={styles.footerBar}>
          {loadMoreError ? (
            <Alert variant="error" compact notify={false}>
              {t('states.loadMoreError')}
            </Alert>
          ) : null}
          {nextCursor ? (
            <Button
              type="button"
              variant="secondary"
              size="md"
              isLoading={isLoadingMore}
              disabled={isLoadingMore}
              onClick={() => void loadMore()}
            >
              {isLoadingMore ? t('states.loadingMore') : t('states.loadMore')}
            </Button>
          ) : (
            <p className={styles.footerNote}>{t('states.endOfList')}</p>
          )}
        </div>
      ) : null}

      <ExceptionWorklistDetailModal
        item={detailSession?.item ?? null}
        mode={detailSession?.mode ?? 'DETAIL'}
        capabilities={capabilities}
        locale={locale}
        isMutating={Boolean(mutatingId && detailSession?.item.id === mutatingId)}
        onClose={closeDetailModal}
        onSwitchMode={switchDetailMode}
        onOperationsCompleted={() => void loadInitial({ preserveItems: true })}
        onClaimSla={(target) => void claimSla(target)}
        onRetryLabel={(target) => void retryLabelSla(target)}
        onSaveScroll={saveScrollPosition}
      />
    </div>
  );
}
