// Isolated real-component UI preview with synthetic API; no project DB access.
import { randomUUID } from 'node:crypto';
import { createServer } from 'vite';

const nowIso = () => new Date().toISOString();
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const warehouseId = '00000000-0000-4000-8000-000000000010';
const warehouseId2 = '00000000-0000-4000-8000-000000000011';

const ids = {
  overdue: '11111111-1111-4111-8111-000000000001',
  address: '11111111-1111-4111-8111-000000000002',
  label: '11111111-1111-4111-8111-000000000003',
  stalled: '11111111-1111-4111-8111-000000000004',
  queue: '11111111-1111-4111-8111-000000000005',
  resolved: '11111111-1111-4111-8111-000000000006',
};

let dataset = [
  {
    id: ids.overdue,
    source: 'SLA',
    hasOperationsDetail: false,
    type: 'DISPATCH',
    reasonCode: 'SLA.HANDOVER_OVERDUE',
    status: 'OPEN',
    priorityTier: 1,
    version: 1,
    reference: 'DH-1042 · #2',
    aggregateType: 'fulfillment_order',
    aggregateId: '22222222-2222-4222-8222-000000000001',
    orderCode: 'DH-1042',
    parcelNo: 2,
    fulfillmentOrderId: '22222222-2222-4222-8222-000000000001',
    fulfillmentStatus: 'PACKED',
    trackingNumber: null,
    warehouseId,
    warehouseCode: 'HAN-01',
    warehouseName: 'Kho Hà Nội',
    sellerName: 'Cửa hàng Minh An',
    sourceStatus: 'PACKED',
    ownership: 'UNASSIGNED',
    isAssigned: false,
    isAssignedToMe: false,
    hasAddressErrorEvidence: false,
    isLabelRetryScheduled: false,
    readyAt: minutesAgo(120),
    deadline: minutesAgo(45),
    lastProgressAt: minutesAgo(60),
    stallHours: null,
    resolution: null,
    createdAt: minutesAgo(45),
    updatedAt: minutesAgo(5),
    actions: {
      primaryKind: 'OPEN_WORKFLOW_STEP',
      workflowStep: 'HANDOVER',
      canCorrectAddress: false,
      canClaimSla: true,
      canRetryLabel: false,
      canManageOperations: false,
    },
  },
  {
    id: ids.address,
    source: 'OPERATIONS',
    hasOperationsDetail: true,
    type: 'ORDER',
    reasonCode: 'ORDERS_INVALID_ADDRESS',
    status: 'OPEN',
    priorityTier: 2,
    version: 1,
    reference: 'DH-1088',
    aggregateType: 'order',
    aggregateId: '22222222-2222-4222-8222-000000000002',
    orderCode: 'DH-1088',
    parcelNo: null,
    fulfillmentOrderId: null,
    fulfillmentStatus: null,
    trackingNumber: null,
    warehouseId,
    warehouseCode: 'HAN-01',
    warehouseName: 'Kho Hà Nội',
    sellerName: 'Cửa hàng Thành Đạt',
    sourceStatus: 'FAILED',
    ownership: 'UNASSIGNED',
    isAssigned: false,
    isAssignedToMe: false,
    hasAddressErrorEvidence: true,
    isLabelRetryScheduled: false,
    readyAt: null,
    deadline: null,
    lastProgressAt: null,
    stallHours: null,
    resolution: null,
    createdAt: minutesAgo(95),
    updatedAt: minutesAgo(12),
    actions: {
      primaryKind: 'CORRECT_ADDRESS',
      workflowStep: null,
      canCorrectAddress: true,
      canClaimSla: false,
      canRetryLabel: false,
      canManageOperations: true,
    },
  },
  {
    id: ids.label,
    source: 'SLA',
    hasOperationsDetail: false,
    type: 'DISPATCH',
    reasonCode: 'DISPATCH.LABEL_RETRIES_EXHAUSTED',
    status: 'OPEN',
    priorityTier: 2,
    version: 1,
    reference: 'DH-1091 · #1',
    aggregateType: 'fulfillment_order',
    aggregateId: '22222222-2222-4222-8222-000000000003',
    orderCode: 'DH-1091',
    parcelNo: 1,
    fulfillmentOrderId: '22222222-2222-4222-8222-000000000003',
    fulfillmentStatus: 'PACKED',
    trackingNumber: null,
    warehouseId: warehouseId2,
    warehouseCode: 'SGN-01',
    warehouseName: 'Kho TP.HCM',
    sellerName: 'Cửa hàng Gia Hưng',
    sourceStatus: 'PACKED',
    ownership: 'UNASSIGNED',
    isAssigned: false,
    isAssignedToMe: false,
    hasAddressErrorEvidence: false,
    isLabelRetryScheduled: false,
    readyAt: null,
    deadline: null,
    lastProgressAt: minutesAgo(35),
    stallHours: null,
    resolution: null,
    createdAt: minutesAgo(75),
    updatedAt: minutesAgo(20),
    actions: {
      primaryKind: 'CLAIM_SLA',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: true,
      canRetryLabel: false,
      canManageOperations: false,
    },
  },
  {
    id: ids.stalled,
    source: 'SLA',
    hasOperationsDetail: false,
    type: 'DISPATCH',
    reasonCode: 'SLA.TRACKING_STALLED',
    status: 'ASSIGNED',
    priorityTier: 3,
    version: 1,
    reference: 'DH-1015 · #1',
    aggregateType: 'fulfillment_order',
    aggregateId: '22222222-2222-4222-8222-000000000004',
    orderCode: 'DH-1015',
    parcelNo: 1,
    fulfillmentOrderId: '22222222-2222-4222-8222-000000000004',
    fulfillmentStatus: 'DISPATCHED',
    trackingNumber: 'GHN-8841209',
    warehouseId: warehouseId2,
    warehouseCode: 'SGN-01',
    warehouseName: 'Kho TP.HCM',
    sellerName: 'Cửa hàng Minh An',
    sourceStatus: 'DISPATCHED',
    ownership: 'MINE',
    isAssigned: true,
    isAssignedToMe: true,
    hasAddressErrorEvidence: false,
    isLabelRetryScheduled: false,
    readyAt: null,
    deadline: null,
    lastProgressAt: minutesAgo(36 * 60),
    stallHours: 36,
    resolution: null,
    createdAt: minutesAgo(240),
    updatedAt: minutesAgo(45),
    actions: {
      primaryKind: 'VIEW_DETAIL',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: false,
      canRetryLabel: false,
      canManageOperations: false,
    },
  },
  {
    id: ids.queue,
    source: 'OPERATIONS',
    hasOperationsDetail: true,
    type: 'QUEUE',
    reasonCode: 'QUEUE_FAILED',
    status: 'OPEN',
    priorityTier: 3,
    version: 1,
    reference: 'DLQ-PICK-2026-1202',
    aggregateType: 'queue_job',
    aggregateId: '22222222-2222-4222-8222-000000000005',
    orderCode: null,
    parcelNo: null,
    fulfillmentOrderId: null,
    fulfillmentStatus: null,
    trackingNumber: null,
    warehouseId,
    warehouseCode: 'HAN-01',
    warehouseName: 'Kho Hà Nội',
    sellerName: null,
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
    createdAt: minutesAgo(180),
    updatedAt: minutesAgo(30),
    actions: {
      primaryKind: 'VIEW_DETAIL',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: false,
      canRetryLabel: false,
      canManageOperations: true,
    },
  },
  {
    id: ids.resolved,
    source: 'OPERATIONS',
    hasOperationsDetail: true,
    type: 'ORDER',
    reasonCode: 'PARCEL_LIMIT',
    status: 'RESOLVED',
    priorityTier: 4,
    version: 2,
    reference: 'DH-0998',
    aggregateType: 'order',
    aggregateId: '22222222-2222-4222-8222-000000000006',
    orderCode: 'DH-0998',
    parcelNo: null,
    fulfillmentOrderId: null,
    fulfillmentStatus: null,
    trackingNumber: null,
    warehouseId,
    warehouseCode: 'HAN-01',
    warehouseName: 'Kho Hà Nội',
    sellerName: 'Cửa hàng Thành Đạt',
    sourceStatus: 'CONFIRMED',
    ownership: 'MINE',
    isAssigned: true,
    isAssignedToMe: true,
    hasAddressErrorEvidence: false,
    isLabelRetryScheduled: false,
    readyAt: null,
    deadline: null,
    lastProgressAt: null,
    stallHours: null,
    resolution: 'Đã tách kiện và đẩy xử lý lại',
    createdAt: minutesAgo(420),
    updatedAt: minutesAgo(15),
    actions: {
      primaryKind: 'VIEW_DETAIL',
      workflowStep: null,
      canCorrectAddress: false,
      canClaimSla: false,
      canRetryLabel: false,
      canManageOperations: false,
    },
  },
];

