import { useEffect, useId, useState, type ReactNode } from 'react';

import { BarChart3 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Badge, Card } from '@/components/Common';

import styles from './ReportVisuals.module.css';
import {
  barPercent,
  barValueGeometry,
  computeBarScale,
  computeDonutSegments,
  formatCompactReportValue,
  formatReportValue,
  interpolateReportNumber,
  reportTone,
  sharePercent,
  type ReportTone,
} from '../lib/reportPresentation';

export interface AnimatedNumberProps {
  value: string | null;
  unit?: string;
  compact?: boolean;
  duration?: number;
  delay?: number;
}

const NUMERIC_PATTERN = /^-?\d+(?:\.\d+)?$/;

export function AnimatedNumber({
  value,
  unit,
  compact = false,
  duration = 820,
  delay = 0,
}: AnimatedNumberProps) {
  const locale = useLocale();
  const [progress, setProgress] = useState(0);

  const isAnimatable =
    value !== null && NUMERIC_PATTERN.test(value) && !/^-?0+(?:\.0+)?$/.test(value);

  const formatDisplay = (raw: string | null) =>
    compact ? formatCompactReportValue(raw, locale, unit) : formatReportValue(raw, locale, unit);

  const exact = formatDisplay(value);

  useEffect(() => {
    if (!isAnimatable || value === null) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduceMotion.matches) {
      setProgress(1);
      return;
    }
    setProgress(0);
    const startAt = performance.now() + delay;
    let frame = 0;
    const animate = (now: number) => {
      if (reduceMotion.matches) {
        setProgress(1);
        return;
      }
      if (now < startAt) {
        frame = window.requestAnimationFrame(animate);
        return;
      }
      const fraction = Math.min((now - startAt) / duration, 1);
      setProgress(1 - (1 - fraction) ** 4);
      if (fraction < 1) {
        frame = window.requestAnimationFrame(animate);
      }
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [value, isAnimatable, duration, delay]);

  if (!isAnimatable || value === null) return <>{exact}</>;

  const animatedText = formatDisplay(interpolateReportNumber(value, progress));

  return (
    <>
      <span className="sr-only">{exact}</span>
      <span className={styles.moneyAnimated} aria-hidden="true">
        {animatedText}
      </span>
      <span className={styles.moneyStatic} aria-hidden="true">
        {exact}
      </span>
    </>
  );
}

export interface VerticalBarItem {
  key: string;
  label: string;
  shortLabel?: string;
  value: string;
  tone?: ReportTone;
  hint?: string;
}

export interface VerticalBarChartProps {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: ReactNode;
  items: VerticalBarItem[];
  unit?: 'count' | 'VND' | 'percent';
  emptyLabel: string;
  totalLabel?: string;
  showTotal?: boolean;
  showShare?: boolean;
  className?: string;
  tableToggleLabel?: string;
  categoryHeading?: string;
  valueHeading?: string;
}

export interface FunnelBarItem {
  key: string;
  label: string;
  value: string;
  tone?: ReportTone;
  highlight?: boolean;
}

export interface HorizontalFunnelChartProps {
  title: string;
  subtitle?: string;
  badge?: string;
  items: FunnelBarItem[];
  unit?: 'count' | 'VND';
  emptyLabel: string;
  className?: string;
}

export interface GroupedBarSeriesItem {
  key: string;
  label: string;
  value: string;
  tone: ReportTone;
}

export interface GroupedBarCluster {
  id: string;
  label: string;
  caption?: string;
  bars: GroupedBarSeriesItem[];
}

export interface GroupedBarChartProps {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: ReactNode;
  clusters: GroupedBarCluster[];
  legend: { key: string; label: string; tone: ReportTone }[];
  unit?: 'count' | 'VND';
  emptyLabel: string;
  className?: string;
  tableToggleLabel?: string;
}

export interface StackedBarSegment {
  key: string;
  label: string;
  value: string;
  tone: ReportTone;
}

export interface StackedBarColumn {
  id: string;
  label: string;
  shortLabel?: string;
  total: string;
  segments: StackedBarSegment[];
}

export interface StackedBarChartProps {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: ReactNode;
  columns: StackedBarColumn[];
  legend: { key: string; label: string; tone: ReportTone }[];
  emptyLabel: string;
  unitSuffix?: string;
  className?: string;
}

export interface DonutChartItem {
  key: string;
  label: string;
  value: string;
  tone?: ReportTone;
}

export interface DonutChartCardProps {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: ReactNode;
  items: DonutChartItem[];
  unit?: 'count' | 'VND';
  centerCaption?: string;
  emptyLabel: string;
  className?: string;
}

export interface RadialRingGaugeProps {
  percent: number;
  label: string;
  size?: number;
  tone?: ReportTone;
  caption?: string;
}

const TONE_GRADIENTS: Record<ReportTone, { start: string; end: string }> = {
  teal: { start: 'var(--sc-primary)', end: 'var(--sc-primary-dark)' },
  emerald: { start: 'var(--sc-accent)', end: 'var(--sc-primary)' },
  blue: {
    start: 'color-mix(in srgb, var(--sc-info) 58%, var(--sc-primary))',
    end: 'color-mix(in srgb, var(--sc-info-dark) 52%, var(--sc-primary-dark))',
  },
  amber: { start: 'var(--sc-warning)', end: 'var(--sc-warning-dark)' },
  red: { start: 'var(--sc-error)', end: 'var(--sc-error-dark)' },
  muted: { start: 'var(--sc-secondary)', end: 'var(--sc-secondary-dark)' },
};

export function HorizontalFunnelChart({
  title,
  subtitle,
  badge,
  items,
  unit = 'count',
  emptyLabel,
  className,
}: HorizontalFunnelChartProps) {
  const locale = useLocale();
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const validItems = items.filter((item) => /^-?\d+$/.test(item.value));
  const maxAbs = validItems.reduce((highest, item) => {
    const raw = BigInt(item.value);
    const abs = raw < BigInt(0) ? -raw : raw;
    return abs > highest ? abs : highest;
  }, BigInt(0));

  return (
    <Card padding="none" className={`${styles.glassCard} ${className ?? ''}`}>
      <div className={styles.cleanCardHeader}>
        <div className={styles.cleanCardHeaderCopy}>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {badge && <Badge status="default" label={badge} />}
      </div>

      {validItems.length === 0 ? (
        <div className={styles.emptyChart}>
          <BarChart3 size={26} strokeWidth={1.3} aria-hidden="true" />
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <div className={styles.funnelBody} onMouseLeave={() => setActiveKey(null)}>
          {validItems.map((item, index) => {
            const raw = BigInt(item.value);
            const abs = raw < BigInt(0) ? -raw : raw;
            const widthPct =
              maxAbs > BigInt(0) && abs > BigInt(0)
                ? Math.max(5, barPercent(abs.toString(), maxAbs))
                : 0;
            const tone: ReportTone =
              raw < BigInt(0)
                ? 'red'
                : (item.tone ?? (index === 0 || item.highlight ? 'emerald' : 'muted'));
            const isActive = activeKey === item.key;
            const isDimmed = activeKey !== null && !isActive;

            return (
              <div
                key={item.key}
                className={styles.funnelRow}
                data-tone={tone}
                data-lead={index === 0 || item.highlight}
                data-active={isActive}
                data-dimmed={isDimmed}
                onMouseEnter={() => setActiveKey(item.key)}
              >
                <span className={styles.funnelLabel} title={item.label}>
                  {item.label}
                </span>
                <div className={styles.funnelTrack} aria-hidden="true">
                  {widthPct > 0 && (
                    <div
                      className={styles.funnelFill}
                      style={{
                        width: `${widthPct}%`,
                        animationDelay: `${index * 65}ms`,
                      }}
                    />
                  )}
                </div>
                <strong
                  className={styles.funnelValue}
                  data-negative={raw < BigInt(0)}
                  title={formatReportValue(item.value, locale, unit)}
                >
                  <AnimatedNumber
                    value={item.value}
                    unit={unit}
                    compact
                    duration={780}
                    delay={index * 55}
                  />
                </strong>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function VerticalBarChart({
  title,
  subtitle,
  badge,
  icon,
  items,
  unit = 'count',
  emptyLabel,
  totalLabel,
  showTotal = false,
  showShare = false,
  className,
  tableToggleLabel,
  categoryHeading,
  valueHeading,
}: VerticalBarChartProps) {
  const locale = useLocale();
  const t = useTranslations('Reports');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const validItems = items.filter((item) => /^-?\d+$/.test(item.value));
  const total = validItems.reduce((sum, item) => sum + BigInt(item.value), BigInt(0));
  const scale = computeBarScale(
    validItems.map((item) => item.value),
    4,
  );
  const ticksDesc = [...scale.ticks].reverse();
  const activeItem = activeIndex === null ? undefined : validItems[activeIndex];
  const activeTone = activeItem
    ? (activeItem.tone ?? reportTone(activeItem.key, activeIndex ?? 0))
    : 'teal';
  const activeShare =
    activeItem && showShare && total > BigInt(0) ? sharePercent(activeItem.value, total) : null;

  return (
    <Card padding="none" className={`${styles.glassCard} ${className ?? ''}`}>
      <div className={styles.chartCardHeader}>
        <div className={styles.chartHeadingGroup}>
          <span className={styles.headingIcon}>
            {icon ?? <BarChart3 size={18} aria-hidden="true" />}
          </span>
          <div className={styles.chartHeadingCopy}>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className={styles.chartHeaderRight}>
          {badge && <Badge status="default" label={badge} />}
        </div>
      </div>

      {validItems.length === 0 ? (
        <div className={styles.emptyChart}>
          <BarChart3 size={28} strokeWidth={1.3} aria-hidden="true" />
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <div className={styles.chartCardBody}>
          <div className={styles.chartSpotlightRow}>
            {activeItem ? (
              <div className={styles.chartHoverReadout} data-tone={activeTone}>
                <span className={styles.hoverDot} />
                <span className={styles.hoverName}>{activeItem.label}</span>
                <strong className={styles.hoverValue}>
                  {formatReportValue(activeItem.value, locale, unit)}
                </strong>
                {activeShare !== null && <span className={styles.hoverShare}>{activeShare}%</span>}
              </div>
            ) : showTotal ? (
              <div className={styles.chartTotalSummary}>
                <strong>
                  <AnimatedNumber value={total.toString()} unit={unit} duration={840} />
                </strong>
                <span>{totalLabel ?? t('displayedTotal')}</span>
              </div>
            ) : (
              <p className={styles.chartHintLine}>{t('hoverBarHint')}</p>
            )}
          </div>

          <div
            className={styles.hybridChart}
            role="img"
            aria-label={title}
            onMouseLeave={() => setActiveIndex(null)}
          >
            <div className={styles.hybridYAxis} aria-hidden="true">
              {ticksDesc.map((tick) => (
                <span key={tick.toString()}>
                  {formatCompactReportValue(tick.toString(), locale, unit)}
                </span>
              ))}
            </div>

            <div className={styles.hybridStageWrap}>
              <div className={styles.hybridStage}>
                <div className={styles.hybridGridLines} aria-hidden="true">
                  {ticksDesc.map((tick) => (
                    <div
                      key={tick.toString()}
                      className={styles.hybridGridLine}
                      data-zero={tick === BigInt(0)}
                    />
                  ))}
                </div>

                <div className={styles.hybridColumns}>
                  {validItems.map((item, index) => {
                    const tone = item.tone ?? reportTone(item.key, index);
                    const geom = barValueGeometry(item.value, scale);
                    const heightPct = item.value !== '0' ? Math.max(3, geom.heightRatio * 100) : 0;
                    const topPct = geom.isNegative
                      ? scale.zeroRatio * 100
                      : Math.max(0, scale.zeroRatio * 100 - heightPct);
                    const isActive = activeIndex === index;
                    const isDimmed = activeIndex !== null && !isActive;
                    const exactFormatted = formatReportValue(item.value, locale, unit);
                    const share =
                      showShare && total > BigInt(0) ? sharePercent(item.value, total) : null;

                    return (
                      <div
                        key={item.key}
                        tabIndex={0}
                        role="button"
                        aria-label={`${item.label}: ${exactFormatted}`}
                        className={styles.hybridColSlot}
                        data-tone={tone}
                        data-active={isActive}
                        data-dimmed={isDimmed}
                        onMouseEnter={() => setActiveIndex(index)}
                        onFocus={() => setActiveIndex(index)}
                        onBlur={() => setActiveIndex(null)}
                      >
                        <div className={styles.hybridBarCanvas}>
                          {isActive && (
                            <div
                              className={styles.floatingTooltip}
                              style={{
                                top: `calc(${Math.max(0, topPct)}% - 12px)`,
                              }}
                            >
                              <span className={styles.tooltipTitle}>{item.label}</span>
                              <div className={styles.tooltipValueRow}>
                                <strong>{exactFormatted}</strong>
                                {share !== null && <small>{share}%</small>}
                              </div>
                            </div>
                          )}

                          <span
                            className={styles.hybridBarValue}
                            data-negative={geom.isNegative}
                            style={{
                              top: geom.isNegative
                                ? `calc(${topPct + heightPct}% + 5px)`
                                : `calc(${topPct}% - 22px)`,
                            }}
                          >
                            <AnimatedNumber
                              value={item.value}
                              unit={unit}
                              compact
                              duration={760}
                              delay={index * 50}
                            />
                          </span>

                          {heightPct > 0 && (
                            <div
                              className={styles.hybridBarFill}
                              data-negative={geom.isNegative}
                              style={{
                                top: `${topPct}%`,
                                height: `${heightPct}%`,
                                animationDelay: `${index * 60}ms`,
                              }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={styles.hybridXAxis}>
                {validItems.map((item, index) => (
                  <span
                    key={item.key}
                    title={item.label}
                    className={styles.hybridXLabel}
                    data-active={activeIndex === index}
                  >
                    {item.shortLabel ?? item.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {tableToggleLabel && (
            <details className={styles.chartDataTable}>
              <summary>{tableToggleLabel}</summary>
              <div className={styles.chartDataTableWrap}>
                <table aria-label={title}>
                  <thead>
                    <tr>
                      <th>{categoryHeading ?? t('category')}</th>
                      <th className={styles.alignRight}>{valueHeading ?? t('recordedValue')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validItems.map((item) => (
                      <tr key={item.key}>
                        <td>{item.label}</td>
                        <td className={styles.alignRight}>
                          {formatReportValue(item.value, locale, unit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

export function GroupedBarChart({
  title,
  subtitle,
  badge,
  icon,
  clusters,
  legend,
  unit = 'count',
  emptyLabel,
  className,
  tableToggleLabel,
}: GroupedBarChartProps) {
  const locale = useLocale();
  const t = useTranslations('Reports');
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const nonEmptyClusters = clusters.filter((cluster) =>
    cluster.bars.some((bar) => /^-?\d+$/.test(bar.value)),
  );
  const allValues = nonEmptyClusters.flatMap((cluster) =>
    cluster.bars.filter((bar) => /^-?\d+$/.test(bar.value)).map((bar) => bar.value),
  );
  const scale = computeBarScale(allValues, 4);
  const ticksDesc = [...scale.ticks].reverse();

  const activeEntry = activeKey
    ? nonEmptyClusters
        .flatMap((cluster) =>
          cluster.bars.map((bar) => ({
            id: `${cluster.id}:${bar.key}`,
            clusterLabel: cluster.label,
            bar,
          })),
        )
        .find((entry) => entry.id === activeKey)
    : undefined;

  return (
    <Card padding="none" className={`${styles.glassCard} ${className ?? ''}`}>
      <div className={styles.chartCardHeader}>
        <div className={styles.chartHeadingGroup}>
          <span className={styles.headingIcon}>
            {icon ?? <BarChart3 size={18} aria-hidden="true" />}
          </span>
          <div className={styles.chartHeadingCopy}>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className={styles.chartHeaderRight}>
          {badge && <Badge status="default" label={badge} />}
        </div>
      </div>

      {nonEmptyClusters.length === 0 ? (
        <div className={styles.emptyChart}>
          <BarChart3 size={28} strokeWidth={1.3} aria-hidden="true" />
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <div className={styles.chartCardBody}>
          <div className={styles.groupedTopMeta}>
            <div className={styles.stackedLegend}>
              {legend.map((entry) => (
                <span key={entry.key} className={styles.legendChip} data-tone={entry.tone}>
                  <i />
                  {entry.label}
                </span>
              ))}
            </div>
            {activeEntry ? (
              <div className={styles.chartHoverReadout} data-tone={activeEntry.bar.tone}>
                <span className={styles.hoverDot} />
                <span className={styles.hoverName}>
                  {activeEntry.clusterLabel} · {activeEntry.bar.label}
                </span>
                <strong className={styles.hoverValue}>
                  {formatReportValue(activeEntry.bar.value, locale, unit)}
                </strong>
              </div>
            ) : (
              <p className={styles.chartHintLine}>{t('hoverBarHint')}</p>
            )}
          </div>

          <div
            className={styles.hybridChart}
            role="img"
            aria-label={title}
            onMouseLeave={() => setActiveKey(null)}
          >
            <div className={styles.hybridYAxis} aria-hidden="true">
              {ticksDesc.map((tick) => (
                <span key={tick.toString()}>
                  {formatCompactReportValue(tick.toString(), locale, unit)}
                </span>
              ))}
            </div>

            <div className={styles.hybridStageWrap}>
              <div className={styles.hybridStage}>
                <div className={styles.hybridGridLines} aria-hidden="true">
                  {ticksDesc.map((tick) => (
                    <div
                      key={tick.toString()}
                      className={styles.hybridGridLine}
                      data-zero={tick === BigInt(0)}
                    />
                  ))}
                </div>

                <div className={styles.groupedClustersRow}>
                  {nonEmptyClusters.map((cluster, clusterIdx) => (
                    <div key={cluster.id} className={styles.groupedClusterPod}>
                      {cluster.bars.map((bar, barIndex) => {
                        if (!/^-?\d+$/.test(bar.value)) return null;
                        const entryId = `${cluster.id}:${bar.key}`;
                        const geom = barValueGeometry(bar.value, scale);
                        const heightPct =
                          bar.value !== '0' ? Math.max(4, geom.heightRatio * 100) : 0;
                        const topPct = geom.isNegative
                          ? scale.zeroRatio * 100
                          : Math.max(0, scale.zeroRatio * 100 - heightPct);
                        const isActive = activeKey === entryId;
                        const isDimmed = activeKey !== null && !isActive;
                        const exactFormatted = formatReportValue(bar.value, locale, unit);

                        return (
                          <div
                            key={entryId}
                            tabIndex={0}
                            role="button"
                            aria-label={`${cluster.label} — ${bar.label}: ${exactFormatted}`}
                            className={styles.groupedBarSlot}
                            data-tone={bar.tone}
                            data-active={isActive}
                            data-dimmed={isDimmed}
                            onMouseEnter={() => setActiveKey(entryId)}
                            onFocus={() => setActiveKey(entryId)}
                            onBlur={() => setActiveKey(null)}
                          >
                            <div className={styles.hybridBarCanvas}>
                              {isActive && (
                                <div
                                  className={styles.floatingTooltip}
                                  style={{
                                    top: `calc(${Math.max(0, topPct)}% - 12px)`,
                                  }}
                                >
                                  <span className={styles.tooltipTitle}>
                                    {cluster.label} · {bar.label}
                                  </span>
                                  <div className={styles.tooltipValueRow}>
                                    <strong>{exactFormatted}</strong>
                                  </div>
                                </div>
                              )}

                              <span
                                className={styles.hybridBarValue}
                                data-negative={geom.isNegative}
                                style={{
                                  top: geom.isNegative
                                    ? `calc(${topPct + heightPct}% + 5px)`
                                    : `calc(${topPct}% - 22px)`,
                                }}
                              >
                                <AnimatedNumber
                                  value={bar.value}
                                  unit={unit}
                                  compact
                                  duration={780}
                                  delay={(clusterIdx * 3 + barIndex) * 55}
                                />
                              </span>

                              {heightPct > 0 && (
                                <div
                                  className={styles.groupedBarFill}
                                  data-negative={geom.isNegative}
                                  style={{
                                    top: `${topPct}%`,
                                    height: `${heightPct}%`,
                                    animationDelay: `${(clusterIdx * 3 + barIndex) * 65}ms`,
                                  }}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div className={styles.groupedXAxis}>
                {nonEmptyClusters.map((cluster) => (
                  <div key={cluster.id} className={styles.groupedXLabelPod}>
                    <strong>{cluster.label}</strong>
                    {cluster.caption && <span>{cluster.caption}</span>}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {tableToggleLabel && (
            <details className={styles.chartDataTable}>
              <summary>{tableToggleLabel}</summary>
              <div className={styles.chartDataTableWrap}>
                <table aria-label={title}>
                  <thead>
                    <tr>
                      <th>{t('category')}</th>
                      <th className={styles.alignRight}>{t('recordedValue')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nonEmptyClusters.flatMap((cluster) =>
                      cluster.bars.map((bar) => (
                        <tr key={`${cluster.id}:${bar.key}`}>
                          <td>
                            {cluster.label} · {bar.label}
                          </td>
                          <td className={styles.alignRight}>
                            {formatReportValue(bar.value, locale, unit)}
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

export function StackedBarChart({
  title,
  subtitle,
  badge,
  icon,
  columns,
  legend,
  emptyLabel,
  unitSuffix,
  className,
}: StackedBarChartProps) {
  const locale = useLocale();
  const t = useTranslations('Reports');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const scale = computeBarScale(
    columns.map((col) => col.total),
    4,
  );
  const ticksDesc = [...scale.ticks].reverse();
  const activeCol = activeIndex === null ? undefined : columns[activeIndex];

  return (
    <Card padding="none" className={`${styles.glassCard} ${className ?? ''}`}>
      <div className={styles.chartCardHeader}>
        <div className={styles.chartHeadingGroup}>
          <span className={styles.headingIcon}>
            {icon ?? <BarChart3 size={18} aria-hidden="true" />}
          </span>
          <div className={styles.chartHeadingCopy}>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className={styles.chartHeaderRight}>
          {badge && <Badge status="default" label={badge} />}
        </div>
      </div>

      {columns.length === 0 ? (
        <div className={styles.emptyChart}>
          <BarChart3 size={28} strokeWidth={1.3} aria-hidden="true" />
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <div className={styles.chartCardBody}>
          <div className={styles.stackedLegend}>
            {legend.map((entry) => (
              <span key={entry.key} className={styles.legendChip} data-tone={entry.tone}>
                <i />
                {entry.label}
              </span>
            ))}
          </div>

          <div className={styles.chartSpotlightRow}>
            {activeCol ? (
              <div className={styles.stackedHoverStrip}>
                <strong>
                  {activeCol.label} · {formatReportValue(activeCol.total, locale)}
                  {unitSuffix ? ` ${unitSuffix}` : ''}
                </strong>
                <div className={styles.stackedHoverParts}>
                  {activeCol.segments
                    .filter((seg) => BigInt(seg.value) > BigInt(0))
                    .map((seg) => (
                      <span key={seg.key} data-tone={seg.tone}>
                        <i />
                        {seg.label}: <b>{formatReportValue(seg.value, locale)}</b>
                      </span>
                    ))}
                </div>
              </div>
            ) : (
              <p className={styles.chartHintLine}>{t('hoverBarHint')}</p>
            )}
          </div>

          <div
            className={styles.hybridChart}
            role="img"
            aria-label={title}
            onMouseLeave={() => setActiveIndex(null)}
          >
            <div className={styles.hybridYAxis} aria-hidden="true">
              {ticksDesc.map((tick) => (
                <span key={tick.toString()}>
                  {formatCompactReportValue(tick.toString(), locale)}
                </span>
              ))}
            </div>

            <div className={styles.hybridStageWrap}>
              <div className={styles.hybridStage}>
                <div className={styles.hybridGridLines} aria-hidden="true">
                  {ticksDesc.map((tick) => (
                    <div
                      key={tick.toString()}
                      className={styles.hybridGridLine}
                      data-zero={tick === BigInt(0)}
                    />
                  ))}
                </div>

                <div className={styles.hybridColumns}>
                  {columns.map((col, colIndex) => {
                    const totalGeom = barValueGeometry(col.total, scale);
                    const totalPct =
                      col.total !== '0' ? Math.max(4, totalGeom.heightRatio * 100) : 0;
                    const colTotalBig = BigInt(col.total);
                    const positiveSegments = col.segments.filter(
                      (seg) => BigInt(seg.value) > BigInt(0),
                    );
                    const isActive = activeIndex === colIndex;
                    const isDimmed = activeIndex !== null && !isActive;

                    return (
                      <div
                        key={col.id}
                        tabIndex={0}
                        role="button"
                        aria-label={`${col.label}: ${formatReportValue(col.total, locale)}`}
                        className={styles.hybridColSlot}
                        data-active={isActive}
                        data-dimmed={isDimmed}
                        onMouseEnter={() => setActiveIndex(colIndex)}
                        onFocus={() => setActiveIndex(colIndex)}
                        onBlur={() => setActiveIndex(null)}
                      >
                        <div className={styles.hybridBarCanvas}>
                          <span
                            className={styles.hybridBarValue}
                            style={{
                              top: `calc(${Math.max(0, 100 - totalPct)}% - 22px)`,
                            }}
                          >
                            <AnimatedNumber
                              value={col.total}
                              compact
                              duration={780}
                              delay={colIndex * 55}
                            />
                          </span>

                          {totalPct > 0 && (
                            <div
                              className={styles.stackedColumnFill}
                              style={{
                                height: `${totalPct}%`,
                                animationDelay: `${colIndex * 65}ms`,
                              }}
                            >
                              {[...positiveSegments].reverse().map((seg) => {
                                const segPct =
                                  colTotalBig > BigInt(0)
                                    ? Number((BigInt(seg.value) * BigInt(10000)) / colTotalBig) /
                                      100
                                    : 0;
                                return (
                                  <span
                                    key={seg.key}
                                    data-tone={seg.tone}
                                    style={{ flexGrow: Math.max(1, Math.round(segPct * 10)) }}
                                  />
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={styles.hybridXAxis}>
                {columns.map((col, colIndex) => (
                  <span
                    key={col.id}
                    title={col.label}
                    className={styles.hybridXLabel}
                    data-active={activeIndex === colIndex}
                  >
                    {col.shortLabel ?? col.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

export function DonutChartCard({
  title,
  subtitle,
  badge,
  items,
  unit = 'count',
  centerCaption,
  emptyLabel,
  className,
}: DonutChartCardProps) {
  const locale = useLocale();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const { total, segments } = computeDonutSegments(
    items.map((item) => ({ key: item.key, value: item.value })),
  );
  const labelMap = new Map(items.map((item) => [item.key, item.label]));
  const toneMap = new Map(
    items.map((item, index) => [item.key, item.tone ?? reportTone(item.key, index)]),
  );
  const activeSegment = activeKey ? segments.find((seg) => seg.key === activeKey) : undefined;

  const radius = 58;
  const circumference = 2 * Math.PI * radius;

  return (
    <Card padding="none" className={`${styles.glassCard} ${className ?? ''}`}>
      <div className={styles.cleanCardHeader}>
        <div className={styles.cleanCardHeaderCopy}>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {badge && <Badge status="default" label={badge} />}
      </div>

      {items.length === 0 ? (
        <div className={styles.emptyChart}>
          <BarChart3 size={28} strokeWidth={1.3} aria-hidden="true" />
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <div className={styles.donutSplitBody}>
          <div className={styles.donutVisualWrap} onMouseLeave={() => setActiveKey(null)}>
            <svg
              viewBox="0 0 164 164"
              role="img"
              aria-label={title}
              className={styles.donutSvgSpin}
            >
              <circle
                cx="82"
                cy="82"
                r={radius}
                fill="none"
                stroke="var(--sc-bg-secondary)"
                strokeWidth="22"
              />
              {segments.map((seg) => {
                const tone = toneMap.get(seg.key) ?? seg.tone;
                const arcLen = Math.max(
                  2,
                  (seg.lengthPercent / 100) * circumference - (segments.length > 1 ? 1.8 : 0),
                );
                const dashOffset = -(seg.startPercent / 100) * circumference;
                const isActive = activeKey === seg.key;
                const isDimmed = activeKey !== null && !isActive;
                const labelText = labelMap.get(seg.key) ?? seg.key;
                return (
                  <circle
                    key={seg.key}
                    cx="82"
                    cy="82"
                    r={radius}
                    fill="none"
                    stroke="var(--report-tone)"
                    data-tone={tone}
                    strokeWidth={isActive ? 26 : 22}
                    strokeDasharray={`${arcLen} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="butt"
                    transform="rotate(-90 82 82)"
                    tabIndex={0}
                    role="img"
                    aria-label={`${labelText}: ${formatReportValue(seg.value, locale, unit)} (${seg.share}%)`}
                    className={styles.donutArc}
                    data-active={isActive}
                    data-dimmed={isDimmed}
                    onMouseEnter={() => setActiveKey(seg.key)}
                    onFocus={() => setActiveKey(seg.key)}
                    onBlur={() => setActiveKey(null)}
                  >
                    <title>
                      {`${labelText}: ${formatReportValue(seg.value, locale, unit)} (${seg.share}%)`}
                    </title>
                  </circle>
                );
              })}
            </svg>
            <div className={styles.donutCenter}>
              {(() => {
                const display = activeSegment
                  ? formatCompactReportValue(activeSegment.value, locale, unit)
                  : formatCompactReportValue(total.toString(), locale, unit);
                return (
                  <strong data-long={display.length >= 7}>
                    {activeSegment ? (
                      display
                    ) : (
                      <AnimatedNumber value={total.toString()} unit={unit} compact duration={860} />
                    )}
                  </strong>
                );
              })()}
              {(activeSegment || centerCaption) && (
                <span>{activeSegment ? `${Math.round(activeSegment.share)}%` : centerCaption}</span>
              )}
            </div>
          </div>

          <ul className={styles.donutTableLegend} onMouseLeave={() => setActiveKey(null)}>
            {items.map((item, index) => {
              const tone = item.tone ?? reportTone(item.key, index);
              const share = total > BigInt(0) ? Math.round(sharePercent(item.value, total)) : 0;
              const isActive = activeKey === item.key;
              return (
                <li
                  key={item.key}
                  className={styles.donutTableRow}
                  data-tone={tone}
                  data-active={isActive}
                  onMouseEnter={() => setActiveKey(item.key)}
                >
                  <span className={styles.donutSwatch} aria-hidden="true" />
                  <span className={styles.donutRowName} title={item.label}>
                    {item.label}
                  </span>
                  <span className={styles.donutRowCount}>
                    <AnimatedNumber
                      value={item.value}
                      unit={unit}
                      compact
                      duration={740}
                      delay={index * 45}
                    />
                  </span>
                  {total > BigInt(0) && (
                    <strong className={styles.donutRowPct}>
                      <AnimatedNumber
                        value={String(share)}
                        unit="percent"
                        duration={740}
                        delay={index * 45}
                      />
                    </strong>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}

export function RadialRingGauge({
  percent,
  label,
  size = 64,
  tone = 'emerald',
  caption,
}: RadialRingGaugeProps) {
  const idPrefix = useId().replace(/:/g, '');
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashLen = (clamped / 100) * circumference;

  return (
    <div className={styles.radialGauge} style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${label}: ${clamped}%`}
        className={styles.radialGaugeSpin}
      >
        <defs>
          <linearGradient id={`${idPrefix}-ring`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={TONE_GRADIENTS[tone].start} />
            <stop offset="100%" stopColor={TONE_GRADIENTS[tone].end} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--sc-bg-muted)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${idPrefix}-ring)`}
          strokeWidth={stroke}
          strokeDasharray={`${dashLen} ${circumference}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className={styles.radialGaugeArc}
        />
      </svg>
      <div className={styles.radialGaugeText}>
        <strong>
          <AnimatedNumber value={String(Math.round(clamped))} unit="percent" duration={820} />
        </strong>
        {caption && <small>{caption}</small>}
      </div>
    </div>
  );
}
