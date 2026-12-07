import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTranslator } from 'next-intl';
import ts from 'typescript';
import { createServer } from 'vite';

let server;
let policy;
let presenter;
let schema;
let worklistApi;
let apiClient;
let ApiError;

const hashUuid = '11111111-2222-c333-e444-555555555555';
const warehouseId = '00000000-0000-4000-8000-000000000010';
const fulfillmentOrderId = '00000000-0000-4000-8000-000000000020';

function makeBaseItem(overrides = {}) {
  return {
    id: hashUuid,
    source: 'OPERATIONS',
    hasOperationsDetail: true,
    type: 'ORDER',
    reasonCode: 'ORDER_FAILED',
    status: 'OPEN',
    priorityTier: 3,
    version: 1,
    reference: 'DH-1001',
    aggregateType: 'order',
    aggregateId: '00000000-0000-4000-8000-000000000030',
    orderCode: 'DH-1001',
    parcelNo: null,
    fulfillmentOrderId: null,
    fulfillmentStatus: null,
    trackingNumber: null,
    warehouseId,
    warehouseCode: 'HAN-01',
    warehouseName: 'Kho Hà Nội',
    sellerId: null,
    sellerName: 'Cửa hàng Minh An',
    sourceStatus: 'FAILED',
    ownership: 'UNASSIGNED',
    isAssigned: false,
    isAssignedToMe: false,
    hasAddressErrorEvidence: false,
    isLabelRetryScheduled: false,
    readyAt: null,
    deadline: null,
    lastProgressAt: null,
    stallHours: null,
    resolution: null,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:30:00Z',
    actions: {
      primaryKind: 'VIEW_DETAIL',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: false,
      canRetryLabel: false,
      canManageOperations: true,
    },
    ...overrides,
  };
}

function capsForRoles(roleNames, actorScope = 'PLATFORM') {
  const effective = policy.getEffectiveRoles(roleNames, actorScope);
  return {
    canOpenPicking: policy.isRouteAllowed(effective, '/warehouse/picking'),
    canOpenPacking: policy.isRouteAllowed(effective, '/warehouse/packing'),
    canOpenHandover: policy.isRouteAllowed(effective, '/warehouse/handover'),
    canManageOperations: policy.can(effective, 'exceptions.manage'),
    canClaimSla: policy.can(effective, 'shipments.sla.assign'),
    canRetryLabel: policy.can(effective, 'shipments.sla.assign'),
  };
}

