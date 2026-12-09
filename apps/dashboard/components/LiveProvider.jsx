'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest, apiStream } from '@/lib/api';
import { useToast } from './ToastProvider';

const LiveContext = createContext(null);

export function useLive() {
  return (
    useContext(LiveContext) || {
      connected: false,
      stats: null,
      refreshKey: 0,
      lastEvent: null,
      refresh: () => {},
      reloadStats: () => {},
    }
  );
}

/**
 * Owns the dashboard's live event stream, headline stats and the shared
 * refresh counter. Pages depend on `refreshKey` to reload their data when a
 * conversation or handover event arrives.
 */
export default function LiveProvider({ children }) {
  const toast = useToast();
  const [connected, setConnected] = useState(false);
  const [stats, setStats] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [lastEvent, setLastEvent] = useState(null);
  const bumpTimer = useRef(null);

  const reloadStats = useCallback(async () => {
    try {
      const data = await apiRequest('/api/admin/stats');
      setStats(data);
    } catch {
      /* stats will retry on the next event or interval */
    }
  }, []);

  const bump = useCallback(() => {
    if (bumpTimer.current) return;
    bumpTimer.current = setTimeout(() => {
      bumpTimer.current = null;
      setRefreshKey((key) => key + 1);
    }, 250);
  }, []);

  useEffect(() => {
    reloadStats();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') reloadStats();
    }, 30000);
    return () => {
      clearInterval(interval);
      if (bumpTimer.current) clearTimeout(bumpTimer.current);
    };
  }, [reloadStats]);

  useEffect(() => {
    let stopped = false;
    let timer = null;
    const controller = new AbortController();

    const connect = async () => {
      if (stopped) return;
      try {
        await apiStream('/api/admin/events', {
          signal: controller.signal,
          onEvent: (frame) => {
            if (frame.event === 'ready') {
              setConnected(true);
              reloadStats();
              return;
            }

            setLastEvent({ ...frame, receivedAt: Date.now() });

            if (frame.event === 'handover.requested') {
              const question = frame.data?.question;
              toast(
                question
                  ? `Human handover requested: “${String(question).slice(0, 90)}”`
                  : 'A customer is requesting a human agent.',
                'warn'
              );
              reloadStats();
            }

            if (
              [
                'message.created',
                'conversation.updated',
                'handover.requested',
                'handover.accepted',
                'settings.updated',
              ].includes(frame.event)
            ) {
              bump();
            }
          },
        });
      } catch {
        /* handled by the reconnect below */
      }

      if (stopped) return;
      setConnected(false);
      timer = setTimeout(connect, 4000);
    };

    connect();

    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [bump, reloadStats, toast]);

  const refresh = useCallback(() => {
    setRefreshKey((key) => key + 1);
    reloadStats();
  }, [reloadStats]);

  return (
    <LiveContext.Provider value={{ connected, stats, refreshKey, lastEvent, refresh, reloadStats }}>
      {children}
    </LiveContext.Provider>
  );
}
