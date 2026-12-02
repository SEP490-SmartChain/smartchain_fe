import { z } from 'zod';

import { apiClient, type ApiResponse } from '@/services/apiClient';

// Inventory only consumes identifiers/labels from the platform warehouse projection.
// Platform warehouses have tenantId=null; legacy seller warehouse DTOs are incompatible.
const optionSchema = z.object({ id: z.guid(), code: z.string(), name: z.string() });
const pageSchema = z.object({
  items: z.array(optionSchema),
  pagination: z.object({
    limit: z.number().int().positive(),
    hasNext: z.boolean(),
    nextCursor: z.string().nullable(),
  }),
});
const contractWarehousesSchema = z.object({
  selectedWarehouses: z.array(optionSchema).nullable().optional(),
});
const returnWarehousesSchema = z
  .object({
    items: z.array(optionSchema),
  })
  .strict();
export type InventoryWarehouseOption = z.infer<typeof optionSchema>;

export function mergeWarehouseOptions(
  primary: readonly InventoryWarehouseOption[],
  extra: readonly InventoryWarehouseOption[],
): InventoryWarehouseOption[] {
  const byId = new Map<string, InventoryWarehouseOption>();
  for (const warehouse of [...primary, ...extra]) {
    if (!byId.has(warehouse.id)) {
      byId.set(warehouse.id, warehouse);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id),
  );
}

export async function listSellerReturnWarehouses(
  signal?: AbortSignal,
): Promise<InventoryWarehouseOption[]> {
  const { data } = await apiClient.get<ApiResponse<unknown>>('/v1/returns/warehouses', {
    silent: true,
    signal,
    cache: 'no-store',
  });
  return returnWarehousesSchema.parse(data).items;
}

export async function listInventoryWarehouses(cursor?: string, signal?: AbortSignal) {
  const { data, meta } = await apiClient.get<ApiResponse<unknown>>('/v1/warehouses', {
    params: { limit: '50', ...(cursor ? { cursor } : {}) },
    silent: true,
    signal,
  });
  return pageSchema.parse({ items: data, pagination: meta.pagination });
}

export async function listSellerContractWarehouses(
  signal?: AbortSignal,
): Promise<InventoryWarehouseOption[] | null> {
  const { data } = await apiClient.get<ApiResponse<unknown>>('/v1/commercial/quotas', {
    silent: true,
    signal,
    cache: 'no-store',
  });
  const parsed = contractWarehousesSchema.parse(data);
  if (parsed.selectedWarehouses === null || parsed.selectedWarehouses === undefined) return null;

  const seen = new Set<string>();
  const unique: InventoryWarehouseOption[] = [];
  for (const warehouse of parsed.selectedWarehouses) {
    if (seen.has(warehouse.id)) continue;
    seen.add(warehouse.id);
    unique.push(warehouse);
  }
  return unique;
}
