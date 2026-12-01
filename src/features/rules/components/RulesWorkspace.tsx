import { useEffect, useMemo, useRef, useState } from 'react';

import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FlaskConical,
  GripVertical,
  History,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Alert } from '@/components/Common/Alert/Alert';
import { Badge } from '@/components/Common/Badge/Badge';
import { Button } from '@/components/Common/Button/Button';
import { Card } from '@/components/Common/Card/Card';
import { PageHeader } from '@/components/Common/PageHeader/PageHeader';
import { Select } from '@/components/Common/Select/Select';
import { Tabs } from '@/components/Common/Tabs/Tabs';
import { useAccess } from '@/hooks/useAccess';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';

import { CarrierPlan } from './CarrierPlan';
import { RuleCommand, type Command } from './RuleCommand';
import { RuleEditor } from './RuleEditor';
import { RuleHistory } from './RuleHistory';
import { RuleSentence } from './RuleSentence';
import { RuleSimulator } from './RuleSimulator';
import { ruleApi } from '../api/ruleApi';
import { useRuleList } from '../hooks/useRuleList';
import { ruleDisplayName } from '../lib/carrierLabels';
import { moveRule } from '../lib/rulePriority';
import { findDefaultCarrierRule } from '../lib/ruleSummary';

import type { RuleKind, RuleRecord, RuleTarget } from '../types/rule.types';

