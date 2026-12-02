import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

function loadDeclaration(relativePath, name) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const tree = ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const declaration = tree.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name,
  );
  assert.ok(declaration, `Expected function ${name} in ${relativePath}`);
  const code = ts
    .transpileModule(declaration.getText(tree), {
      compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
    })
    .outputText.replace(/^export\s+/, '');
  return { code, tree };
}

function flatten(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(flatten);
  return [node, ...(node.children ?? []).flatMap(flatten)];
}

function createOutboundHarness({
  initialPathname = '/warehouse/picking',
  initialSearch = '',
  user = { userId: 'mgr-1' },
  revision = 1,
  warehouses = async () => [],
  sellers = async () => [],
} = {}) {
  const { code } = loadDeclaration(
    '../src/features/orders/components/OutboundWorkspace.tsx',
    'OutboundWorkspace',
  );
  const stateSlots = [];
  const refSlots = [];
  const effectSlots = [];
  let stateCursor = 0;
  let refCursor = 0;
  let effectCursor = 0;
  let idSeq = 0;
  let pathname = initialPathname;
  let searchParams = new URLSearchParams(initialSearch);
  let currentUser = user;
  let currentRevision = revision;
  const navigations = [];

  const WAREHOUSE_OUTBOUND_TABS = [
    { key: 'warehouse_picking', href: '/warehouse/picking' },
    { key: 'warehouse_packing', href: '/warehouse/packing' },
    { key: 'warehouse_handover', href: '/warehouse/handover' },
  ];

  const bindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    Suspense: 'Suspense',
    Outlet: 'Outlet',
    PageHeader: 'PageHeader',
    Card: 'Card',
    Select: 'Select',
    Tabs: 'Tabs',
    Alert: 'Alert',
    Button: 'Button',
    PackageCheck: 'PackageCheck',
    PackageSearch: 'PackageSearch',
    Store: 'Store',
    Truck: 'Truck',
    Warehouse: 'Warehouse',
    WAREHOUSE_OUTBOUND_TABS,
    HANDOFF_PARAM_KEYS: [
      'warehouse',
      'seller',
      'wave',
      'line',
      'fulfillment',
      'exception',
      'intent',
    ],
    TAB_ICONS: {
      warehouse_picking: 'PackageSearch',
      warehouse_packing: 'PackageCheck',
      warehouse_handover: 'Truck',
    },
    useId: () => `tab-${++idSeq}`,
    useLocation: () => ({ pathname }),
    useNavigate: () => (target) => {
      navigations.push(target);
      if (typeof target === 'string') pathname = target;
    },
    useSearchParams: () => [
      searchParams,
      (updater) => {
        searchParams = typeof updater === 'function' ? updater(searchParams) : updater;
      },
    ],
    useTranslations: (ns) => (key) => `${ns}.${key}`,
    useAuthStore: Object.assign(
      (selector) => selector({ user: currentUser, revision: currentRevision }),
      {
        getState: () => ({ user: currentUser, revision: currentRevision }),
      },
    ),
    pickingApi: { warehouses, sellers },
    useState: (initial) => {
      const slot = stateCursor++;
      if (!(slot in stateSlots)) stateSlots[slot] = initial;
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

  const OutboundWorkspace = new Function(
    ...Object.keys(bindings),
    `${code}; return OutboundWorkspace;`,
  )(...Object.values(bindings));

  function depsChanged(prev, next) {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return next.some((item, idx) => !Object.is(item, prev[idx]));
  }

  function render() {
    stateCursor = 0;
    refCursor = 0;
    effectCursor = 0;
    const ui = OutboundWorkspace();
    for (const effect of effectSlots) {
      if (depsChanged(effect.prevDeps, effect.deps)) {
        effect.cleanup?.();
        effect.cleanup = effect.fn();
      }
    }
    return ui;
  }

  return {
    render,
    navigations,
    getSearchParams: () => searchParams,
    setAuth: (nextUser, nextRevision) => {
      currentUser = nextUser;
      currentRevision = nextRevision;
    },
  };
}

test('OutboundWorkspace cascades warehouse -> shop selection and preserves both across all 3 tabs', async () => {
  const list = [
    { id: 'wh-1', code: 'BD', name: 'Ba Đình' },
    { id: 'wh-2', code: 'CG', name: 'Cầu Giấy' },
  ];
  const sellersByWarehouse = {
    'wh-1': [{ id: 'seller-bd', name: 'Shop Ba Đình' }],
    'wh-2': [
      { id: 'seller-1', name: 'Shop Alpha' },
      { id: 'seller-2', name: 'Shop Beta' },
    ],
  };
  const sellerCalls = [];
  const harness = createOutboundHarness({
    initialPathname: '/warehouse/picking',
    warehouses: async () => list,
    sellers: async (whId) => {
      sellerCalls.push(whId);
      return sellersByWarehouse[whId] ?? [];
    },
  });

  let ui = harness.render();
  assert.ok(JSON.stringify(ui).includes('WarehouseOutbound.loading'));
  await new Promise(setImmediate);

  ui = harness.render();
  const header = flatten(ui).find((n) => n.type === 'PageHeader');
  assert.ok(header, 'PageHeader exists');
  const headerSelects = flatten(header.props.actions).filter((n) => n.type === 'Select');
  assert.equal(headerSelects.length, 2, 'Both warehouse and shop Select sit in PageHeader');
  const [warehouseSelect, sellerSelect] = headerSelects;
  assert.equal(warehouseSelect.props.label, 'WarehouseOutbound.warehouseLabel');
  assert.equal(sellerSelect.props.label, 'WarehouseOutbound.sellerLabel');
  assert.equal(
    sellerSelect.props.disabled,
    true,
    'Shop Select stays disabled before warehouse choice',
  );
  assert.deepEqual(warehouseSelect.props.options, [
    { value: 'wh-1', label: 'BD — Ba Đình' },
    { value: 'wh-2', label: 'CG — Cầu Giấy' },
  ]);
  assert.ok(JSON.stringify(ui).includes('WarehouseOutbound.selectTitle'));
  assert.equal(
    flatten(ui).some((n) => n.type === 'Outlet'),
    false,
  );

  // Select warehouse wh-2 -> loads sellers for wh-2 and waits for shop choice
  warehouseSelect.props.onChange({ target: { value: 'wh-2' } });
  ui = harness.render();
  await new Promise(setImmediate);
  assert.deepEqual(sellerCalls, ['wh-2']);
  ui = harness.render();
  const [, loadedSellerSelect] = flatten(
    flatten(ui).find((n) => n.type === 'PageHeader').props.actions,
  ).filter((n) => n.type === 'Select');
  assert.equal(loadedSellerSelect.props.disabled, false);
  assert.deepEqual(loadedSellerSelect.props.options, [
    { value: 'seller-1', label: 'Shop Alpha' },
    { value: 'seller-2', label: 'Shop Beta' },
  ]);
  assert.ok(
    JSON.stringify(ui).includes('WarehouseOutbound.selectSellerTitle'),
    'Prompts operator to pick a shop before listing data',
  );
  assert.equal(
    flatten(ui).some((n) => n.type === 'Outlet'),
    false,
  );

  // Select shop seller-2 -> renders Outlet with both warehouse and seller
  loadedSellerSelect.props.onChange({ target: { value: 'seller-2' } });
  ui = harness.render();
  let outlet = flatten(ui).find((n) => n.type === 'Outlet');
  assert.ok(outlet);
  assert.equal(outlet.props.context.warehouse.id, 'wh-2');
  assert.equal(outlet.props.context.seller.id, 'seller-2');
  assert.equal(outlet.props.context.warehouseCount, 2);

  // Switch to Packing tab and verify both warehouse and shop persist
  flatten(ui)
    .find((n) => n.type === 'Tabs')
    .props.onChange('warehouse_packing');
  ui = harness.render();
  outlet = flatten(ui).find((n) => n.type === 'Outlet');
  assert.equal(harness.navigations.at(-1), '/warehouse/packing');
  assert.equal(flatten(ui).find((n) => n.type === 'Tabs').props.activeId, 'warehouse_packing');
  assert.equal(outlet.props.context.warehouse.id, 'wh-2');
  assert.equal(outlet.props.context.seller.id, 'seller-2');

  // Switch to Handover tab and verify both warehouse and shop persist
  flatten(ui)
    .find((n) => n.type === 'Tabs')
    .props.onChange('warehouse_handover');
  ui = harness.render();
  outlet = flatten(ui).find((n) => n.type === 'Outlet');
  assert.equal(harness.navigations.at(-1), '/warehouse/handover');
  assert.equal(flatten(ui).find((n) => n.type === 'Tabs').props.activeId, 'warehouse_handover');
  assert.equal(outlet.props.context.warehouse.id, 'wh-2');
  assert.equal(outlet.props.context.seller.id, 'seller-2');

  // Lock navigation when a tab reports an active write/pending lock
  outlet.props.context.onNavigationLockChange(true);
  ui = harness.render();
  for (const s of flatten(flatten(ui).find((n) => n.type === 'PageHeader').props.actions).filter(
    (n) => n.type === 'Select',
  )) {
    assert.equal(s.props.disabled, true);
  }
  const lockedTabs = flatten(ui).find((n) => n.type === 'Tabs');
  assert.equal(lockedTabs.props.disabled, true);
  lockedTabs.props.onChange('warehouse_picking');
  assert.equal(harness.navigations.length, 2);

  // Unlock and switch warehouse -> resets shop and fetches sellers for new warehouse
  outlet.props.context.onNavigationLockChange(false);
  ui = harness.render();
  const [whSelectAfter] = flatten(
    flatten(ui).find((n) => n.type === 'PageHeader').props.actions,
  ).filter((n) => n.type === 'Select');
  whSelectAfter.props.onChange({ target: { value: 'wh-1' } });
  ui = harness.render();
  assert.equal(
    flatten(ui).some((n) => n.type === 'Outlet'),
    false,
  );
  await new Promise(setImmediate);
  assert.deepEqual(sellerCalls, ['wh-2', 'wh-1']);
  ui = harness.render();
  assert.ok(JSON.stringify(ui).includes('WarehouseOutbound.selectSellerTitle'));
  assert.equal(
    flatten(ui).some((n) => n.type === 'Outlet'),
    false,
  );
});

test('OutboundWorkspace handles warehouse + seller deep-links, unauthorized seller, single-warehouse auto-select, and auth reset', async () => {
  const list = [
    { id: 'wh-1', code: 'BD', name: 'Ba Đình' },
    { id: 'wh-2', code: 'CG', name: 'Cầu Giấy' },
  ];
  const sellers = [
    { id: 'seller-1', name: 'Shop Alpha' },
    { id: 'seller-2', name: 'Shop Beta' },
  ];
  const deepLinkHarness = createOutboundHarness({
    initialPathname: '/warehouse/picking',
    initialSearch: 'warehouse=wh-2&seller=seller-2&wave=wave-9',
    warehouses: async () => list,
    sellers: async () => sellers,
  });
  deepLinkHarness.render();
  await new Promise(setImmediate);
  deepLinkHarness.render();
  await new Promise(setImmediate);
  const deepLinkUi = deepLinkHarness.render();
  const outlet = flatten(deepLinkUi).find((n) => n.type === 'Outlet');
  assert.equal(outlet.props.context.warehouse.id, 'wh-2');
  assert.equal(outlet.props.context.seller.id, 'seller-2');
  assert.equal(deepLinkHarness.getSearchParams().get('warehouse'), 'wh-2');
  assert.equal(deepLinkHarness.getSearchParams().get('seller'), 'seller-2');

  // Warehouse + seller only query clears both params after selecting them
  const pairOnlyHarness = createOutboundHarness({
    initialPathname: '/warehouse/picking',
    initialSearch: 'warehouse=wh-2&seller=seller-1',
    warehouses: async () => list,
    sellers: async () => sellers,
  });
  pairOnlyHarness.render();
  await new Promise(setImmediate);
  pairOnlyHarness.render();
  await new Promise(setImmediate);
  const pairOnlyUi = pairOnlyHarness.render();
  assert.equal(
    flatten(pairOnlyUi).find((n) => n.type === 'Outlet').props.context.seller.id,
    'seller-1',
  );
  assert.equal(pairOnlyHarness.getSearchParams().get('warehouse'), null);
  assert.equal(pairOnlyHarness.getSearchParams().get('seller'), null);

  // Unauthorized seller is never selected
  const unauthSellerHarness = createOutboundHarness({
    initialPathname: '/warehouse/picking',
    initialSearch: 'warehouse=wh-2&seller=seller-forbidden',
    warehouses: async () => list,
    sellers: async () => sellers,
  });
  unauthSellerHarness.render();
  await new Promise(setImmediate);
  unauthSellerHarness.render();
  await new Promise(setImmediate);
  const unauthSellerUi = unauthSellerHarness.render();
  assert.equal(
    flatten(unauthSellerUi).some((n) => n.type === 'Outlet'),
    false,
  );
  assert.ok(JSON.stringify(unauthSellerUi).includes('WarehouseOutbound.selectSellerTitle'));

  // Single-warehouse auto-selects the warehouse, still requires choosing a shop, and resets on auth change
  let resolveNext;
  let whCallCount = 0;
  const authHarness = createOutboundHarness({
    user: { userId: 'mgr-1' },
    revision: 1,
    warehouses: () => {
      whCallCount += 1;
      if (whCallCount === 1) {
        return Promise.resolve([{ id: 'wh-only', code: 'ONLY', name: 'Kho duy nhất' }]);
      }
      return new Promise((resolve) => {
        resolveNext = resolve;
      });
    },
    sellers: async () => sellers,
  });
  authHarness.render();
  await new Promise(setImmediate);
  authHarness.render();
  await new Promise(setImmediate);
  let singleUi = authHarness.render();
  assert.ok(JSON.stringify(singleUi).includes('WarehouseOutbound.selectSellerTitle'));
  const [singleWhSelect, singleSellerSelect] = flatten(
    flatten(singleUi).find((n) => n.type === 'PageHeader').props.actions,
  ).filter((n) => n.type === 'Select');
  assert.equal(singleWhSelect.props.value, 'wh-only');
  singleSellerSelect.props.onChange({ target: { value: 'seller-1' } });
  singleUi = authHarness.render();
  assert.equal(
    flatten(singleUi).find((n) => n.type === 'Outlet').props.context.seller.id,
    'seller-1',
  );

  // Auth revision changes -> clears both warehouse & seller immediately and ignores stale fetch
  authHarness.setAuth({ userId: 'mgr-2' }, 2);
  singleUi = authHarness.render();
  assert.equal(
    flatten(singleUi).some((n) => n.type === 'Outlet'),
    false,
  );
  const staleResolve = resolveNext;
  authHarness.setAuth({ userId: 'mgr-2' }, 3);
  authHarness.render();
  staleResolve([{ id: 'wh-stale', code: 'STALE', name: 'Stale' }]);
  await new Promise(setImmediate);
  const afterStaleUi = authHarness.render();
  assert.equal(
    flatten(afterStaleUi).some((n) => n.type === 'Outlet'),
    false,
  );
});

test('PickingScope, PackingSession, and HandoverSession hide inner warehouse Select when scopedWarehouse is provided', () => {
  const scopedWarehouse = { id: 'wh-1', code: 'BD', name: 'Ba Đình' };
  const scopedSeller = { id: 'seller-1', name: 'Shop Alpha' };

  // 1. PickingScope
  const pickingEffects = [];
  let pickingWarehousesCalled = false;
  const pickingBindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useAuthStore: (selector) => selector({ user: { userId: 'mgr-1' }, revision: 1 }),
    useLocale: () => 'vi',
    useTranslations: () => Object.assign((key) => key, { has: () => false }),
    useAccess: () => ({ can: () => false }),
    useState: (initial) => [initial, () => {}],
    useRef: (initial) => ({ current: initial }),
    useEffect: (fn) => pickingEffects.push(fn),
    useNavigate: () => () => {},
    pickingApi: {
      warehouses: () => {
        pickingWarehousesCalled = true;
        return Promise.resolve([]);
      },
    },
    loadFulfillmentPending: () => null,
    FulfillmentSlaRiskPanel: 'FulfillmentSlaRiskPanel',
    Card: 'Card',
    CardContent: 'CardContent',
    Select: 'Select',
    Button: 'Button',
    Alert: 'Alert',
    Badge: 'Badge',
    Input: 'Input',
  };
  const pickingCode = loadDeclaration(
    '../src/features/orders/components/PickingWorkspace.tsx',
    'PickingScope',
  ).code;
  const PickingScope = new Function(
    ...Object.keys(pickingBindings),
    `${pickingCode}; return PickingScope;`,
  )(...Object.values(pickingBindings));
  const pickingUi = PickingScope({ scopedWarehouse, scopedSeller });
  pickingEffects[1]();
  assert.equal(pickingWarehousesCalled, false);
  assert.equal(
    flatten(pickingUi).some((n) => n.type === 'Select'),
    false,
    'PickingScope omits inner warehouse Select when scoped',
  );
  assert.ok(
    flatten(pickingUi).some((n) => n.type === 'Button' && n.children.includes('reload')),
    'PickingScope keeps reload button',
  );

  // 2. PackingSession
  const packingEffects = [];
  let packingWarehousesCalled = false;
  const packingBindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useState: (initial) => [initial, () => {}],
    useEffect: (fn) => packingEffects.push(fn),
    useRef: (initial) => ({ current: initial }),
    useSearchParams: () => [new URLSearchParams(), () => {}],
    useAuthStore: (selector) => selector({ user: { userId: 'mgr-1' }, revision: 1 }),
    loadFulfillmentPending: () => null,
    useTranslations: () => Object.assign((key) => key, { has: () => true }),
    useAccess: () => ({ can: () => true }),
    Select: 'Select',
    Button: 'Button',
    Alert: 'Alert',
    Card: 'Card',
    PackingForm: 'PackingForm',
    pickingApi: {
      warehouses: () => {
        packingWarehousesCalled = true;
        return Promise.resolve([]);
      },
    },
    packCommandSchema: {},
  };
  const packingCode = loadDeclaration(
    '../src/features/orders/components/PackingWorkspace.tsx',
    'PackingSession',
  ).code;
  const PackingSession = new Function(
    ...Object.keys(packingBindings),
    `${packingCode}; return PackingSession;`,
  )(...Object.values(packingBindings));
  const packingUi = PackingSession({ scopedWarehouse, scopedSeller });
  packingEffects[0]();
  assert.equal(packingWarehousesCalled, false);
  assert.equal(
    flatten(packingUi).some((n) => n.type === 'Select'),
    false,
    'PackingSession omits inner warehouse Select when scoped',
  );
  assert.ok(
    flatten(packingUi).some((n) => n.type === 'Button' && n.children.includes('reload')),
    'PackingSession keeps reload button',
  );

  // 3. HandoverSession + WarehouseHandover
  const handoverEffects = [];
  let handoverWarehousesCalled = false;
  const handoverBindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useState: (initial) => [initial, () => {}],
    useEffect: (fn) => handoverEffects.push(fn),
    useSearchParams: () => [new URLSearchParams(), () => {}],
    useAuthStore: (selector) => selector({ user: { userId: 'mgr-1' }, revision: 1 }),
    useTranslations: () => (key) => key,
    useAccess: () => ({ can: () => true }),
    Select: 'Select',
    Card: 'Card',
    Alert: 'Alert',
    WarehouseHandover: 'WarehouseHandover',
    UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    pickingApi: {
      warehouses: () => {
        handoverWarehousesCalled = true;
        return Promise.resolve([]);
      },
    },
  };
  const handoverSessionCode = loadDeclaration(
    '../src/features/orders/components/HandoverWorkspace.tsx',
    'HandoverSession',
  ).code;
  const HandoverSession = new Function(
    ...Object.keys(handoverBindings),
    `${handoverSessionCode}; return HandoverSession;`,
  )(...Object.values(handoverBindings));
  const handoverUi = HandoverSession({ scopedWarehouse, scopedSeller, warehouseCount: 2 });
  handoverEffects[0]();
  assert.equal(handoverWarehousesCalled, false);
  assert.equal(
    flatten(handoverUi).some((n) => n.type === 'Select'),
    false,
    'HandoverSession omits inner warehouse Select when scoped',
  );
  const innerHandover = flatten(handoverUi).find((n) => n.type === 'WarehouseHandover');
  assert.ok(innerHandover);
  assert.equal(innerHandover.props.warehouseSelector, undefined);
  assert.equal(innerHandover.props.warehouseName, 'Ba Đình');
  assert.equal(innerHandover.props.sellerId, 'seller-1');

  const warehouseHandoverCode = loadDeclaration(
    '../src/features/orders/components/HandoverWorkspace.tsx',
    'WarehouseHandover',
  ).code;
  const whHandoverBindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useState: (initial) => [initial, () => {}],
    useEffect: () => {},
    useRef: (initial) => ({ current: initial }),
    useTranslations: () => (key) => key,
    useLocale: () => 'vi',
    loadFulfillmentPending: () => null,
    manifestCommandSchema: {},
    Card: 'Card',
    Button: 'Button',
    Alert: 'Alert',
    Tabs: 'Tabs',
  };
  const WarehouseHandover = new Function(
    ...Object.keys(whHandoverBindings),
    `${warehouseHandoverCode}; return WarehouseHandover;`,
  )(...Object.values(whHandoverBindings));
  const whHandoverUi = WarehouseHandover({
    actorId: 'mgr-1',
    warehouse: 'wh-1',
    sellerId: 'seller-1',
    warehouseName: 'Ba Đình',
    create: true,
    sign: true,
    putback: true,
  });
  assert.equal(
    flatten(whHandoverUi).some((n) => n.type === 'Card'),
    false,
  );
  assert.ok(
    flatten(whHandoverUi).some((n) => n.type === 'Button' && n.children.includes('reload')),
    'WarehouseHandover keeps reload button when selector is lifted',
  );
  assert.ok(JSON.stringify(whHandoverUi).includes('handoverHint'));
});

