import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
const source = readFileSync(
  new URL('../src/features/orders/components/HandoverWorkspace.tsx', import.meta.url),
  'utf8',
);
const tree = ts.createSourceFile(
  'handover.tsx',
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
function render(name, state, props, overrides = {}) {
  let index = 0;
  const form = {
    register: (name) => ({ name }),
    handleSubmit: (f) => f,
    formState: { errors: {} },
  };
  const bindings = {
    React: {
      createElement: (type, props, ...children) => ({
        type,
        props: props ?? {},
        children: children.flat(Infinity),
      }),
    },
    useState: () => [state[index++], () => {}],
    useEffect() {},
    useSearchParams: () => [new URLSearchParams(), () => {}],
    useLocale: () => 'vi',
    createPortal: (node) => node,
    document: { body: {} },
    useRef: (current) => ({ current }),
    useAuthStore: (selector) => selector({ user: { userId: 'test-actor' }, revision: 0 }),
    loadFulfillmentPending: () => null,
    persistFulfillmentPending() {},
    clearFulfillmentPending() {},
    createUuid: () => 'test-operation',
    createHandoverSignRecovery: () => ({ pending: () => null }),
    isRejectedOperation: () => true,
    useTranslations: () => (key, values) => (values ? key + JSON.stringify(values) : key),
    useForm: () => form,
    zodResolver: () => ({}),
    handoverAckSchema: {},
    manifestCommandSchema: {},
    Button: 'Button',
    Card: 'Card',
    Tabs: 'Tabs',
    PageHeader: 'PageHeader',
    Select: 'Select',
    WarehouseHandover: 'WarehouseHandover',
    useAccess: () => ({ can: () => true }),
    Alert: 'Alert',
    Input: 'Input',
    SignManifest: 'SignManifest',
    RemoveDraftParcel: 'RemoveDraftParcel',
    HandoverPhoto: 'HandoverPhoto',
    PutbackTaskSummary: 'PutbackTaskSummary',
    PutbackForm: 'PutbackForm',
    UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    carrierPickupRecorded: () => false,
    styles: {},
    ...overrides,
  };
  const fn = tree.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === name);
  const code = ts.transpileModule(fn.getText(tree), {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(bindings), code + '; return ' + name)(
    ...Object.values(bindings),
  )(props);
}

test('confirmed putback stays visible after the last task leaves the pending list', () => {
  const state = layoutState(layoutData);
  state.push(null);
  // Keep hook indexing local to each render, as React does.
  function draw() {
    let index = 0;
    return render('WarehouseHandover', state, layoutProps, {
      useState(initial) {
        const slot = index++;
        return [
          slot in state ? state[slot] : initial,
          (value) => {
            state[slot] = typeof value === 'function' ? value(state[slot]) : value;
          },
        ];
      },
    });
  }
  state[1] = [{ id: 'task', sku: 'SKU-RETURN', qty: 2, binCode: 'A1', lotCode: 'L1' }];
  const task = flatten(draw()).find((n) => n.type === 'PutbackForm');
  task.props.onDone(2);
  state[1] = [];
  const ui = draw();
  const notice = flatten(ui).find((n) => n.type === 'Alert' && n.props.variant === 'success');
  assert.ok(notice, 'completion must remain visible when the task disappears');
  assert.equal(notice.props.role, 'status');
  assert.ok(JSON.stringify(notice).includes('SKU-RETURN'));
  assert.ok(notice.children.join('').includes('"qty":2'));
  const details = flatten(ui).find(
    (n) => n.type === 'details' && JSON.stringify(n).includes('putbackTitle'),
  );
  assert.equal(details.props.open, false);
  assert.ok(
    !flatten(details).includes(notice),
    'notice must be outside the collapsed pending section',
  );
});

function printedManifest(manifest) {
  const state = layoutState(layoutData);
  state[8] = manifest;
  const ui = render('WarehouseHandover', state, layoutProps, {
    styles: { manifestPrint: 'manifest-print' },
  });
  return flatten(ui).find((n) => n.props.className === 'manifest-print');
}

test('signed print uses recorded acknowledgement and confirmation time, without blank signature lines', () => {
  const print = printedManifest({
    status: 'SIGNED',
    manifestCode: 'BG-PRINT',
    parcelCount: 1,
    carrierAckRef: 'ACK-123',
    carrierSignerName: 'Nguyễn Văn A',
    signedAt: '2026-11-05T17:00:00.000Z',
    hasHandoverPhoto: true,
    shipments: [{ id: 's', trackingNumber: 'TRACK-123' }],
  });
  const text = JSON.stringify(print);
  assert.ok(text.includes('Nguyễn Văn A'), 'recorded representative must be printed');
  assert.ok(text.includes('ACK-123'));
  assert.ok(text.includes('warehouseConfirmedAt'));
  assert.ok(text.includes('06/11/2026'), 'confirmation is printed in warehouse local time');
  assert.ok(text.includes('signedPrintEvidence'));
  assert.ok(!text.includes('____'), 'a signed record must not ask for signatures again');
});

test('draft print leaves physical handover fields for handwriting and identifies itself as draft', () => {
  const text = JSON.stringify(
    printedManifest({
      status: 'DRAFT',
      manifestCode: 'BG-DRAFT',
      parcelCount: 1,
      shipments: [],
    }),
  );
  assert.ok(text.includes('draftPrintTitle'));
  assert.ok(text.includes('warehouseSignature'));
  assert.ok(text.includes('carrierSignature'));
  assert.ok(text.includes('____'));
});

test('historical signed print explicitly identifies missing data instead of inventing signatures', () => {
  const text = JSON.stringify(
    printedManifest({
      status: 'SIGNED',
      manifestCode: 'BG-OLD',
      parcelCount: 1,
      shipments: [],
    }),
  );
  assert.ok(text.includes('recordNotAvailable'));
  assert.ok(!text.includes('____'));
});

test('handover print preserves every tracking number in a numbered table for a full manifest', () => {
  const shipments = Array.from({ length: 100 }, (_, index) => ({
    id: `shipment-${index}`,
    trackingNumber: `TRACK-${String(index + 1).padStart(3, '0')}`,
  }));
  const print = printedManifest({
    status: 'SIGNED',
    manifestCode: 'BG-FULL',
    parcelCount: 100,
    shipments,
  });
  const table = flatten(print).find((n) => n.type === 'table');
  assert.ok(table, 'tracking references must be organized in a readable table');
  const body = flatten(table).find((n) => n.type === 'tbody');
  const rows = body.children.filter((n) => n.type === 'tr');
  assert.equal(rows.length, 100);
  for (let index = 0; index < 100; index++) {
    assert.equal(rows[index].children[0].children[0], index + 1);
    assert.equal(rows[index].children[1].children[0], shipments[index].trackingNumber);
  }
});

test('putback reports the submitted quantity only after server confirmation, never on rejection', async () => {
  for (const rejected of [false, true]) {
    let resolveRequest, rejectRequest;
    const request = new Promise((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    });
    const completions = [];
    const ui = render(
      'PutbackForm',
      ['', false],
      {
        warehouse: 'w',
        task: { id: 'task', version: 1 },
        onDone: (qty) => completions.push(qty),
      },
      {
        putbackFormSchema: {},
        createUuid: () => 'operation',
        packingApi: { putback: () => request },
        isRejectedOperation: () => true,
      },
    );
    const submitting = ui.props.onSubmit({ binCode: 'A1', sku: 'SKU', lotCode: 'LOT', qty: 2 });
    assert.deepEqual(completions, [], 'pending requests cannot announce success');
    if (rejected) rejectRequest(new Error('Rejected'));
    else resolveRequest([]);
    await submitting;
    assert.deepEqual(completions, rejected ? [] : [2]);
  }
});
function flatten(root) {
  const all = [];
  function visit(n) {
    if (!n || typeof n !== 'object') return;
    all.push(n);
    for (const child of n.children ?? []) visit(child);
  }
  visit(root);
  return all;
}
test('handover groups waybills by account and shows the exact tracking, order, and parcel', () => {
  const data = {
    shipments: [
      {
        id: 's',
        trackingNumber: 'CARR.0000123',
        carrierAccountId: 'technical-account-uuid',
        carrierName: 'Hãng mẫu',
        accountEnvironment: 'PRODUCTION',
        orderCode: 'ORCA-SAMPLE',
        sequenceNo: 2,
        fulfillmentOrderId: 'f1',
      },
      {
        id: 's2',
        trackingNumber: 'TRACK-SANDBOX',
        carrierAccountId: 'other-account-uuid',
        carrierName: 'Hãng mẫu',
        accountEnvironment: 'SANDBOX',
        fulfillmentOrderId: 'f2',
      },
      {
        id: 's3',
        trackingNumber: 'TRACK-SAME-ACCOUNT',
        carrierAccountId: 'technical-account-uuid',
        fulfillmentOrderId: 'f3',
      },
    ],
    manifests: [],
  };
  const ui = render('WarehouseHandover', [data, [], ['s'], 0, false, '', {}, null, null], {
    warehouse: 'w',
    warehouseName: 'Kho',
    create: true,
    sign: true,
    putback: true,
  });
  const all = flatten(ui);
  assert.ok(JSON.stringify(ui).includes('manifestSelectionHint'));
  assert.ok(JSON.stringify(ui).includes('selectedForManifest'));
  const groups = all.filter((n) => n.type === 'section' && n.props['aria-labelledby']);
  assert.equal(groups.length, 2);
  const [production, sandbox] = groups;
  assert.match(JSON.stringify(production), /Hãng mẫu.*PRODUCTION/);
  assert.match(JSON.stringify(production), /CARR\.0000123.*ORCA-SAMPLE.*2/);
  assert.ok(JSON.stringify(production).includes('TRACK-SAME-ACCOUNT'));
  assert.match(JSON.stringify(sandbox), /Hãng mẫu.*SANDBOX.*TRACK-SANDBOX/);
  assert.equal(flatten(production).find((n) => n.type === 'input').props.disabled, false);
  assert.equal(flatten(sandbox).find((n) => n.type === 'input').props.disabled, true);
  const technical = flatten(production).filter((n) => n.type === 'details');
  assert.equal(technical.length, 1);
  assert.ok(JSON.stringify(technical[0]).includes('technical-account-uuid'));
});

test('putback labels SKU, location and quantity and copies the full generated lot code', async () => {
  const lotCode = 'RCV-00000000-0000-4000-8000-000000000010-L2';
  const task = { sku: 'SKU-RETURN', binCode: 'BD-001', qty: 2, lotCode };
  const copied = [];
  const ui = render(
    'PutbackTaskSummary',
    [],
    { task },
    {
      useCopyToClipboard: () => ({
        isCopied: false,
        copy: async (value) => {
          copied.push(value);
          return true;
        },
      }),
    },
  );
  const all = flatten(ui);
  assert.match(JSON.stringify(ui), /putbackSku.*SKU-RETURN/);
  assert.match(JSON.stringify(ui), /putbackLocation.*BD-001/);
  assert.match(JSON.stringify(ui), /putbackQuantity.*2/);
  const lotDetails = all.find((n) => n.type === 'details');
  assert.ok(JSON.stringify(lotDetails).includes(lotCode));
  assert.equal(lotDetails.props.open, undefined);
  await flatten(lotDetails)
    .find((node) => node.type === 'Button')
    .props.onClick();
  assert.deepEqual(copied, [lotCode]);
});
test('handover confirmation states expected parcel count and marks required physical fields', () => {
  const ui = render('SignManifest', ['', false, false, ''], {
    warehouse: 'w',
    id: 'm',
    parcelCount: 2,
    onSigned() {},
  });
  const all = flatten(ui);
  const count = all.find((n) => n.type === 'Input' && n.props.name === 'confirmedParcelCount');
  assert.equal(count.props.required, true);
  assert.ok(count.props.helperText.includes('2'));
  assert.equal(
    all.find((n) => n.type === 'Input' && n.props.name === 'carrierSignerName').props.required,
    true,
  );
  assert.ok(JSON.stringify(ui).includes('signChecklist'));
});

function layoutState(data, tab = null, expanded = null) {
  return source.includes('useState<PutbackTask')
    ? [data, [], [], 0, false, '', {}, null, null, tab, expanded]
    : [data, [], 0, false, '', {}, null, tab, expanded];
}
const layoutData = {
  shipments: [],
  manifests: [
    {
      id: 'signed',
      status: 'SIGNED',
      manifestCode: 'BG-OLD',
      parcelCount: 1,
      shipments: [],
      hasHandoverPhoto: true,
    },
    { id: 'draft', status: 'DRAFT', manifestCode: 'BG-TODO', parcelCount: 1, shipments: [] },
  ],
};
const layoutProps = {
  warehouse: 'w',
  warehouseName: 'Kho',
  create: true,
  sign: true,
  putback: true,
};
test('handover prioritizes drafts over signed history and uses full-width work tabs', () => {
  const ui = render('WarehouseHandover', layoutState(layoutData), layoutProps);
  const all = flatten(ui),
    tabs = all.find((n) => n.type === 'Tabs');
  assert.ok(tabs, 'work tabs are available');
  assert.equal(tabs.props.activeId, 'drafts');
  assert.equal(tabs.props.tabs.find((t) => t.id === 'drafts').badge, 1);
  assert.ok(!all.some((n) => n.props.className?.includes('lg:grid-cols-2')));
});
test('handover only expands the selected manifest while preserving hidden draft forms for exact retries', () => {
  const ui = render('WarehouseHandover', layoutState(layoutData, 'signed', 'signed'), layoutProps);
  const all = flatten(ui),
    rows = all.filter((n) => n.type === 'details' && n.props.onToggle);
  assert.equal(rows.length, 2);
  assert.equal(rows.filter((n) => n.props.open).length, 1);
  assert.ok(
    all.some((n) => n.type === 'SignManifest' && n.props.id === 'draft'),
    'hiding a tab must not discard a pending signing form',
  );
  assert.ok(
    all.some(
      (n) =>
        n.props.role === 'tabpanel' &&
        n.props.id === 'handover-work-panel-drafts' &&
        n.props.hidden,
    ),
  );
});

test('handover users assigned multiple warehouses can choose before a workspace exists', () => {
  const options = [
    { id: 'w1', name: 'First warehouse', code: 'W1' },
    { id: 'w2', name: 'Second warehouse', code: 'W2' },
  ];
  const ui = render('HandoverSession', [options, '', ''], {});
  const controls = flatten(ui).filter((n) => n.type === 'Select');
  assert.equal(controls.length, 1, 'one reachable warehouse selector before selection');
  assert.equal(controls[0].props.options.length, 2);
  assert.equal(controls[0].props.value, '');
  assert.ok(
    !flatten(ui).some((n) => n.type === 'WarehouseHandover'),
    'no unscoped workspace before selection',
  );
});

test('P2-3: mixed-seller draft manifest shows mixed count badge and blocks signing from single-seller view', () => {
  const mixedData = {
    shipments: [],
    manifests: [
      {
        id: 'mixed-draft',
        status: 'DRAFT',
        manifestCode: 'BG-MIXED',
        parcelCount: 3,
        hasOtherSellerParcels: true,
        shipments: [
          {
            id: 'ship-a',
            trackingNumber: 'TRK-A',
            status: 'LABEL_CREATED',
            pickedUpAt: null,
          },
        ],
      },
      {
        id: 'single-draft',
        status: 'DRAFT',
        manifestCode: 'BG-SINGLE',
        parcelCount: 1,
        hasOtherSellerParcels: false,
        shipments: [
          {
            id: 'ship-s',
            trackingNumber: 'TRK-S',
            status: 'LABEL_CREATED',
            pickedUpAt: null,
          },
        ],
      },
    ],
  };
  const ui = render('WarehouseHandover', layoutState(mixedData, 'drafts', 'mixed-draft'), {
    ...layoutProps,
    sellerId: 'seller-a',
  });
  const all = flatten(ui);
  assert.ok(
    all.some((n) => String(n.children?.[0] ?? '').includes('parcelCountMixed{"shopQty":1,"totalQty":3}')),
    'shows honest shopQty/totalQty badge for mixed-seller manifest',
  );
  assert.ok(
    all.some(
      (n) =>
        n.type === 'Alert' &&
        n.props.variant === 'warning' &&
        String(n.children?.[0] ?? '').includes('mixedSellerManifestGuard'),
    ),
    'shows warning alert explaining why full manifest cannot be signed in shop view',
  );
  assert.equal(
    all.some((n) => n.type === 'SignManifest' && n.props.id === 'mixed-draft'),
    false,
    'hides SignManifest on mixed-seller draft',
  );
  assert.ok(
    all.some((n) => n.type === 'RemoveDraftParcel' && n.props.manifestId === 'mixed-draft'),
    'retains RemoveDraftParcel for removing the selected shop parcel',
  );
  assert.ok(
    all.some(
      (n) =>
        n.type === 'SignManifest' &&
        n.props.id === 'single-draft' &&
        n.props.sellerId === 'seller-a',
    ),
    'keeps SignManifest for single-seller draft with sellerId forwarded',
  );
});
