import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server, policy, schemas, api, client, evidence;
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
  schemas = await server.ssrLoadModule('/src/features/orders/schemas/pickingSchema.ts');
  api = await server.ssrLoadModule('/src/features/orders/api/pickingApi.ts');
  evidence = await server.ssrLoadModule('/src/features/orders/api/pickEvidenceApi.ts');
  ({ apiClient: client } = await server.ssrLoadModule('/src/services/apiClient.ts'));
});

test('evidence upload binds checksum and confirms the uploaded image before returning its key', async () => {
  const originalPost = client.post,
    originalUpload = client.uploadSignedImage;
  const calls = [],
    key = 'private-evidence-key';
  const file = new File([new Uint8Array(68)], 'proof.png', { type: 'image/png' });
  client.post = async (path, body) => {
    calls.push(path.endsWith('/presign?warehouseId=W') ? 'presign' : 'confirm');
    if (path.includes('/presign')) {
      const checksum = Buffer.from(body.sha256, 'hex').toString('base64');
      assert.equal(body.fileSizeBytes, 68);
      return {
        data: {
          evidenceKey: key,
          upload: {
            method: 'PUT',
            uploadUrl: 'http://localhost:9000/proof',
            expiresInSeconds: 300,
            headers: { 'Content-Type': file.type, 'x-amz-checksum-sha256': checksum },
          },
        },
      };
    }
    assert.equal(body.evidenceKey, key);
    return { data: { evidenceKey: key, verified: true } };
  };
  client.uploadSignedImage = async (_url, uploaded) => {
    calls.push('PUT');
    assert.equal(uploaded, file);
  };
  try {
    assert.equal(
      await evidence.uploadPickEvidence('W', 'L', file, new AbortController().signal),
      key,
    );
    assert.deepEqual(calls, ['presign', 'PUT', 'confirm']);
    calls.length = 0;
    client.uploadSignedImage = async () => {
      throw new Error('Upload failed');
    };
    await assert.rejects(evidence.uploadPickEvidence('W', 'L', file, new AbortController().signal));
    assert.deepEqual(calls, ['presign']);
    calls.length = 0;
    await assert.rejects(
      evidence.uploadPickEvidence(
        'W',
        'L',
        new File(['text'], 'bad.svg', { type: 'image/svg+xml' }),
        new AbortController().signal,
      ),
    );
    assert.deepEqual(calls, []);
  } finally {
    client.post = originalPost;
    client.uploadSignedImage = originalUpload;
  }
});
after(async () => {
  await server?.close();
});
test('pick actions separate Manager approval from Staff physical execution for seven roles', () => {
  const roles = [
    'ORCA_ADMIN',
    'OPS_DISPATCHER',
    'WAREHOUSE_MANAGER',
    'WAREHOUSE_STAFF',
    'ORCA_ACCOUNTANT',
    'SELLER_OWNER',
    'SELLER_STAFF',
  ];
  for (const role of roles) {
    const effective = policy.getEffectiveRoles(
      [role],
      role.startsWith('SELLER') ? 'TENANT' : 'PLATFORM',
    );
    assert.equal(policy.can(effective, 'warehouse.picking.manage'), role === 'WAREHOUSE_MANAGER');
    assert.equal(policy.can(effective, 'warehouse.picking.confirm'), role === 'WAREHOUSE_STAFF');
  }
  for (const scope of [null, 'TENANT', 'unknown'])
    assert.equal(
      policy.can(policy.getEffectiveRoles(['WAREHOUSE_STAFF'], scope), 'warehouse.picking.confirm'),
      false,
    );
  assert.equal(
    policy.can(
      policy.getEffectiveRoles(['WAREHOUSE_STAFF', 'SELLER_OWNER'], 'PLATFORM'),
      'warehouse.picking.confirm',
    ),
    false,
  );
});
// 18/11/2026: the lot may be left blank; the server accepts it only for a non-expiry SKU whose bin
// holds one lot (PICK.LOT_SCAN_REQUIRED otherwise). Bin and SKU stay mandatory.
test('physical scan requires positive bounded quantity, bin and SKU; the lot is server-checked', () => {
  const valid = { binScan: 'BIN-1', skuScan: 'RICE', lotScan: 'LOT-1', qty: 1 };
  assert.equal(schemas.pickScanSchema.safeParse(valid).success, true);
  assert.equal(schemas.pickScanSchema.safeParse({ ...valid, qty: 0 }).success, false);
  assert.equal(schemas.pickScanSchema.safeParse({ ...valid, binScan: '' }).success, false);
  assert.equal(schemas.pickScanSchema.safeParse({ ...valid, skuScan: '' }).success, false);
  assert.equal(schemas.pickScanSchema.safeParse({ ...valid, lotScan: '' }).success, true);
});
test('strict operational line refuses financial and blind expected fields', () => {
  const line = {
    id: '00000000-0000-4000-8000-000000000001',
    version: 1,
    orderCode: 'DH-1001',
    parcelNo: 1,
    sku: 'RICE',
    productName: 'Rice',
    binCode: 'B-1',
    lotCode: 'L-1',
    pickedQty: 0,
    remainingQty: 2,
    shortage: null,
  };
  assert.equal(api.pickLineSchema.safeParse(line).success, true);
  for (const key of ['codAmount', 'unitPrice', 'expectedQty', 'recipientPhone'])
    assert.equal(api.pickLineSchema.safeParse({ ...line, [key]: 'secret' }).success, false);
});
test('pick detail passes the continuation cursor within the current warehouse', async () => {
  const original = client.get;
  const id = '00000000-0000-4000-8000-000000000001';
  const cursor = '00000000-0000-4000-8000-000000000002';
  const calls = [];
  client.get = async (_path, options) => {
    calls.push(options.params);
    return {
      data: {
        id,
        waveCode: 'PICK',
        status: 'ASSIGNED',
        assigneeId: null,
        lines: [],
        nextCursor: options.params.cursor ? null : cursor,
      },
    };
  };
  try {
    const first = await api.pickingApi.detail('warehouse', id);
    const second = await api.pickingApi.detail('warehouse', id, undefined, first.nextCursor);
    assert.equal(first.nextCursor, cursor);
    assert.equal(second.nextCursor, null);
    assert.deepEqual(calls, [
      { warehouseId: 'warehouse', scanContract: '2', displayContract: '2' },
      { warehouseId: 'warehouse', scanContract: '2', displayContract: '2', cursor },
    ]);
  } finally {
    client.get = original;
  }
});