before(async () => {
  server = await createServer({
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    root: fileURLToPath(new URL('..', import.meta.url)),
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  policy = await server.ssrLoadModule('/src/lib/accessPolicy.ts');
  presenter = await server.ssrLoadModule('/src/features/exceptions/lib/worklistPresenter.ts');
  schema = await server.ssrLoadModule(
    '/src/features/exceptions/schemas/exceptionWorklistSchema.ts',
  );
  ({ exceptionWorklistApi: worklistApi } = await server.ssrLoadModule(
    '/src/features/exceptions/api/exceptionWorklistApi.ts',
  ));
  ({ apiClient, ApiError } = await server.ssrLoadModule('/src/services/apiClient.ts'));
});

after(async () => server?.close());

test('schema accepts PostgreSQL hash-derived UUIDs and rejects unexpected keys strictly', () => {
  const payload = {
    items: [makeBaseItem()],
    nextCursor: null,
    counts: { all: 1, mine: 0, unassigned: 1 },
    warehouses: [{ id: warehouseId, code: 'HAN-01', name: 'Kho Hà Nội' }],
    collection: {
      status: 'AVAILABLE',
      queuesScanned: 3,
      checkedAt: '2026-12-01T08:30:00Z',
      lastSuccessAt: '2026-12-01T08:30:00Z',
    },
    focusedItem: null,
  };

  const parsed = schema.exceptionWorklistResponseSchema.parse(payload);
  assert.equal(parsed.items[0].id, hashUuid);

  assert.throws(() =>
    schema.exceptionWorklistResponseSchema.parse({
      ...payload,
      items: [{ ...payload.items[0], codAmount: 500000 }],
    }),
  );
});

test('API client strips incompatible/empty filters and honors AbortSignal', async () => {
  const originalGet = apiClient.get;
  let capturedParams = null;

  apiClient.get = async (_path, config) => {
    capturedParams = config?.params;
    return {
      data: {
        items: [],
        nextCursor: null,
        counts: { all: 0, mine: 0, unassigned: 0 },
        warehouses: [],
        collection: {
          status: 'AVAILABLE',
          queuesScanned: 0,
          checkedAt: null,
          lastSuccessAt: null,
        },
        focusedItem: null,
      },
    };
  };

  try {
    await worklistApi.list({
      state: 'ACTIVE',
      ownership: 'ALL',
      warehouseId: null,
      source: 'SLA',
      type: 'ORDER',
      reason: 'SLA.HANDOVER_OVERDUE',
      highlight: null,
    });
    assert.deepEqual(capturedParams, {
      state: 'ACTIVE',
      ownership: 'ALL',
      source: 'SLA',
      reason: 'SLA.HANDOVER_OVERDUE',
    });

    await worklistApi.list({
      state: 'OPEN',
      source: 'OPERATIONS',
      type: 'QUEUE',
      reason: 'SLA.TRACKING_STALLED',
    });
    assert.deepEqual(capturedParams, {
      state: 'OPEN',
      source: 'OPERATIONS',
      type: 'QUEUE',
    });

    await worklistApi.list({
      state: 'ACTIVE',
      source: null,
      type: 'ORDER',
      reason: 'SLA.HANDOVER_OVERDUE',
    });
    assert.deepEqual(capturedParams, {
      state: 'ACTIVE',
      reason: 'SLA.HANDOVER_OVERDUE',
    });
  } finally {
    apiClient.get = originalGet;
  }
});

test('primary action resolution honors ORCA RBAC boundaries and fallback rules across roles', () => {
  const overdueHandover = makeBaseItem({
    source: 'SLA',
    hasOperationsDetail: false,
    reasonCode: 'SLA.HANDOVER_OVERDUE',
    fulfillmentOrderId,
    fulfillmentStatus: 'PACKED',
    actions: {
      primaryKind: 'OPEN_WORKFLOW_STEP',
      workflowStep: 'HANDOVER',
      canCorrectAddress: false,
      canClaimSla: true,
      canRetryLabel: false,
      canManageOperations: false,
    },
  });

  // Warehouse Manager opens workflow step directly with warehouse + fulfillment params (and seller when present).
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(overdueHandover, capsForRoles(['WAREHOUSE_MANAGER'])),
    {
      kind: 'OPEN_WORKFLOW_STEP',
      workflowStep: 'HANDOVER',
      href: `/warehouse/handover?warehouse=${warehouseId}&fulfillment=${fulfillmentOrderId}`,
    },
  );
  const sellerGuid = '00000000-0000-4000-8000-000000000088';
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(
      { ...overdueHandover, sellerId: sellerGuid },
      capsForRoles(['WAREHOUSE_MANAGER']),
    ),
    {
      kind: 'OPEN_WORKFLOW_STEP',
      workflowStep: 'HANDOVER',
      href: `/warehouse/handover?warehouse=${warehouseId}&seller=${sellerGuid}&fulfillment=${fulfillmentOrderId}`,
    },
  );

  // Admin & Ops Dispatcher fall back to VIEW_DETAIL on overdue handover (decision #2).
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(overdueHandover, capsForRoles(['ORCA_ADMIN'])),
    { kind: 'VIEW_DETAIL' },
  );
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(overdueHandover, capsForRoles(['OPS_DISPATCHER'])),
    { kind: 'VIEW_DETAIL' },
  );

  // Missing fulfillmentOrderId falls back even for Warehouse Manager.
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(
      { ...overdueHandover, fulfillmentOrderId: null },
      capsForRoles(['WAREHOUSE_MANAGER']),
    ),
    { kind: 'VIEW_DETAIL' },
  );

  // Multi-role user retains both warehouse workflow navigation and SLA/Ops mutations.
  assert.equal(
    presenter.resolveWorklistPrimaryAction(
      overdueHandover,
      capsForRoles(['OPS_DISPATCHER', 'WAREHOUSE_MANAGER']),
    ).kind,
    'OPEN_WORKFLOW_STEP',
  );

  // Address error only enables CORRECT_ADDRESS when Ops Dispatcher AND address evidence confirmed.
  const addressIssue = makeBaseItem({
    hasAddressErrorEvidence: true,
    actions: {
      primaryKind: 'CORRECT_ADDRESS',
      workflowStep: null,
      canCorrectAddress: true,
      canClaimSla: false,
      canRetryLabel: false,
      canManageOperations: true,
    },
  });
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(addressIssue, capsForRoles(['OPS_DISPATCHER'])),
    { kind: 'CORRECT_ADDRESS' },
  );
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(addressIssue, capsForRoles(['ORCA_ADMIN'])),
    { kind: 'VIEW_DETAIL' },
  );
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(
      { ...addressIssue, hasAddressErrorEvidence: false },
      capsForRoles(['OPS_DISPATCHER']),
    ),
    { kind: 'VIEW_DETAIL' },
  );

  // Label retries exhausted: CLAIM_SLA -> RETRY_LABEL (when assigned to me) -> VIEW_DETAIL when queued.
  const labelMissingOpen = makeBaseItem({
    source: 'SLA',
    hasOperationsDetail: false,
    reasonCode: 'DISPATCH.LABEL_RETRIES_EXHAUSTED',
    status: 'OPEN',
    actions: {
      primaryKind: 'CLAIM_SLA',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: true,
      canRetryLabel: false,
      canManageOperations: false,
    },
  });
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(labelMissingOpen, capsForRoles(['OPS_DISPATCHER'])),
    { kind: 'CLAIM_SLA' },
  );
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(labelMissingOpen, capsForRoles(['WAREHOUSE_MANAGER'])),
    { kind: 'VIEW_DETAIL' },
  );

  const labelRetryReady = makeBaseItem({
    source: 'SLA',
    hasOperationsDetail: false,
    reasonCode: 'DISPATCH.LABEL_RETRIES_EXHAUSTED',
    status: 'ASSIGNED',
    ownership: 'MINE',
    isAssigned: true,
    isAssignedToMe: true,
    isLabelRetryScheduled: false,
    actions: {
      primaryKind: 'RETRY_LABEL',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: false,
      canRetryLabel: true,
      canManageOperations: false,
    },
  });
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(labelRetryReady, capsForRoles(['ORCA_ADMIN'])),
    { kind: 'RETRY_LABEL' },
  );
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(
      { ...labelRetryReady, isLabelRetryScheduled: true },
      capsForRoles(['ORCA_ADMIN']),
    ),
    { kind: 'VIEW_DETAIL' },
  );

  // Resolved items always view details.
  assert.deepEqual(
    presenter.resolveWorklistPrimaryAction(
      { ...addressIssue, status: 'RESOLVED' },
      capsForRoles(['OPS_DISPATCHER']),
    ),
    { kind: 'VIEW_DETAIL' },
  );
});

