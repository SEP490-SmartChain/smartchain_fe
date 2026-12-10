import { useId, useState } from 'react';

import { Link } from 'react-router-dom';

import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Layers,
  Package,
  Percent,
  ShieldCheck,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Badge, Card } from '@/components/Common';

import {
  AnimatedNumber,
  DonutChartCard,
  GroupedBarChart,
  HorizontalFunnelChart,
  RadialRingGauge,
  StackedBarChart,
  VerticalBarChart,
  type FunnelBarItem,
  type GroupedBarCluster,
  type StackedBarColumn,
  type VerticalBarItem,
} from './ReportCharts';
import styles from './ReportVisuals.module.css';
import {
  barPercent,
  carrierBreakdown,
  formatCompactReportValue,
  formatReportDate,
  formatReportValue,
  headlineMetrics,
  metricContextKey,
  orderGroups,
  reportTone,
  sharePercent,
} from '../lib/reportPresentation';

import type { ReportView } from '../schemas/reportSchema';

type Section = ReportView['sections'][number];
type Metric = Section['metrics'][number];

const ICONS = [Package, Boxes, BarChart3, CircleDollarSign];

const METRIC_ICONS = {
  parcels: Package,
  delivered: CheckCircle2,
  deliveryRate: Percent,
  inProgress: Truck,
  orders: Package,
  onHand: Boxes,
  physicalFree: Boxes,
  reserved: Layers,
  quarantined: ShieldCheck,
  nearExpiry: Clock3,
  expired: Clock3,
  unmapped: Layers,
  receivedUnits: Boxes,
  pickedUnits: Package,
  pickedParcels: Package,
  handedParcels: Truck,
  backlog: Clock3,
  handoverHours: Clock3,
  onTimeHandover: CheckCircle2,
  serviceFees: CircleDollarSign,
  sellerFreight: Truck,
  actualMargin: TrendingUp,
  reconciledCoverage: ShieldCheck,
  activeWorkers: Activity,
  redisLatency: Activity,
  outboxFailed: ShieldCheck,
  outboxRetrying: Clock3,
  recordedDlq: Activity,
  databaseRead: ShieldCheck,
  recordedLoss: TrendingUp,
};

const STOCK_CHART_KEYS = [
  'onHand',
  'physicalFree',
  'reserved',
  'quarantined',
  'nearExpiry',
  'expired',
  'unmapped',
] as const;

function metricIcon(key: string, index: number) {
  return Object.prototype.hasOwnProperty.call(METRIC_ICONS, key)
    ? METRIC_ICONS[key as keyof typeof METRIC_ICONS]
    : (ICONS[index % ICONS.length] ?? BarChart3);
}

function sortByBigIntDesc<T extends { value: string }>(items: readonly T[]): T[] {
  return [...items].sort((left, right) => {
    if (!/^-?\d+$/.test(left.value) || !/^-?\d+$/.test(right.value)) return 0;
    const diff = BigInt(right.value) - BigInt(left.value);
    return diff > BigInt(0) ? 1 : diff < BigInt(0) ? -1 : 0;
  });
}

