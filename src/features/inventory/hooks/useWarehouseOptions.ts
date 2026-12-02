import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '@/services/apiClient';

import {
  listInventoryWarehouses,
  listSellerContractWarehouses,
  listSellerReturnWarehouses,
  mergeWarehouseOptions,
  type InventoryWarehouseOption,
} from '../api/inventoryWarehouseApi';

export interface UseWarehouseOptionsConfig {
  scopeToContract?: boolean;
  includeReturnOriginWarehouses?: boolean;
}

/** Chặn vòng lặp nếu API trả cursor lỗi: 20 trang × 50 kho là đủ cho một tenant. */
const MAX_WAREHOUSE_PAGES = 20;

async function fetchAllWarehouses(signal: AbortSignal): Promise<InventoryWarehouseOption[]> {
  const warehouses: InventoryWarehouseOption[] = [];
  let cursor: string | undefined;
  for (let pageCount = 0; pageCount < MAX_WAREHOUSE_PAGES; pageCount += 1) {
    const page = await listInventoryWarehouses(cursor, signal);
    warehouses.push(...page.items);
    if (!page.pagination.nextCursor) break;
    cursor = page.pagination.nextCursor;
  }
  return warehouses;
}

async function fetchWarehouses(
  signal: AbortSignal,
  scopeToContract: boolean,
  includeReturnOriginWarehouses: boolean,
): Promise<InventoryWarehouseOption[]> {
  if (scopeToContract && includeReturnOriginWarehouses) {
    const [contracted, returnOrigins] = await Promise.all([
      listSellerContractWarehouses(signal),
      listSellerReturnWarehouses(signal).catch((error: unknown) =>
        error instanceof ApiError && error.status === 404 ? null : Promise.reject(error),
      ),
    ]);
    if (contracted === null || returnOrigins === null) {
      return fetchAllWarehouses(signal);
    }
    return mergeWarehouseOptions(contracted, returnOrigins);
  }
  if (scopeToContract) {
    const contracted = await listSellerContractWarehouses(signal);
    if (contracted !== null) return contracted;
  }
  return fetchAllWarehouses(signal);
}

export function useWarehouseOptions(enabled = true, config?: UseWarehouseOptionsConfig) {
  const scopeToContract = config?.scopeToContract ?? false;
  const includeReturnOriginWarehouses = config?.includeReturnOriginWarehouses ?? false;
  const [warehouses, setWarehouses] = useState<InventoryWarehouseOption[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const refetch = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let isCancelled = false;
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    setWarehouses([]);
    fetchWarehouses(controller.signal, scopeToContract, includeReturnOriginWarehouses)
      .then((result) => {
        if (!isCancelled) setWarehouses(result);
      })
      .catch((failure: unknown) => {
        if (!isCancelled) {
          setError(failure instanceof Error ? failure : new Error(String(failure)));
        }
      })
      .finally(() => {
        if (!isCancelled) setIsLoading(false);
      });
    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [attempt, enabled, includeReturnOriginWarehouses, scopeToContract]);

  return { warehouses, error, isLoading, refetch };
}