const operationsLog = [];
const replies = new Map();

const server = await createServer({
  server: { host: '127.0.0.1', port: 2327, strictPort: true },
  plugins: [
    {
      name: 'exceptions-fixture',
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next();
          const url = new URL(req.url, 'http://127.0.0.1');
          const auth = req.headers.authorization ?? '';
          const isManager = auth === 'Bearer preview-warehouse_manager';

          const send = (data, status = 200, message) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                success: status < 400,
                data,
                ...(message ? { message } : {}),
                meta: {
                  timestamp: nowIso(),
                  path: url.pathname,
                  requestId: 'preview',
                },
              }),
            );
          };

          if (req.method === 'POST') {
            let raw = '';
            for await (const chunk of req) raw += chunk;
            const input = raw ? JSON.parse(raw) : {};

            if (isManager) {
              return send(null, 403, 'Forbidden in warehouse manager preview');
            }

            const assignMatch = url.pathname.match(/^\/api\/v1\/sla-exceptions\/([^/]+)\/assign$/);
            if (assignMatch) {
              const targetId = assignMatch[1];
              const existing = dataset.find((item) => item.id === targetId);
              if (!existing) return send(null, 404);
              dataset = dataset.map((item) =>
                item.id === targetId
                  ? {
                      ...item,
                      status: 'ASSIGNED',
                      ownership: 'MINE',
                      isAssigned: true,
                      isAssignedToMe: true,
                      updatedAt: nowIso(),
                      actions: {
                        ...item.actions,
                        primaryKind:
                          item.reasonCode === 'DISPATCH.LABEL_RETRIES_EXHAUSTED'
                            ? 'RETRY_LABEL'
                            : item.actions.primaryKind,
                        canClaimSla: false,
                        canRetryLabel: item.reasonCode === 'DISPATCH.LABEL_RETRIES_EXHAUSTED',
                      },
                    }
                  : item,
              );
              return send({ id: targetId, status: 'ASSIGNED' });
            }

            const retryLabelMatch = url.pathname.match(
              /^\/api\/v1\/sla-exceptions\/([^/]+)\/retry-label$/,
            );
            if (retryLabelMatch) {
              const targetId = retryLabelMatch[1];
              const existing = dataset.find((item) => item.id === targetId);
              if (!existing) return send(null, 404);
              dataset = dataset.map((item) =>
                item.id === targetId
                  ? {
                      ...item,
                      status: 'ASSIGNED',
                      isLabelRetryScheduled: true,
                      updatedAt: nowIso(),
                      actions: {
                        ...item.actions,
                        primaryKind: 'VIEW_DETAIL',
                        canRetryLabel: false,
                      },
                    }
                  : item,
              );
              return send({ id: targetId, status: 'ASSIGNED' });
            }

            const opMatch = url.pathname.match(
              /^\/api\/v1\/operations\/exceptions\/([^/]+)\/operations$/,
            );
            if (opMatch) {
              const targetId = opMatch[1];
              const target = dataset.find((item) => item.id === targetId);
              if (!target) return send(null, 404);
              if (replies.has(input.operationId)) return send(replies.get(input.operationId));
              if (input.expectedVersion !== target.version) return send(null, 409);
              const nextStatus = input.kind === 'RESOLVE' ? 'RESOLVED' : 'ASSIGNED';
              dataset = dataset.map((item) =>
                item.id === targetId
                  ? {
                      ...item,
                      version: item.version + 1,
                      status: nextStatus,
                      ownership: 'MINE',
                      isAssigned: true,
                      isAssignedToMe: true,
                      resolution:
                        nextStatus === 'RESOLVED' ? (input.note ?? 'Đã xử lý') : item.resolution,
                      updatedAt: nowIso(),
                    }
                  : item,
              );
              operationsLog.unshift({
                id: randomUUID(),
                operationId: input.operationId,
                actorId: targetId,
                kind: input.kind,
                note: input.note ?? null,
                createdAt: nowIso(),
              });
              const result = {
                id: targetId,
                operationId: input.operationId,
                status: nextStatus,
                version: target.version + 1,
                outcome: input.kind === 'RETRY' ? 'QUEUED' : 'RECORDED',
              };
              replies.set(input.operationId, result);
              return send(result);
            }
          }

          if (url.pathname === '/api/v1/operations/exception-worklist') {
            const stateFilter = url.searchParams.get('state') || 'ACTIVE';
            const ownershipFilter = url.searchParams.get('ownership') || 'ALL';
            const warehouseFilter = url.searchParams.get('warehouseId');
            const sourceFilter = url.searchParams.get('source');
            const typeFilter = url.searchParams.get('type');
            const reasonFilter = url.searchParams.get('reason');
            const highlightFilter = url.searchParams.get('highlight');
            const cursor = url.searchParams.get('cursor');

            const scopedBase = dataset.filter((item) => {
              if (warehouseFilter && item.warehouseId !== warehouseFilter) return false;
              if (sourceFilter && item.source !== sourceFilter) return false;
              if (typeFilter && item.type !== typeFilter) return false;
              if (reasonFilter && item.reasonCode !== reasonFilter) return false;
              if (stateFilter === 'ACTIVE' && item.status === 'RESOLVED') return false;
              if (stateFilter === 'OPEN' && item.status !== 'OPEN') return false;
              if (stateFilter === 'ASSIGNED' && item.status !== 'ASSIGNED') return false;
              if (stateFilter === 'RESOLVED' && item.status !== 'RESOLVED') return false;
              return true;
            });

            const filtered = scopedBase.filter((item) => {
              if (ownershipFilter === 'MINE') return item.isAssignedToMe;
              if (ownershipFilter === 'UNASSIGNED') return !item.isAssigned;
              return true;
            });

            const pageSize = 4;
            const offset = cursor === 'page-2' ? pageSize : 0;
            const pageItems = filtered.slice(offset, offset + pageSize);
            const nextCursor = offset + pageSize < filtered.length ? 'page-2' : null;
            const focusedItem = highlightFilter
              ? (scopedBase.find(
                  (item) =>
                    item.id === highlightFilter ||
                    item.aggregateId === highlightFilter ||
                    item.fulfillmentOrderId === highlightFilter,
                ) ?? null)
              : null;

            return send({
              items: pageItems,
              nextCursor,
              counts: {
                all: scopedBase.length,
                mine: scopedBase.filter((item) => item.isAssignedToMe).length,
                unassigned: scopedBase.filter((item) => !item.isAssigned).length,
              },
              warehouses: [
                { id: warehouseId, code: 'HAN-01', name: 'Kho Hà Nội' },
                { id: warehouseId2, code: 'SGN-01', name: 'Kho TP.HCM' },
              ],
              collection: {
                status: 'AVAILABLE',
                queuesScanned: 4,
                checkedAt: nowIso(),
                lastSuccessAt: nowIso(),
              },
              focusedItem,
            });
          }

          const detailMatch = url.pathname.match(/^\/api\/v1\/operations\/exceptions\/([^/]+)$/);
          if (detailMatch) {
            const target = dataset.find((item) => item.id === detailMatch[1]);
            if (!target) return send(null, 404);
            return send({
              ...target,
              assignedToPlatformUserId: target.isAssignedToMe
                ? '00000000-0000-4000-8000-000000000002'
                : null,
              canRetry: target.sourceStatus === 'FAILED',
              canResolve: target.status !== 'RESOLVED',
              canCorrect: target.hasAddressErrorEvidence,
              resolutionRef: target.resolution,
              assignees: [],
              operations: operationsLog,
            });
          }

          return send(null, 404);
        });
      },
    },
  ],
});

await server.listen();
console.log('http://127.0.0.1:2327/tests/fixtures/exceptions-preview.html');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