export function ReportVisuals({ report }: { report: ReportView }) {
  const t = useTranslations('Reports');
  const locale = useLocale();

  const headlines = headlineMetrics(report);
  const trends = report.sections.filter((section) => section.series?.length);
  const financeFees =
    report.kind === 'finance' ? report.sections.find(({ id }) => id === 'fees') : undefined;
  const groups = report.sections.filter(
    (section) => section.groups !== undefined && section !== financeFees,
  );
  const carrierSection =
    report.kind === 'carriers' ? groups.find((section) => section.id === 'carriers') : undefined;
  const carriers = carrierSection ? carrierBreakdown(carrierSection.groups ?? []) : null;
  const freightSection =
    report.kind === 'finance'
      ? report.sections.find((section) => section.id === 'freight')
      : undefined;
  const stockSection =
    report.kind === 'warehouse' || report.kind === 'inventory'
      ? report.sections.find((section) => section.id === 'stock')
      : undefined;
  const warehouseSection =
    report.kind === 'warehouse'
      ? report.sections.find((section) => section.id === 'warehouse')
      : undefined;
  const slaSection =
    report.kind === 'warehouse'
      ? report.sections.find((section) => section.id === 'sla')
      : undefined;
  const ageingSection =
    report.kind === 'inventory'
      ? report.sections.find((section) => section.id === 'ageing')
      : undefined;

  const allMetrics = report.sections.flatMap((section) => section.metrics);
  const freightCohort = allMetrics.find((metric) => metric.key === 'freightCohort');

  const label = (key: string) => (t.has('metrics.' + key) ? t('metrics.' + key) : t('metric'));
  const shortMetricLabel = (key: string) =>
    t.has('shortMetrics.' + key) ? t('shortMetrics.' + key) : label(key);
  const groupLabel = (key: string) => (t.has('groups.' + key) ? t('groups.' + key) : key);
  const format = (value: string | null, unit?: string) => formatReportValue(value, locale, unit);

  if (report.sections.length === 0) {
    return (
      <Card>
        <EmptyChart />
      </Card>
    );
  }

  const stockBarItems: VerticalBarItem[] = stockSection
    ? STOCK_CHART_KEYS.flatMap((key) => {
        const found = stockSection.metrics.find((metric) => metric.key === key);
        if (!found || found.value === null) return [];
        return [
          {
            key: found.key,
            label: label(found.key),
            shortLabel: shortMetricLabel(found.key),
            value: found.value,
            tone: reportTone(found.key),
          },
        ];
      })
    : [];

  const carrierStackedColumns: StackedBarColumn[] = carriers
    ? carriers.carriers.map((carrier, index) => {
        const num = String(index + 1).padStart(2, '0');
        return {
          id: carrier.id,
          label: t('carrierLabel', { number: num }),
          shortLabel: t('carrierShortLabel', { number: num }),
          total: carrier.total.toString(),
          segments: carrier.groups.map((group, groupIdx) => ({
            key: group.key,
            label: groupLabel(group.key),
            value: group.value,
            tone: reportTone(group.key, groupIdx),
          })),
        };
      })
    : [];

  const carrierFunnelItems: FunnelBarItem[] = carriers
    ? sortByBigIntDesc(
        carriers.carriers.map((carrier, index) => ({
          key: carrier.id,
          label: t('carrierLabel', { number: String(index + 1).padStart(2, '0') }),
          value: carrier.total.toString(),
        })),
      ).map((item, idx) => ({
        ...item,
        highlight: idx === 0,
      }))
    : [];

  const carrierLegend = carriers
    ? carriers.groups.map((group, index) => ({
        key: group.key,
        label: groupLabel(group.key),
        tone: reportTone(group.key, index),
      }))
    : [];

  const warehouseFunnelItems: FunnelBarItem[] = warehouseSection
    ? sortByBigIntDesc(orderGroups(warehouseSection.groups ?? [])).map((group, index) => ({
        key: group.key,
        label: groupLabel(group.key),
        value: group.value,
        highlight: index === 0,
      }))
    : [];

  const ageingFunnelItems: FunnelBarItem[] = ageingSection
    ? (ageingSection.groups ?? []).map((group, index) => ({
        key: group.key,
        label: groupLabel(group.key),
        value: group.value,
        highlight: index === 0,
      }))
    : [];

  const dispatchHealth =
    report.kind === 'health'
      ? groups.find((section) => section.id === 'dispatchErrors')
      : undefined;
  const jobsHealth =
    report.kind === 'health' ? groups.find((section) => section.id === 'recordedJobs') : undefined;

  return (
    <div className={styles.panel}>
      {/* TOP SPOTLIGHT KPI CARDS */}
      {headlines.length > 0 && (
        <div className={styles.metrics} data-count={headlines.length}>
          {headlines.map((metric, index) => {
            const metricText = format(
              metric.value,
              metric.unit === 'VND' ? undefined : metric.unit,
            );
            const Icon = metricIcon(metric.key, index);
            const tone = metric.value?.startsWith('-') ? 'red' : reportTone(metric.key, index);
            const showCohortDenominator =
              metric.key === 'reconciledCoverage' &&
              metric.value !== null &&
              freightCohort?.value !== null &&
              freightCohort?.value !== undefined &&
              Number(freightCohort.value) > 0;
            const cohortPercent = showCohortDenominator
              ? Math.min(
                  100,
                  Math.round((Number(metric.value) / Number(freightCohort.value)) * 100),
                )
              : null;
            const showDeliveryGauge =
              metric.key === 'deliveryRate' &&
              metric.value !== null &&
              Number.isFinite(Number(metric.value));

            return (
              <div
                key={metric.key}
                className={`sc-card-enter ${styles.metric}`}
                style={{ '--sc-delay': index } as React.CSSProperties}
                data-tone={tone}
              >
                <div className={styles.metricTop}>
                  <span className={styles.metricIcon}>
                    <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className={styles.metricLabel}>{label(metric.key)}</span>
                  {metric.href && (
                    <Link
                      to={metric.href}
                      aria-label={label(metric.key) + ' · ' + t('details')}
                      className={styles.metricLink}
                    >
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>

                <div className={styles.metricBodyRow}>
                  <div className={styles.metricBottom}>
                    <strong className={styles.metricValue} data-long={metricText.length >= 10}>
                      <AnimatedNumber
                        key={`${metric.key}:${metric.value ?? 'null'}`}
                        value={metric.value}
                        unit={metric.unit === 'VND' ? undefined : metric.unit}
                        duration={860}
                        delay={index * 70}
                      />
                    </strong>
                    {showCohortDenominator && (
                      <span className={styles.metricUnit}>
                        / <AnimatedNumber value={freightCohort.value} duration={860} delay={210} />
                      </span>
                    )}
                    {metric.unit !== 'count' && metric.unit !== 'percent' && (
                      <span className={styles.metricUnit}>
                        {metric.unit === 'VND' ? 'VND' : t('units.' + metric.unit)}
                      </span>
                    )}
                  </div>
                  {showDeliveryGauge && (
                    <RadialRingGauge
                      percent={Number(metric.value)}
                      label={label(metric.key)}
                      size={54}
                      tone="emerald"
                    />
                  )}
                </div>

                {cohortPercent !== null && (
                  <div className={styles.metricMiniTrack} aria-hidden="true">
                    <span style={{ width: `${cohortPercent}%` }} />
                  </div>
                )}

                <div className={styles.metricContextRow}>
                  <span className={styles.metricContext}>
                    {cohortPercent !== null
                      ? t('reconciledRatio', { percent: cohortPercent })
                      : t(metricContextKey(metric, report.kind))}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADMIN: FINANCE — Signature Donut + Horizontal Pill Funnel + Grouped Spin-In Column Chart */}
      {freightSection && (
        <FinanceDashboardVisuals freightSection={freightSection} feeSection={financeFees} />
      )}

      {/* ADMIN: CARRIERS — Signature Donut + Carrier Pill Funnel + Stacked Spin-In Columns + Cards */}
      {carriers && (
        <>
          <div className={styles.signaturePair}>
            <DonutChartCard
              title={t('parcelDistribution')}
              subtitle={t('parcelStatusSubtitle')}
              items={carriers.groups.map((group, index) => ({
                key: group.key,
                label: groupLabel(group.key),
                value: group.value,
                tone: reportTone(group.key, index),
              }))}
              emptyLabel={t('empty')}
            />
            <HorizontalFunnelChart
              title={t('carrierPerformance')}
              subtitle={t('carrierCohortNote')}
              badge={`${carriers.carriers.length} · ${t('network')}`}
              items={carrierFunnelItems}
              emptyLabel={t('empty')}
            />
          </div>

          <StackedBarChart
            title={t('carrierVolumeComparison')}
            subtitle={t('carrierVolumeSubtitle')}
            badge={t('selectedPeriod')}
            icon={<Truck size={18} aria-hidden="true" />}
            columns={carrierStackedColumns}
            legend={carrierLegend}
            emptyLabel={t('empty')}
            unitSuffix={t('parcelsUnit')}
          />

          <Card padding="none" className={styles.glassCard}>
            <div className={styles.cleanCardHeader}>
              <div className={styles.cleanCardHeaderCopy}>
                <h2>{t('carrierPerformance')}</h2>
                <p>{t('carrierCohortNote')}</p>
              </div>
              <Badge status="default" label={`${carriers.carriers.length} · ${t('network')}`} />
            </div>
            <div className={styles.chartCardBody}>
              {!carriers.carriers.length ? (
                <EmptyChart />
              ) : (
                <div className={styles.carrierGrid}>
                  {carriers.carriers.map((carrier, index) => (
                    <div key={carrier.id} className={styles.carrierCard}>
                      <div className={styles.carrierTitle}>
                        <span className={styles.carrierAvatar}>
                          <Truck size={18} aria-hidden="true" />
                        </span>
                        <div className={styles.carrierTitleCopy}>
                          <h3>
                            {t('carrierLabel', {
                              number: String(index + 1).padStart(2, '0'),
                            })}
                          </h3>
                          <details className={styles.reference}>
                            <summary>{t('carrierReference')}</summary>
                            <code>{carrier.id}</code>
                          </details>
                        </div>
                        <div className={styles.carrierCountPill}>
                          <strong>
                            <AnimatedNumber
                              value={carrier.total.toString()}
                              duration={780}
                              delay={index * 60}
                            />
                          </strong>
                          <small>{t('parcelsUnit')}</small>
                        </div>
                      </div>
                      <div className={styles.stackedBar} aria-hidden="true">
                        {carrier.groups.map((group, i) => (
                          <span
                            key={group.key}
                            data-tone={reportTone(group.key, i)}
                            style={{
                              width: barPercent(group.value, carrier.total) + '%',
                            }}
                          />
                        ))}
                      </div>
                      <div className={styles.carrierStates}>
                        {carrier.groups.map((group, i) => (
                          <span key={group.key} data-tone={reportTone(group.key, i)}>
                            <i />
                            {groupLabel(group.key)}
                            <b>
                              <AnimatedNumber
                                value={group.value}
                                duration={700}
                                delay={index * 50 + i * 35}
                              />
                            </b>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </>
      )}

      {/* WAREHOUSE MANAGER: WAREHOUSE OPERATIONS */}
      {report.kind === 'warehouse' && warehouseSection && (
        <>
          <div className={styles.signaturePair}>
            <DonutChartCard
              title={t('parcelDistribution')}
              subtitle={t('warehouseThroughputSubtitle')}
              items={orderGroups(warehouseSection.groups ?? []).map((group, index) => ({
                key: group.key,
                label: groupLabel(group.key),
                value: group.value,
                tone: reportTone(group.key, index),
              }))}
              emptyLabel={t('empty')}
            />
            <HorizontalFunnelChart
              title={t('warehouseThroughputTitle')}
              subtitle={t('warehouseThroughputSubtitle')}
              badge={t('selectedPeriod')}
              items={warehouseFunnelItems}
              emptyLabel={t('empty')}
            />
          </div>

          <div className={styles.bentoRow}>
            {stockSection && stockBarItems.length > 0 && (
              <VerticalBarChart
                title={t('stockOverviewChartTitle')}
                subtitle={t('stockOverviewChartSubtitle')}
                badge={t('currentStock')}
                icon={<Boxes size={18} aria-hidden="true" />}
                items={stockBarItems}
                emptyLabel={t('empty')}
                tableToggleLabel={t('viewTableData')}
              />
            )}
            <WarehouseFlowPulse
              warehouseMetrics={warehouseSection.metrics}
              slaMetrics={slaSection?.metrics ?? []}
            />
          </div>
        </>
      )}

      {/* WAREHOUSE MANAGER / OWNER: INVENTORY AGEING */}
      {report.kind === 'inventory' && ageingSection && (
        <>
          <div className={styles.signaturePair}>
            <DonutChartCard
              title={t('ageingShareTitle')}
              subtitle={t('ageingChartSubtitle')}
              items={(ageingSection.groups ?? []).map((group, index) => ({
                key: group.key,
                label: groupLabel(group.key),
                value: group.value,
                tone: reportTone(group.key, index),
              }))}
              emptyLabel={t('empty')}
            />
            <HorizontalFunnelChart
              title={t('sections.ageing')}
              subtitle={t('ageingChartSubtitle')}
              badge={t('currentStock')}
              items={ageingFunnelItems}
              emptyLabel={t('empty')}
            />
          </div>

          {stockSection && stockBarItems.length > 0 && (
            <div className={styles.bentoRow}>
              <VerticalBarChart
                title={t('stockOverviewChartTitle')}
                subtitle={t('stockOverviewChartSubtitle')}
                badge={t('currentStock')}
                icon={<Boxes size={18} aria-hidden="true" />}
                items={stockBarItems}
                emptyLabel={t('empty')}
                tableToggleLabel={t('viewTableData')}
              />
              <StockSnapshotPanel metrics={stockSection.metrics} />
            </div>
          )}
        </>
      )}

      {/* ADMIN: HEALTH — Signature Donut + Funnel + Bar Charts */}
      {report.kind === 'health' && (dispatchHealth || jobsHealth) && (
        <div className={styles.signaturePair}>
          {dispatchHealth && (
            <DonutChartCard
              title={t('sections.dispatchErrors')}
              subtitle={t('last24Hours')}
              items={orderGroups(dispatchHealth.groups ?? []).map((group, index) => ({
                key: group.key,
                label: groupLabel(group.key),
                value: group.value,
                tone: reportTone(group.key, index),
              }))}
              emptyLabel={t('empty')}
            />
          )}
          {jobsHealth && (
            <HorizontalFunnelChart
              title={t('sections.recordedJobs')}
              subtitle={t('last24Hours')}
              items={sortByBigIntDesc(orderGroups(jobsHealth.groups ?? [])).map((group, index) => ({
                key: group.key,
                label: groupLabel(group.key),
                value: group.value,
                highlight: index === 0,
              }))}
              emptyLabel={t('empty')}
            />
          )}
        </div>
      )}

      {/* SELLER (and any generic trend/group views) */}
      {report.kind !== 'carriers' &&
        report.kind !== 'warehouse' &&
        report.kind !== 'inventory' &&
        report.kind !== 'health' &&
        (trends.length > 0 || groups.length > 0) && (
          <div className={styles.bentoRow}>
            {trends.map((section) => (
              <div className={styles.wideChart} key={section.id + ':trend'}>
                <OrderTrend series={section.series ?? []} />
              </div>
            ))}
            {groups.map((section) =>
              section.id === 'fees' ? (
                <div className={styles.feeChart} key={section.id}>
                  <ServiceFeePair section={section} />
                </div>
              ) : (
                <DonutChartCard
                  key={section.id}
                  title={t.has('sections.' + section.id) ? t('sections.' + section.id) : section.id}
                  items={orderGroups(section.groups ?? []).map((group, index) => ({
                    key: group.key,
                    label: groupLabel(group.key),
                    value: group.value,
                    tone: reportTone(group.key, index),
                  }))}
                  emptyLabel={t('empty')}
                />
              ),
            )}
          </div>
        )}
    </div>
  );
}

function FinanceDashboardVisuals({
  freightSection,
  feeSection,
}: {
  freightSection: Section;
  feeSection?: Section;
}) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const amount = (key: string) =>
    freightSection.metrics.find((metric) => metric.key === key)?.value ?? null;

  const total = amount('freightCohort');
  const actualMargin = amount('actualMargin');
  const expectedMargin = amount('expectedMargin');
  const actualCount = amount('reconciledCoverage');
  const estimatedCount = amount('estimatedCoverage');

  const coverage = (count: string | null) =>
    count !== null && total !== null
      ? t('freightComparison.coverage', {
          covered: formatReportValue(count, locale),
          total: formatReportValue(total, locale),
        })
      : null;

  const feeGroups = sortByBigIntDesc(feeSection?.groups ?? []);
  const feeItems = feeGroups.map((row, index) => ({
    key: row.key,
    label: t.has('groups.' + row.key) ? t('groups.' + row.key) : row.key,
    value: row.value,
    tone: reportTone(row.key, index),
  }));

  const freightFunnelItems: FunnelBarItem[] = [
    { key: 'sellerFreight', label: t('metrics.sellerFreight'), highlight: true },
    { key: 'expectedCost', label: t('metrics.expectedCost') },
    { key: 'reconciledSellerFreight', label: t('metrics.reconciledSellerFreight') },
    { key: 'actualCost', label: t('metrics.actualCost') },
    { key: 'expectedMargin', label: t('metrics.expectedMargin') },
    { key: 'actualMargin', label: t('metrics.actualMargin') },
  ].flatMap((entry) => {
    const val = amount(entry.key);
    return val !== null && /^-?\d+$/.test(val) ? [{ ...entry, value: val }] : [];
  });

  const reconciledBars = [
    {
      key: 'reconciledSellerFreight',
      label: t('shortMetrics.sellerFreight'),
      tone: 'teal' as const,
    },
    { key: 'actualCost', label: t('freightComparison.cost'), tone: 'muted' as const },
    {
      key: 'actualMargin',
      label: t('freightComparison.margin'),
      tone: actualMargin?.startsWith('-') ? ('red' as const) : ('emerald' as const),
    },
  ].flatMap((entry) => {
    const val = amount(entry.key);
    return val !== null && /^-?\d+$/.test(val) ? [{ ...entry, value: val }] : [];
  });

  const estimatedBars = [
    { key: 'sellerFreight', label: t('shortMetrics.sellerFreight'), tone: 'teal' as const },
    { key: 'expectedCost', label: t('freightComparison.cost'), tone: 'muted' as const },
    {
      key: 'expectedMargin',
      label: t('freightComparison.margin'),
      tone: expectedMargin?.startsWith('-') ? ('red' as const) : ('emerald' as const),
    },
  ].flatMap((entry) => {
    const val = amount(entry.key);
    return val !== null && /^-?\d+$/.test(val) ? [{ ...entry, value: val }] : [];
  });

  const clusters: GroupedBarCluster[] = [
    ...(reconciledBars.length > 0
      ? [
          {
            id: 'reconciled',
            label: t('freightComparison.reconciledTitle'),
            caption: coverage(actualCount) ?? undefined,
            bars: reconciledBars,
          },
        ]
      : []),
    ...(estimatedBars.length > 0
      ? [
          {
            id: 'estimated',
            label: t('freightComparison.estimatedTitle'),
            caption: coverage(estimatedCount) ?? undefined,
            bars: estimatedBars,
          },
        ]
      : []),
  ];

  const legend = [
    { key: 'sell', label: t('shortMetrics.sellerFreight'), tone: 'teal' as const },
    { key: 'cost', label: t('freightComparison.cost'), tone: 'muted' as const },
    { key: 'margin', label: t('freightComparison.margin'), tone: 'emerald' as const },
  ];

  const reconciledSplit =
    actualCount !== null && total !== null && /^\d+$/.test(actualCount) && /^\d+$/.test(total)
      ? [
          {
            key: 'reconciled',
            label: t('reconciledLabel'),
            value: actualCount,
            tone: 'emerald' as const,
          },
          ...(BigInt(total) > BigInt(actualCount)
            ? [
                {
                  key: 'pending',
                  label: t('freightComparison.estimatedTitle'),
                  value: (BigInt(total) - BigInt(actualCount)).toString(),
                  tone: 'muted' as const,
                },
              ]
            : []),
        ]
      : [];

  return (
    <div className={styles.financeHeroStack}>
      {/* SIGNATURE PAIR: Spinning Donut (left) + Horizontal Rounded Pill Funnel (right) */}
      <div className={styles.signaturePair}>
        {feeItems.length > 0 ? (
          <DonutChartCard
            title={t('feeShareTitle')}
            subtitle={t('feeChartSubtitle')}
            items={feeItems}
            unit="VND"
            emptyLabel={t('empty')}
          />
        ) : (
          <DonutChartCard
            title={t('metrics.reconciledCoverage')}
            subtitle={t('freightComparison.kicker')}
            items={reconciledSplit}
            emptyLabel={t('empty')}
          />
        )}
        <HorizontalFunnelChart
          title={t('freightComparison.title')}
          subtitle={t('freightBarSubtitle')}
          badge={
            actualCount !== null && total !== null
              ? (coverage(actualCount) ?? undefined)
              : undefined
          }
          items={freightFunnelItems}
          unit="VND"
          emptyLabel={t('empty')}
        />
      </div>

      {/* SECOND ROW: Paired Grouped Spin-In Column Chart + Service Fees Spin-In Column Chart */}
      <div className={feeItems.length > 0 ? styles.equalGrid : styles.panel}>
        <GroupedBarChart
          title={t('freightBarTitle')}
          subtitle={t('freightBarSubtitle')}
          badge={t('selectedPeriod')}
          icon={<BarChart3 size={18} aria-hidden="true" />}
          clusters={clusters}
          legend={legend}
          unit="VND"
          emptyLabel={t('empty')}
          tableToggleLabel={t('viewTableData')}
        />

        {feeItems.length > 0 && (
          <VerticalBarChart
            title={t('sections.fees')}
            subtitle={t('feeChartSubtitle')}
            badge="VND"
            icon={<CircleDollarSign size={18} aria-hidden="true" />}
            items={feeItems}
            unit="VND"
            emptyLabel={t('empty')}
            totalLabel={t('displayedTotal')}
            showTotal
            showShare
            tableToggleLabel={t('viewTableData')}
          />
        )}
      </div>
    </div>
  );
}

function ServiceFeePair({ section }: { section: Section }) {
  const t = useTranslations('Reports');
  const sortedGroups = sortByBigIntDesc(section.groups ?? []);
  const feeItems = sortedGroups.map((row, index) => ({
    key: row.key,
    label: t.has('groups.' + row.key) ? t('groups.' + row.key) : row.key,
    value: row.value,
    tone: reportTone(row.key, index),
  }));

  return (
    <div className={styles.signaturePair}>
      <DonutChartCard
        title={t('feeShareTitle')}
        subtitle={t('feeChartSubtitle')}
        items={feeItems}
        unit="VND"
        emptyLabel={t('empty')}
      />
      <HorizontalFunnelChart
        title={t('sections.fees')}
        subtitle={t('feeChartSubtitle')}
        badge="VND"
        items={feeItems.map((item, idx) => ({ ...item, highlight: idx === 0 }))}
        unit="VND"
        emptyLabel={t('empty')}
      />
    </div>
  );
}

function WarehouseFlowPulse({
  warehouseMetrics,
  slaMetrics,
}: {
  warehouseMetrics: Metric[];
  slaMetrics: Metric[];
}) {
  const t = useTranslations('Reports');

  const find = (key: string) =>
    warehouseMetrics.find((m) => m.key === key) ?? slaMetrics.find((m) => m.key === key);

  const received = find('receivedUnits');
  const picked = find('pickedUnits');
  const pickedParcels = find('pickedParcels');
  const handedParcels = find('handedParcels');
  const backlog = find('backlog');
  const handoverHours = find('handoverHours');
  const onTimeHandover = find('onTimeHandover');

  const unitRows = [received, picked].filter((m): m is Metric => Boolean(m && m.value !== null));
  const unitMax = unitRows.reduce(
    (max, item) => (item.value && BigInt(item.value) > max ? BigInt(item.value) : max),
    BigInt(1),
  );

  const parcelRows = [pickedParcels, handedParcels, backlog].filter((m): m is Metric =>
    Boolean(m && m.value !== null),
  );
  const parcelMax = parcelRows.reduce(
    (max, item) => (item.value && BigInt(item.value) > max ? BigInt(item.value) : max),
    BigInt(1),
  );

  return (
    <Card padding="none" className={styles.glassCard}>
      <div className={styles.cleanCardHeader}>
        <div className={styles.cleanCardHeaderCopy}>
          <h2>{t('warehouseFlowTitle')}</h2>
          <p>{t('warehouseFlowSubtitle')}</p>
        </div>
      </div>

      <div className={styles.pulseCardBody}>
        {unitRows.length > 0 && (
          <div className={styles.pulseGroup}>
            <h3 className={styles.pulseGroupTitle}>{t('unitsFlowGroup')}</h3>
            <dl className={styles.pulseBars}>
              {unitRows.map((metric, idx) => (
                <div key={metric.key} data-tone={idx === 0 ? 'emerald' : 'muted'}>
                  <dt>{t('metrics.' + metric.key)}</dt>
                  <dd>
                    <AnimatedNumber value={metric.value} duration={800} delay={idx * 65} />
                  </dd>
                  <dd className={styles.breakdownTrack} aria-hidden="true">
                    <span
                      style={{
                        width: barPercent(metric.value ?? '0', unitMax) + '%',
                      }}
                    />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {parcelRows.length > 0 && (
          <div className={styles.pulseGroup}>
            <h3 className={styles.pulseGroupTitle}>{t('parcelsFlowGroup')}</h3>
            <dl className={styles.pulseBars}>
              {parcelRows.map((metric, idx) => (
                <div key={metric.key} data-tone={idx === 0 ? 'teal' : reportTone(metric.key)}>
                  <dt>{t('metrics.' + metric.key)}</dt>
                  <dd>
                    <AnimatedNumber value={metric.value} duration={800} delay={idx * 65} />
                  </dd>
                  <dd className={styles.breakdownTrack} aria-hidden="true">
                    <span
                      style={{
                        width: barPercent(metric.value ?? '0', parcelMax) + '%',
                      }}
                    />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <div className={styles.pulseGroup}>
          <h3 className={styles.pulseGroupTitle}>{t('handoverMetricsGroup')}</h3>
          <div className={styles.handoverTiles}>
            {handoverHours && (
              <div className={styles.handoverTile}>
                <span className={styles.handoverTileLabel}>{t('metrics.handoverHours')}</span>
                <strong data-unavailable={handoverHours.value === null}>
                  {handoverHours.value === null ? (
                    t('notMeasured')
                  ) : (
                    <>
                      <AnimatedNumber value={handoverHours.value} duration={820} />{' '}
                      {t('units.hours')}
                    </>
                  )}
                </strong>
              </div>
            )}
            {onTimeHandover && (
              <div className={styles.handoverTile}>
                <span className={styles.handoverTileLabel}>{t('metrics.onTimeHandover')}</span>
                <strong data-unavailable={onTimeHandover.value === null}>
                  {onTimeHandover.value === null ? (
                    t('notMeasured')
                  ) : (
                    <AnimatedNumber value={onTimeHandover.value} unit="percent" duration={820} />
                  )}
                </strong>
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function StockSnapshotPanel({ metrics }: { metrics: Metric[] }) {
  const t = useTranslations('Reports');

  const onHand = metrics.find((metric) => metric.key === 'onHand');
  const onHandTotal =
    onHand?.value && /^\d+$/.test(onHand.value) ? BigInt(onHand.value) : BigInt(0);
  const rows = STOCK_CHART_KEYS.filter((key) => key !== 'onHand').flatMap((key) => {
    const found = metrics.find((metric) => metric.key === key);
    return found ? [found] : [];
  });

  return (
    <Card padding="none" className={styles.glassCard}>
      <div className={styles.cleanCardHeader}>
        <div className={styles.cleanCardHeaderCopy}>
          <h2>{t('stockSnapshotTitle')}</h2>
          <p>{t('currentStock')}</p>
        </div>
        {onHand && (
          <div className={styles.stockAnchorBadge}>
            <span>{t('metrics.onHand')}</span>
            <strong>
              <AnimatedNumber value={onHand.value} duration={840} />
            </strong>
          </div>
        )}
      </div>

      <div className={styles.pulseCardBody}>
        <dl className={styles.pulseBars}>
          {rows.map((metric, rowIdx) => {
            const tone = reportTone(metric.key);
            const pct =
              metric.value !== null && onHandTotal > BigInt(0)
                ? sharePercent(metric.value, onHandTotal)
                : null;
            return (
              <div key={metric.key} data-tone={tone}>
                <dt className={styles.stockRowLabel}>
                  <i className={styles.legendDot} />
                  <span>{t('metrics.' + metric.key)}</span>
                </dt>
                <dd className={styles.donutLegendNums}>
                  <strong>
                    <AnimatedNumber value={metric.value} duration={780} delay={rowIdx * 50} />
                  </strong>
                  {pct !== null && <small>{pct}%</small>}
                </dd>
                <dd className={styles.breakdownTrack} aria-hidden="true">
                  <span
                    style={{
                      width:
                        metric.value !== null && onHandTotal > BigInt(0)
                          ? barPercent(metric.value, onHandTotal) + '%'
                          : '0%',
                    }}
                  />
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </Card>
  );
}

function EmptyChart() {
  const t = useTranslations('Reports');
  return (
    <div className={styles.emptyChart}>
      <BarChart3 size={28} strokeWidth={1.3} aria-hidden="true" />
      <p>{t('empty')}</p>
    </div>
  );
}

function OrderTrend({ series }: { series: { key: string; value: string }[] }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const id = useId().replace(/:/g, '');
  const [active, setActive] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<'bar' | 'area'>('bar');

  const rawMax = series.reduce(
    (value, row) => (BigInt(row.value) > value ? BigInt(row.value) : value),
    BigInt(1),
  );
  const max = ((rawMax + BigInt(2)) / BigInt(3)) * BigInt(3);
  const total = series.reduce((value, row) => value + BigInt(row.value), BigInt(0));
  const yBottom = 196;
  const yTop = 34;
  const plotHeight = yBottom - yTop;
  const leftPad = 54;
  const plotWidth = 584;
  const x = (index: number) =>
    leftPad + (series.length > 1 ? (index / (series.length - 1)) * plotWidth : plotWidth / 2);
  const y = (value: string) => yBottom - (barPercent(value, max) / 100) * plotHeight;
  const points = series.map((row, index) => x(index) + ',' + y(row.value)).join(' ');
  const selected = active === null ? undefined : series[active];
  const first = series[0];
  const middle = series.length >= 5 ? series[Math.floor(series.length / 2)] : undefined;
  const last = series.at(-1);
  const activeX = active === null ? 0 : x(active);
  const activeY = selected ? y(selected.value) : 0;
  const tooltipW = 138;
  const tooltipH = 44;
  const tooltipX = activeX + tooltipW + 14 > 646 ? activeX - tooltipW - 10 : activeX + 10;
  const tooltipY = activeY - tooltipH - 8 < 6 ? activeY + 10 : activeY - tooltipH - 8;

  const barSlot = series.length > 0 ? plotWidth / series.length : plotWidth;
  const barWidth = Math.max(6, Math.min(24, barSlot * 0.68));

  return (
    <Card padding="none" className={`${styles.glassCard} ${styles.trendCard}`}>
      <div className={styles.chartCardHeader}>
        <div className={styles.chartHeadingGroup}>
          <span className={styles.headingIcon}>
            <TrendingUp size={18} aria-hidden="true" />
          </span>
          <div className={styles.chartHeadingCopy}>
            <h2>{t('trend')}</h2>
            <p className={styles.trendHeadline}>
              <strong>
                {selected ? (
                  formatReportValue(selected.value, locale)
                ) : (
                  <AnimatedNumber value={total.toString()} duration={840} />
                )}
              </strong>{' '}
              <span>{selected ? formatReportDate(selected.key, locale) : t('ordersInPeriod')}</span>
            </p>
          </div>
        </div>
        <div className={styles.chartModeToggle} role="group" aria-label={t('trend')}>
          <button
            type="button"
            aria-pressed={chartMode === 'bar'}
            onClick={() => setChartMode('bar')}
          >
            {t('chartModeBar')}
          </button>
          <button
            type="button"
            aria-pressed={chartMode === 'area'}
            onClick={() => setChartMode('area')}
          >
            {t('chartModeArea')}
          </button>
        </div>
      </div>

      <div className={styles.chartCardBody}>
        <svg
          viewBox="0 0 660 236"
          role="img"
          aria-label={t('trend')}
          className={styles.trendPlot}
          onMouseLeave={() => setActive(null)}
        >
          <defs>
            <linearGradient id={`${id}-area`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--sc-primary)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--sc-primary)" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={`${id}-col`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--sc-accent)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--sc-primary)" stopOpacity="0.8" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((step) => {
            const gridY = yBottom - step * (plotHeight / 3);
            return (
              <g key={step}>
                <line
                  x1="54"
                  x2="638"
                  y1={gridY}
                  y2={gridY}
                  stroke={step === 0 ? 'var(--sc-border-strong)' : 'var(--sc-border-default)'}
                  strokeDasharray={step === 0 ? undefined : '4 5'}
                />
                <text x="44" y={gridY + 4} textAnchor="end" className={styles.axisLabel}>
                  {formatCompactReportValue(((max * BigInt(step)) / BigInt(3)).toString(), locale)}
                </text>
              </g>
            );
          })}

          {chartMode === 'bar' ? (
            series.map((row, index) => {
              const formattedDate = formatReportDate(row.key, locale);
              const isActive = active === index;
              const isDimmed = active !== null && !isActive;
              const centerX = leftPad + barSlot * index + barSlot / 2;
              const h = Math.max(
                row.value !== '0' ? 3 : 0,
                (barPercent(row.value, max) / 100) * plotHeight,
              );
              const yPos = yBottom - h;
              return (
                <g
                  key={row.key}
                  tabIndex={0}
                  role="img"
                  aria-label={formattedDate + ': ' + formatReportValue(row.value, locale)}
                  className={styles.barColumnGroup}
                  data-active={isActive}
                  data-dimmed={isDimmed}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  onMouseEnter={() => setActive(index)}
                >
                  <title>{formattedDate + ': ' + formatReportValue(row.value, locale)}</title>
                  <rect
                    x={leftPad + barSlot * index}
                    y={yTop}
                    width={barSlot}
                    height={plotHeight}
                    rx="6"
                    className={styles.barHoverBeam}
                  />
                  {h > 0 && (
                    <rect
                      x={centerX - barWidth / 2}
                      y={yPos}
                      width={barWidth}
                      height={h}
                      rx={Math.min(5, barWidth / 2)}
                      fill={`url(#${id}-col)`}
                    />
                  )}
                </g>
              );
            })
          ) : (
            <>
              {first && last && (
                <polygon
                  points={
                    x(0) + ',' + yBottom + ' ' + points + ' ' + x(series.length - 1) + ',' + yBottom
                  }
                  fill={`url(#${id}-area)`}
                />
              )}
              {active !== null && (
                <line
                  x1={activeX}
                  x2={activeX}
                  y1={yTop}
                  y2={yBottom}
                  stroke="var(--sc-primary)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  strokeOpacity="0.5"
                />
              )}
              <polyline
                points={points}
                fill="none"
                stroke="var(--sc-primary)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {series.map((row, index) => {
                const formattedDate = formatReportDate(row.key, locale);
                const isActive = active === index;
                return (
                  <g
                    key={row.key}
                    tabIndex={0}
                    role="img"
                    aria-label={formattedDate + ': ' + formatReportValue(row.value, locale)}
                    onFocus={() => setActive(index)}
                    onBlur={() => setActive(null)}
                    onMouseEnter={() => setActive(index)}
                  >
                    <title>{formattedDate + ': ' + formatReportValue(row.value, locale)}</title>
                    <circle cx={x(index)} cy={y(row.value)} r="12" fill="transparent" />
                    <circle
                      cx={x(index)}
                      cy={y(row.value)}
                      r={isActive ? 5 : series.length === 1 ? 4 : 0}
                      fill="var(--sc-primary)"
                      stroke={isActive ? 'var(--sc-bg-surface)' : 'none'}
                      strokeWidth="2"
                    />
                  </g>
                );
              })}
              {selected && (
                <g pointerEvents="none" transform={`translate(${tooltipX}, ${tooltipY})`}>
                  <rect
                    width={tooltipW}
                    height={tooltipH}
                    rx="8"
                    fill="var(--sc-bg-surface)"
                    stroke="var(--sc-border-default)"
                    strokeWidth="1"
                  />
                  <text x="10" y="16" fontSize="10" fill="var(--sc-text-secondary)">
                    {formatReportDate(selected.key, locale)}
                  </text>
                  <text x="10" y="33" fontSize="12" fontWeight="600" fill="var(--sc-text-primary)">
                    {formatReportValue(selected.value, locale) +
                      ' ' +
                      t('metrics.orders').toLowerCase()}
                  </text>
                </g>
              )}
            </>
          )}

          <text x="54" y="222" className={styles.axisLabel}>
            {first ? formatReportDate(first.key, locale) : ''}
          </text>
          {middle && (
            <text
              x={x(Math.floor(series.length / 2))}
              y="222"
              textAnchor="middle"
              className={styles.axisLabel}
            >
              {formatReportDate(middle.key, locale)}
            </text>
          )}
          <text x="638" y="222" textAnchor="end" className={styles.axisLabel}>
            {last ? formatReportDate(last.key, locale) : ''}
          </text>
        </svg>

        <details className={styles.chartDataTable}>
          <summary>{t('dailyValues')}</summary>
          <div className={styles.chartDataTableWrap}>
            <table aria-label={t('dailyValues')}>
              <thead>
                <tr>
                  <th>{t('date')}</th>
                  <th className={styles.alignRight}>{t('metrics.orders')}</th>
                </tr>
              </thead>
              <tbody>
                {series.map((row) => (
                  <tr key={row.key}>
                    <td>{formatReportDate(row.key, locale)}</td>
                    <td className={styles.alignRight}>{formatReportValue(row.value, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </Card>
  );
}
