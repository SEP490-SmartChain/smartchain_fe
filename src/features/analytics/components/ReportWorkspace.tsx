import { useEffect, useId, useRef, useState } from 'react';

import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  Activity,
  ArrowDownLeft,
  BarChart3,
  Boxes,
  CalendarDays,
  ChevronDown,
  CircleDollarSign,
  Filter,
  Layers,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  Warehouse,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Badge, Button, Card, Input, Select, Tabs } from '@/components/Common';
import { DAY_MS, vietnamToday } from '@/lib/dateValidation';
import { notifyInvalidForm } from '@/lib/errorNotifications';
import { useAuthStore } from '@/stores/authStore';

import { AnimatedNumber, StackedBarChart, type StackedBarColumn } from './ReportCharts';
import { ReportVisuals } from './ReportVisuals';
import styles from './ReportVisuals.module.css';
import { reportApi } from '../api/reportApi';
import { formatReportDate, reportTone, type ReportTone } from '../lib/reportPresentation';
import {
  reportFilterSchema,
  reportKindSchema,
  type AuditRow,
  type ReportFilters,
  type ReportKind,
  type ReportOptions,
  type ReportView,
  type TechnicalRow,
} from '../schemas/reportSchema';

const VIEW_ICONS = {
  seller: Package,
  warehouse: Boxes,
  inventory: Boxes,
  carriers: Truck,
  finance: CircleDollarSign,
  audit: ShieldCheck,
  logs: BarChart3,
  health: Activity,
};

const QUEUE_METRIC_KEYS = [
  { key: 'waiting', tone: 'blue' as ReportTone },
  { key: 'active', tone: 'teal' as ReportTone },
  { key: 'delayed', tone: 'amber' as ReportTone },
  { key: 'failedJobs', tone: 'red' as ReportTone },
];

function badgeStatusForTone(
  tone: ReportTone,
): 'success' | 'info' | 'warning' | 'error' | 'default' {
  if (tone === 'teal' || tone === 'emerald') return 'success';
  if (tone === 'blue') return 'info';
  if (tone === 'amber') return 'warning';
  if (tone === 'red') return 'error';
  return 'default';
}

function statusCodeBadge(code: number): 'success' | 'warning' | 'error' | 'default' {
  if (code >= 200 && code < 300) return 'success';
  if (code >= 400 && code < 500) return 'warning';
  if (code >= 500) return 'error';
  return 'default';
}

export function ReportWorkspace({ initialView }: { initialView?: ReportKind }) {
  const revision = useAuthStore((state) => state.revision);
  return (
    <ScopedReports key={`${revision}:${initialView ?? 'overview'}`} initialView={initialView} />
  );
}

