import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { Check, ChevronDown, Package, Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/Common';

import type { ClaimSource } from '../api/claimsApi';

interface ClaimSourceDropdownProps {
  sources: readonly ClaimSource[];
  selected: ClaimSource | undefined;
  search: string;
  loading: boolean;
  disabled?: boolean;
  hasMore: boolean;
  loadingMore?: boolean;
  error?: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onClearSearch: () => void;
  onSelect: (source: ClaimSource) => void;
  onLoadMore: () => void;
}

export function ClaimSourceDropdown({
  sources,
  selected,
  search,
  loading,
  disabled = false,
  hasMore,
  loadingMore = false,
  error,
  onSearchChange,
  onSearchSubmit,
  onClearSearch,
  onSelect,
  onLoadMore,
}: ClaimSourceDropdownProps) {
  const t = useTranslations('Claims');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const listboxId = useId();

  const multiParcelOrders = useMemo(() => {
    const sequencesByOrder = new Map<string, Set<number>>();
    for (const item of sources) {
      let set = sequencesByOrder.get(item.orderReference);
      if (!set) {
        set = new Set<number>();
        sequencesByOrder.set(item.orderReference, set);
      }
      set.add(item.sequenceNo);
    }
    const multi = new Set<string>();
    for (const [orderRef, sequences] of sequencesByOrder) {
      if (sequences.size > 1) multi.add(orderRef);
    }
    return multi;
  }, [sources]);

  const showParcelBadge = (item: ClaimSource) =>
    item.sequenceNo > 1 || multiParcelOrders.has(item.orderReference);

  useEffect(() => {
    if (!open) return;
    searchInputRef.current?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative space-y-1.5">
      <span id={labelId} className="block text-sm font-medium text-[var(--sc-text-primary)]">
        {t('parcelItem')}
        <span aria-hidden="true" className="ml-1 text-[var(--sc-error)]">
          *
        </span>
      </span>

      <button
        type="button"
        role="combobox"
        aria-labelledby={labelId}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--sc-primary)]/30 ${
          error
            ? 'border-[var(--sc-error)] bg-[var(--sc-bg-surface)]'
            : open
              ? 'border-[var(--sc-primary)] bg-[var(--sc-bg-surface)]'
              : 'border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] hover:border-[var(--sc-text-secondary)]/50'
        } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
      >
        <div className="min-w-0 flex-1">
          {selected ? (
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-sm font-semibold text-[var(--sc-text-primary)]">
                  {selected.orderReference}
                </span>
                {showParcelBadge(selected) && (
                  <span className="rounded bg-[var(--sc-bg-secondary)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--sc-text-secondary)]">
                    {t('parcelBadge', { no: selected.sequenceNo })}
                  </span>
                )}
                {selected.sku && (
                  <span className="font-mono text-xs text-[var(--sc-text-secondary)]">
                    {selected.sku}
                  </span>
                )}
              </div>
              {selected.productName && (
                <p className="truncate text-xs text-[var(--sc-text-secondary)]">
                  {selected.productName}
                </p>
              )}
            </div>
          ) : loading && !open ? (
            <span className="text-sm text-[var(--sc-text-secondary)]">{t('loading')}</span>
          ) : (
            <span className="text-sm text-[var(--sc-text-secondary)]">{t('chooseParcel')}</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {selected && (
            <span className="rounded-full bg-[var(--sc-primary-lighter)] px-2 py-0.5 text-xs font-medium text-[var(--sc-primary-dark)] tabular-nums">
              {t('remainingShort', {
                remaining: selected.remainingQty,
                total: selected.parcelQty,
              })}
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-[var(--sc-text-secondary)] transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={labelId}
          className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] shadow-lg"
        >
          <div className="border-b border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/35 p-2">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--sc-text-secondary)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                maxLength={100}
                placeholder={t('searchParcelPlaceholder')}
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onSearchSubmit();
                  }
                }}
                className="w-full rounded-lg border border-[var(--sc-border-default)] bg-[var(--sc-bg-surface)] py-2 pl-9 pr-8 text-sm text-[var(--sc-text-primary)] placeholder:text-[var(--sc-text-secondary)] focus:border-[var(--sc-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--sc-primary)]/20"
              />
              {search.length > 0 && (
                <button
                  type="button"
                  aria-label={t('clearSearch')}
                  onClick={() => {
                    onClearSearch();
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2 rounded p-0.5 text-[var(--sc-text-secondary)] hover:bg-[var(--sc-bg-secondary)] hover:text-[var(--sc-text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="px-4 py-6 text-center text-sm text-[var(--sc-text-secondary)]">
              {t('loading')}
            </div>
          ) : sources.length === 0 ? (
            <div className="flex items-start gap-2.5 px-4 py-5 text-sm text-[var(--sc-text-secondary)]">
              <Package className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />
              <span>{t('noSources')}</span>
            </div>
          ) : (
            <ul className="max-h-64 divide-y divide-[var(--sc-border-default)]/60 overflow-y-auto">
              {sources.map((source) => {
                const isSelected = selected?.fulfillmentItemId === source.fulfillmentItemId;
                const exhausted = source.remainingQty === 0;
                return (
                  <li key={source.fulfillmentItemId} role="none">
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={exhausted}
                      onClick={() => {
                        onSelect(source);
                        setOpen(false);
                      }}
                      className={`flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                        exhausted
                          ? 'cursor-not-allowed bg-[var(--sc-bg-secondary)]/40 opacity-55'
                          : isSelected
                            ? 'bg-[var(--sc-primary-lighter)]/45'
                            : 'hover:bg-[var(--sc-bg-secondary)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-[var(--sc-text-primary)]">
                            {source.orderReference}
                          </span>
                          {showParcelBadge(source) && (
                            <span className="rounded bg-[var(--sc-bg-secondary)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--sc-text-secondary)]">
                              {t('parcelBadge', { no: source.sequenceNo })}
                            </span>
                          )}
                          {source.sku && (
                            <span className="font-mono text-xs text-[var(--sc-text-secondary)]">
                              {source.sku}
                            </span>
                          )}
                        </div>
                        {source.productName && (
                          <p className="truncate text-xs text-[var(--sc-text-secondary)]">
                            {source.productName}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 pt-0.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
                            exhausted
                              ? 'bg-[var(--sc-bg-secondary)] text-[var(--sc-text-secondary)]'
                              : 'bg-[var(--sc-primary-lighter)] text-[var(--sc-primary-dark)]'
                          }`}
                        >
                          {exhausted
                            ? t('exhausted')
                            : t('remainingShort', {
                                remaining: source.remainingQty,
                                total: source.parcelQty,
                              })}
                        </span>
                        {isSelected && <Check className="h-4 w-4 text-[var(--sc-primary-dark)]" />}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {hasMore && !loading && (
            <div className="border-t border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)]/40 p-2 text-center">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                isLoading={loadingMore}
                onClick={onLoadMore}
              >
                {t('loadMore')}
              </Button>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs text-[var(--sc-error)]">{error}</p>}
    </div>
  );
}
