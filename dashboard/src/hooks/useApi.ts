import { useState, useEffect, useCallback, useRef } from 'react';

interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useApi<T>(url: string, refreshInterval?: number): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refetchTrigger, setRefetchTrigger] = useState(0);
  const hasFetchedRef = useRef(false);

  const refetch = useCallback(() => {
    setRefetchTrigger(prev => prev + 1);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const fetchData = async () => {
      // Only show loading spinner on initial fetch, not on background refreshes
      if (!hasFetchedRef.current) {
        setLoading(true);
      }

      try {
        const response = await fetch(url);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const json = await response.json();

        if (!isMounted) return;

        if (json.success && json.data !== undefined) {
          setData(json.data as T);
        } else if (json.success === undefined) {
          setData(json as T);
        } else {
          setError(json.error || 'Request failed');
          return;
        }

        setError(null);
      } catch (err) {
        if (!isMounted) return;
        // On background refresh failure, keep existing data visible
        if (!hasFetchedRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to fetch');
        }
      } finally {
        if (isMounted) {
          hasFetchedRef.current = true;
          setLoading(false);
        }
      }
    };

    fetchData();

    if (refreshInterval && refreshInterval > 0) {
      const intervalId = window.setInterval(fetchData, refreshInterval);
      return () => { isMounted = false; clearInterval(intervalId); };
    }

    return () => { isMounted = false; };
  }, [url, refreshInterval, refetchTrigger]);

  return { data, loading, error, refetch };
}
