import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
let server, api, schemas, store, presentation;
const originalFetch = globalThis.fetch;
const id = '10290000-0000-4000-8000-000000000001';
const filters = {
  from: '2026-10-01',
  to: '2026-10-22',
  warehouseId: '',
  actorId: '',
  action: '',
  entityId: '',
  kind: '',
};
const ok = (data, pagination) =>
  Response.json({
    success: true,
    data,
    meta: {
      timestamp: '2026-10-22T00:00:00Z',
      path: '',
      requestId: 'synthetic',
      ...(pagination ? { pagination } : {}),
    },
  });
before(async () => {
  server = await createServer({
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  ({ reportApi: api } = await server.ssrLoadModule('/src/features/analytics/api/reportApi.ts'));
  schemas = await server.ssrLoadModule('/src/features/analytics/schemas/reportSchema.ts');
  presentation = await server.ssrLoadModule('/src/features/analytics/lib/reportPresentation.ts');
  ({ useAuthStore: store } = await server.ssrLoadModule('/src/stores/authStore.ts'));
});
after(async () => {
  globalThis.fetch = originalFetch;
  await server?.close();
});
beforeEach(() => {
  store.getState().clear();
  store.getState().setSession({
    accessToken: 'synthetic',
    expiresIn: 3600,
    user: {
      userId: id,
      tenantId: id,
      actorScope: 'TENANT',
      roles: ['SELLER_OWNER'],
      permissions: [],
      email: 'synthetic@example.test',
      fullName: 'Synthetic',
    },
  });
});
test('report API uses GET, keeps warehouse as a filter and forwards cancellation', async () => {
  const abort = new AbortController();
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init };
    return ok({
      schemaVersion: 1,
      kind: 'seller',
      generatedAt: '2026-10-22T00:00:00Z',
      from: filters.from,
      to: filters.to,
      timezone: 'Asia/Ho_Chi_Minh',
      sections: [],
    });
  };
  await api.read('seller', { ...filters, warehouseId: id }, abort.signal);
  assert.match(captured.url, /\/v1\/reports\/seller\?/);
  assert.match(captured.url, /warehouseId=/);
  assert.doesNotMatch(captured.url, /tenantId=/);
  assert.equal(captured.init.signal, abort.signal);
  assert.equal(captured.init.method, 'GET');
});
test('carrier preview stays separate from live KPIs and cannot replace a nonempty production report', async () => {
  const section = (value) => ({
    id: 'carriers',
    status: 'AVAILABLE',
    metrics: [
      { key: 'parcels', value, unit: 'count', basis: 'active_confirmed_outbound_booking_cohort' },
    ],
    groups: value === '0' ? [] : [{ key: id + ':DELIVERED', value }],
  });
  const response = {
    schemaVersion: 1,
    kind: 'carriers',
    generatedAt: '2026-10-22T00:00:00Z',
    from: filters.from,
    to: filters.to,
    timezone: 'Asia/Ho_Chi_Minh',
    sections: [section('0')],
    sandboxPreview: section('21'),
  };
  globalThis.fetch = async () => ok(response);
  const report = await api.read('carriers', filters);
  assert.equal(presentation.headlineMetrics(report)[0].value, '0');
  assert.equal(report.sandboxPreview?.metrics[0].value, '21');
  assert.equal(presentation.carrierBreakdown(report.sandboxPreview.groups).carriers[0].total, 21n);
  assert.equal(schemas.reportSchema.safeParse({ ...response, kind: 'finance' }).success, false);
  assert.equal(
    schemas.reportSchema.safeParse({ ...response, sections: [section('1')] }).success,
    false,
  );
  assert.equal(
    schemas.reportSchema.safeParse({ ...response, sandboxPreview: undefined }).success,
    true,
  );
});

