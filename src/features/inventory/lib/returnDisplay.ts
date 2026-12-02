import type { ReturnRecord } from '../api/returnWorkflowApi';

export type ReturnStatusGroup = 'all' | 'active' | 'completed' | 'cancelled';

export interface ReturnProgressState {
  stage: 0 | 1 | 2 | 3;
  completedAll: boolean;
  cancelled: boolean;
}

const COMPLETED_STATUSES = new Set(['COMPLETED', 'RESTOCKED', 'QUARANTINED']);

/** Maps a return order lifecycle status to the 4-stage visual progress bar. */
export function getReturnProgressStep(status: string): ReturnProgressState {
  switch (status) {
    case 'CANCELLED':
      return { stage: 0, completedAll: false, cancelled: true };
    case 'AUTHORIZED':
    case 'IN_TRANSIT':
      return { stage: 1, completedAll: false, cancelled: false };
    case 'ARRIVED':
    case 'INSPECTING':
    case 'REVIEW_PENDING':
      return { stage: 2, completedAll: false, cancelled: false };
    case 'COMPLETED':
    case 'RESTOCKED':
    case 'QUARANTINED':
      return { stage: 3, completedAll: true, cancelled: false };
    case 'REQUESTED':
    default:
      return { stage: 0, completedAll: false, cancelled: false };
  }
}

export function classifyReturnGroup(status: string): Exclude<ReturnStatusGroup, 'all'> {
  if (status === 'CANCELLED') return 'cancelled';
  if (COMPLETED_STATUSES.has(status)) return 'completed';
  return 'active';
}

export function countReturnGroups(
  records: readonly Pick<ReturnRecord, 'status'>[],
): Record<ReturnStatusGroup, number> {
  const counts: Record<ReturnStatusGroup, number> = {
    all: records.length,
    active: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const record of records) {
    counts[classifyReturnGroup(record.status)] += 1;
  }
  return counts;
}

export function filterReturnRecords<
  T extends Pick<ReturnRecord, 'id' | 'status' | 'reason' | 'reverseTrackingNumber'> & {
    lines: readonly Pick<ReturnRecord['lines'][number], 'sku'>[];
  },
>(records: readonly T[], statusFilter: ReturnStatusGroup, searchQuery: string): T[] {
  const needle = searchQuery.trim().replace(/^#/, '').toLowerCase();
  return records.filter((record) => {
    if (statusFilter !== 'all' && classifyReturnGroup(record.status) !== statusFilter) {
      return false;
    }
    if (!needle) return true;
    return (
      record.id.toLowerCase().includes(needle) ||
      (record.reverseTrackingNumber?.toLowerCase().includes(needle) ?? false) ||
      (record.reason?.toLowerCase().includes(needle) ?? false) ||
      record.lines.some((line) => line.sku.toLowerCase().includes(needle))
    );
  });
}
