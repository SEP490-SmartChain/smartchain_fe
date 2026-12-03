import { useEffect, useRef, useState } from 'react';

import type { CashWithdrawalPage } from '../schemas/cashWithdrawalSchema';

export function useCashWithdrawalPage<T extends CashWithdrawalPage>(
  read: (cursor?: string, signal?: AbortSignal) => Promise<T>,
) {
  const [page, setPage] = useState<T | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const current = new AbortController();
    request.current = current;
    setLoading(true);
    setError(false);
    void read(undefined, current.signal)
      .then((result) => {
        if (!current.signal.aborted) setPage(result);
      })
      .catch(() => {
        if (!current.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!current.signal.aborted) setLoading(false);
      });
    return () => current.abort();
  }, [read, revision]);

  const more = async () => {
    const current = request.current;
    if (!page?.nextCursor || !current || inFlight.current || loading) return;
    inFlight.current = true;
    setLoading(true);
    setError(false);
    try {
      const result = await read(page.nextCursor, current.signal);
      if (!current.signal.aborted) {
        const ids = new Set(page.requests.map((row) => row.id));
        setPage({
          ...page,
          requests: [...page.requests, ...result.requests.filter((row) => !ids.has(row.id))],
          nextCursor: result.nextCursor,
        });
      }
    } catch {
      if (!current.signal.aborted) setError(true);
    } finally {
      inFlight.current = false;
      if (!current.signal.aborted) setLoading(false);
    }
  };

  return { page, loading, error, refresh: () => setRevision((value) => value + 1), more };
}
