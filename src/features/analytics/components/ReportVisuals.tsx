import { useId, useState } from 'react';

import { Link } from 'react-router-dom';

import {
  ArrowUpRight,
  ArrowDownRight,
  BarChart3,
  Boxes,
  ChevronDown,
  Info,
  CircleDollarSign,
  Package,
  TrendingUp,
  Truck,
  CheckCircle2,
  Percent,
  Clock3,
  ShieldCheck,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Alert, Badge, Card } from '@/components/Common';

import styles from './ReportVisuals.module.css';
import {
  barPercent,
  carrierBreakdown,
  formatReportDate,
  formatReportValue,
  headlineMetrics,
  metricContextKey,
  orderGroups,
  reportTone,
} from '../lib/reportPresentation';

import type { ReportView } from '../schemas/reportSchema';

type Section = ReportView['sections'][number];
type Group = { key: string; value: string };
const ICONS = [Package, Boxes, BarChart3, CircleDollarSign];
const METRIC_ICONS = {
  parcels: Package,
  delivered: CheckCircle2,
  deliveryRate: Percent,
  inProgress: Truck,
  orders: Package,
  onHand: Boxes,
  physicalFree: Boxes,
  nearExpiry: Clock3,
  expired: Clock3,
  receivedUnits: Boxes,
  pickedUnits: Package,
  handedParcels: Truck,
  backlog: Clock3,
  serviceFees: CircleDollarSign,
  sellerFreight: Truck,
  actualMargin: TrendingUp,
  reconciledCoverage: ShieldCheck,
};
function metricIcon(key: string, index: number) {
  return Object.prototype.hasOwnProperty.call(METRIC_ICONS, key)
    ? METRIC_ICONS[key as keyof typeof METRIC_ICONS]
    : (ICONS[index] ?? BarChart3);
}

