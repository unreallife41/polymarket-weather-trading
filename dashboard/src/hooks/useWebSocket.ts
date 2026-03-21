import { useState, useEffect, useRef, useCallback } from 'react';

interface WSState {
  connected: boolean;
  lastMessage: any | null;
  messages: any[];
}

const MAX_MESSAGES = 100;
const RECONNECT_DELAY = 3000;

export function useWebSocket(url?: string): WSState {
  const [connected, setConnected] = useState<boolean>(false);
  const [lastMessage, setLastMessage] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | undefined>(undefined);
  const isMountedRef = useRef<boolean>(true);

  const wsUrl = url || `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;

  const connect = useCallback(() => {
    if (!isMountedRef.current) return;

    try {
      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!isMountedRef.current) return;
        console.log('[WebSocket] Connected to', wsUrl);
        setConnected(true);
      };

      ws.onmessage = (event) => {
        if (!isMountedRef.current) return;

        try {
          const message = JSON.parse(event.data);
          setLastMessage(message);
          setMessages((prev) => {
            const updated = [...prev, message];
            return updated.slice(-MAX_MESSAGES);
          });
        } catch (err) {
          console.error('[WebSocket] Failed to parse message:', err);
        }
      };

      ws.onerror = (error) => {
        console.error('[WebSocket] Error:', error);
      };

      ws.onclose = () => {
        if (!isMountedRef.current) return;
        console.log('[WebSocket] Disconnected, reconnecting in', RECONNECT_DELAY / 1000, 'seconds...');
        setConnected(false);

        reconnectTimeoutRef.current = window.setTimeout(() => {
          if (isMountedRef.current) {
            connect();
          }
        }, RECONNECT_DELAY);
      };

      wsRef.current = ws;
    } catch (err) {
      console.error('[WebSocket] Connection failed:', err);
      setConnected(false);

      reconnectTimeoutRef.current = window.setTimeout(() => {
        if (isMountedRef.current) {
          connect();
        }
      }, RECONNECT_DELAY);
    }
  }, [wsUrl]);

  useEffect(() => {
    isMountedRef.current = true;
    connect();

    return () => {
      isMountedRef.current = false;

      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }

      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  return { connected, lastMessage, messages };
}
