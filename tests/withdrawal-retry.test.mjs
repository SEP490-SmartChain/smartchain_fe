import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { before, after, test } from 'node:test';
import ts from 'typescript';
import { createServer } from 'vite';

let server, ApiError, isRejectedOperation, runWithdrawalBatchQueue;
before(async () => {
  server = await createServer({
    configFile: false,
    envFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { middlewareMode: true, watch: null, ws: false },
  });
  ({ ApiError } = await server.ssrLoadModule('/src/services/apiClient.ts'));
  ({ isRejectedOperation } = await server.ssrLoadModule(
    '/src/features/orders/lib/fulfillmentRetry.ts',
  ));
  ({ runWithdrawalBatchQueue } = await server.ssrLoadModule(
    '/src/features/orders/lib/withdrawalBatch.ts',
  ));
});
after(async () => server?.close());

function execute(bindings) {
  const source = readFileSync(
    new URL('../src/features/orders/components/SellerWithdrawalForm.tsx', import.meta.url),
    'utf8',
  );
  const tree = ts.createSourceFile(
    'SellerWithdrawalForm.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let callback;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'execute') callback = node;
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.ok(callback);
  const body = ts.transpileModule(callback.getText(tree), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(bindings), body + '; return execute;')(
    ...Object.values(bindings),
  );
}

for (const kind of [
  'timeout',
  'server',
  'network',
  'conflicting-reference',
  'business-rejection',
  'authorization',
  'rate-limit',
  'not-found',
  'unauthorized',
]) {
  test(`withdrawal ${kind} preserves or releases its exact pending command appropriately`, async () => {
    const command = {
      kind: 'WITHDRAWAL',
      input: { clientRequestId: 'stable-withdrawal', qty: 2, addressVersion: 1 },
    };
    const error =
      kind === 'network'
        ? new TypeError('Connection lost')
        : new ApiError(
            'Outcome',
            {
              timeout: 408,
              server: 503,
              'conflicting-reference': 409,
              'business-rejection': 422,
              authorization: 403,
              'rate-limit': 429,
              'not-found': 404,
              unauthorized: 401,
            }[kind],
            kind === 'conflicting-reference'
              ? 'ORDERS.IDEMPOTENCY_CONFLICT'
              : 'ORDERS.WITHDRAWAL_STOCK_UNAVAILABLE',
          );
    let pending, feedback;
    const run = execute({
      ApiError,
      isRejectedOperation,
      persistPendingWithdrawal() {},
      clearPendingWithdrawal() {},
      running: { current: false },
      scope: 'current',
      orderScope: () => 'current',
      sellerWithdrawalAccess: () => true,
      abort: { current: new AbortController() },
      setBusy() {},
      setNotice() {},
      setPending(value) {
        pending = value;
      },
      setError(value) {
        feedback = value;
      },
      t: Object.assign((key) => key, { has: () => false }),
      withdrawalApi: {
        create: async () => {
          throw error;
        },
      },
    });
    await run(command);
    assert.equal(pending, kind === 'business-rejection' ? null : command);
    assert.equal(feedback, kind === 'business-rejection' ? 'rejected' : 'unknown');
  });
}

test('unavailable recovery storage prevents the API request and releases the unsent form', async () => {
  let pending,
    feedback,
    calls = 0;
  const run = execute({
    running: { current: false },
    scope: 'current',
    orderScope: () => 'current',
    sellerWithdrawalAccess: () => true,
    abort: { current: new AbortController() },
    setBusy() {},
    setNotice() {},
    setPending: (v) => (pending = v),
    setError: (v) => (feedback = v),
    persistPendingWithdrawal() {
      throw new Error('blocked');
    },
    clearPendingWithdrawal() {
      throw new Error('unexpected clear');
    },
    t: (key) => key,
    withdrawalApi: {
      create: async () => {
        calls++;
      },
    },
  });
  await run({ kind: 'WITHDRAWAL', input: { clientRequestId: 'unsent' } });
  assert.equal(calls, 0);
  assert.equal(pending, null);
  assert.equal(feedback, 'recoveryUnavailable');
});
test('confirmed replay clears only its recovery reference and returns the original order', async () => {
  const effects = [];
  let pending;
  const input = { clientRequestId: 'stable', qty: 2, addressVersion: 1 };
  const run = execute({
    running: { current: false },
    scope: 'current',
    orderScope: () => 'current',
    sellerWithdrawalAccess: () => true,
    abort: { current: new AbortController() },
    setBusy() {},
    setNotice: (value) => {
      if (value) effects.push(['notice', value]);
    },
    setPending: (v) => (pending = v),
    setError() {},
    persistPendingWithdrawal: (v) => effects.push(['persist', v]),
    clearPendingWithdrawal: (id) => effects.push(['clear', id]),
    t: (key) => key,
    withdrawalApi: {
      create: async (v) => {
        effects.push(['api', v]);
        return { orderId: 'original', replayed: true };
      },
    },
    form: { reset: (value) => effects.push(['reset', value]) },
    onAccepted: (id, code) => effects.push(['accepted', id, code]),
  });
  await run({ kind: 'WITHDRAWAL', input });
  assert.deepEqual(effects, [
    ['persist', input],
    ['api', input],
    ['clear', 'stable'],
    ['reset', { selection: '', qty: 1 }],
    ['accepted', 'original', 'WD-stable'],
    ['notice', 'recovered'],
  ]);
  assert.equal(pending, null);
});

function makeBatchRow(label) {
  const warehouseId = '00000000-0000-4000-8000-000000000001';
  const productId = '00000000-0000-4000-8000-000000000002';
  const lotId = `00000000-0000-4000-8000-00000000000${label === 'A' ? 1 : label === 'B' ? 2 : 3}`;
  return {
    key: `${warehouseId}:${productId}:${lotId}`,
    qty: 1,
    item: {
      warehouseId,
      warehouseName: 'Kho A',
      productId,
      sku: `SKU-${label}`,
      productName: `Product ${label}`,
      lotId,
      lotCode: `LOT-${label}`,
      availableQty: 5,
    },
  };
}

function createBatchHarness(createWithdrawal) {
  let uuidSeq = 0;
  let pendingCommand = null;
  let pendingBatch = null;
  let error = '';
  let notice = '';
  const succeeded = [];
  const failed = {};
  const completedAllCalls = [];
  const persisted = [];
  const cleared = [];

  const deps = {
    createUuid: () => `00000000-0000-4000-8000-00000000010${++uuidSeq}`,
    isActive: () => true,
    persistPendingWithdrawal: (cmd) => persisted.push(cmd.clientRequestId),
    clearPendingWithdrawal: (id) => cleared.push(id),
    createWithdrawal,
    translateError: (code) => `err:${code}`,
    setProgress: () => {},
    setPendingCommand: (cmd) => {
      pendingCommand = cmd;
    },
    setPendingBatch: (batch) => {
      pendingBatch = batch;
    },
    onRowSucceeded: (entry) => succeeded.push(entry),
    onRowFailed: (key, msg) => {
      failed[key] = msg;
    },
    setError: (msg) => {
      error = msg;
    },
    setNotice: (msg) => {
      notice = msg;
    },
    onCompletedAll: (items) => {
      completedAllCalls.push(items);
    },
    messages: {
      recoveryUnavailable: 'recoveryUnavailable',
      unknown: 'unknown',
      rejected: 'rejected',
      batchPartialNotice: (s, t) => `partial:${s}/${t}`,
      batchPartialError: (f) => `failed:${f}`,
    },
  };

  return {
    deps,
    state: () => ({
      pendingCommand,
      pendingBatch,
      error,
      notice,
      succeeded,
      failed,
      completedAllCalls,
      persisted,
      cleared,
    }),
    resume: async () => {
      const batch = pendingBatch;
      assert.ok(batch);
      const queue = [batch.currentRow, ...batch.remainingRows];
      await runWithdrawalBatchQueue(
        {
          queue,
          initialCommand: batch.currentCommand,
          initialSucceeded: batch.succeeded,
          initialFailedRows: batch.failedRows,
          reason: batch.reason,
          addressVersion: batch.addressVersion,
          total: batch.total,
          doneOffset: batch.total - queue.length,
        },
        deps,
      );
    },
  };
}

test('batch retry on B keeps remaining C, preserves B clientRequestId, and completes only after C finishes', async () => {
  const rows = [makeBatchRow('A'), makeBatchRow('B'), makeBatchRow('C')];
  const calls = [];
  let failB = true;

  const h = createBatchHarness(async (cmd) => {
    calls.push(cmd);
    if (cmd.lotId === rows[1].item.lotId && failB) {
      throw new TypeError('Connection lost');
    }
    return { orderId: `order-${calls.length}`, replayed: false };
  });

  await runWithdrawalBatchQueue(
    { queue: rows, reason: undefined, addressVersion: 1, total: 3, doneOffset: 0 },
    h.deps,
  );

  let s = h.state();
  // A succeeded, B failed transiently, C NOT sent yet, completion NOT triggered
  assert.equal(calls.length, 2);
  assert.equal(s.succeeded.length, 1);
  assert.equal(s.completedAllCalls.length, 0);
  assert.equal(s.error, 'unknown');
  assert.equal(s.notice, 'partial:1/3');
  assert.equal(s.pendingCommand?.lotId, rows[1].item.lotId);
  assert.deepEqual(
    s.pendingBatch?.remainingRows.map((r) => r.item.lotId),
    [rows[2].item.lotId],
  );
  const bRequestId = s.pendingCommand.clientRequestId;

  // Retry B -> B succeeds with exact same clientRequestId, then C runs with a fresh ID, THEN onCompletedAll fires
  failB = false;
  await h.resume();
  s = h.state();
  assert.equal(calls.length, 4);
  assert.equal(calls[2].lotId, rows[1].item.lotId);
  assert.equal(calls[2].clientRequestId, bRequestId);
  assert.equal(calls[3].lotId, rows[2].item.lotId);
  assert.notEqual(calls[3].clientRequestId, bRequestId);
  assert.equal(s.pendingCommand, null);
  assert.equal(s.pendingBatch, null);
  assert.equal(s.completedAllCalls.length, 1);
  assert.equal(s.completedAllCalls[0].length, 3);
  assert.equal(s.completedAllCalls[0][0].orderId, 'order-1');
});

test('batch retry keeps remaining C queued if B fails uncertainly a second time', async () => {
  const rows = [makeBatchRow('A'), makeBatchRow('B'), makeBatchRow('C')];
  const calls = [];
  const h = createBatchHarness(async (cmd) => {
    calls.push(cmd);
    if (cmd.lotId === rows[1].item.lotId) throw new TypeError('Still offline');
    return { orderId: 'order-a' };
  });

  await runWithdrawalBatchQueue(
    { queue: rows, reason: undefined, addressVersion: 1, total: 3, doneOffset: 0 },
    h.deps,
  );
  const firstBId = h.state().pendingCommand.clientRequestId;

  await h.resume();
  const s = h.state();
  assert.equal(calls.length, 3);
  assert.equal(calls[2].clientRequestId, firstBId);
  assert.equal(s.completedAllCalls.length, 0);
  assert.equal(s.pendingBatch?.remainingRows.length, 1);
  assert.equal(s.pendingBatch?.remainingRows[0].item.lotId, rows[2].item.lotId);
});

test('batch retry continues to C when B gets business rejection and reports partial completion without closing', async () => {
  const rows = [makeBatchRow('A'), makeBatchRow('B'), makeBatchRow('C')];
  let rejectB = false;
  const h = createBatchHarness(async (cmd) => {
    if (cmd.lotId === rows[1].item.lotId) {
      if (!rejectB) {
        rejectB = true;
        throw new TypeError('Timeout');
      }
      throw new ApiError('No stock', 422, 'ORDERS.WITHDRAWAL_STOCK_UNAVAILABLE');
    }
    return { orderId: `ord-${cmd.lotId}` };
  });

  await runWithdrawalBatchQueue(
    { queue: rows, reason: undefined, addressVersion: 1, total: 3, doneOffset: 0 },
    h.deps,
  );
  await h.resume();

  const s = h.state();
  assert.equal(s.succeeded.length, 2);
  assert.equal(s.failed[rows[1].key], 'err:WITHDRAWAL_STOCK_UNAVAILABLE');
  assert.equal(s.completedAllCalls.length, 0);
  assert.equal(s.notice, 'partial:2/3');
  assert.equal(s.error, 'failed:1');
  assert.equal(s.pendingBatch, null);
});

test('batch retry preserves earlier A row failure when B recovers and C succeeds', async () => {
  const rows = [makeBatchRow('A'), makeBatchRow('B'), makeBatchRow('C')];
  let failB = true;
  const h = createBatchHarness(async (cmd) => {
    if (cmd.lotId === rows[0].item.lotId) {
      throw new ApiError('No stock', 422, 'ORDERS.WITHDRAWAL_STOCK_UNAVAILABLE');
    }
    if (cmd.lotId === rows[1].item.lotId && failB) {
      failB = false;
      throw new TypeError('Timeout');
    }
    return { orderId: `ord-${cmd.lotId}` };
  });

  await runWithdrawalBatchQueue(
    { queue: rows, reason: undefined, addressVersion: 1, total: 3, doneOffset: 0 },
    h.deps,
  );
  assert.equal(h.state().failed[rows[0].key], 'err:WITHDRAWAL_STOCK_UNAVAILABLE');

  await h.resume();
  const s = h.state();
  assert.equal(s.succeeded.length, 2);
  assert.equal(s.completedAllCalls.length, 0);
  assert.equal(s.notice, 'partial:2/3');
  assert.equal(s.error, 'failed:1');
});
