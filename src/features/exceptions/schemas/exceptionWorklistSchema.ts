import { z } from 'zod';

export const worklistStateSchema = z.enum(['ACTIVE', 'OPEN', 'ASSIGNED', 'RESOLVED', 'ALL']);

export const worklistOwnershipFilterSchema = z.enum(['ALL', 'MINE', 'UNASSIGNED']);
export const worklistSourceSchema = z.enum(['OPERATIONS', 'SLA']);
export const worklistTypeSchema = z.enum(['ORDER', 'DISPATCH', 'PICK_WAVE', 'QUEUE', 'OTHER']);
export const worklistSlaReasonSchema = z.enum([
  'SLA.HANDOVER_OVERDUE',
  'SLA.TRACKING_STALLED',
  'DISPATCH.LABEL_RETRIES_EXHAUSTED',
]);
export const worklistItemStatusSchema = z.enum(['OPEN', 'ASSIGNED', 'RESOLVED']);
export const worklistItemOwnershipSchema = z.enum(['MINE', 'OTHER', 'UNASSIGNED']);
export const worklistPrimaryActionKindSchema = z.enum([
  'OPEN_WORKFLOW_STEP',
  'CORRECT_ADDRESS',
  'CLAIM_SLA',
  'RETRY_LABEL',
  'VIEW_DETAIL',
]);
export const worklistWorkflowStepSchema = z.enum(['PICKING', 'PACKING', 'HANDOVER']);
export const worklistCollectionStatusSchema = z.enum([
  'NOT_READY',
  'AVAILABLE',
  'UNAVAILABLE',
  'PARTIAL',
]);

export const worklistItemActionsSchema = z
  .object({
    primaryKind: worklistPrimaryActionKindSchema,
    workflowStep: worklistWorkflowStepSchema.nullable(),
    canCorrectAddress: z.boolean(),
    canClaimSla: z.boolean(),
    canRetryLabel: z.boolean(),
    canManageOperations: z.boolean(),
  })
  .strict();

export const exceptionWorklistItemSchema = z
  .object({
    id: z.guid(),
    source: worklistSourceSchema,
    hasOperationsDetail: z.boolean(),
    type: worklistTypeSchema,
    reasonCode: z.string(),
    status: worklistItemStatusSchema,
    priorityTier: z.number().int().min(1).max(4),
    version: z.number().int().min(1),
    reference: z.string(),
    aggregateType: z.string(),
    aggregateId: z.guid(),
    orderCode: z.string().nullable(),
    parcelNo: z.number().int().nullable(),
    fulfillmentOrderId: z.guid().nullable(),
    fulfillmentStatus: z.string().nullable(),
    trackingNumber: z.string().nullable(),
    warehouseId: z.guid().nullable(),
    warehouseCode: z.string().nullable(),
    warehouseName: z.string().nullable(),
    sellerId: z.guid().nullable().optional().default(null),
    sellerName: z.string().nullable(),
    sourceStatus: z.string().nullable(),
    ownership: worklistItemOwnershipSchema,
    isAssigned: z.boolean(),
    isAssignedToMe: z.boolean(),
    hasAddressErrorEvidence: z.boolean(),
    isLabelRetryScheduled: z.boolean(),
    readyAt: z.string().nullable(),
    deadline: z.string().nullable(),
    lastProgressAt: z.string().nullable(),
    stallHours: z.number().int().nullable(),
    resolution: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    actions: worklistItemActionsSchema,
  })
  .strict();

export const worklistCountsSchema = z
  .object({
    all: z.number().int().nonnegative(),
    mine: z.number().int().nonnegative(),
    unassigned: z.number().int().nonnegative(),
  })
  .strict();

export const worklistWarehouseOptionSchema = z
  .object({
    id: z.guid(),
    code: z.string(),
    name: z.string(),
  })
  .strict();

export const worklistCollectionStatusObjectSchema = z
  .object({
    status: worklistCollectionStatusSchema,
    queuesScanned: z.number().int().nonnegative(),
    checkedAt: z.string().nullable(),
    lastSuccessAt: z.string().nullable(),
  })
  .strict();

export const exceptionWorklistResponseSchema = z
  .object({
    items: z.array(exceptionWorklistItemSchema),
    nextCursor: z.string().nullable(),
    counts: worklistCountsSchema,
    warehouses: z.array(worklistWarehouseOptionSchema),
    collection: worklistCollectionStatusObjectSchema,
    focusedItem: exceptionWorklistItemSchema.nullable(),
  })
  .strict();

export type WorklistStateFilter = z.infer<typeof worklistStateSchema>;
export type WorklistOwnershipFilter = z.infer<typeof worklistOwnershipFilterSchema>;
export type WorklistSource = z.infer<typeof worklistSourceSchema>;
export type WorklistType = z.infer<typeof worklistTypeSchema>;
export type WorklistSlaReason = z.infer<typeof worklistSlaReasonSchema>;
export type WorklistItemStatus = z.infer<typeof worklistItemStatusSchema>;
export type WorklistItemOwnership = z.infer<typeof worklistItemOwnershipSchema>;
export type WorklistPrimaryActionKind = z.infer<typeof worklistPrimaryActionKindSchema>;
export type WorklistWorkflowStep = z.infer<typeof worklistWorkflowStepSchema>;
export type WorklistCollectionStatus = z.infer<typeof worklistCollectionStatusSchema>;
export type WorklistItemActions = z.infer<typeof worklistItemActionsSchema>;
export type ExceptionWorklistItem = z.infer<typeof exceptionWorklistItemSchema>;
export type WorklistCounts = z.infer<typeof worklistCountsSchema>;
export type WorklistWarehouseOption = z.infer<typeof worklistWarehouseOptionSchema>;
export type WorklistCollectionSummary = z.infer<typeof worklistCollectionStatusObjectSchema>;
export type ExceptionWorklistResponse = z.infer<typeof exceptionWorklistResponseSchema>;
