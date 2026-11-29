import { useCallback, useEffect, useRef, useState } from 'react';

import { useRealtimeSync } from '@/features/realtime-notifications';
import { useAuthStore } from '@/stores/authStore';

import { ordersApi, type OrderFilters, type SellerOrder } from '../api/ordersApi';
import { orderScope, sellerOrderAccess } from '../lib/orderScope';

export function useOrders(scope: string, filters: OrderFilters, owner: boolean) {
  const [items, setItems] = useState<SellerOrder[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  const loadedPages = useRef(0);
  const refreshPending = useRef(false);
  const load = useCallback(
    async function loadPage(mode: 'query' | 'manual' | 'realtime' | 'more', next?: string) {
      if (orderScope() !== scope || !sellerOrderAccess().read) return;
      if (mode === 'realtime' && request.current) {
        refreshPending.current = true;
        return;
      }
      const refreshAfterMore = mode === 'more' && request.current !== null;
      request.current?.abort();
      refreshPending.current = refreshAfterMore;
      const controller = new AbortController();
      request.current = controller;
      if (mode !== 'realtime') {
        setLoading(true);
        setError(null);
      }
      if (mode === 'query') {
        loadedPages.current = 0;
        setItems([]);
        setCursor(null);
      }
      const current = () =>
        !controller.signal.aborted && orderScope() === scope && request.current === controller;
      try {
        const pageCount = mode === 'more' ? 1 : Math.max(1, loadedPages.current);
        const refreshed: SellerOrder[] = [];
        let pageCursor = next;
        let pages = 0;
        do {
          const page = await ordersApi.list(filters, owner, controller.signal, pageCursor);
          if (!current()) return;
          refreshed.push(...page.items);
          pageCursor = page.pagination.nextCursor ?? undefined;
          pages++;
        } while (pageCursor && pages < pageCount);
        if (current()) {
          loadedPages.current = mode === 'more' ? loadedPages.current + pages : pages;
          setItems((previous) => (mode === 'more' ? [...previous, ...refreshed] : refreshed));
          setCursor(pageCursor ?? null);
          setError(null);
        }
      } catch (failure) {
        if (current() && (mode !== 'realtime' || loadedPages.current === 0)) setError(failure);
      } finally {
        if (current()) {
          request.current = null;
          setLoading(false);
          if (refreshPending.current) void loadPage('realtime');
        }
      }
    },
    [filters, owner, scope],
  );
  useEffect(() => {
    void load('query');
    const unsubscribe = useAuthStore.subscribe(() => {
      if (orderScope() !== scope) request.current?.abort();
    });
    return () => {
      unsubscribe();
      request.current?.abort();
      request.current = null;
    };
  }, [load, scope]);
  useRealtimeSync(['outbound.orders', 'shipments.tracking'], () => {
    void load('realtime');
  });
  return {
    items,
    loading,
    error,
    hasNext: cursor !== null,
    reload: () => load('manual'),
    loadMore: () => (cursor ? load('more', cursor) : Promise.resolve()),
  };
}