test('VND and missing measurements remain exact strings and null', () => {
  const value = schemas.reportSchema.parse({
    schemaVersion: 1,
    kind: 'finance',
    generatedAt: '2026-10-22T00:00:00Z',
    from: filters.from,
    to: filters.to,
    timezone: 'Asia/Ho_Chi_Minh',
    sections: [
      {
        id: 'fees',
        status: 'PARTIAL',
        metrics: [
          { key: 'serviceFees', value: '9007199254740993', unit: 'VND', basis: 'events' },
          { key: 'actualMargin', value: null, unit: 'VND', basis: 'missing_actuals' },
        ],
      },
    ],
  });
  assert.equal(value.sections[0].metrics[0].value, '9007199254740993');
  assert.equal(value.sections[0].metrics[1].value, null);
  assert.equal(
    schemas.reportSchema.safeParse({
      ...value,
      sections: [
        { ...value.sections[0], metrics: [{ key: 'fee', value: 123, unit: 'VND', basis: 'bad' }] },
      ],
    }).success,
    false,
  );
});
test('unknown report kinds and malformed filtering are rejected', () => {
  assert.equal(schemas.reportKindSchema.safeParse('secret-admin').success, false);
  assert.equal(
    schemas.reportFilterSchema.safeParse({ ...filters, from: '2026-10-23' }).success,
    false,
  );
  assert.equal(
    schemas.reportFilterSchema.safeParse({ ...filters, actorId: 'unbounded-input' }).success,
    false,
  );
});
test('audit and technical requests only send their permitted filter fields', async () => {
  let url = '';
  globalThis.fetch = async (input) => {
    url = String(input);
    return ok([], { limit: 50, hasNext: false, nextCursor: null });
  };
  await api.logs(
    'audit',
    { ...filters, warehouseId: id, actorId: id, action: 'TARIFF_CHANGED', kind: 'SCAN' },
    '0123456789abcdef01234567',
  );
  assert.match(url, /action=TARIFF_CHANGED/);
  assert.doesNotMatch(url, /warehouseId=|kind=/);
  await api.logs('logs', {
    ...filters,
    warehouseId: id,
    actorId: id,
    action: 'ignored',
    entityId: id,
    kind: 'SCAN',
  });
  assert.match(url, /warehouseId=/);
  assert.match(url, /kind=SCAN/);
  assert.doesNotMatch(url, /action=|entityId=/);
});

test('a report response for another view is rejected instead of rendered', async () => {
  globalThis.fetch = async () =>
    ok({
      schemaVersion: 1,
      kind: 'finance',
      generatedAt: '2026-10-22T00:00:00Z',
      from: filters.from,
      to: filters.to,
      timezone: 'Asia/Ho_Chi_Minh',
      sections: [],
    });
  await assert.rejects(api.read('seller', filters));
});
test('per-view warehouse requirements and masked webhook evidence are validated', () => {
  const result = schemas.optionsSchema.parse({
    views: ['warehouse', 'audit'],
    warehouses: [],
    warehouseRequired: false,
    warehouseRequiredViews: ['warehouse'],
  });
  assert.deepEqual(result.warehouseRequiredViews, ['warehouse']);
  assert.equal(
    schemas.optionsSchema.safeParse({ ...result, warehouseRequiredViews: ['unknown-admin-view'] })
      .success,
    false,
  );
});

test('headline metrics cannot synthesize a financial field missing from the Staff response', () => {
  const metric = (key, value, unit = 'count') => ({ key, value, unit, basis: 'recorded' });
  const report = {
    kind: 'seller',
    sections: [
      { id: 'orders', status: 'AVAILABLE', metrics: [metric('orders', '2')] },
      {
        id: 'stock',
        status: 'AVAILABLE',
        metrics: [metric('onHand', '100'), metric('nearExpiry', '8'), metric('physicalFree', '70')],
      },
    ],
  };
  assert.deepEqual(
    presentation.headlineMetrics(report).map((row) => row.key),
    ['orders', 'onHand', 'physicalFree', 'nearExpiry'],
  );
  const owner = {
    ...report,
    sections: [
      ...report.sections,
      { id: 'fees', metrics: [metric('serviceFees', '9007199254740993', 'VND')] },
    ],
  };
  assert.equal(presentation.headlineMetrics(owner).at(-1).value, '9007199254740993');
});

test('dashboard formatting preserves exact money, genuine zero and unavailable values', () => {
  assert.equal(
    presentation.formatReportValue('9007199254740993', 'en', 'VND'),
    '9,007,199,254,740,993 VND',
  );
  assert.equal(
    presentation.formatReportValue('-9007199254740993', 'vi', 'VND'),
    '-9.007.199.254.740.993 VND',
  );
  assert.equal(presentation.formatReportValue(null, 'vi', 'VND'), '—');
  assert.equal(presentation.formatReportValue('0', 'en'), '0');
  assert.equal(presentation.formatReportValue('33.33', 'en', 'percent'), '33.33%');
  assert.equal(presentation.barPercent('9007199254740993', BigInt('9007199254740993')), 100);
  assert.equal(presentation.barPercent('0', BigInt('0')), 0);
  assert.equal(presentation.barPercent('-5', BigInt('10')), 0);
});

