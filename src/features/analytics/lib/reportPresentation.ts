import type { ReportView } from '../schemas/reportSchema';

export type ReportMetric = ReportView['sections'][number]['metrics'][number];
const PRIORITY: Record<string, readonly string[]> = {
  seller: ['orders', 'onHand', 'physicalFree', 'serviceFees', 'nearExpiry'],
  warehouse: ['receivedUnits', 'pickedUnits', 'handedParcels', 'backlog'],
  inventory: ['onHand', 'nearExpiry', 'expired', 'recordedLoss'],
  carriers: ['parcels', 'delivered', 'deliveryRate', 'inProgress'],
  finance: ['actualMargin', 'sellerFreight', 'serviceFees', 'reconciledCoverage'],
  health: ['activeWorkers', 'redisLatency', 'outboxFailed', 'recordedDlq'],
};

/** Presentation only: never synthesize unavailable measurements or financial fields. */
export function headlineMetrics(report: ReportView): ReportMetric[] {
  const metrics = report.sections.flatMap((section) => section.metrics);
  const preferred = (PRIORITY[report.kind] ?? []).flatMap((key) =>
    metrics.filter((metric) => metric.key === key),
  );
  return [...preferred, ...metrics.filter((metric) => !preferred.includes(metric))].slice(0, 4);
}

export function formatReportDate(value: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const [, year, month, day] = match;
  return locale === 'vi' ? `${day}/${month}/${year}` : `${month}/${day}/${year}`;
}

const INT_FORMATTERS: Record<'vi' | 'en', Intl.NumberFormat> = {
  vi: new Intl.NumberFormat('vi-VN'),
  en: new Intl.NumberFormat('en-US'),
};

const DECIMAL_FORMATTERS: Record<'vi' | 'en', Intl.NumberFormat> = {
  vi: new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }),
  en: new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }),
};

function localeKey(locale: string): 'vi' | 'en' {
  return locale === 'vi' ? 'vi' : 'en';
}

export function formatReportValue(value: string | null, locale: string, unit?: string): string {
  if (value === null) return '—';
  const loc = localeKey(locale);
  const text = /^-?\d+$/.test(value)
    ? INT_FORMATTERS[loc].format(BigInt(value))
    : DECIMAL_FORMATTERS[loc].format(Number(value));
  return unit === 'VND' ? text + ' VND' : unit === 'percent' ? text + '%' : text;
}

export function formatCompactReportValue(
  value: string | null,
  locale: string,
  unit?: string,
): string {
  if (value === null) return '—';
  if (!/^-?\d+$/.test(value)) return formatReportValue(value, locale, unit);
  const raw = BigInt(value);
  const negative = raw < BigInt(0);
  const abs = negative ? -raw : raw;
  const sign = negative ? '-' : '';
  const loc = localeKey(locale);
  const intFmt = INT_FORMATTERS[loc];
  const decimalSep = loc === 'vi' ? ',' : '.';
  const currencyMark = unit === 'VND' ? ' ₫' : '';
  const formatScaled = (divisor: bigint, suffix: string) => {
    const tenths = (abs * BigInt(10) + divisor / BigInt(2)) / divisor;
    const whole = tenths / BigInt(10);
    const frac = tenths % BigInt(10);
    const wholeText = intFmt.format(whole);
    const body = frac === BigInt(0) ? wholeText : `${wholeText}${decimalSep}${frac.toString()}`;
    return `${sign}${body}${suffix}${currencyMark}`;
  };
  if (abs >= BigInt(1_000_000_000)) {
    return formatScaled(BigInt(1_000_000_000), loc === 'vi' ? ' Tỷ' : 'B');
  }
  if (abs >= BigInt(1_000_000)) {
    return formatScaled(BigInt(1_000_000), loc === 'vi' ? ' Tr' : 'M');
  }
  if (unit === 'VND') {
    const exactVnd = intFmt.format(raw);
    return `${exactVnd} ₫`;
  }
  if (abs >= BigInt(10_000)) {
    return formatScaled(BigInt(1_000), 'K');
  }
  const text = intFmt.format(raw);
  return unit === 'percent' ? `${text}%` : text;
}

export function barPercent(value: string, max: bigint): number {
  return max <= BigInt(0)
    ? 0
    : Math.max(0, Math.min(100, Number((BigInt(value) * BigInt(10000)) / max) / 100));
}

export function sharePercent(value: string, total: bigint): number {
  if (total <= BigInt(0) || !/^-?\d+$/.test(value)) return 0;
  const numeric = BigInt(value);
  if (numeric <= BigInt(0)) return 0;
  return Math.min(100, Number((numeric * BigInt(1000)) / total) / 10);
}

