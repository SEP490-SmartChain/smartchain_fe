import { computeOverdueElapsed, type FulfillmentStageKey } from '@/features/shipments';
import { ApiError } from '@/services/apiClient';

import type { ExceptionWorklistQueryParams } from '../api/exceptionWorklistApi';
import type {
  ExceptionWorklistItem,
  WorklistCollectionSummary,
  WorklistOwnershipFilter,
  WorklistSlaReason,
  WorklistSource,
  WorklistStateFilter,
  WorklistType,
  WorklistWorkflowStep,
} from '../schemas/exceptionWorklistSchema';

export const WORKLIST_VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_STATES = new Set<WorklistStateFilter>([
  'ACTIVE',
  'OPEN',
  'ASSIGNED',
  'RESOLVED',
  'ALL',
]);
const VALID_OWNERSHIPS = new Set<WorklistOwnershipFilter>(['ALL', 'MINE', 'UNASSIGNED']);
const VALID_SOURCES = new Set<WorklistSource>(['OPERATIONS', 'SLA']);
const VALID_TYPES = new Set<WorklistType>(['ORDER', 'DISPATCH', 'PICK_WAVE', 'QUEUE', 'OTHER']);
const VALID_REASONS = new Set<WorklistSlaReason>([
  'SLA.HANDOVER_OVERDUE',
  'SLA.TRACKING_STALLED',
  'DISPATCH.LABEL_RETRIES_EXHAUSTED',
]);

export interface WorklistFilters {
  readonly state: WorklistStateFilter;
  readonly ownership: WorklistOwnershipFilter;
  readonly warehouseId: string | null;
  readonly source: WorklistSource | null;
  readonly type: WorklistType | null;
  readonly reason: WorklistSlaReason | null;
  readonly highlight: string | null;
}

export const DEFAULT_WORKLIST_FILTERS: WorklistFilters = {
  state: 'ACTIVE',
  ownership: 'ALL',
  warehouseId: null,
  source: null,
  type: null,
  reason: null,
  highlight: null,
};

export interface ViewerScopeSnapshot {
  readonly userId: string | null;
  readonly tenantId: string | null;
  readonly roles: readonly string[];
  readonly warehouseIds: readonly string[];
  readonly revision: number;
}

export interface ViewerCapabilities {
  readonly canOpenPicking: boolean;
  readonly canOpenPacking: boolean;
  readonly canOpenHandover: boolean;
  readonly canManageOperations: boolean;
  readonly canClaimSla: boolean;
  readonly canRetryLabel: boolean;
}

export type ResolvedWorklistPrimaryAction =
  | {
      readonly kind: 'OPEN_WORKFLOW_STEP';
      readonly workflowStep: WorklistWorkflowStep;
      readonly href: string;
    }
  | { readonly kind: 'CORRECT_ADDRESS' }
  | { readonly kind: 'CLAIM_SLA' }
  | { readonly kind: 'RETRY_LABEL' }
  | { readonly kind: 'VIEW_DETAIL' };

export type WorklistLoadErrorKind = 'aborted' | 'forbidden' | 'validation' | 'network' | 'generic';

export type SlaMutationErrorKind = 'aborted' | 'conflict' | 'uncertain' | 'forbidden' | 'generic';

export function isValidGuid(value: string | null | undefined): value is string {
  return Boolean(value && GUID_RE.test(value.trim()));
}

export function normalizeWorklistFilters(filters: WorklistFilters): WorklistFilters {
  const source = filters.source;
  const reason = source === 'OPERATIONS' ? null : filters.reason;
  const type = source === 'SLA' || reason !== null ? null : filters.type;
  return {
    state: filters.state,
    ownership: filters.ownership,
    warehouseId: isValidGuid(filters.warehouseId) ? filters.warehouseId : null,
    source,
    type,
    reason,
    highlight: isValidGuid(filters.highlight) ? filters.highlight : null,
  };
}

export function parseWorklistUrlParams(searchParams: URLSearchParams): WorklistFilters {
  const rawState = searchParams.get('state') as WorklistStateFilter | null;
  const state: WorklistStateFilter = rawState && VALID_STATES.has(rawState) ? rawState : 'ACTIVE';

  const rawOwnership = searchParams.get('ownership') as WorklistOwnershipFilter | null;
  const ownership: WorklistOwnershipFilter =
    rawOwnership && VALID_OWNERSHIPS.has(rawOwnership) ? rawOwnership : 'ALL';

  const rawWarehouse = searchParams.get('warehouse');
  const warehouseId = isValidGuid(rawWarehouse) ? rawWarehouse.trim() : null;

  const rawSource = searchParams.get('source') as WorklistSource | null;
  const source: WorklistSource | null =
    rawSource && VALID_SOURCES.has(rawSource) ? rawSource : null;

  const rawType = searchParams.get('type') as WorklistType | null;
  const type: WorklistType | null = rawType && VALID_TYPES.has(rawType) ? rawType : null;

  const rawReason = searchParams.get('reason') as WorklistSlaReason | null;
  const reason: WorklistSlaReason | null =
    rawReason && VALID_REASONS.has(rawReason) ? rawReason : null;

  const rawHighlight = searchParams.get('highlight');
  const highlight = isValidGuid(rawHighlight) ? rawHighlight.trim() : null;

  return normalizeWorklistFilters({
    state,
    ownership,
    warehouseId,
    source,
    type,
    reason,
    highlight,
  });
}