test('pagination dedup, focusedItem exclusion, URL param sync, and scope key isolation', () => {
  const a = makeBaseItem({ id: '11111111-1111-4111-8111-000000000001' });
  const b = makeBaseItem({ id: '11111111-1111-4111-8111-000000000002' });
  const c = makeBaseItem({ id: '11111111-1111-4111-8111-000000000003' });

  const merged = presenter.mergeWorklistItems([a, b], [b, c]);
  assert.deepEqual(
    merged.map((item) => item.id),
    [a.id, b.id, c.id],
  );

  const mainOnly = presenter.excludeFocusedItem(merged, b);
  assert.deepEqual(
    mainOnly.map((item) => item.id),
    [a.id, c.id],
  );

  // Legacy deep link preserves warehouse, reason, and highlight; incompatible source+type cleared.
  const parsed = presenter.parseWorklistUrlParams(
    new URLSearchParams(
      `warehouse=${warehouseId}&source=SLA&type=ORDER&reason=SLA.HANDOVER_OVERDUE&highlight=${hashUuid}`,
    ),
  );
  assert.equal(parsed.warehouseId, warehouseId);
  assert.equal(parsed.source, 'SLA');
  assert.equal(parsed.type, null);
  assert.equal(parsed.reason, 'SLA.HANDOVER_OVERDUE');
  assert.equal(parsed.highlight, hashUuid);

  // Without explicit source, type and reason cannot both be active; reason wins cleanly.
  const mutuallyExclusive = presenter.parseWorklistUrlParams(
    new URLSearchParams('type=ORDER&reason=SLA.HANDOVER_OVERDUE'),
  );
  assert.equal(mutuallyExclusive.type, null);
  assert.equal(mutuallyExclusive.reason, 'SLA.HANDOVER_OVERDUE');

  const roundtrip = presenter.serializeWorklistUrlParams(parsed).toString();
  assert.match(roundtrip, /warehouse=/);
  assert.match(roundtrip, /reason=SLA\.HANDOVER_OVERDUE/);
  assert.match(roundtrip, /highlight=/);

  const scope1 = presenter.worklistScopeKey(
    { userId: 'u1', tenantId: null, roles: ['OPS_DISPATCHER'], warehouseIds: [], revision: 1 },
    parsed,
  );
  const scope2 = presenter.worklistScopeKey(
    { userId: 'u1', tenantId: null, roles: ['OPS_DISPATCHER'], warehouseIds: [], revision: 2 },
    parsed,
  );
  assert.notEqual(scope1, scope2);
});