function niceStepBigInt(rawStep: bigint): bigint {
  if (rawStep <= BigInt(1)) return BigInt(1);
  const digits = rawStep.toString().length;
  const power = BigInt(10) ** BigInt(Math.max(0, digits - 1));
  if (rawStep <= power) return power;
  if (rawStep <= BigInt(2) * power) return BigInt(2) * power;
  if (power >= BigInt(10) && rawStep <= BigInt(25) * (power / BigInt(10))) {
    return BigInt(25) * (power / BigInt(10));
  }
  if (rawStep <= BigInt(5) * power) return BigInt(5) * power;
  return BigInt(10) * power;
}

export interface ChartScale {
  min: bigint;
  max: bigint;
  span: bigint;
  zeroRatio: number;
  ticks: bigint[];
}

export function computeBarScale(values: readonly string[], steps = 4): ChartScale {
  const safeSteps = Math.max(1, steps);
  let rawMax = BigInt(0);
  let rawMin = BigInt(0);
  for (const value of values) {
    if (!/^-?\d+$/.test(value)) continue;
    const numeric = BigInt(value);
    if (numeric > rawMax) rawMax = numeric;
    if (numeric < rawMin) rawMin = numeric;
  }
  if (rawMin >= BigInt(0)) {
    const step =
      rawMax === BigInt(0)
        ? BigInt(1)
        : niceStepBigInt((rawMax + BigInt(safeSteps - 1)) / BigInt(safeSteps));
    const max = step * BigInt(safeSteps);
    return {
      min: BigInt(0),
      max,
      span: max,
      zeroRatio: 1,
      ticks: Array.from({ length: safeSteps + 1 }, (_, index) => step * BigInt(index)),
    };
  }
  const negMag = -rawMin;
  const negSteps =
    rawMax === BigInt(0)
      ? safeSteps
      : Math.max(
          1,
          Math.min(
            safeSteps - 1,
            Math.round((Number((negMag * BigInt(100)) / (rawMax + negMag)) / 100) * safeSteps),
          ),
        );
  const posSteps = safeSteps - negSteps;
  const posRawStep = posSteps > 0 ? (rawMax + BigInt(posSteps - 1)) / BigInt(posSteps) : BigInt(0);
  const negRawStep = (negMag + BigInt(negSteps - 1)) / BigInt(negSteps);
  const step = niceStepBigInt(posRawStep > negRawStep ? posRawStep : negRawStep);
  const max = step * BigInt(posSteps);
  const min = -(step * BigInt(negSteps));
  const span = max - min;
  return {
    min,
    max,
    span,
    zeroRatio: Number((max * BigInt(10000)) / span) / 10000,
    ticks: Array.from({ length: safeSteps + 1 }, (_, index) => min + step * BigInt(index)),
  };
}

export function barValueGeometry(
  value: string,
  scale: ChartScale,
): { topRatio: number; heightRatio: number; isNegative: boolean } {
  if (scale.span <= BigInt(0) || !/^-?\d+$/.test(value)) {
    return { topRatio: scale.zeroRatio, heightRatio: 0, isNegative: false };
  }
  const numeric = BigInt(value);
  const clamped = numeric > scale.max ? scale.max : numeric < scale.min ? scale.min : numeric;
  const magnitude = clamped < BigInt(0) ? -clamped : clamped;
  const heightRatio = Math.max(
    0,
    Math.min(1, Number((magnitude * BigInt(10000)) / scale.span) / 10000),
  );
  if (clamped < BigInt(0)) {
    return { topRatio: scale.zeroRatio, heightRatio, isNegative: true };
  }
  return {
    topRatio: Math.max(0, scale.zeroRatio - heightRatio),
    heightRatio,
    isNegative: false,
  };
}

export interface DonutSegment {
  key: string;
  value: string;
  tone: ReportTone;
  share: number;
  startPercent: number;
  lengthPercent: number;
}

export function computeDonutSegments(groups: readonly { key: string; value: string }[]): {
  total: bigint;
  segments: DonutSegment[];
} {
  const positive = groups.filter((row) => /^\d+$/.test(row.value) && BigInt(row.value) > BigInt(0));
  const total = positive.reduce((sum, row) => sum + BigInt(row.value), BigInt(0));
  if (total <= BigInt(0)) return { total: BigInt(0), segments: [] };
  let cursor = 0;
  const segments = positive.map((row, index) => {
    const exactPercent = Number((BigInt(row.value) * BigInt(10000)) / total) / 100;
    const segment: DonutSegment = {
      key: row.key,
      value: row.value,
      tone: reportTone(row.key, index),
      share: sharePercent(row.value, total),
      startPercent: cursor,
      lengthPercent: exactPercent,
    };
    cursor += exactPercent;
    return segment;
  });
  return { total, segments };
}

export function interpolateReportMoney(value: string, progress: number): string {
  if (!/^-?\d+$/.test(value) || progress >= 1) return value;
  const precision = 10_000;
  const step = Math.floor(Math.max(0, progress) * precision);
  return ((BigInt(value) * BigInt(step)) / BigInt(precision)).toString();
}

