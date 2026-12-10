import { z } from 'zod';

import { apiClient, type ApiResponse } from '@/services/apiClient';

import type {
  SystemDashboardOverview,
  TenantDetail,
  TenantListPage,
  TenantListQuery,
  UpdateTenantStatusPayload,
} from '../types/tenant.types';

const tenantSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  serviceStatus: z.enum(['PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'CLOSED']).optional(),
  adminEmail: z.string().nullable(),
  subscription: z.object({
    planCode: z.string().nullable(),
    status: z.string().nullable(),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
  }),
  quota: z.object({
    ordersUsed: z.number().nonnegative(),
    ordersTotal: z.number().nonnegative(),
    apiCallsUsed: z.number().nonnegative(),
    apiCallsTotal: z.number().nonnegative(),
  }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
const paginationSchema = z.object({
  limit: z.number().int().positive(),
  hasNext: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const tenantManagementApi = {
  async getOverview(signal?: AbortSignal): Promise<SystemDashboardOverview> {
    const { data } = await apiClient.get<ApiResponse<SystemDashboardOverview>>(
      '/v1/platform/dashboard/overview',
      { signal, silent: true },
    );
    return data;
  },

  async list(query: TenantListQuery, signal?: AbortSignal): Promise<TenantListPage> {
    const params: Record<string, string> = { sortBy: 'createdAt', sortOrder: 'desc' };
    if (query.search?.trim()) params.search = query.search.trim();
    if (query.status) params.status = query.status;
    if (query.serviceStatus) params.serviceStatus = query.serviceStatus;
    if (query.cursor) params.cursor = query.cursor;
    if (query.limit) params.limit = String(query.limit);
    if (query.registeredFrom) params.registeredFrom = query.registeredFrom;
    if (query.registeredTo) params.registeredTo = query.registeredTo;

    const { data, meta } = await apiClient.get<ApiResponse<unknown>>('/v1/platform/tenants', {
      params,
      signal,
      silent: true,
    });
    return {
      items: z.array(tenantSummarySchema).parse(data),
      pagination: paginationSchema.parse(meta.pagination),
    };
  },

  async getDetail(idOrSlug: string): Promise<TenantDetail> {
    const { data } = await apiClient.get<ApiResponse<TenantDetail>>(
      `/v1/platform/tenants/${encodeURIComponent(idOrSlug)}`,
      { silent: true },
    );
    return data;
  },

  async updateStatus(id: string, payload: UpdateTenantStatusPayload): Promise<TenantDetail> {
    const { data } = await apiClient.patch<ApiResponse<TenantDetail>>(
      `/v1/platform/tenants/${encodeURIComponent(id)}/status`,
      payload,
    );
    return data;
  },
};

export async function listTenantDirectoryPage(
  query: TenantListQuery,
  plan: string,
  signal: AbortSignal,
): Promise<TenantListPage> {
  const limit = query.limit ?? 10;
  if (plan === 'ALL') return tenantManagementApi.list({ ...query, limit }, signal);

  // The directory API has no plan filter. Read its ordered pages until the UI page
  // is full and we know whether one more matching tenant exists.
  const items: TenantListPage['items'] = [];
  let cursor = query.cursor;
  while (true) {
    const page = await tenantManagementApi.list({ ...query, cursor, limit: 50 }, signal);
    for (const tenant of page.items) {
      if ((tenant.subscription.planCode ?? 'UNASSIGNED') !== plan) continue;
      if (items.length === limit) {
        return {
          items,
          pagination: { limit, hasNext: true, nextCursor: items.at(-1)?.id ?? null },
        };
      }
      items.push(tenant);
    }

    if (!page.pagination.hasNext) {
      return { items, pagination: { limit, hasNext: false, nextCursor: null } };
    }
    if (!page.pagination.nextCursor || page.pagination.nextCursor === cursor) {
      throw new Error('Invalid tenant directory cursor');
    }
    cursor = page.pagination.nextCursor;
  }
}
