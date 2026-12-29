import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useEngagementStore } from '../../store/engagementStore';
import { PermissionPrompt } from './PermissionPrompt';
import { ExitIntent } from './ExitIntent';

/** Keeps the engagement state fresh and owns the two popups. */
export function EngagementLayer() {
  const { pathname } = useLocation();
  const refresh = useEngagementStore((s) => s.refresh);
  const [prompting, setPrompting] = useState(false);
  const onVisible = useCallback((v: boolean) => setPrompting(v), []);

  // Re-read on navigation so the dashboard changes right after a first attempt.
  useEffect(() => {
    void refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 3 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return (
    <>
      <PermissionPrompt onVisibleChange={onVisible} />
      <ExitIntent suppressed={prompting} />
    </>
  );
}