test('the dashboard count-up reaches the exact amount, including large VND values and losses', () => {
  const { interpolateReportMoney, interpolateReportNumber } = presentation;
  assert.equal(interpolateReportMoney('9007199254740993', 0), '0');
  assert.equal(interpolateReportMoney('9007199254740993', 0.5), '4503599627370496');
  assert.equal(interpolateReportMoney('9007199254740993', 1), '9007199254740993');
  assert.equal(interpolateReportMoney('-8000', 0.5), '-4000');
  assert.equal(interpolateReportMoney('12.5', 0.5), '12.5');

  assert.equal(interpolateReportNumber('42840', 0), '0');
  assert.equal(interpolateReportNumber('42840', 0.5), '21420');
  assert.equal(interpolateReportNumber('42840', 1), '42840');
  assert.equal(interpolateReportNumber('88.73', 0), '0.00');
  assert.equal(interpolateReportNumber('88.73', 0.5), '44.37');
  assert.equal(interpolateReportNumber('88.73', 1), '88.73');
  assert.equal(interpolateReportNumber('-12.5', 0.5), '-6.3');
  assert.equal(interpolateReportNumber('9007199254740993', 1), '9007199254740993');
});

test('carrier presentation aggregates returned statuses exactly without guessing carrier identities', () => {
  const first = '10000000-0000-4000-8000-000000000001';
  const second = '10000000-0000-4000-8000-000000000002';
  const result = presentation.carrierBreakdown([
    { key: first + ':DELIVERED', value: '9007199254740993' },
    { key: first + ':IN_TRANSIT', value: '1' },
    { key: second + ':DELIVERED', value: '5' },
    { key: second + ':FAILED', value: '1' },
  ]);
  assert.equal(result.carriers.length, 2);
  assert.equal(result.carriers[0].id, first);
  assert.equal(result.carriers[0].total.toString(), '9007199254740994');
  assert.equal(result.groups.find((row) => row.key === 'DELIVERED').value, '9007199254740998');
  assert.equal('name' in result.carriers[0], false);
  assert.equal(
    presentation.carrierBreakdown([{ key: 'not-a-carrier:DELIVERED', value: '5' }]),
    null,
  );
  assert.equal(presentation.carrierBreakdown([{ key: first + ':FAILED', value: '-1' }]), null);
  assert.deepEqual(presentation.carrierBreakdown([]), { carriers: [], groups: [] });
});

test('carrier status colors communicate delivered, in-progress, failure and unknown separately', () => {
  assert.equal(presentation.reportTone('DELIVERED'), 'teal');
  assert.equal(presentation.reportTone('IN_TRANSIT'), 'blue');
  assert.equal(presentation.reportTone('FAILED'), 'red');
  assert.equal(presentation.reportTone('RETURNED'), 'amber');
  assert.equal(presentation.reportTone('UNKNOWN'), 'amber');
  assert.equal(presentation.reportTone('CANCELLED'), 'muted');
});

test('a booked freight price snapshot is a period metric, not current stock', () => {
  const metric = {
    key: 'sellerFreight',
    value: '900000',
    unit: 'VND',
    basis: 'seller_freight_snapshot_booked_cohort',
  };
  assert.equal(presentation.metricContextKey(metric, 'finance'), 'selectedPeriod');
  assert.equal(
    presentation.metricContextKey({ ...metric, basis: 'current_physical_snapshot' }, 'seller'),
    'currentStock',
  );
  assert.equal(presentation.metricContextKey({ ...metric, value: null }, 'finance'), 'notMeasured');
  assert.equal(
    presentation.metricContextKey(
      { ...metric, basis: 'recorded_job_execution_dlq_in_24h_not_live_queue' },
      'health',
    ),
    'last24Hours',
  );
});