export function interpolateReportNumber(value: string, progress: number): string {
  if (progress >= 1) return value;
  const clamped = Math.max(0, progress);
  if (/^-?\d+$/.test(value)) return interpolateReportMoney(value, clamped);
  const decimalMatch = /^-?\d+\.(\d+)$/.exec(value);
  if (decimalMatch) {
    const decimals = decimalMatch[1]?.length ?? 1;
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return value;
    return (numeric * clamped).toFixed(decimals);
  }
  return value;
}

export type ReportTone = 'teal' | 'emerald' | 'blue' | 'amber' | 'red' | 'muted';
export function reportTone(key: string, index = 0): ReportTone {
  if (
    [
      'DELIVERED',
      'COMPLETED',
      'SUCCESS',
      'receivedUnits',
      'delivered',
      'deliveryRate',
      'serviceFees',
      'sellerFreight',
      'reconciledSellerFreight',
      'activeWorkers',
      'databaseRead',
    ].includes(key)
  ) {
    return 'teal';
  }
  if (['0_30', 'physicalFree', 'handedParcels', 'actualMargin', 'expectedMargin'].includes(key)) {
    return 'emerald';
  }
  if (
    [
      'FAILED',
      'EXHAUSTED',
      'DLQ',
      'expired',
      'over_90',
      'HTTP_ERROR',
      'CIRCUIT_OPEN',
      'recordedLoss',
      'outboxFailed',
      'recordedDlq',
      'failedJobs',
      'failed',
    ].includes(key)
  ) {
    return 'red';
  }
  if (
    [
      'RETURNED',
      'PENDING',
      'ON_HOLD',
      'BACKORDER',
      'TIMEOUT',
      'UNKNOWN',
      'VALIDATION_ERROR',
      'CANCEL_UNKNOWN',
      '61_90',
      'nearExpiry',
      'backlog',
      'quarantined',
      'outboxRetrying',
      'delayed',
    ].includes(key)
  ) {
    return 'amber';
  }
  if (
    [
      'IN_TRANSIT',
      'OUT_FOR_DELIVERY',
      'SHIPPED',
      'PACKED',
      'PICKING',
      'RUNNING',
      '31_60',
      'pickedUnits',
      'pickedParcels',
      'parcels',
      'inProgress',
      'onHand',
      'reconciledCoverage',
      'redisLatency',
      'waiting',
      'active',
    ].includes(key)
  ) {
    return 'blue';
  }
  if (
    [
      'CANCELLED',
      'unknown',
      'unmapped',
      'cancelled',
      'actualCost',
      'expectedCost',
      'reserved',
    ].includes(key)
  ) {
    return 'muted';
  }
  return (['teal', 'emerald', 'blue', 'amber', 'muted'] as const)[index % 5] ?? 'teal';
}

const STATUS_ORDER = [
  'DELIVERED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'SHIPPED',
  'PACKED',
  'CREATED',
  'RETURNED',
  'FAILED',
  'CANCELLED',
  'UNKNOWN',
];
function statusRank(key: string) {
  const index = STATUS_ORDER.indexOf(key);
  return index < 0 ? STATUS_ORDER.length : index;
}
export function orderGroups<T extends { key: string }>(groups: T[]) {
  return [...groups].sort(
    (left, right) =>
      statusRank(left.key) - statusRank(right.key) || left.key.localeCompare(right.key),
  );
}

/** Aggregate only the returned cohort; do not infer carrier names or a global success rate. */
export function carrierBreakdown(groups: { key: string; value: string }[]) {
  const carriers = new Map<
    string,
    { id: string; total: bigint; groups: { key: string; value: string }[] }
  >();
  const states = new Map<string, bigint>();
  for (const row of groups) {
    const match =
      /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([A-Z][A-Z0-9_]{0,79})$/i.exec(
        row.key,
      );
    if (!match || BigInt(row.value) < BigInt(0)) return null;
    const [, id, state] = match;
    if (!id || !state) return null;
    const carrier = carriers.get(id) ?? { id, total: BigInt(0), groups: [] };
    carrier.total += BigInt(row.value);
    carrier.groups.push({ key: state, value: row.value });
    carriers.set(id, carrier);
    states.set(state, (states.get(state) ?? BigInt(0)) + BigInt(row.value));
  }
  return {
    carriers: [...carriers.values()].map((carrier) => ({
      ...carrier,
      groups: orderGroups(carrier.groups),
    })),
    groups: orderGroups([...states].map(([key, value]) => ({ key, value: value.toString() }))),
  };
}

export function metricContextKey(metric: ReportMetric, kind: ReportView['kind']) {
  if (metric.value === null) return 'notMeasured';
  if (kind === 'health') {
    return metric.basis === 'recorded_job_execution_dlq_in_24h_not_live_queue'
      ? 'last24Hours'
      : 'currentStock';
  }
  return metric.basis.startsWith('current_') ||
    ['sellable_unreserved_not_allocation_promise', 'legacy_or_missing_provenance'].includes(
      metric.basis,
    )
    ? 'currentStock'
    : 'selectedPeriod';
}