export function serializeWorklistUrlParams(filters: WorklistFilters): URLSearchParams {
  const normalized = normalizeWorklistFilters(filters);
  const next = new URLSearchParams();
  if (normalized.state !== 'ACTIVE') next.set('state', normalized.state);
  if (normalized.ownership !== 'ALL') next.set('ownership', normalized.ownership);
  if (normalized.warehouseId) next.set('warehouse', normalized.warehouseId);
  if (normalized.source) next.set('source', normalized.source);
  if (normalized.type) next.set('type', normalized.type);
  if (normalized.reason) next.set('reason', normalized.reason);
  if (normalized.highlight) next.set('highlight', normalized.highlight);
  return next;
}

export function hasActiveWorklistFilters(filters: WorklistFilters): boolean {
  return Boolean(
    filters.state !== 'ACTIVE' ||
    filters.ownership !== 'ALL' ||
    filters.warehouseId ||
    filters.source ||
    filters.type ||
    filters.reason ||
    filters.highlight,
  );
}

export function buildWorklistQueryParams(
  filters: WorklistFilters,
  options?: { readonly cursor?: string | null; readonly limit?: number },
): ExceptionWorklistQueryParams {
  const normalized = normalizeWorklistFilters(filters);
  return {
    state: normalized.state,
    ownership: normalized.ownership,
    warehouseId: normalized.warehouseId,
    source: normalized.source,
    type: normalized.type,
    reason: normalized.reason,
    highlight: normalized.highlight,
    ...(options?.cursor ? { cursor: options.cursor } : {}),
    ...(options?.limit !== undefined ? { limit: options.limit } : {}),
  };
}

export function worklistScopeKey(viewer: ViewerScopeSnapshot, filters: WorklistFilters): string {
  const normalized = normalizeWorklistFilters(filters);
  return JSON.stringify({
    u: viewer.userId,
    t: viewer.tenantId,
    r: [...viewer.roles].sort(),
    w: [...viewer.warehouseIds].sort(),
    rev: viewer.revision,
    f: normalized,
  });
}

export function buildWarehouseStepHref(
  step: WorklistWorkflowStep,
  warehouseId: string,
  fulfillmentOrderId: string,
  sellerId?: string | null,
): string {
  const params = new URLSearchParams({
    warehouse: warehouseId,
    ...(isValidGuid(sellerId) ? { seller: sellerId.trim() } : {}),
    fulfillment: fulfillmentOrderId,
  }).toString();

  switch (step) {
    case 'PICKING':
      return `/warehouse/picking?${params}`;
    case 'PACKING':
      return `/warehouse/packing?${params}`;
    case 'HANDOVER':
      return `/warehouse/handover?${params}`;
  }
}

export function buildBackToOutboundPath(
  warehouseId: string | null,
  canOpenPicking: boolean,
): string | null {
  if (!canOpenPicking) return null;
  if (!isValidGuid(warehouseId)) return '/warehouse/picking';
  return `/warehouse/picking?${new URLSearchParams({ warehouse: warehouseId }).toString()}`;
}

export function canViewerOpenWorkflowStep(
  step: WorklistWorkflowStep,
  caps: ViewerCapabilities,
): boolean {
  switch (step) {
    case 'PICKING':
      return caps.canOpenPicking;
    case 'PACKING':
      return caps.canOpenPacking;
    case 'HANDOVER':
      return caps.canOpenHandover;
  }
}