function ScopedReports({ initialView }: { initialView?: ReportKind }) {
  const t = useTranslations('Reports');
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = reportKindSchema.safeParse(searchParams.get('view'));
  const requestedView = requested.success ? requested.data : undefined;
  const [options, setOptions] = useState<ReportOptions | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    void reportApi
      .options(abort.signal)
      .then((value) => {
        if (!abort.signal.aborted) {
          setOptions(value);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [attempt, initialView]);

  const view =
    initialView ??
    (requestedView && options?.views.includes(requestedView) ? requestedView : options?.views[0]);

  if (error) {
    return (
      <Alert variant="error">
        {t('loadError')}{' '}
        <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>
          {t('retry')}
        </Button>
      </Alert>
    );
  }
  if (!options) {
    return (
      <div role="status" className={styles.workspaceSkeleton}>
        <div className={styles.heroSkeleton} />
        <div className={styles.metricsLoading}>
          {[1, 2, 3, 4].map((id) => (
            <div key={id} className={styles.metricSkeleton} />
          ))}
        </div>
        <span className="sr-only">{t('loading')}</span>
      </div>
    );
  }
  if (!view || !options.views.includes(view)) return <Alert variant="warning">{t('denied')}</Alert>;

  const ActiveIcon = VIEW_ICONS[view];

  return (
    <div className={`sc-page-enter ${styles.workspace}`}>
      <header className={styles.heroBanner}>
        <div className={styles.heroBackdrop} aria-hidden="true" />
        <div className={styles.heroContent}>
          <div className={styles.heroTopRow}>
            <div className={styles.heroTitle}>
              <div className={styles.heroKicker}>
                <span className={styles.heroLiveDot} aria-hidden="true" />
                <ActiveIcon size={13} strokeWidth={2} aria-hidden="true" />
                <span>{t('eyebrow')}</span>
              </div>
              <h1>{t('views.' + view)}</h1>
              <p>
                {t.has('viewSubtitles.' + view)
                  ? t('viewSubtitles.' + view)
                  : initialView
                    ? t('subtitle')
                    : t('dashboardSubtitle')}
              </p>
            </div>
            <div className={styles.heroMetaPills}>
              <span className={styles.scopePill}>
                <ShieldCheck size={14} aria-hidden="true" />
                {t('scoped')}
              </span>
              {options.warehouses.length > 0 && (
                <span className={styles.scopePillMuted}>
                  <Warehouse size={14} aria-hidden="true" />
                  {options.warehouses.length === 1
                    ? options.warehouses[0]?.name
                    : `${options.warehouses.length} · ${t('warehouse')}`}
                </span>
              )}
            </div>
          </div>

          {!initialView && options.views.length > 1 && (
            <div className={styles.heroTabsWrap}>
              <Tabs
                label={t('viewLabel')}
                variant="pills"
                className={styles.reportTabs}
                activeId={view}
                tabs={options.views.map((id) => {
                  const Icon = VIEW_ICONS[id];
                  return {
                    id,
                    label: t('views.' + id),
                    icon: <Icon size={15} strokeWidth={1.8} aria-hidden="true" />,
                  };
                })}
                onChange={(id) => {
                  const result = reportKindSchema.safeParse(id);
                  if (result.success && options.views.includes(result.data)) {
                    const next = new URLSearchParams(searchParams);
                    next.set('view', result.data);
                    setSearchParams(next);
                  }
                }}
              />
            </div>
          )}
        </div>
      </header>
      <ReportPanel key={view} view={view} options={options} />
    </div>
  );
}

function ReportPanel({ view, options }: { view: ReportKind; options: ReportOptions }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const dateText = useTranslations('DateValidation');
  const today = vietnamToday();
  const defaults: ReportFilters = {
    from: new Date(Date.parse(today) - 29 * DAY_MS).toISOString().slice(0, 10),
    to: today,
    warehouseId: options.warehouseRequiredViews.includes(view)
      ? (options.warehouses[0]?.id ?? '')
      : '',
    actorId: '',
    action: '',
    entityId: '',
    kind: '',
  };
  const form = useForm<ReportFilters>({
    resolver: zodResolver(reportFilterSchema),
    defaultValues: defaults,
  });
  const [filters, setFilters] = useState(defaults);
  const [revision, setRevision] = useState(0);
  const [cursor, setCursor] = useState<string | undefined>();
  const [next, setNext] = useState<string | null>(null);
  const [back, setBack] = useState<(string | undefined)[]>([]);
  const [data, setData] = useState<ReportView | null>(null);
  const [rows, setRows] = useState<(AuditRow | TechnicalRow)[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isFiltersExpanded, setFiltersExpanded] = useState(false);
  const filterId = useId();
  const filterToggle = useRef<HTMLButtonElement>(null);
  const isLog = view === 'audit' || view === 'logs';
  const needsWarehouse = options.warehouseRequiredViews.includes(view);
  const selectedWarehouse = options.warehouses.find(
    (warehouse) => warehouse.id === filters.warehouseId,
  );

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError(false);
    setData(null);
    setRows([]);
    setNext(null);
    if (needsWarehouse && !filters.warehouseId) {
      setLoading(false);
      return () => abort.abort();
    }
    if (view === 'audit' || view === 'logs') {
      void reportApi
        .logs(view, filters, cursor, abort.signal)
        .then((value) => {
          if (!abort.signal.aborted) {
            setRows(value.items);
            setNext(value.pagination.nextCursor);
          }
        })
        .catch(() => {
          if (!abort.signal.aborted) setError(true);
        })
        .finally(() => {
          if (!abort.signal.aborted) setLoading(false);
        });
    } else {
      void reportApi
        .read(view, filters, abort.signal)
        .then((value) => {
          if (!abort.signal.aborted) setData(value);
        })
        .catch(() => {
          if (!abort.signal.aborted) setError(true);
        })
        .finally(() => {
          if (!abort.signal.aborted) setLoading(false);
        });
    }
    return () => abort.abort();
  }, [view, filters, revision, cursor, needsWarehouse]);

  const applyDatePreset = (preset: '7d' | '30d' | 'month') => {
    const end = today;
    const start =
      preset === '7d'
        ? new Date(Date.parse(today) - 6 * DAY_MS).toISOString().slice(0, 10)
        : preset === '30d'
          ? new Date(Date.parse(today) - 29 * DAY_MS).toISOString().slice(0, 10)
          : `${today.slice(0, 8)}01`;
    form.setValue('from', start, { shouldValidate: true });
    form.setValue('to', end, { shouldValidate: true });
    const nextFilters = { ...form.getValues(), from: start, to: end };
    setCursor(undefined);
    setBack([]);
    setFilters(nextFilters);
    setRevision((value) => value + 1);
  };

  const applyWarehouseQuickChange = (warehouseId: string) => {
    form.setValue('warehouseId', warehouseId, { shouldValidate: true });
    const nextFilters = { ...form.getValues(), warehouseId };
    setCursor(undefined);
    setBack([]);
    setFilters(nextFilters);
    setRevision((value) => value + 1);
  };

  const datePresets: { id: '7d' | '30d' | 'month'; from: string; label: string }[] = [
    {
      id: '7d',
      from: new Date(Date.parse(today) - 6 * DAY_MS).toISOString().slice(0, 10),
      label: t('presets.last7Days'),
    },
    {
      id: '30d',
      from: new Date(Date.parse(today) - 29 * DAY_MS).toISOString().slice(0, 10),
      label: t('presets.last30Days'),
    },
    {
      id: 'month',
      from: `${today.slice(0, 8)}01`,
      label: t('presets.thisMonth'),
    },
  ];

  const queueSections =
    data && view === 'health'
      ? data.sections.filter((section) => section.id.startsWith('queue:'))
      : [];
  const evidenceSections =
    data && view === 'health' ? data.sections.filter((section) => section.evidence) : [];

  const queueColumns: StackedBarColumn[] = queueSections.map((section) => {
    const name = section.id.slice(6);
    const segments = QUEUE_METRIC_KEYS.map(({ key, tone }) => {
      const value = section.metrics.find((metric) => metric.key === key)?.value ?? '0';
      return {
        key,
        label: t('metrics.' + key),
        value: /^\d+$/.test(value) ? value : '0',
        tone,
      };
    });
    const total = segments.reduce((sum, seg) => sum + BigInt(seg.value), BigInt(0)).toString();
    return {
      id: section.id,
      label: name,
      shortLabel: name,
      total,
      segments,
    };
  });

  return (
    <div className={styles.panel}>
      <Card padding="none" className={styles.toolbar}>
        <div className={styles.toolbarRow}>
          <div className={styles.reportContext}>
            {view !== 'health' && (
              <div className={styles.periodChip}>
                <span className={styles.periodIcon}>
                  <CalendarDays size={14} strokeWidth={2} aria-hidden="true" />
                </span>
                <span className={styles.dateRange}>
                  {formatReportDate(filters.from, locale)} – {formatReportDate(filters.to, locale)}
                </span>
              </div>
            )}
            {view !== 'health' && view !== 'audit' && options.warehouses.length > 0 && (
              <div className={styles.warehouseChipWrap}>
                <Warehouse size={14} strokeWidth={2} aria-hidden="true" />
                {options.warehouses.length > 1 ? (
                  <>
                    <select
                      aria-label={t('warehouse')}
                      className={styles.warehouseSelect}
                      value={filters.warehouseId}
                      disabled={loading}
                      onChange={(event) => applyWarehouseQuickChange(event.target.value)}
                    >
                      {!needsWarehouse && <option value="">{t('allWarehouses')}</option>}
                      {options.warehouses.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.code} · {row.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={13}
                      strokeWidth={2.2}
                      className={styles.warehouseChevron}
                      aria-hidden="true"
                    />
                  </>
                ) : (
                  <span className={styles.warehouseStaticText}>
                    {selectedWarehouse
                      ? `${selectedWarehouse.code} · ${selectedWarehouse.name}`
                      : t('allWarehouses')}
                  </span>
                )}
              </div>
            )}
            <span
              className={styles.updatedAt}
              title={
                data
                  ? `${new Date(data.generatedAt).toLocaleString(
                      locale === 'vi' ? 'vi-VN' : 'en-US',
                      { timeZone: 'Asia/Ho_Chi_Minh' },
                    )} · UTC+7`
                  : t('businessTime')
              }
            >
              <span className={styles.updatedLiveDot} aria-hidden="true" />
              {data
                ? t('updatedCompact', {
                    time: new Date(data.generatedAt).toLocaleTimeString(
                      locale === 'vi' ? 'vi-VN' : 'en-US',
                      {
                        timeZone: 'Asia/Ho_Chi_Minh',
                        hour: '2-digit',
                        minute: '2-digit',
                      },
                    ),
                  })
                : t('businessTime')}
            </span>
          </div>
          <div className={styles.toolbarActions}>
            {view !== 'health' && (
              <div className={styles.presets}>
                {datePresets.map((preset) => {
                  const isActive = filters.from === preset.from && filters.to === today;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={loading}
                      aria-pressed={isActive}
                      onClick={() => applyDatePreset(preset.id)}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}
            <div className={styles.toolbarButtons}>
              {view !== 'health' && (
                <Button
                  ref={filterToggle}
                  variant="outline"
                  size="sm"
                  aria-expanded={isFiltersExpanded}
                  aria-controls={filterId}
                  onClick={() => setFiltersExpanded((value) => !value)}
                >
                  <Filter size={15} aria-hidden="true" />
                  {t('filterTitle')}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={loading}
                onClick={() => setRevision((value) => value + 1)}
              >
                <RefreshCw
                  size={14}
                  aria-hidden="true"
                  className={loading ? 'animate-spin' : undefined}
                />
                {t('refresh')}
              </Button>
            </div>
          </div>
        </div>
        {view !== 'health' && (
          <form
            id={filterId}
            data-expanded={isFiltersExpanded}
            onSubmit={form.handleSubmit(
              (value) => {
                setFiltersExpanded(false);
                filterToggle.current?.focus();
                setCursor(undefined);
                setBack([]);
                setFilters(value);
                setRevision((prev) => prev + 1);
              },
              () => notifyInvalidForm(),
            )}
            className={styles.filterForm}
          >
            <Input
              type="date"
              label={t('from')}
              {...form.register('from', { deps: ['to'] })}
              error={form.formState.errors.from ? dateText('reportDate') : undefined}
            />
            <Input
              type="date"
              label={t('to')}
              {...form.register('to')}
              error={
                form.formState.errors.to
                  ? form.formState.errors.to.message === 'range'
                    ? t('invalidRange')
                    : dateText('reportDate')
                  : undefined
              }
            />
            {view !== 'audit' && (
              <Select
                label={t('warehouse')}
                placeholder={needsWarehouse ? t('chooseWarehouse') : t('allWarehouses')}
                isPlaceholderDisabled={needsWarehouse}
                {...form.register('warehouseId')}
                error={form.formState.errors?.warehouseId?.message}
                options={[
                  ...options.warehouses.map((row) => ({
                    value: row.id,
                    label: `${row.code} · ${row.name}`,
                  })),
                ]}
              />
            )}
            {isLog && (
              <Input
                label={t('actor')}
                {...form.register('actorId')}
                error={form.formState.errors.actorId ? t('invalidId') : undefined}
              />
            )}
            {view === 'audit' && (
              <>
                <Input
                  label={t('action')}
                  {...form.register('action')}
                  error={form.formState.errors.action ? t('invalidFilter') : undefined}
                />
                <Input
                  label={t('entity')}
                  {...form.register('entityId')}
                  error={form.formState.errors.entityId ? t('invalidId') : undefined}
                />
              </>
            )}
            {view === 'logs' && (
              <Select
                label={t('kind')}
                placeholder={t('allKinds')}
                isPlaceholderDisabled={false}
                {...form.register('kind')}
                error={form.formState.errors?.kind?.message}
                options={[
                  { value: 'API', label: t('api') },
                  { value: 'SCAN', label: t('scan') },
                ]}
              />
            )}
            <Button type="submit" disabled={loading}>
              <Filter size={15} aria-hidden="true" />
              {t('apply')}
            </Button>
          </form>
        )}
      </Card>

      {needsWarehouse && !filters.warehouseId && (
        <Alert variant="warning">{t('chooseWarehouse')}</Alert>
      )}
      {error && (
        <Alert variant="error">
          {t('loadError')}{' '}
          <Button variant="outline" size="sm" onClick={() => setRevision((value) => value + 1)}>
            {t('retry')}
          </Button>
        </Alert>
      )}
      {loading && (
        <div role="status" className={styles.loadingStack}>
          <div className={styles.metricsLoading}>
            {[1, 2, 3, 4].map((id) => (
              <div key={id} className={styles.metricSkeleton} />
            ))}
          </div>
          <div className={styles.chartsLoading}>
            <div className={styles.chartSkeleton} />
            <div className={styles.chartSkeleton} />
          </div>
          <span className="sr-only">{t('loading')}</span>
        </div>
      )}

      {!loading &&
        !error &&
        data &&
        (data.sandboxPreview ? (
          <>
            <Alert variant="warning">{t('carrierSandboxPreview')}</Alert>
            <ReportVisuals report={{ ...data, sections: [data.sandboxPreview] }} />
          </>
        ) : (
          <ReportVisuals report={data} />
        ))}

      {!loading && !error && data && view === 'health' && (
        <>
          {queueColumns.length > 0 && (
            <StackedBarChart
              title={t('queueChartTitle')}
              subtitle={t('queueChartSubtitle')}
              badge={`${queueColumns.length} · ${t('metrics.queues')}`}
              icon={<Layers size={18} aria-hidden="true" />}
              columns={queueColumns}
              legend={QUEUE_METRIC_KEYS.map(({ key, tone }) => ({
                key,
                label: t('metrics.' + key),
                tone,
              }))}
              emptyLabel={t('empty')}
            />
          )}

          {queueSections.length > 0 && (
            <div className={styles.queueGrid}>
              {queueSections.map((section) => (
                <Card key={section.id} padding="none" className={styles.queueCard}>
                  <div className={styles.queueCardHead}>
                    <span className={styles.headingIcon}>
                      <Layers size={16} aria-hidden="true" />
                    </span>
                    <h3 className={styles.queueCardTitle}>{section.id.slice(6)}</h3>
                  </div>
                  <div className={styles.queueMetricsRow}>
                    {section.metrics.map((metric) => (
                      <div
                        key={metric.key}
                        className={styles.queueMetricChip}
                        data-tone={reportTone(metric.key)}
                      >
                        <span>{t(`metrics.${metric.key}`)}</span>
                        <strong>
                          <AnimatedNumber value={metric.value} duration={760} />
                        </strong>
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {evidenceSections.length > 0 && (
            <div className={styles.evidenceGrid}>
              {evidenceSections.map((section) => (
                <Card key={section.id} padding="none" className={styles.chartCard}>
                  <div className={styles.chartCardHeader}>
                    <div className={styles.chartHeadingGroup}>
                      <span className={styles.headingIcon}>
                        <Activity size={17} aria-hidden="true" />
                      </span>
                      <div className={styles.chartHeadingCopy}>
                        <h2>
                          {t.has('sections.' + section.id)
                            ? t('sections.' + section.id)
                            : t('failureEvidence')}
                        </h2>
                        <p>{t('failureNote')}</p>
                      </div>
                    </div>
                    <Badge
                      status={
                        section.evidence && section.evidence.length > 0 ? 'warning' : 'success'
                      }
                      label={String(section.evidence?.length ?? 0)}
                    />
                  </div>
                  <div className={styles.chartCardBody}>
                    {!section.evidence?.length ? (
                      <p className={styles.feeEmpty}>{t('empty')}</p>
                    ) : (
                      <div className={styles.evidenceList}>
                        {section.evidence.map((item) => {
                          const stateTone = reportTone(item.state);
                          return (
                            <details key={item.id} className={styles.evidenceItem}>
                              <summary className={styles.evidenceSummary}>
                                <Badge
                                  status={badgeStatusForTone(stateTone)}
                                  label={
                                    t.has('groups.' + item.state)
                                      ? t('groups.' + item.state)
                                      : item.state
                                  }
                                />
                                <span className={styles.evidenceAttempts}>
                                  {t('attempts')}: <b>{item.attempts}</b>
                                </span>
                                <span className={styles.evidenceTimestamp}>
                                  {new Date(item.at).toLocaleString(
                                    locale === 'vi' ? 'vi-VN' : 'en-US',
                                    { timeZone: 'Asia/Ho_Chi_Minh' },
                                  )}
                                </span>
                              </summary>
                              <dl className={styles.evidenceDrawer}>
                                <div>
                                  <dt>{t('businessReference')}</dt>
                                  <dd>{item.businessId}</dd>
                                </div>
                                <div>
                                  <dt>{t('evidence')}</dt>
                                  <dd>
                                    {item.source} / {item.id}
                                  </dd>
                                </div>
                                <div>
                                  <dt>{t('recordedAt')}</dt>
                                  <dd>
                                    {new Date(item.at).toLocaleString(
                                      locale === 'vi' ? 'vi-VN' : 'en-US',
                                      { timeZone: 'Asia/Ho_Chi_Minh' },
                                    )}
                                  </dd>
                                </div>
                                {item.nextAttemptAt && (
                                  <div>
                                    <dt>{t('nextAttempt')}</dt>
                                    <dd>
                                      {new Date(item.nextAttemptAt).toLocaleString(
                                        locale === 'vi' ? 'vi-VN' : 'en-US',
                                        { timeZone: 'Asia/Ho_Chi_Minh' },
                                      )}
                                    </dd>
                                  </div>
                                )}
                              </dl>
                            </details>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {!loading && !error && isLog && (
        <Card padding="none" className={styles.chartCard}>
          <div className={styles.chartCardHeader}>
            <div className={styles.chartHeadingGroup}>
              <span className={styles.headingIcon}>
                {view === 'audit' ? (
                  <ShieldCheck size={18} aria-hidden="true" />
                ) : (
                  <BarChart3 size={18} aria-hidden="true" />
                )}
              </span>
              <div className={styles.chartHeadingCopy}>
                <h2>{t(view === 'audit' ? 'auditTitle' : 'attemptTitle')}</h2>
                <p>{t(view === 'audit' ? 'auditNote' : 'technicalNote')}</p>
              </div>
            </div>
            <Badge status="default" label={t('readOnly')} />
          </div>

          <div className={styles.chartCardBody}>
            {!rows.length ? (
              <div className={styles.emptyChart}>
                <Activity size={26} strokeWidth={1.3} aria-hidden="true" />
                <p>{t('empty')}</p>
              </div>
            ) : (
              <div className={styles.logTimeline}>
                {rows.map((row) => (
                  <div key={row.id} className={styles.logItem}>
                    <div className={styles.logItemTop}>
                      <div className={styles.logTitleGroup}>
                        {'action' in row ? (
                          <>
                            <Badge status="info" label={row.entityType} />
                            <span className={styles.logActionName}>{row.action}</span>
                          </>
                        ) : (
                          <>
                            <Badge status="default" label={row.kind} />
                            <Badge
                              status={statusCodeBadge(row.statusCode)}
                              label={String(row.statusCode)}
                            />
                            <span className={styles.logRouteText}>
                              <strong>{row.method}</strong> {row.route}
                            </span>
                            <span className={styles.logLatencyPill}>{row.durationMs} ms</span>
                          </>
                        )}
                      </div>
                      <span className={styles.logTime}>
                        {new Date('at' in row ? row.at : row.createdAt).toLocaleString(
                          locale === 'vi' ? 'vi-VN' : 'en-US',
                          {
                            timeZone: 'Asia/Ho_Chi_Minh',
                          },
                        )}
                      </span>
                    </div>

                    <details className={styles.logDetails}>
                      <summary>{t('evidence')}</summary>
                      <dl className={styles.evidenceDrawer}>
                        <div>
                          <dt>{t('actor')}</dt>
                          <dd>{row.actorId ?? '—'}</dd>
                        </div>
                        <div>
                          <dt>{t('correlation')}</dt>
                          <dd>{row.correlationId ?? '—'}</dd>
                        </div>
                        {'changes' in row ? (
                          <>
                            <div>
                              <dt>{row.entityType}</dt>
                              <dd>{row.entityId}</dd>
                            </div>
                            {row.changes.map((change) => (
                              <div key={change.field} className={styles.logChangeRow}>
                                <dt>{change.field}</dt>
                                <dd className={styles.logDiffValues}>
                                  <span className={styles.logDiffBefore}>
                                    <ArrowDownLeft size={12} aria-hidden="true" />
                                    {change.before ?? '—'}
                                  </span>
                                  <span>→</span>
                                  <span className={styles.logDiffAfter}>{change.after ?? '—'}</span>
                                </dd>
                              </div>
                            ))}
                          </>
                        ) : (
                          <div>
                            <dt>{t('kind')}</dt>
                            <dd>
                              {row.statusCode} · {row.durationMs} ms ·{' '}
                              {t(`outcomes.${row.outcome}`)}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </details>
                  </div>
                ))}
              </div>
            )}

            <div className={styles.logPagination}>
              <Button
                size="sm"
                variant="outline"
                disabled={loading || !back.length}
                onClick={() => {
                  setCursor(back.at(-1));
                  setBack((value) => value.slice(0, -1));
                }}
              >
                {t('previous')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={loading || !next}
                onClick={() => {
                  setBack((value) => [...value, cursor]);
                  setCursor(next ?? undefined);
                }}
              >
                {t('next')}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
