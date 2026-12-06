import { useEffect, useState } from 'react';

import { inventoryStockApi } from '../api/inventoryStockApi';

interface ProductAvailableStock {
  /** Available units across all warehouses, or null while loading, on error or when skipped. */
  available: number | null;
  isLoading: boolean;
  hasError: boolean;
}

/** Sums the available stock of one SKU over every warehouse the seller can see. */
export function useProductAvailableStock(
  productId: string,
  sku: string | null,
  isEnabled: boolean,
): ProductAvailableStock {
  const key = isEnabled && sku ? `${productId}:${sku}` : null;
  const [state, setState] = useState<{
    key: string | null;
    available: number | null;
    hasError: boolean;
  }>({ key: null, available: null, hasError: false });

  useEffect(() => {
    if (!key || !sku) return;
    let isCurrent = true;
    inventoryStockApi
      .list({ search: sku, warehouseId: '' })
      .then((page) => {
        if (!isCurrent) return;
        const available = page.items
          .filter((item) => item.productId === productId)
          .reduce((total, item) => total + item.availableQty, 0);
        setState({ key, available, hasError: false });
      })
      .catch(() => {
        if (isCurrent) setState({ key, available: null, hasError: true });
      });
    return () => {
      isCurrent = false;
    };
  }, [key, productId, sku]);

  const isCurrentKey = key !== null && state.key === key;
  return {
    available: isCurrentKey ? state.available : null,
    isLoading: key !== null && !isCurrentKey,
    hasError: isCurrentKey && state.hasError,
  };
}
