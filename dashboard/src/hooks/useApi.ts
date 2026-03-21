import { useState, useEffect, useCallback } from 'react';

interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

export function useApi<T>(url: string, refreshInterval?: number): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refetchTrigger, setRefetchTrigger] = useState<number>(0);

  const refetch = useCallback(() => {
    setRefetchTrigger(prev => prev + 1);
  }, []);

  useEffect(() => {
    let isMounted = true;
    let timeoutId: number | undefined;

    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch(url);

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const json = await response.json();

        if (!isMounted) return;

        if (json.success && json.data !== undefined) {
          // Wrapped format: { success: true, data: T }
          setData(json.data as T);
          setError(null);
        } else if (json.success === undefined) {
          // Flat format (e.g. /api/status): treat entire response as data
          setData(json as T);
          setError(null);
        } else {
          setError(json.error || 'Unknown error');
        }
      } catch (err) {
        if (!isMounted) return;

        const errorMessage = err instanceof Error ? err.message : 'Failed to fetch data';
        setError(errorMessage);
        setData(null);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchData();

    if (refreshInterval && refreshInterval > 0) {
      const intervalId = window.setInterval(() => {
        fetchData();
      }, refreshInterval);

      return () => {
        isMounted = false;
        clearInterval(intervalId);
        if (timeoutId) clearTimeout(timeoutId);
      };
    }

    return () => {
      isMounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [url, refreshInterval, refetchTrigger]);

  return { data, loading, error, refetch };
}