test('error classification and Vietnam timezone formatting behave deterministically', () => {
  assert.equal(
    presenter.classifyWorklistLoadError(new ApiError('Forbidden', 403, 'FORBIDDEN')),
    'forbidden',
  );
  assert.equal(
    presenter.classifyWorklistLoadError(new ApiError('Bad filter', 400, 'BAD_REQUEST')),
    'validation',
  );
  assert.equal(
    presenter.classifySlaMutationError(new ApiError('Version mismatch', 409, 'CONFLICT')),
    'conflict',
  );
  assert.equal(
    presenter.classifySlaMutationError(new ApiError('Gateway down', 503, 'UNAVAILABLE')),
    'uncertain',
  );

  // 2026-12-01T17:30:00Z is 2026-12-02 00:30 in Asia/Ho_Chi_Minh (+07:00).
  const formatted = presenter.formatVietnamTimestamp('2026-12-01T17:30:00Z', 'vi');
  assert.ok(formatted?.includes('00:30'), `Expected 00:30 VN time, got ${formatted}`);
});

test('vi and en ExceptionWorklist catalogs stay in sync and preserve pure Vietnamese copy', async () => {
  const [viRaw, enRaw, pageSource, worklistSource] = await Promise.all([
    readFile(new URL('../messages/vi.json', import.meta.url), 'utf8'),
    readFile(new URL('../messages/en.json', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/workspace/ExceptionsPage.tsx', import.meta.url), 'utf8'),
    readFile(
      new URL('../src/features/exceptions/components/ExceptionWorklist.tsx', import.meta.url),
      'utf8',
    ),
  ]);

  const vi = JSON.parse(viRaw);
  const en = JSON.parse(enRaw);

  assert.equal(vi.Sidebar.exceptions, 'Việc cần xử lý');
  assert.equal(en.Sidebar.exceptions, 'Work queue');

  function flatten(node, prefix = '') {
    const out = {};
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof value === 'string') {
        out[path] = value;
      } else if (value && typeof value === 'object') {
        Object.assign(out, flatten(value, path));
      }
    }
    return out;
  }

  const viFlat = flatten(vi.ExceptionWorklist);
  const enFlat = flatten(en.ExceptionWorklist);
  assert.deepEqual(Object.keys(viFlat).sort(), Object.keys(enFlat).sort());

  const extractPlaceholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(viFlat)) {
    assert.deepEqual(
      extractPlaceholders(viFlat[key]),
      extractPlaceholders(enFlat[key]),
      `Placeholder mismatch at ExceptionWorklist.${key}`,
    );
  }

  const forbiddenTerms =
    /\b(pick|putback|putaway|wave|booking|retry|reservation|manager|staff|admin|cut-off|downtime|barcode|zoom|snapshot|payload|quarantine|sellable|QC|ASN|SKU)\b/i;
  for (const [key, value] of Object.entries(viFlat)) {
    assert.equal(
      forbiddenTerms.test(value),
      false,
      `Forbidden operational English jargon in vi ExceptionWorklist.${key}: ${value}`,
    );
  }

  assert.match(pageSource, /<Can capability="exceptions\.view">/);
  assert.match(pageSource, /<ExceptionWorklist \/>/);
  assert.doesNotMatch(worklistSource, /@\/features\/orders\/|@\/features\/shipments\//);
  assert.doesNotMatch(worklistSource, /overdueOpenCount/);
  assert.match(worklistSource, /counts\?\.all \?\? '—'/);
});

