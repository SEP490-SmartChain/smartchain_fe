import { apiClient, type ApiResponse } from '@/services/apiClient';

import {
  exceptionWorklistResponseSchema,
  type ExceptionWorklistResponse,
  type WorklistOwnershipFilter,
  type WorklistSlaReason,
  type WorklistSource,
  type WorklistStateFilter,
  type WorklistType,
} from '../schemas/exceptionWorklistSchema';

export interface ExceptionWorklistQueryParams {
  readonly state?: WorklistStateFilter;
  readonly ownership?: WorklistOwnershipFilter;
  readonly warehouseId?: string | null;
  readonly source?: WorklistSource | null;
  readonly type?: WorklistType | null;
  readonly reason?: WorklistSlaReason | null;
  readonly highlight?: string | null;
  readonly limit?: number;
  readonly cursor?: string | null;
}

export const exceptionWorklistApi = {
  async list(
    query: ExceptionWorklistQueryParams,
    signal?: AbortSignal,
  ): Promise<ExceptionWorklistResponse> {
    const params: Record<string, string> = {};
    if (query.state) params.state = query.state;
    if (query.ownership) params.ownership = query.ownership;
    if (query.warehouseId) params.warehouseId = query.warehouseId;
    if (query.source) params.source = query.source;
    if (query.type && query.source !== 'SLA' && (query.source === 'OPERATIONS' || !query.reason)) {
      params.type = query.type;
    }
    if (query.reason && query.source !== 'OPERATIONS') params.reason = query.reason;
    if (query.highlight) params.highlight = query.highlight;
    if (query.limit !== undefined) params.limit = String(query.limit);
    if (query.cursor) params.cursor = query.cursor;

    const { data } = await apiClient.get<ApiResponse<unknown>>(
      '/v1/operations/exception-worklist',
      {
        params,
        signal,
        silent: true,
      },
    );
    return exceptionWorklistResponseSchema.parse(data);
  },
};