test('pick reads opt into and accept a display code while preserving the technical wave code', async () => {
  const original = client.get;
  const id = '00000000-0000-4000-8000-000000000001';
  const code = { id, waveCode: `PICK-${id}`, displayCode: 'PICK-HN-BD-20261130-003' };
  client.get = async (path, { params }) => {
    assert.equal(params.displayContract, '2');
    return {
      data: path.endsWith('/waves')
        ? {
            items: [
              {
                ...code,
                status: 'ASSIGNED',
                cutoffAt: '2026-11-29T10:00:00Z',
                assignedToPlatformUserId: null,
                version: 1,
              },
            ],
            nextCursor: null,
          }
        : { ...code, status: 'ASSIGNED', assigneeId: null, lines: [] },
    };
  };
  try {
    const { items } = await api.pickingApi.waves('warehouse', 'active', null);
    assert.equal(items[0].displayCode, code.displayCode);
    assert.equal(items[0].waveCode, code.waveCode);
    const detail = await api.pickingApi.detail('warehouse', id);
    assert.equal(detail.displayCode, code.displayCode);
    assert.equal(detail.waveCode, code.waveCode);
  } finally {
    client.get = original;
  }
});

test('paginates each picking wave view through the API', async () => {
  const original = client.get;
  const cursor = '00000000-0000-4000-8000-000000000002';
  const calls = [];
  client.get = async (path, { params }) => {
    assert.equal(path, '/v1/warehouse-ops/waves');
    calls.push(params);
    return { data: { items: [], nextCursor: null } };
  };
  try {
    await api.pickingApi.waves('warehouse', 'active', null);
    await api.pickingApi.waves('warehouse', 'completed', cursor);
    assert.deepEqual(calls, [
      { warehouseId: 'warehouse', displayContract: '2', view: 'active' },
      { warehouseId: 'warehouse', displayContract: '2', view: 'completed', cursor },
    ]);
  } finally {
    client.get = original;
  }
});

test('retry sends the exact same scan reference, payload and warehouse', async () => {
  const original = client.post,
    calls = [];
  client.post = async (path, payload, options) => {
    calls.push({ path, payload: structuredClone(payload), options });
    return {
      data: {
        lineId: '00000000-0000-4000-8000-000000000001',
        version: 2,
        pickedQty: 1,
        remainingQty: 1,
      },
    };
  };
  try {
    const command = {
      path: 'pick-lines/00000000-0000-4000-8000-000000000001/confirm',
      payload: {
        clientScanId: '00000000-0000-4000-8000-000000000002',
        binScan: 'B-1',
        skuScan: 'RICE',
        lotScan: 'L-1',
        qty: 1,
        expectedVersion: 1,
      },
    };
    await api.pickingApi.execute('warehouse-1', command);
    await api.pickingApi.execute('warehouse-1', command);
    assert.deepEqual(calls[0], calls[1]);
    assert.equal(calls[0].options.params.warehouseId, 'warehouse-1');
  } finally {
    client.post = original;
  }
});

test('scan results retain the server parcel identity and whole-parcel status without financial fields', async () => {
  const original = client.post;
  const parcelId = '00000000-0000-4000-8000-000000000002';
  const response = {
    lineId: parcelId,
    remainingQty: 0,
    fulfillmentOrderId: parcelId,
    fulfillmentStatus: 'PICKING',
  };
  try {
    client.post = async () => ({ data: response });
    assert.deepEqual(
      await api.pickingApi.execute('warehouse', { path: 'pick-lines/line/confirm', payload: {} }),
      response,
    );
    client.post = async () => ({ data: { ...response, codAmount: '10000' } });
    await assert.rejects(
      api.pickingApi.execute('warehouse', { path: 'pick-lines/line/confirm', payload: {} }),
    );
  } finally {
    client.post = original;
  }
});