test('resolves SLA filter labels in both locales through next-intl', async () => {
  const expectedLabels = {
    vi: ['Quá hạn bàn giao', 'Chưa cập nhật hành trình', 'Chưa lấy được nhãn vận chuyển'],
    en: ['Handover overdue', 'Tracking stalled', 'Shipping label missing'],
  };

  for (const [locale, labels] of Object.entries(expectedLabels)) {
    const { ExceptionWorklist } = JSON.parse(
      await readFile(new URL(`../messages/${locale}.json`, import.meta.url), 'utf8'),
    );
    const t = createTranslator({
      locale,
      messages: { ExceptionWorklist },
      namespace: 'ExceptionWorklist',
    });

    assert.deepEqual(
      [
        t('filters.reasons.SLA.HANDOVER_OVERDUE'),
        t('filters.reasons.SLA.TRACKING_STALLED'),
        t('filters.reasons.DISPATCH.LABEL_RETRIES_EXHAUSTED'),
      ],
      labels,
      locale,
    );
  }
});

function createWorklistHookHarness({ listHandler }) {
  const source = readFileSync(
    new URL('../src/features/exceptions/hooks/useExceptionWorklist.ts', import.meta.url),
    'utf8',
  );
  const tree = ts.createSourceFile(
    'useExceptionWorklist.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const fnNode = tree.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'useExceptionWorklist',
  );
  assert.ok(fnNode, 'Expected useExceptionWorklist function');
  const code = ts
    .transpileModule(fnNode.getText(tree), {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    })
    .outputText.replace(/^export\s+/, '');

  const stateSlots = [];
  const refSlots = [];
  const memoSlots = [];
  const effectSlots = [];
  let stateCursor = 0;
  let refCursor = 0;
  let memoCursor = 0;
  let effectCursor = 0;
  let searchParams = new URLSearchParams();
  let realtimeCallback = null;

  function depsChanged(prev, next) {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return next.some((item, idx) => !Object.is(item, prev[idx]));
  }

  const bindings = {
    window: {
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: (cb) => cb(),
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      scrollTo: () => {},
      scrollY: 0,
    },
    document: {
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {},
      querySelector: () => null,
      activeElement: null,
      body: null,
    },
    SCROLL_STORAGE_PREFIX: 'orca.exceptions.scroll:',
    DEFAULT_WORKLIST_FILTERS: presenter.DEFAULT_WORKLIST_FILTERS,
    buildBackToOutboundPath: presenter.buildBackToOutboundPath,
    buildWorklistQueryParams: presenter.buildWorklistQueryParams,
    classifySlaMutationError: presenter.classifySlaMutationError,
    classifyWorklistLoadError: presenter.classifyWorklistLoadError,
    excludeFocusedItem: presenter.excludeFocusedItem,
    matchesWorklistHighlight: presenter.matchesWorklistHighlight,
    mergeWorklistItems: presenter.mergeWorklistItems,
    parseWorklistUrlParams: presenter.parseWorklistUrlParams,
    serializeWorklistUrlParams: presenter.serializeWorklistUrlParams,
    worklistScopeKey: presenter.worklistScopeKey,
    REALTIME_SYNC_AREAS: {
      SLA_EXCEPTIONS: 'sla',
      SHIPMENTS_TRACKING: 'tracking',
      OUTBOUND_ORDERS: 'orders',
      OUTBOUND_PICKING: 'picking',
      OUTBOUND_PACKING: 'packing',
      OUTBOUND_HANDOVER: 'handover',
      WAREHOUSES_ASSIGNMENTS: 'wh',
    },
    useRealtimeSync: (_areas, cb) => {
      realtimeCallback = cb;
    },
    useAccess: () => ({ can: () => true, isRouteAllowed: () => true }),
    useAuthStore: (selector) =>
      selector({
        user: { userId: 'u1', tenantId: null, roles: ['OPS_DISPATCHER'], warehouseIds: [warehouseId] },
        revision: 1,
      }),
    useLocation: () => ({ search: searchParams.toString() ? `?${searchParams.toString()}` : '' }),
    useSearchParams: () => [
      searchParams,
      (updater) => {
        searchParams = typeof updater === 'function' ? updater(searchParams) : updater;
      },
    ],
    exceptionWorklistApi: { list: listHandler },
    slaExceptionCommands: { assign: async () => {}, retryLabel: async () => {} },
    useState: (initial) => {
      const slot = stateCursor++;
      if (!(slot in stateSlots)) {
        stateSlots[slot] = typeof initial === 'function' ? initial() : initial;
      }
      return [
        stateSlots[slot],
        (value) => {
          stateSlots[slot] = typeof value === 'function' ? value(stateSlots[slot]) : value;
        },
      ];
    },
    useRef: (initial) => {
      const slot = refCursor++;
      if (!(slot in refSlots)) refSlots[slot] = { current: initial };
      return refSlots[slot];
    },
    useMemo: (fn, deps) => {
      const slot = memoCursor++;
      if (!(slot in memoSlots) || depsChanged(memoSlots[slot].deps, deps)) {
        memoSlots[slot] = { value: fn(), deps };
      }
      return memoSlots[slot].value;
    },
    useCallback: (fn, deps) => {
      const slot = memoCursor++;
      if (!(slot in memoSlots) || depsChanged(memoSlots[slot].deps, deps)) {
        memoSlots[slot] = { value: fn, deps };
      }
      return memoSlots[slot].value;
    },
    useEffect: (fn, deps) => {
      const slot = effectCursor++;
      effectSlots[slot] = {
        fn,
        deps,
        prevDeps: effectSlots[slot]?.deps,
        cleanup: effectSlots[slot]?.cleanup,
      };
    },
  };

  const useHook = new Function(
    ...Object.keys(bindings),
    `${code}; return useExceptionWorklist;`,
  )(...Object.values(bindings));

  function render() {
    stateCursor = 0;
    refCursor = 0;
    memoCursor = 0;
    effectCursor = 0;
    const result = useHook();
    for (const effect of effectSlots) {
      if (depsChanged(effect.prevDeps, effect.deps)) {
        effect.cleanup?.();
        effect.cleanup = effect.fn();
      }
    }
    return result;
  }

  return {
    render,
    triggerRealtime: () => realtimeCallback?.(),
  };
}