export function ReportVisuals({ report }: { report: ReportView }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const headlines = headlineMetrics(report);
  const trends = report.sections.filter((section) => section.series?.length);
  const groups = report.sections.filter((section) => section.groups !== undefined);
  const carrierSection =
    report.kind === 'carriers' ? groups.find((section) => section.id === 'carriers') : undefined;
  const carriers = carrierSection ? carrierBreakdown(carrierSection.groups ?? []) : null;
  const freightSection =
    report.kind === 'finance'
      ? report.sections.find((section) => section.id === 'freight')
      : undefined;
  const allMetrics = report.sections.flatMap((section) => section.metrics);
  const freightCohort = allMetrics.find((metric) => metric.key === 'freightCohort');
  const partialSections = report.sections.filter((section) => section.status !== 'AVAILABLE');
  const label = (key: string) => (t.has('metrics.' + key) ? t('metrics.' + key) : t('metric'));
  const sectionName = (id: string) =>
    t.has('metricSections.' + id)
      ? t('metricSections.' + id)
      : t.has('sections.' + id)
        ? t('sections.' + id)
        : id;
  const format = (value: string | null, unit?: string) => formatReportValue(value, locale, unit);
  if (report.sections.length === 0) {
    return (
      <Card>
        <EmptyChart />
      </Card>
    );
  }
  return (
    <div className="space-y-5">
      <div className={styles.metrics}>
        {headlines.map((metric, index) => {
          const metricText = format(metric.value, metric.unit === 'VND' ? undefined : metric.unit);
          const Icon = metric.unit === 'VND' ? CircleDollarSign : metricIcon(metric.key, index);
          const showCohortDenominator =
            metric.key === 'reconciledCoverage' &&
            metric.value !== null &&
            freightCohort?.value !== null &&
            freightCohort?.value !== undefined &&
            Number(freightCohort.value) > 0;
          const cohortPercent = showCohortDenominator
            ? Math.min(100, Math.round((Number(metric.value) / Number(freightCohort.value)) * 100))
            : null;
          return (
            <Card
              key={metric.key}
              className={styles.metric + (index === 0 ? ' ' + styles.featuredMetric : '')}
              data-tone={reportTone(metric.key, index)}
            >
              <div className={styles.metricTop}>
                <span className={styles.metricLabel}>{label(metric.key)}</span>
                <span className={styles.metricIcon}>
                  <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
                </span>
              </div>
              <div className={styles.metricBottom}>
                <strong
                  className={styles.metricValue}
                  style={{ fontSize: Math.max(12, Math.min(32, 240 / metricText.length)) }}
                >
                  {metricText}
                  {showCohortDenominator && (
                    <span className="ml-1.5 text-sm font-normal text-[var(--sc-text-secondary)]">
                      / {format(freightCohort.value)}
                    </span>
                  )}
                </strong>
                {metric.href && (
                  <Link
                    to={metric.href}
                    aria-label={label(metric.key) + ' · ' + t('details')}
                    className={styles.metricLink}
                  >
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </Link>
                )}
              </div>
              <div className={styles.metricContext}>
                {cohortPercent !== null
                  ? t('reconciledRatio', { percent: cohortPercent })
                  : t(metricContextKey(metric, report.kind))}
                {metric.unit !== 'count' && metric.unit !== 'percent' && (
                  <span className={styles.currency}>
                    {metric.unit === 'VND' ? 'VND' : t('units.' + metric.unit)}
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      {partialSections.length > 0 && (
        <Alert variant="warning">
          {t('partial')}{' '}
          <strong>
            {t('partialSectionsPrefix')}{' '}
            {partialSections.map((section) => sectionName(section.id)).join(', ')}.
          </strong>
        </Alert>
      )}
      {freightSection && <FreightComparison section={freightSection} />}
      {carriers ? (
        <div className={styles.carrierOverview}>
          <Distribution title={t('parcelDistribution')} groups={carriers.groups} />
          <Card className={styles.carrierList}>
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.kicker}>{t('network')}</p>
                <h2>{t('carrierPerformance')}</h2>
              </div>
              <span className={styles.headingIcon}>
                <Truck size={20} aria-hidden="true" />
              </span>
            </div>
            {!carriers.carriers.length ? (
              <EmptyChart />
            ) : (
              <div className={styles.carrierGrid}>
                {carriers.carriers.map((carrier, index) => (
                  <div key={carrier.id} className={styles.carrierCard}>
                    <div className={styles.carrierTitle}>
                      <span className={styles.carrierAvatar}>
                        <Truck size={19} aria-hidden="true" />
                      </span>
                      <div>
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
                      <strong>
                        {format(carrier.total.toString())}
                        <small>{t('parcelsUnit')}</small>
                      </strong>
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
                        <span key={group.key}>
                          <i data-tone={reportTone(group.key, i)} />
                          {t.has('groups.' + group.key) ? t('groups.' + group.key) : group.key}
                          <b>{format(group.value)}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className={styles.chartNote}>{t('carrierCohortNote')}</p>
          </Card>
        </div>
      ) : (
        (trends.length > 0 || groups.length > 0) && (
          <div
            className={
              styles.charts +
              (trends.length === 0 && groups.length === 1 ? ' ' + styles.singleChart : '')
            }
          >
            {trends.map((section) => (
              <div className={styles.wideChart} key={section.id + ':trend'}>
                <OrderTrend series={section.series ?? []} />
              </div>
            ))}
            {groups.map((section) =>
              section.id === 'fees' ? (
                <div className={styles.feeChart} key={section.id}>
                  <FeeBreakdown section={section} />
                </div>
              ) : (
                <Distribution
                  key={section.id}
                  title={t.has('sections.' + section.id) ? t('sections.' + section.id) : section.id}
                  groups={
                    section.id === 'ageing'
                      ? (section.groups ?? [])
                      : orderGroups(section.groups ?? [])
                  }
                />
              ),
            )}
          </div>
        )
      )}
      <section aria-label={t('allMetrics')}>
        <div className={styles.detailHeading}>
          <div>
            <p className={styles.kicker}>{t('deeperLook')}</p>
            <h2>{t('allMetrics')}</h2>
          </div>
          <Badge status="default" label={t('readOnly')} />
        </div>
        <Card padding="none" className={styles.detailCard}>
          {report.sections
            .filter((section) => section.metrics.length > 0 && !section.id.startsWith('queue:'))
            .map((section) => (
              <MetricDefinitions key={section.id} section={section} />
            ))}
        </Card>
      </section>
    </div>
  );
}

function MetricDefinitions({ section }: { section: Section }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const Icon =
    section.id === 'fees' || section.id === 'freight'
      ? CircleDollarSign
      : section.id === 'stock' || section.id === 'ageing'
        ? Boxes
        : section.id === 'carriers'
          ? Truck
          : section.id === 'orders'
            ? Package
            : BarChart3;
  return (
    <details className={styles.detailSection}>
      <summary>
        <span className={styles.detailIcon}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <span className={styles.detailTitle}>
          {t.has('metricSections.' + section.id)
            ? t('metricSections.' + section.id)
            : t.has('sections.' + section.id)
              ? t('sections.' + section.id)
              : t('metric')}
          <small>{t('metricCountShort', { count: section.metrics.length })}</small>
        </span>
        {section.status === 'AVAILABLE' ? (
          <span className={styles.availableDot} title={t('status.AVAILABLE')}>
            <span className="sr-only">{t('status.AVAILABLE')}</span>
          </span>
        ) : (
          <Badge status="warning" label={t('status.' + section.status)} />
        )}
        <ChevronDown className={styles.chevron} size={15} aria-hidden="true" />
      </summary>
      <dl className={styles.detailMetrics}>
        {section.metrics.map((metric) => {
          const label = t.has('metrics.' + metric.key) ? t('metrics.' + metric.key) : t('metric');
          return (
            <div key={metric.key} className={styles.metricRow}>
              <dt className="sr-only">{label}</dt>
              <dd>
                <details className={styles.metricExplanation}>
                  <summary>
                    <span>{label}</span>
                    <strong>{formatReportValue(metric.value, locale, metric.unit)}</strong>
                    <Info size={14} aria-hidden="true" />
                    <span className="sr-only">{t('calculationInfo')}</span>
                  </summary>
                  <p>
                    {t.has('basis.' + metric.basis)
                      ? t('basis.' + metric.basis)
                      : t('recordedBasis')}
                  </p>
                </details>
              </dd>
            </div>
          );
        })}
      </dl>
    </details>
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

function Distribution({ title, groups }: { title: string; groups: Group[] }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const total = groups.reduce((value, row) => value + BigInt(row.value), BigInt(0));
  let offset = 0;
  return (
    <Card className={styles.distribution}>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.kicker}>{t('distribution')}</p>
          <h2>{title}</h2>
        </div>
        <span className={styles.headingIcon}>
          <BarChart3 size={19} aria-hidden="true" />
        </span>
      </div>
      {!groups.length ? (
        <EmptyChart />
      ) : (
        <>
          <div className={styles.ring}>
            <svg viewBox="0 0 200 200" role="img" aria-label={title}>
              <circle
                cx="100"
                cy="100"
                r="76"
                fill="none"
                stroke="var(--sc-bg-secondary)"
                strokeWidth="13"
              />
              {groups.map((row, index) => {
                const length = barPercent(row.value, total);
                const start = offset;
                offset += length;
                return (
                  <circle
                    key={row.key}
                    data-tone={reportTone(row.key, index)}
                    cx="100"
                    cy="100"
                    r="76"
                    pathLength="100"
                    fill="none"
                    strokeWidth="13"
                    strokeDasharray={length + ' ' + (100 - length)}
                    strokeDashoffset={-start}
                    transform="rotate(-90 100 100)"
                    className={styles.segment}
                  >
                    <title>
                      {(t.has('groups.' + row.key) ? t('groups.' + row.key) : row.key) +
                        ': ' +
                        formatReportValue(row.value, locale)}
                    </title>
                  </circle>
                );
              })}
            </svg>
            <div>
              <strong>{formatReportValue(total.toString(), locale)}</strong>
              <span>{t('displayedTotal')}</span>
            </div>
          </div>
          <div className={styles.legend}>
            {groups.map((row, index) => (
              <div key={row.key}>
                <span>
                  <i data-tone={reportTone(row.key, index)} />
                  {t.has('groups.' + row.key) ? t('groups.' + row.key) : row.key}
                </span>
                <strong>{formatReportValue(row.value, locale)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

function FreightComparison({ section }: { section: Section }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const findMetric = (key: string) => section.metrics.find((metric) => metric.key === key);
  const totalCohort = findMetric('freightCohort')?.value ?? null;
  const rows = [
    {
      id: 'reconciled',
      title: t('freightComparison.reconciledTitle'),
      covered: findMetric('reconciledCoverage')?.value ?? null,
      sell: findMetric('reconciledSellerFreight')?.value ?? null,
      cost: findMetric('actualCost')?.value ?? null,
      margin: findMetric('actualMargin')?.value ?? null,
    },
    {
      id: 'estimated',
      title: t('freightComparison.estimatedTitle'),
      covered: findMetric('estimatedCoverage')?.value ?? null,
      sell: findMetric('sellerFreight')?.value ?? null,
      cost: findMetric('expectedCost')?.value ?? null,
      margin: findMetric('expectedMargin')?.value ?? null,
    },
  ];
  return (
    <Card>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.kicker}>{t('freightComparison.kicker')}</p>
          <h2>{t('freightComparison.title')}</h2>
        </div>
        <span className={styles.headingIcon}>
          <TrendingUp size={20} aria-hidden="true" />
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => {
          const sellNum = row.sell !== null ? Number(row.sell) : null;
          const costNum = row.cost !== null ? Number(row.cost) : null;
          const maxAmount = Math.max(sellNum ?? 0, costNum ?? 0, 1);
          const sellWidth = sellNum !== null ? Math.min(100, (sellNum / maxAmount) * 100) : 0;
          const costWidth = costNum !== null ? Math.min(100, (costNum / maxAmount) * 100) : 0;
          const marginNum = row.margin !== null ? Number(row.margin) : null;
          return (
            <div
              key={row.id}
              className="rounded-xl border border-[var(--sc-border-light)] bg-[var(--sc-bg-primary)] p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="m-0 text-sm font-semibold text-[var(--sc-text-primary)]">
                  {row.title}
                </h3>
                {row.covered !== null && totalCohort !== null && (
                  <Badge
                    status="default"
                    label={t('freightComparison.coverage', {
                      covered: formatReportValue(row.covered, locale),
                      total: formatReportValue(totalCohort, locale),
                    })}
                  />
                )}
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <div className="mb-1 flex justify-between gap-2">
                    <span className="text-[var(--sc-text-secondary)]">
                      {t('metrics.sellerFreight')}
                    </span>
                    <strong className="font-semibold tabular-nums">
                      {formatReportValue(row.sell, locale, 'VND')}
                    </strong>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--sc-bg-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--sc-primary)]"
                      style={{ width: sellWidth + '%' }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between gap-2">
                    <span className="text-[var(--sc-text-secondary)]">
                      {row.id === 'reconciled'
                        ? t('metrics.actualCost')
                        : t('metrics.expectedCost')}
                    </span>
                    <strong className="font-semibold tabular-nums">
                      {formatReportValue(row.cost, locale, 'VND')}
                    </strong>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--sc-bg-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--sc-info)]"
                      style={{ width: costWidth + '%' }}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--sc-border-light)] pt-2.5">
                  <span className="font-medium text-[var(--sc-text-secondary)]">
                    {row.id === 'reconciled'
                      ? t('metrics.actualMargin')
                      : t('metrics.expectedMargin')}
                  </span>
                  <strong
                    className={
                      'text-sm font-semibold tabular-nums ' +
                      (marginNum === null
                        ? 'text-[var(--sc-text-secondary)]'
                        : marginNum < 0
                          ? 'text-[var(--sc-error)]'
                          : 'text-[var(--sc-success-dark)]')
                    }
                  >
                    {formatReportValue(row.margin, locale, 'VND')}
                  </strong>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function FeeBreakdown({ section }: { section: Section }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const groups = section.groups ?? [];
  const max = groups.reduce(
    (value, row) => (BigInt(row.value) > value ? BigInt(row.value) : value),
    BigInt(1),
  );
  return (
    <Card className={styles.fees}>
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.kicker}>{t('serviceCosts')}</p>
          <h2>{t('sections.fees')}</h2>
        </div>
        <span className={styles.headingIcon}>
          <CircleDollarSign size={20} aria-hidden="true" />
        </span>
      </div>
      {!groups.length ? (
        <EmptyChart />
      ) : (
        <div className={styles.feeRows}>
          {groups.map((row, index) => (
            <div key={row.key}>
              <span className={styles.feeIcon} data-tone={reportTone(row.key, index)}>
                <ArrowDownRight size={18} aria-hidden="true" />
              </span>
              <div>
                <div className={styles.feeLabel}>
                  <span>{t.has('groups.' + row.key) ? t('groups.' + row.key) : row.key}</span>
                  <strong>{formatReportValue(row.value, locale, 'VND')}</strong>
                </div>
                <div className={styles.feeTrack}>
                  <span
                    data-tone={reportTone(row.key, index)}
                    style={{ width: barPercent(row.value, max) + '%' }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function OrderTrend({ series }: { series: { key: string; value: string }[] }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const rawMax = series.reduce(
    (value, row) => (BigInt(row.value) > value ? BigInt(row.value) : value),
    BigInt(1),
  );
  // Round up to a multiple of 3 so the 4 horizontal grid ticks are exact integers.
  const max = ((rawMax + BigInt(2)) / BigInt(3)) * BigInt(3);
  const total = series.reduce((value, row) => value + BigInt(row.value), BigInt(0));
  const yBottom = 196;
  const yTop = 34;
  const plotHeight = yBottom - yTop;
  const x = (index: number) => 54 + (series.length > 1 ? (index / (series.length - 1)) * 584 : 292);
  const y = (value: string) => yBottom - (barPercent(value, max) / 100) * plotHeight;
  const points = series.map((row, index) => x(index) + ',' + y(row.value)).join(' ');
  const selected = active === null ? undefined : series[active];
  const first = series[0];
  const middle = series.length >= 5 ? series[Math.floor(series.length / 2)] : undefined;
  const last = series.at(-1);
  const activeX = active === null ? 0 : x(active);
  const activeY = selected ? y(selected.value) : 0;
  const tooltipW = 132;
  const tooltipH = 42;
  const tooltipX = activeX + tooltipW + 14 > 646 ? activeX - tooltipW - 10 : activeX + 10;
  const tooltipY = activeY - tooltipH - 8 < 6 ? activeY + 10 : activeY - tooltipH - 8;
  return (
    <Card className={styles.trendCard}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="m-0 inline-flex items-center gap-2 text-sm font-medium text-[var(--sc-text-secondary)]">
            <TrendingUp size={16} aria-hidden="true" />
            {t('trend')}
          </p>
          <p className="mb-0 mt-2.5 text-3xl font-semibold tabular-nums">
            {formatReportValue(selected?.value ?? total.toString(), locale)}{' '}
            <span className="text-sm font-normal text-[var(--sc-text-secondary)]">
              {selected ? formatReportDate(selected.key, locale) : t('ordersInPeriod')}
            </span>
          </p>
        </div>
        <Badge status="default" label={t('daily')} />
      </div>
      <svg
        viewBox="0 0 660 236"
        role="img"
        aria-label={t('trend')}
        className="h-auto w-full overflow-visible"
        onMouseLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--sc-primary)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--sc-primary)" stopOpacity="0.01" />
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
                stroke="var(--sc-border-default)"
                strokeDasharray="4 5"
              />
              <text
                x="44"
                y={gridY + 4}
                textAnchor="end"
                fill="var(--sc-text-secondary)"
                fontSize="10"
              >
                {formatReportValue(((max * BigInt(step)) / BigInt(3)).toString(), locale)}
              </text>
            </g>
          );
        })}
        {first && last && (
          <polygon
            points={
              x(0) + ',' + yBottom + ' ' + points + ' ' + x(series.length - 1) + ',' + yBottom
            }
            fill={'url(#' + id + ')'}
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
            <text x="10" y="32" fontSize="12" fontWeight="600" fill="var(--sc-text-primary)">
              {formatReportValue(selected.value, locale) + ' ' + t('metrics.orders').toLowerCase()}
            </text>
          </g>
        )}
        <text x="54" y="222" fontSize="10" fill="var(--sc-text-secondary)">
          {first ? formatReportDate(first.key, locale) : ''}
        </text>
        {middle && (
          <text
            x={x(Math.floor(series.length / 2))}
            y="222"
            textAnchor="middle"
            fontSize="10"
            fill="var(--sc-text-secondary)"
          >
            {formatReportDate(middle.key, locale)}
          </text>
        )}
        <text x="638" y="222" textAnchor="end" fontSize="10" fill="var(--sc-text-secondary)">
          {last ? formatReportDate(last.key, locale) : ''}
        </text>
      </svg>
      <details className="mt-2 border-t border-[var(--sc-border-light)] pt-3 text-xs text-[var(--sc-text-secondary)]">
        <summary className="cursor-pointer font-medium text-[var(--sc-primary)]">
          {t('dailyValues')}
        </summary>
        <div className="mt-3 max-h-48 overflow-auto">
          <table className="w-full text-left" aria-label={t('dailyValues')}>
            <thead>
              <tr>
                <th className="py-2">{t('date')}</th>
                <th className="py-2 text-right">{t('metrics.orders')}</th>
              </tr>
            </thead>
            <tbody>
              {series.map((row) => (
                <tr key={row.key} className="border-t border-[var(--sc-border-light)]">
                  <td className="py-2">{formatReportDate(row.key, locale)}</td>
                  <td className="py-2 text-right tabular-nums">
                    {formatReportValue(row.value, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