export function resolveWorklistPrimaryAction(
  item: ExceptionWorklistItem,
  caps: ViewerCapabilities,
): ResolvedWorklistPrimaryAction {
  if (item.status === 'RESOLVED') {
    return { kind: 'VIEW_DETAIL' };
  }

  switch (item.actions.primaryKind) {
    case 'OPEN_WORKFLOW_STEP': {
      const step = item.actions.workflowStep;
      if (
        step &&
        item.warehouseId &&
        item.fulfillmentOrderId &&
        canViewerOpenWorkflowStep(step, caps)
      ) {
        return {
          kind: 'OPEN_WORKFLOW_STEP',
          workflowStep: step,
          href: buildWarehouseStepHref(
            step,
            item.warehouseId,
            item.fulfillmentOrderId,
            item.sellerId,
          ),
        };
      }
      return { kind: 'VIEW_DETAIL' };
    }
    case 'CORRECT_ADDRESS': {
      if (
        item.hasAddressErrorEvidence &&
        item.hasOperationsDetail &&
        item.actions.canCorrectAddress &&
        caps.canManageOperations
      ) {
        return { kind: 'CORRECT_ADDRESS' };
      }
      return { kind: 'VIEW_DETAIL' };
    }
    case 'CLAIM_SLA': {
      if (
        item.source === 'SLA' &&
        item.status === 'OPEN' &&
        !item.isAssigned &&
        item.actions.canClaimSla &&
        caps.canClaimSla
      ) {
        return { kind: 'CLAIM_SLA' };
      }
      return { kind: 'VIEW_DETAIL' };
    }
    case 'RETRY_LABEL': {
      if (
        item.source === 'SLA' &&
        item.reasonCode === 'DISPATCH.LABEL_RETRIES_EXHAUSTED' &&
        item.status === 'ASSIGNED' &&
        !item.isLabelRetryScheduled &&
        item.isAssignedToMe &&
        item.actions.canRetryLabel &&
        caps.canRetryLabel
      ) {
        return { kind: 'RETRY_LABEL' };
      }
      return { kind: 'VIEW_DETAIL' };
    }
    case 'VIEW_DETAIL':
    default:
      return { kind: 'VIEW_DETAIL' };
  }
}

export function mergeWorklistItems(
  existing: readonly ExceptionWorklistItem[],
  incoming: readonly ExceptionWorklistItem[],
): ExceptionWorklistItem[] {
  const merged: ExceptionWorklistItem[] = [];
  const seen = new Set<string>();
  for (const item of existing) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function excludeFocusedItem(
  items: readonly ExceptionWorklistItem[],
  focusedItem: ExceptionWorklistItem | null,
): ExceptionWorklistItem[] {
  if (!focusedItem) return [...items];
  return items.filter((item) => item.id !== focusedItem.id);
}

export function matchesWorklistHighlight(
  item: ExceptionWorklistItem,
  highlight: string | null,
): boolean {
  if (!highlight) return false;
  return (
    item.id === highlight || item.aggregateId === highlight || item.fulfillmentOrderId === highlight
  );
}

export function resolveCollectionNoticeKind(
  collection: WorklistCollectionSummary | null,
): 'partial' | 'unavailable' | 'notReady' | null {
  if (!collection) return null;
  if (collection.status === 'PARTIAL') return 'partial';
  if (collection.status === 'UNAVAILABLE') return 'unavailable';
  if (collection.status === 'NOT_READY') return 'notReady';
  return null;
}

export function classifyWorklistLoadError(error: unknown): WorklistLoadErrorKind {
  if (error instanceof DOMException && error.name === 'AbortError') return 'aborted';
  if (error instanceof Error && error.name === 'AbortError') return 'aborted';
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return 'forbidden';
    if (error.status === 400 || error.status === 422) return 'validation';
    if (error.status === 0) return 'network';
  }
  return 'generic';
}

export function classifySlaMutationError(error: unknown): SlaMutationErrorKind {
  if (error instanceof DOMException && error.name === 'AbortError') return 'aborted';
  if (error instanceof Error && error.name === 'AbortError') return 'aborted';
  if (error instanceof ApiError) {
    if (error.status === 409) return 'conflict';
    if (error.status === 401 || error.status === 403) return 'forbidden';
    if (error.status === 0 || error.status >= 500) return 'uncertain';
  }
  if (error instanceof Error && error.name === 'ZodError') {
    return 'uncertain';
  }
  return 'generic';
}

export function formatVietnamTimestamp(
  value: string | null | undefined,
  locale: string,
): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const localeTag = locale === 'vi' ? 'vi-VN' : 'en-US';
  return parsed.toLocaleString(localeTag, {
    timeZone: WORKLIST_VIETNAM_TIMEZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isOverdueActiveItem(item: ExceptionWorklistItem): boolean {
  return item.reasonCode === 'SLA.HANDOVER_OVERDUE' && item.status !== 'RESOLVED';
}

export function getOverdueElapsedForItem(item: ExceptionWorklistItem, nowMs: number) {
  return computeOverdueElapsed(item.deadline, nowMs);
}

export function isStageWaitingHandoverOrKnown(
  stage: FulfillmentStageKey | null,
): stage is FulfillmentStageKey {
  return stage !== null;
}
