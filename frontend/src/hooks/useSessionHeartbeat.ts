import { useEffect } from 'react';
import { api } from '../lib/api';

/**
 * Keeps the server session "active" on pages that live outside the AppShell (e.g. the 3-hour mock exam
 * runner), so a long exam with few API calls is never mistaken for an abandoned device.
 */
export function useSessionHeartbeat(intervalMs = 4 * 60 * 1000) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      void api.post('/session/heartbeat').catch(() => undefined);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
}