test('useExceptionWorklist clears scoped items, counts, warehouses, and open detail modal on 403 refresh or loadMore', async () => {
  const item1 = makeBaseItem({ id: '11111111-1111-4111-8111-000000000001' });
  const okPayload = {
    items: [item1],
    nextCursor: 'cursor-1',
    counts: { all: 5, mine: 2, unassigned: 3 },
    warehouses: [{ id: warehouseId, code: 'HAN-01', name: 'Kho Hà Nội' }],
    collection: {
      status: 'AVAILABLE',
      queuesScanned: 3,
      checkedAt: '2026-12-01T08:30:00Z',
      lastSuccessAt: '2026-12-01T08:30:00Z',
    },
    focusedItem: null,
  };

  let mode = 'ok';
  const harness = createWorklistHookHarness({
    listHandler: async () => {
      if (mode === 'forbidden') throw new ApiError('Forbidden', 403, 'AUTH.FORBIDDEN');
      return okPayload;
    },
  });

  let state = harness.render();
  await new Promise(setImmediate);
  state = harness.render();
  assert.equal(state.items.length, 1);
  assert.equal(state.counts?.all, 5);

  state.openDetailModal(item1, 'DETAIL');
  state = harness.render();
  assert.equal(state.detailSession?.item.id, item1.id);

  // Realtime refresh receives 403 -> must fail closed immediately
  mode = 'forbidden';
  harness.triggerRealtime();
  await new Promise(setImmediate);
  state = harness.render();
  assert.equal(state.loadError, 'forbidden');
  assert.equal(state.refreshError, null);
  assert.deepEqual(state.items, []);
  assert.equal(state.focusedItem, null);
  assert.equal(state.nextCursor, null);
  assert.equal(state.counts, null);
  assert.deepEqual(state.warehouses, []);
  assert.equal(state.collection, null);
  assert.equal(state.detailSession, null);

  // Reload OK, open modal again, then 403 during loadMore also fails closed
  mode = 'ok';
  await state.loadInitial({ preserveItems: false });
  state = harness.render();
  state.openDetailModal(item1, 'DETAIL');
  state = harness.render();
  assert.equal(state.items.length, 1);
  assert.equal(state.detailSession?.item.id, item1.id);

  mode = 'forbidden';
  await state.loadMore();
  state = harness.render();
  assert.equal(state.loadError, 'forbidden');
  assert.deepEqual(state.items, []);
  assert.equal(state.counts, null);
  assert.equal(state.detailSession, null);
  assert.equal(state.isLoadingMore, false);
});