test('WarehouseOutbound copy has vi/en key parity and avoids forbidden operational loanwords', () => {
  const en = JSON.parse(readFileSync(new URL('../messages/en.json', import.meta.url), 'utf8'));
  const vi = JSON.parse(readFileSync(new URL('../messages/vi.json', import.meta.url), 'utf8'));
  assert.deepEqual(
    Object.keys(vi.WarehouseOutbound).sort(),
    Object.keys(en.WarehouseOutbound).sort(),
  );
  const forbiddenVi =
    /\b(pick|putback|putaway|wave|booking|retry|reservation|manager|staff|admin|cut-off|downtime|barcode|zoom|snapshot|payload|quarantine|sellable|QC|ASN|SKU)\b/i;
  for (const [key, value] of Object.entries(vi.WarehouseOutbound)) {
    assert.equal(forbiddenVi.test(value), false, `${key}: ${value}`);
  }
});

test('OutboundWorkspace preserves warehouse + fulfillment handoff params across initial seller selection and clears on subsequent seller/warehouse switch', async () => {
  const list = [
    { id: 'wh-1', code: 'BD', name: 'Ba Đình' },
    { id: 'wh-2', code: 'CG', name: 'Cầu Giấy' },
  ];
  const sellers = [
    { id: 'seller-1', name: 'Shop Alpha' },
    { id: 'seller-2', name: 'Shop Beta' },
  ];

  for (const path of ['/warehouse/packing', '/warehouse/handover']) {
    const harness = createOutboundHarness({
      initialPathname: path,
      initialSearch: 'warehouse=wh-2&fulfillment=fo-1',
      warehouses: async () => list,
      sellers: async () => sellers,
    });

    harness.render();
    await new Promise(setImmediate);
    harness.render();
    await new Promise(setImmediate);
    let ui = harness.render();

    assert.equal(flatten(ui).some((n) => n.type === 'Outlet'), false);
    const [whSelect, sellerSelect] = flatten(
      flatten(ui).find((n) => n.type === 'PageHeader').props.actions,
    ).filter((n) => n.type === 'Select');
    assert.equal(whSelect.props.value, 'wh-2');

    // Initial seller selection completes the handoff and MUST keep warehouse + fulfillment params for Outlet
    sellerSelect.props.onChange({ target: { value: 'seller-2' } });
    ui = harness.render();
    const outlet = flatten(ui).find((n) => n.type === 'Outlet');
    assert.ok(outlet);
    assert.equal(outlet.props.context.warehouse.id, 'wh-2');
    assert.equal(outlet.props.context.seller.id, 'seller-2');
    assert.equal(harness.getSearchParams().get('warehouse'), 'wh-2');
    assert.equal(harness.getSearchParams().get('fulfillment'), 'fo-1');

    // Switching seller after already having one selected clears handoff params
    const [, afterSellerSelect] = flatten(
      flatten(ui).find((n) => n.type === 'PageHeader').props.actions,
    ).filter((n) => n.type === 'Select');
    afterSellerSelect.props.onChange({ target: { value: 'seller-1' } });
    ui = harness.render();
    assert.equal(harness.getSearchParams().get('warehouse'), null);
    assert.equal(harness.getSearchParams().get('fulfillment'), null);
  }
});

test('P2-2: PickingWorkspace passes selected sellerId into FulfillmentSlaRiskPanel', () => {
  const pickingSource = readFileSync(
    new URL('../src/features/orders/components/PickingWorkspace.tsx', import.meta.url),
    'utf8',
  );
  assert.match(
    pickingSource,
    /<FulfillmentSlaRiskPanel[\s\S]*?key=\{`\$\{actorId\}:\$\{revision\}:\$\{warehouse\}:\$\{sellerId \?\? ''\}`\}[\s\S]*?warehouseId=\{warehouse\}[\s\S]*?sellerId=\{sellerId\}/,
  );
});