function ScopedRules() {
  const t = useTranslations('Rules');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = useAccess();
  const canOperate = can('routing.rule.set');
  const [kind, setKind] = useState<RuleKind>(
    searchParams.get('kind') === 'CARRIER' ? 'CARRIER' : 'ALLOCATION',
  );
  const { items, isLoading, error, reload } = useRuleList(kind, t('loadError'));
  const [order, setOrder] = useState<RuleRecord[]>([]);
  const scrolledFor = useRef<string | null>(null);
  const linkedIdsParam = searchParams.get('ruleIds') ?? '';
  const linkedRuleIds = useMemo(
    () =>
      new Set(
        linkedIdsParam
          .split(',')
          .slice(0, 100)
          .filter((id) =>
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
          ),
      ),
    [linkedIdsParam],
  );
  const [editor, setEditor] = useState<{ rule: RuleRecord | null } | null>(null);
  const [history, setHistory] = useState<RuleRecord | null>(null);
  const [command, setCommand] = useState<Command | null>(null);
  const [serviceNames, setServiceNames] = useState<Record<string, string>>({});
  const [areServicesReady, setAreServicesReady] = useState(false);
  const [warehouses, setWarehouses] = useState<RuleTarget[]>([]);
  const [warehouseFilter, setWarehouseFilter] = useState<string>('ALL');
  useEffect(() => {
    setOrder(items);
  }, [items]);
  useEffect(() => {
    setKind(searchParams.get('kind') === 'CARRIER' ? 'CARRIER' : 'ALLOCATION');
  }, [searchParams]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void (async () => {
      const collected: RuleTarget[] = [];
      let cursor: string | undefined;
      for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
        const page = await ruleApi.targets('WAREHOUSE', cursor, controller.signal);
        collected.push(...page.items);
        if (!page.pagination.hasNext || !page.pagination.nextCursor) break;
        cursor = page.pagination.nextCursor;
      }
      if (active) setWarehouses(collected);
    })().catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, []);
  useEffect(() => {
    if (
      kind !== 'CARRIER' ||
      isLoading ||
      !linkedIdsParam ||
      scrolledFor.current === linkedIdsParam
    ) {
      return;
    }
    const first = order.find((rule) => linkedRuleIds.has(rule.id));
    if (!first) return;
    scrolledFor.current = linkedIdsParam;
    document.getElementById(`routing-rule-${first.id}`)?.scrollIntoView({ block: 'center' });
  }, [kind, isLoading, order, linkedIdsParam, linkedRuleIds]);
  useEffect(() => {
    if (kind !== 'CARRIER') return;
    const controller = new AbortController();
    setAreServicesReady(false);
    void ruleApi
      .targets('CARRIER_SERVICE', undefined, controller.signal)
      .then((page) => {
        setServiceNames(Object.fromEntries(page.items.map((target) => [target.id, target.name])));
        setAreServicesReady(true);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [kind]);
  const dirty = order.some((r, i) => r.id !== items[i]?.id);
  const defaultRule = kind === 'CARRIER' ? findDefaultCarrierRule(items) : null;
  const hasPendingDraft = items.some((r) => r.version > (r.publishedVersion ?? 0));
  const modalOpen = !!editor || !!history || !!command;
  const warehouseNames = useMemo(
    () => Object.fromEntries(warehouses.map((warehouse) => [warehouse.id, warehouse.name])),
    [warehouses],
  );
  const warehouseFilterOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let globalCount = 0;
    for (const rule of order) {
      if (!rule.warehouseId) {
        globalCount += 1;
      } else {
        counts.set(rule.warehouseId, (counts.get(rule.warehouseId) ?? 0) + 1);
      }
    }
    const opts = [{ value: 'ALL', label: t('allWarehouseFilter', { count: order.length }) }];
    if (globalCount > 0) {
      opts.push({ value: 'GLOBAL', label: t('globalRulesOption', { count: globalCount }) });
    }
    const seen = new Set<string>();
    for (const warehouse of warehouses) {
      seen.add(warehouse.id);
      opts.push({
        value: warehouse.id,
        label: t('warehouseFilterOption', {
          name: warehouse.name,
          count: counts.get(warehouse.id) ?? 0,
        }),
      });
    }
    for (const [id, count] of counts.entries()) {
      if (!seen.has(id)) {
        opts.push({
          value: id,
          label: t('warehouseFilterOption', { name: id, count }),
        });
      }
    }
    return opts;
  }, [order, warehouses, t]);
  const visibleRules = useMemo(() => {
    if (warehouseFilter === 'ALL') return order;
    if (warehouseFilter === 'GLOBAL') return order.filter((rule) => !rule.warehouseId);
    return order.filter((rule) => rule.warehouseId === warehouseFilter);
  }, [order, warehouseFilter]);
  const priorityIndexById = useMemo(
    () => new Map(order.map((rule, index) => [rule.id, index])),
    [order],
  );
  const changeKind = (value: string) => {
    if (value !== 'ALLOCATION' && value !== 'CARRIER') return;
    setEditor(null);
    setHistory(null);
    setCommand(null);
    setOrder([]);
    setWarehouseFilter('ALL');
    setKind(value);
    setSearchParams(value === 'CARRIER' ? { kind: 'CARRIER' } : {});
  };
  const moved = (from: string, to: string) => {
    if (canOperate && !modalOpen && !isLoading) setOrder((prev) => moveRule(prev, from, to));
  };
  const saved = () => {
    setEditor(null);
    setCommand(null);
    setHistory(null);
    toast.success(t('saved'));
    reload();
  };
  return (
    <section className="space-y-5 sc-page-enter">
      <Card className="space-y-4 p-5">
        <PageHeader
          title={t('title')}
          description={t('subtitle')}
          actions={
            <div className="flex gap-2">
              {canOperate && (
                <Button variant="outline" onClick={() => navigate('/admin/tariffs?tab=selection')}>
                  {t('suggestFromPrices')}
                </Button>
              )}
              <Button
                variant="outline"
                disabled={isLoading || modalOpen}
                onClick={reload}
                aria-label={t('refresh')}
              >
                <RefreshCw size={17} />
              </Button>
              {canOperate && (
                <Button disabled={modalOpen || isLoading} onClick={() => setEditor({ rule: null })}>
                  <Plus size={17} />
                  {t('createRule')}
                </Button>
              )}
            </div>
          }
        />
        <Tabs
          label={t('type')}
          disabled={modalOpen}
          tabs={['ALLOCATION', 'CARRIER'].map((v) => ({ id: v, label: t(`types.${v}`) }))}
          activeId={kind}
          onChange={changeKind}
        />
        <Alert variant="info">
          <p className="font-medium">{t('howItWorks')}</p>
          <p className="mt-1 text-sm">{t(`howItWorksHint.${kind}`)}</p>
          {hasPendingDraft && <p className="mt-1 text-sm">{t('draftPending')}</p>}
        </Alert>
        {kind === 'CARRIER' && !isLoading && !error && (
          <CarrierPlan
            rule={defaultRule}
            serviceNames={serviceNames}
            areServicesReady={areServicesReady}
          />
        )}
        {dirty && (
          <Alert variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>{t('orderUnsaved')}</p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={modalOpen} onClick={() => setOrder(items)}>
                  {t('discardOrder')}
                </Button>
                <Button
                  disabled={modalOpen}
                  onClick={() => setCommand({ operation: 'reorder', items: order })}
                >
                  {t('saveOrder')}
                </Button>
              </div>
            </div>
          </Alert>
        )}
        {isLoading ? (
          <div
            role="status"
            className="rounded-2xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-10"
          >
            {t('loading')}
          </div>
        ) : error ? (
          <Alert variant="error">
            {error}
            <Button variant="outline" onClick={reload}>
              {t('retry')}
            </Button>
          </Alert>
        ) : order.length === 0 ? (
          <div className="rounded-2xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-12 text-center">
            <h2 className="font-medium">{t('empty')}</h2>
            <p className="mt-2 text-sm text-[var(--sc-text-secondary)]">{t('emptyHint')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {warehouseFilterOptions.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-secondary)] px-4 py-2.5">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--sc-text-primary)]">
                  <Warehouse size={16} aria-hidden="true" className="text-[var(--sc-primary)]" />
                  <label htmlFor="rules-warehouse-filter">{t('warehouseFilterLabel')}</label>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-64 max-w-full">
                    <Select
                      id="rules-warehouse-filter"
                      aria-label={t('warehouseFilterLabel')}
                      value={warehouseFilter}
                      onChange={(event) => setWarehouseFilter(event.target.value)}
                      options={warehouseFilterOptions}
                      isPlaceholderDisabled
                      placeholder={t('warehouseFilterLabel')}
                      disabled={modalOpen}
                      className="h-9 text-sm leading-[34px]"
                    />
                  </div>
                  {warehouseFilter !== 'ALL' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setWarehouseFilter('ALL')}
                      disabled={modalOpen}
                    >
                      {t('clearWarehouseFilter')}
                    </Button>
                  )}
                </div>
              </div>
            )}
            {visibleRules.length === 0 ? (
              <div className="rounded-2xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-10 text-center">
                <p className="text-sm text-[var(--sc-text-secondary)]">{t('filteredEmpty')}</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() => setWarehouseFilter('ALL')}
                >
                  {t('clearWarehouseFilter')}
                </Button>
              </div>
            ) : (
              <ol aria-label={t('title')} className="space-y-3">
                {visibleRules.map((rule, index) => {
                  const priorityIndex = priorityIndexById.get(rule.id) ?? index;
                  const warehouseLabel = rule.warehouseId
                    ? warehouseNames[rule.warehouseId]
                      ? t('warehouseBadge', { name: warehouseNames[rule.warehouseId] })
                      : t('warehouseScope')
                    : t('allWarehouses');
                  return (
                    <li
                      key={rule.id}
                      id={`routing-rule-${rule.id}`}
                      className={cn(
                        'rounded-2xl border border-l-4 border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)] p-4 transition-shadow duration-150 hover:shadow-[var(--sc-shadow-button)]',
                        linkedRuleIds.has(rule.id) && 'ring-2 ring-[var(--sc-primary)]',
                        rule.isEnabled
                          ? 'border-l-[var(--sc-primary)]'
                          : 'border-l-[var(--sc-border-strong)]',
                      )}
                      draggable={canOperate && !modalOpen && !isLoading}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', rule.id)}
                      onDragOver={(e) => {
                        if (canOperate && !modalOpen) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        moved(e.dataTransfer.getData('text/plain'), rule.id);
                      }}
                    >
                      <div className="flex flex-wrap items-start gap-4">
                        <div className="flex items-center gap-1">
                          {canOperate && (
                            <GripVertical
                              size={18}
                              className="cursor-grab text-[var(--sc-text-tertiary)]"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg bg-[var(--sc-primary-lighter)] px-2 text-sm font-semibold tabular-nums text-[var(--sc-primary-dark)]"
                            title={t('priorityValue', { priority: rule.priority })}
                          >
                            {priorityIndex + 1}
                          </span>
                          {canOperate && (
                            <div className="flex flex-col">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5"
                                aria-label={t('moveRuleUp', { name: ruleDisplayName(rule) })}
                                disabled={index === 0 || modalOpen}
                                onClick={() => {
                                  const previous = visibleRules[index - 1];
                                  if (previous) moved(rule.id, previous.id);
                                }}
                              >
                                <ArrowUp size={14} />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5"
                                aria-label={t('moveRuleDown', { name: ruleDisplayName(rule) })}
                                disabled={index === visibleRules.length - 1 || modalOpen}
                                onClick={() => {
                                  const next = visibleRules[index + 1];
                                  if (next) moved(rule.id, next.id);
                                }}
                              >
                                <ArrowDown size={14} />
                              </Button>
                            </div>
                          )}
                        </div>
                        <div className="min-w-64 flex-1 space-y-3">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                            <strong className="text-[15px]">{ruleDisplayName(rule)}</strong>
                            <Badge
                              status={rule.isEnabled ? 'success' : 'default'}
                              label={t(rule.isEnabled ? 'statusOn' : 'statusOff')}
                            />
                            <Badge
                              status={rule.warehouseId ? 'info' : 'default'}
                              variant="outline"
                              label={warehouseLabel}
                            />
                            {rule.id === defaultRule?.id && (
                              <Badge status="info" label={t('defaultRule')} />
                            )}
                            {linkedRuleIds.has(rule.id) && (
                              <Badge status="info" label={t('fromProposal')} />
                            )}
                            {rule.publishedVersion !== null &&
                              rule.version > rule.publishedVersion && (
                                <Badge status="warning" label={t('draftChanges')} />
                              )}
                            {rule.exceptionTenantId && (
                              <span className="text-xs text-[var(--sc-text-secondary)]">
                                {t('sellerSpecific')}
                              </span>
                            )}
                          </div>
                          <RuleSentence
                            condition={rule.condition}
                            action={rule.action}
                            serviceNames={serviceNames}
                            areServicesReady={areServicesReady}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {canOperate &&
                            (!rule.isEnabled || rule.version > (rule.publishedVersion ?? 0)) && (
                              <Button
                                size="sm"
                                disabled={modalOpen || dirty}
                                onClick={() => setCommand({ operation: 'publish', rule })}
                              >
                                {t('publish')}
                              </Button>
                            )}
                          {canOperate && (
                            <Button
                              size="sm"
                              variant="soft"
                              disabled={modalOpen || dirty}
                              onClick={() => setEditor({ rule })}
                            >
                              {t('edit')}
                            </Button>
                          )}
                          <span
                            aria-hidden="true"
                            className="mx-1 h-5 w-px bg-[var(--sc-border-default)]"
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            title={t('history')}
                            aria-label={`${t('history')}: ${ruleDisplayName(rule)}`}
                            disabled={modalOpen || dirty}
                            onClick={() => setHistory(rule)}
                          >
                            <History size={16} />
                          </Button>
                          {canOperate && rule.isEnabled && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title={t('disable')}
                              aria-label={`${t('disable')}: ${ruleDisplayName(rule)}`}
                              disabled={modalOpen || dirty}
                              onClick={() => setCommand({ operation: 'disable', rule })}
                            >
                              <Power size={16} />
                            </Button>
                          )}
                          {canOperate && (
                            <Button
                              size="sm"
                              variant="softDanger"
                              title={t('delete')}
                              aria-label={`${t('delete')}: ${ruleDisplayName(rule)}`}
                              disabled={modalOpen || dirty}
                              onClick={() => setCommand({ operation: 'delete', rule })}
                            >
                              <Trash2 size={16} />
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
        <details className="group mt-4 rounded-2xl border border-[var(--sc-border-default)] bg-[var(--sc-bg-elevated)]">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl p-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--sc-primary)]">
            <FlaskConical size={18} aria-hidden="true" className="text-[var(--sc-primary)]" />
            {t('simulatorToggle')}
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="ml-auto text-[var(--sc-text-secondary)] transition-transform duration-200 group-open:rotate-180"
            />
          </summary>
          <div className="border-t border-[var(--sc-border-default)] p-4">
            <RuleSimulator key={kind} kind={kind} rules={items} />
          </div>
        </details>
      </Card>
      {editor && (
        <RuleEditor
          rule={editor.rule}
          kind={kind}
          defaultWarehouseId={
            warehouseFilter !== 'ALL' && warehouseFilter !== 'GLOBAL' ? warehouseFilter : undefined
          }
          nextPriority={items.reduce((max, r) => Math.max(max, r.priority), -1) + 1}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {history && (
        <RuleHistory
          rule={history}
          onClose={() => setHistory(null)}
          onRollback={(version) => {
            if (canOperate) {
              setCommand({ operation: 'rollback', rule: history, targetVersion: version });
              setHistory(null);
            }
          }}
        />
      )}
      {command && (
        <RuleCommand command={command} onClose={() => setCommand(null)} onSaved={saved} />
      )}
    </section>
  );
}
export function RulesWorkspace() {
  const principal = useAuthStore((s) => s.user);
  const { can } = useAccess();
  const t = useTranslations('Rules');
  if (!can('routing.rule.set')) return <Alert variant="error">{t('forbidden')}</Alert>;
  return <ScopedRules key={JSON.stringify(principal)} />;
}