test('useExceptionWorklist resets isLoadingMore when loadMore is aborted by refresh or filter change', async () => {
  const item1 = makeBaseItem({ id: '11111111-1111-4111-8111-000000000001' });
  const item2 = makeBaseItem({ id: '11111111-1111-4111-8111-000000000002' });
  const baseResponse = {
    items: [item1],
    nextCursor: 'cursor-1',
    counts: { all: 2, mine: 0, unassigned: 2 },
    warehouses: [{ id: warehouseId, code: 'HAN-01', name: 'Kho Hà Nội' }],
    collection: {
      status: 'AVAILABLE',
      queuesScanned: 1,
      checkedAt: '2026-12-01T08:30:00Z',
      lastSuccessAt: '2026-12-01T08:30:00Z',
    },
    focusedItem: null,
  };

  let holdLoadMore = true;
  let loadMoreCalls = 0;
  const harness = createWorklistHookHarness({
    listHandler: async (params, signal) => {
      if (params.cursor) {
        loadMoreCalls += 1;
        if (holdLoadMore) {
          return new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          });
        }
        return { ...baseResponse, items: [item2], nextCursor: null };
      }
      return baseResponse;
    },
  });

  let state = harness.render();
  await new Promise(setImmediate);
  state = harness.render();
  assert.equal(state.nextCursor, 'cursor-1');

  // Start loadMore (hangs until aborted)
  const pendingLoadMore = state.loadMore();
  state = harness.render();
  assert.equal(state.isLoadingMore, true);

  // Realtime refresh aborts the in-flight loadMore
  await state.loadInitial({ preserveItems: true });
  await pendingLoadMore;
  state = harness.render();
  assert.equal(state.isLoadingMore, false);

  // Subsequent loadMore is NOT locked out and fetches page 2
  holdLoadMore = false;
  await state.loadMore();
  state = harness.render();
  assert.equal(loadMoreCalls, 2);
  assert.equal(state.isLoadingMore, false);
  assert.deepEqual(
    state.items.map((entry) => entry.id),
    [item1.id, item2.id],
  );
  assert.equal(state.nextCursor, null);

  // Filter change while loadMore is in-flight also clears isLoadingMore
  await state.loadInitial({ preserveItems: false });
  state = harness.render();
  holdLoadMore = true;
  const inflightBeforeFilter = state.loadMore();
  state = harness.render();
  assert.equal(state.isLoadingMore, true);
  state.updateFilters({ ownership: 'MINE' });
  state = harness.render();
  await inflightBeforeFilter;
  await new Promise(setImmediate);
  state = harness.render();
  assert.equal(state.isLoadingMore, false);
});
