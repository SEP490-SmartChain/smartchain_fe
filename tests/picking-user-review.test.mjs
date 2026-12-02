import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createServer } from 'vite';
import { z } from 'zod';

function sourceTree(path) {
  return ts.createSourceFile(
    path,
    readFileSync(new URL(path, import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

const validCutoff = '2026-11-05T08:00';
let server, schema;
before(async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  server = await createServer({
    root,
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { '@': `${root}/src` } },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  const { pickWaveFormSchemaFor } = await server.ssrLoadModule(
    '/src/features/orders/schemas/pickingSchema.ts',
  );
  schema = pickWaveFormSchemaFor(() => new Date('2026-11-05T09:30'));
});
after(() => server?.close());

function renderWaveForm(values, previewCalls, submissions, validationAlerts = []) {
  const tree = sourceTree('../src/features/orders/components/PickingWorkspace.tsx');
  const declaration = tree.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'WaveForm',
  );
  const bindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useTranslations: () => Object.assign((key) => key, { has: () => false }),
    useState: (initial) => [initial, () => {}],
    useEffect() {},
    notifyInvalidForm: () => validationAlerts.push(true),
    useForm: () => ({
      register: (name) => ({ name }),
      watch: (name) => values[name],
      getValues: () => ({ ...values }),
      trigger: async (names) =>
        schema.pick(Object.fromEntries(names.map((name) => [name, true]))).safeParse(values)
          .success,
      handleSubmit: (submit, onInvalid) => async () => {
        const result = schema.safeParse(values);
        if (result.success) await submit(result.data);
        else onInvalid?.();
      },
      formState: { errors: {} },
    }),
    zodResolver: () => ({}),
    pickWaveFormSchema: schema,
    currentCutoffInput: () => '2026-11-05T08:00',
    ApiError: class ApiError extends Error {},
    pickingApi: {
      previewWave: async (...args) => {
        previewCalls.push(args);
        return { proposedOrders: 1, proposedParcels: 2, firstParcelTooLarge: false };
      },
    },
    Card: 'Card',
    CardContent: 'CardContent',
    Input: 'Input',
    Select: 'Select',
    Button: 'Button',
    Alert: 'Alert',
  };
  const code = ts.transpileModule(declaration.getText(tree), {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const WaveForm = new Function(...Object.keys(bindings), `${code}; return WaveForm;`)(
    ...Object.values(bindings),
  );
  return WaveForm({
    warehouseId: 'warehouse-a',
    staff: [],
    disabled: false,
    onSubmit: (data) => submissions.push(data),
  });
}

function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  return [node, ...(node.children ?? []).flatMap(nodes)];
}

test('wave preview accepts cutoff and capacity before assignment, while creation still requires assignee', async () => {
  const values = { cutoffAt: validCutoff, maxParcels: 20, assigneeId: '' };
  const previewCalls = [];
  const submissions = [];
  const validationAlerts = [];
  const ui = renderWaveForm(values, previewCalls, submissions, validationAlerts);
  const previewButton = nodes(ui).find(
    (node) => node.type === 'Button' && node.children.includes('previewWave'),
  );
  previewButton.props.onClick();
  await new Promise(setImmediate);
  assert.deepEqual(previewCalls, [['warehouse-a', new Date(validCutoff).toISOString(), 20]]);

  const form = nodes(ui).find((node) => node.type === 'form');
  await form.props.onSubmit();
  assert.equal(submissions.length, 0, 'creation must reject the missing assignee');
  assert.equal(validationAlerts.length, 1);
  values.assigneeId = '00000000-0000-4000-8000-000000000001';
  await form.props.onSubmit();
  assert.deepEqual(submissions, [values]);
  assert.equal(validationAlerts.length, 1);
});

test('wave preview still validates capacity before requesting an estimate', async () => {
  const previewCalls = [];
  const validationAlerts = [];
  const ui = renderWaveForm(
    { cutoffAt: validCutoff, maxParcels: 51, assigneeId: '' },
    previewCalls,
    [],
    validationAlerts,
  );
  nodes(ui)
    .find((node) => node.type === 'Button' && node.children.includes('previewWave'))
    .props.onClick();
  await new Promise(setImmediate);
  assert.equal(previewCalls.length, 0);
  assert.equal(validationAlerts.length, 1);
});

test('wave creation does not require a preview first and defaults the cut-off to now', async () => {
  const values = {
    cutoffAt: validCutoff,
    maxParcels: 20,
    assigneeId: '00000000-0000-4000-8000-000000000001',
  };
  const submissions = [];
  const ui = renderWaveForm(values, [], submissions);
  const create = nodes(ui).find(
    (node) => node.type === 'Button' && node.children.includes('createWave'),
  );

  assert.equal(create.props.disabled, false, 'create is enabled without a preview');
  await nodes(ui)
    .find((node) => node.type === 'form')
    .props.onSubmit();
  assert.deepEqual(submissions, [values]);
});

test('a single operator holding both warehouse roles can claim a wave for themself', () => {
  const source = readFileSync(
    new URL('../src/features/orders/components/PickingWorkspace.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(source.includes("const manager = can('warehouse.picking.manage');"));
  assert.ok(
    source.includes(
      "manager && can('warehouse.picking.confirm') && staff.some((person) => person.id === actorId)",
    ),
    'claiming requires both the Manager and Staff capability and a live staff assignment',
  );
  assert.ok(source.includes('assigneeId: actorId'));
});

test('the lot scan is optional in the form so the server decides when the bin implies the lot', () => {
  const tree = sourceTree('../src/features/orders/schemas/pickingSchema.ts');
  const declaration = tree.statements.find(
    (node) =>
      ts.isVariableStatement(node) &&
      node.declarationList.declarations.some((d) => d.name.text === 'pickScanSchema'),
  );
  const scanSchema = new Function(
    'z',
    `return (${declaration.declarationList.declarations[0].initializer.getText(tree)});`,
  )(z);
  const scan = { binScan: 'BIN', skuScan: 'SKU', lotScan: '', qty: 1 };

  assert.equal(scanSchema.safeParse(scan).success, true);
  assert.equal(scanSchema.safeParse({ ...scan, binScan: '' }).success, false);
});

function pickingSession(
  result,
  { activeRequest = null, requestStatus, interval, waveView = 'active', wavePage = null } = {},
) {
  const tree = sourceTree('../src/features/orders/components/PickingWorkspace.tsx');
  const declaration = tree.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PickingScope',
  );
  const line = { id: 'line', remainingQty: 1, orderCode: 'SHARED-CODE', parcelNo: 1 };
  const state = [
    [],
    'warehouse-a',
    waveView,
    wavePage,
    null,
    null,
    'wave',
    { waveCode: 'wave', status: 'IN_PROGRESS', lines: [line], nextCursor: 'another-page' },
    null,
    [],
    null,
    false,
    '',
    '',
    0,
    null,
    activeRequest,
    false,
  ];
  let index = 0;
  const navigations = [];
  const effects = [];
  const updates = [];
  const bindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useAuthStore: (selector) => selector({ user: { userId: 'staff' } }),
    useLocale: () => 'en',
    useTranslations: () => Object.assign((key) => key, { has: () => false }),
    useAccess: () => ({ can: () => true }),
    useState: () => [state[index++], (value) => updates.push(value)],
    useRef: (current) => ({ current }),
    useEffect: (run, dependencies) => effects.push({ run, dependencies }),
    useNavigate: () => (target) => navigations.push(target),
    pickingApi: { execute: async () => result, requestStatus },
    setInterval: interval?.start,
    clearInterval: interval?.stop,
    createUuid: () => 'create-reference',
    persistFulfillmentPending() {},
    clearFulfillmentPending() {},
    waveDisplayReference: (wave) => wave.displayCode ?? wave.waveCode,
    Card: 'Card',
    CardContent: 'CardContent',
    Select: 'Select',
    Button: 'Button',
    Alert: 'Alert',
    Badge: 'Badge',
    PickLineCard: 'PickLineCard',
    PickLineLabels: 'PickLineLabels',
    WaveForm: 'WaveForm',
    FulfillmentSlaRiskPanel: 'FulfillmentSlaRiskPanel',
  };
  const code = ts.transpileModule(declaration.getText(tree), {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const render = new Function(...Object.keys(bindings), `${code}; return PickingScope;`)(
    ...Object.values(bindings),
  );
  return { ui: render({ realtimeConnected: true }), navigations, effects, updates };
}

test('completed waves are available in history and stale history rows stay out of the open list', () => {
  const wavePage = {
    view: 'completed',
    cursor: null,
    nextCursor: null,
    items: [{ id: 'old', waveCode: 'finished-wave', status: 'COMPLETED', cutoffAt: validCutoff }],
  };
  const open = pickingSession(null, { wavePage });
  const openNodes = nodes(open.ui);
  assert.ok(!openNodes.some((node) => node.props.title === 'finished-wave'));
  const historyButton = openNodes.find((node) => node.children.includes('completedWaves'));
  assert.equal(historyButton.props['aria-pressed'], false);
  historyButton.props.onClick();
  assert.equal(open.updates.at(-1), 'completed');
  assert.equal(open.updates.at(-2), null);

  const history = nodes(pickingSession(null, { wavePage, waveView: 'completed' }).ui);
  assert.equal(
    history.find((node) => node.children.includes('completedWaves')).props['aria-pressed'],
    true,
  );
  assert.ok(history.some((node) => node.props.title === 'finished-wave'));
});

test('an accepted wave request skips refreshing the pick list and backlog until it completes', async () => {
  const { ui, updates } = pickingSession({ status: 'PROCESSING', requestId: 'pending-wave' });
  nodes(ui)
    .find((node) => node.type === 'WaveForm')
    .props.onSubmit({ cutoffAt: validCutoff });
  await new Promise(setImmediate);

  assert.ok(updates.includes('pending-wave'));
  assert.ok(updates.includes('waveProcessing'));
  assert.ok(!updates.some((value) => typeof value === 'function'));
});

test('a wave assigned to another user can open promptly without a realtime event', async () => {
  let onInterval;
  let intervalMs;
  let stopped;
  const calls = [];
  const { effects, updates } = pickingSession(null, {
    activeRequest: 'pending-wave',
    requestStatus: async (warehouse, requestId, signal) => {
      calls.push({ warehouse, requestId, signal });
      return calls.length === 1
        ? { status: 'PROCESSING' }
        : { status: 'COMPLETED', waveId: 'new-wave' };
    },
    interval: {
      start: (callback, ms) => {
        onInterval = callback;
        intervalMs = ms;
        return 1;
      },
      stop: (timer) => {
        stopped = timer;
      },
    },
  });
  const effect = effects.find(({ dependencies }) => dependencies?.includes('pending-wave'));
  const cleanup = effect.run();
  await new Promise(setImmediate);
  assert.equal(calls.length, 1);
  assert.equal(intervalMs, 1000);
  assert.ok(!updates.includes('confirmed'));

  onInterval();
  await new Promise(setImmediate);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].warehouse, 'warehouse-a');
  assert.equal(calls[1].requestId, 'pending-wave');
  assert.ok(updates.includes('new-wave'));
  assert.ok(updates.includes('confirmed'));
  cleanup();
  assert.equal(stopped, 1);
  assert.equal(calls[1].signal.aborted, true);
});

test('finishing a visible line never opens packing while the server reports other parcel holds', async () => {
  const { ui, navigations } = pickingSession({
    remainingQty: 0,
    fulfillmentOrderId: 'parcel-a',
    fulfillmentStatus: 'PICKING',
  });
  await nodes(ui)
    .find((node) => node.type === 'PickLineCard')
    .props.execute({ path: 'pick-lines/line/confirm', payload: {} });
  assert.deepEqual(navigations, []);
});

test('a server-confirmed picked parcel opens packing by its unique ID and current warehouse', async () => {
  const { ui, navigations } = pickingSession({
    remainingQty: 0,
    fulfillmentOrderId: 'parcel-a',
    fulfillmentStatus: 'PICKED',
  });
  await nodes(ui)
    .find((node) => node.type === 'PickLineCard')
    .props.execute({ path: 'pick-lines/line/confirm', payload: {} });
  assert.deepEqual(navigations, [
    { pathname: '/warehouse/packing', search: 'warehouse=warehouse-a&fulfillment=parcel-a' },
  ]);
});

test('a legacy scan replay without parcel confirmation does not infer completion from one page', async () => {
  const { ui, navigations } = pickingSession({ remainingQty: 0 });
  await nodes(ui)
    .find((node) => node.type === 'PickLineCard')
    .props.execute({ path: 'pick-lines/line/confirm', payload: {} });
  assert.deepEqual(navigations, []);
});