test('carrier comparisons keep a consistent status order without changing cohort counts', () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const data = presentation.carrierBreakdown([
    { key: id + ':FAILED', value: '2' },
    { key: id + ':RETURNED', value: '1' },
    { key: id + ':IN_TRANSIT', value: '3' },
    { key: id + ':DELIVERED', value: '14' },
  ]);
  assert.deepEqual(
    data.groups.map((row) => row.key),
    ['DELIVERED', 'IN_TRANSIT', 'RETURNED', 'FAILED'],
  );
  assert.deepEqual(
    data.carriers[0].groups.map((row) => row.key),
    ['DELIVERED', 'IN_TRANSIT', 'RETURNED', 'FAILED'],
  );
  assert.equal(data.carriers[0].total.toString(), '20');
  assert.equal(data.groups.find((row) => row.key === 'FAILED').value, '2');
});

test('compact chart formatter handles BigInt VND values, negatives and unavailable measurements safely', () => {
  assert.equal(presentation.formatCompactReportValue(null, 'vi', 'VND'), '—');
  assert.equal(presentation.formatCompactReportValue('0', 'vi'), '0');
  assert.equal(presentation.formatCompactReportValue('850', 'en'), '850');
  assert.equal(presentation.formatCompactReportValue('82000', 'vi', 'VND'), '82.000 ₫');
  assert.equal(presentation.formatCompactReportValue('15000', 'en'), '15K');
  assert.equal(presentation.formatCompactReportValue('2500000', 'vi', 'VND'), '2,5 Tr ₫');
  assert.equal(presentation.formatCompactReportValue('-1200000000', 'vi', 'VND'), '-1,2 Tỷ ₫');
  assert.equal(
    presentation.formatCompactReportValue('9007199254740993', 'en', 'VND'),
    '9,007,199.3B ₫',
  );
});

test('bar chart scale never clips values like 82000 and handles BigInt and negative margins', () => {
  const zeroScale = presentation.computeBarScale(['0', '0'], 4);
  assert.equal(zeroScale.min, BigInt(0));
  assert.equal(zeroScale.max, BigInt(4));
  assert.equal(zeroScale.zeroRatio, 1);

  const vndScale = presentation.computeBarScale(
    ['82000', '52000', '67000', '44000', '8000', '15000'],
    4,
  );
  assert.equal(vndScale.max, BigInt(100000));
  assert.ok(vndScale.max >= BigInt(82000));
  assert.equal(presentation.barValueGeometry('82000', vndScale).heightRatio, 0.82);

  const bigScale = presentation.computeBarScale(['9007199254740993', '1000'], 4);
  assert.ok(bigScale.max >= BigInt('9007199254740993'));
  assert.equal(bigScale.ticks.length, 5);
  const bigGeom = presentation.barValueGeometry('9007199254740993', bigScale);
  assert.equal(bigGeom.isNegative, false);
  assert.ok(bigGeom.heightRatio > 0.5 && bigGeom.heightRatio <= 1);

  const mixedScale = presentation.computeBarScale(['120000', '-35000'], 4);
  assert.ok(mixedScale.min < BigInt(0));
  assert.ok(mixedScale.max > BigInt(0));
  assert.ok(mixedScale.zeroRatio > 0 && mixedScale.zeroRatio < 1);
  const negGeom = presentation.barValueGeometry('-35000', mixedScale);
  assert.equal(negGeom.isNegative, true);
  assert.equal(negGeom.topRatio, mixedScale.zeroRatio);
  assert.ok(negGeom.heightRatio > 0);
});

test('donut segments compute exact BigInt shares and handle empty or zero groups', () => {
  assert.deepEqual(presentation.computeDonutSegments([]), { total: BigInt(0), segments: [] });
  assert.deepEqual(presentation.computeDonutSegments([{ key: 'DELIVERED', value: '0' }]), {
    total: BigInt(0),
    segments: [],
  });
  const donut = presentation.computeDonutSegments([
    { key: 'DELIVERED', value: '75' },
    { key: 'FAILED', value: '25' },
  ]);
  assert.equal(donut.total, BigInt(100));
  assert.equal(donut.segments.length, 2);
  assert.equal(donut.segments[0].share, 75);
  assert.equal(donut.segments[1].share, 25);
  assert.equal(donut.segments[0].startPercent, 0);
  assert.equal(donut.segments[1].startPercent, 75);
});
