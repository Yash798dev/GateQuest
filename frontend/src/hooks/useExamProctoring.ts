import { useCallback, useEffect, useRef, useState } from 'react';

export type ViolationKind = 'tab' | 'focus' | 'fullscreen' | 'clipboard' | 'contextmenu' | 'shortcut';

export interface ProctorViolation {
  kind: ViolationKind;
  title: string;
  detail: string;
  count: number;
}

/**
 * Lightweight, client-side exam proctoring:
 * - detects tab/window switches, focus loss and full-screen exit
 * - blocks copy/cut/paste, right-click, drag and common devtools/browser shortcuts
 * - raises a blocking warning per violation and calls onLimitReached at the limit
 *
 * The hook is deliberately fail-open on browser APIs that may be unavailable
 * (e.g. Fullscreen denied by an embedded browser) so the exam can still run.
 */
export function useExamProctoring({
  active,
  maxViolations,
  onLimitReached
}: {
  active: boolean;
  maxViolations: number;
  onLimitReached: () => void;
}) {
  const [violation, setViolation] = useState<ProctorViolation | null>(null);
  const [count, setCount] = useState(0);

  const activeRef = useRef(active);
  const lockRef = useRef(false);
  const countRef = useRef(0);
  const maxRef = useRef(maxViolations);
  const limitRef = useRef(onLimitReached);
  activeRef.current = active;
  maxRef.current = maxViolations;
  limitRef.current = onLimitReached;

  const record = useCallback((kind: ViolationKind, title: string, detail: string) => {
    if (!activeRef.current || lockRef.current) return;
    const next = countRef.current + 1;
    countRef.current = next;
    setCount(next);
    if (next >= maxRef.current) {
      lockRef.current = true;
      limitRef.current();
      return;
    }
    lockRef.current = true;
    setViolation({ kind, title, detail, count: next });
  }, []);

  const acknowledge = useCallback(() => {
    lockRef.current = false;
    setViolation(null);
  }, []);

  /** Immediately stop listening (used before exiting full-screen on submit). */
  const pause = useCallback(() => {
    activeRef.current = false;
  }, []);

  /** Re-enable listening if a submit attempt failed. */
  const resume = useCallback(() => {
    if (active) activeRef.current = true;
  }, [active]);

  const reset = useCallback(() => {
    lockRef.current = false;
    countRef.current = 0;
    setCount(0);
    setViolation(null);
  }, []);

  useEffect(() => {
    if (!active) return;

    const onVisibility = () => {
      if (document.visibilityState === 'hidden' || document.hidden) {
        record('tab', 'Tab switch detected', 'You left the exam tab. Stay on the exam tab until you submit your paper.');
      }
    };

    const onBlur = () => {
      record(
        'focus',
        'Exam window lost focus',
        'The exam window must stay in the foreground. Do not switch windows or applications (Alt+Tab) during the exam.'
      );
    };

    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        record(
          'fullscreen',
          'Full-screen mode exited',
          'The exam must remain in full-screen mode. Click “Return to exam” below to re-enter full-screen and continue.'
        );
      }
    };

    const blockClipboard = (event: Event) => {
      event.preventDefault();
      record('clipboard', 'Clipboard action blocked', 'Copy, cut and paste are disabled during the exam.');
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      record('contextmenu', 'Right-click blocked', 'Right-click and the context menu are disabled during the exam.');
    };

    const onDragStart = (event: DragEvent) => {
      event.preventDefault();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key;
      const lower = key.length === 1 ? key.toLowerCase() : key;
      const ctrl = event.ctrlKey || event.metaKey;
      const blockedCombo =
        (ctrl && !event.altKey && ['c', 'x', 'v', 'a', 'u', 's', 'p'].includes(lower)) ||
        (ctrl && event.shiftKey && ['i', 'j', 'c'].includes(lower)) ||
        (event.metaKey && event.altKey && ['i', 'j', 'c'].includes(lower));
      const blockedKey = key === 'F12' || key === 'PrintScreen' || lower === 'printscreen';
      const screenshotCombo =
        (event.metaKey && event.shiftKey && ['s', '3', '4', '5'].includes(lower)) ||
        (event.altKey && key === 'PrintScreen');

      if (blockedCombo || blockedKey || screenshotCombo) {
        event.preventDefault();
        event.stopPropagation();
        record(
          'shortcut',
          'Restricted shortcut blocked',
          'Clipboard, developer-tool and browser shortcuts are disabled during the exam. Use the on-screen calculator and palette instead.'
        );
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'PrintScreen' || event.code === 'PrintScreen') {
        record('shortcut', 'Screenshot attempt blocked', 'Screenshots and screen capture are not allowed during the exam.');
      }
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('copy', blockClipboard, true);
    document.addEventListener('cut', blockClipboard, true);
    document.addEventListener('paste', blockClipboard, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('dragstart', onDragStart, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('copy', blockClipboard, true);
      document.removeEventListener('cut', blockClipboard, true);
      document.removeEventListener('paste', blockClipboard, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('dragstart', onDragStart, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
    // record is stable; active decides whether listeners are attached
  }, [active, record]);

  return { violation, count, acknowledge, pause, resume, reset };
}

/** Ask the browser for full-screen. Must be called from a user gesture. Fails quietly when unsupported. */
export function requestExamFullscreen() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && typeof el.requestFullscreen === 'function') {
      el.requestFullscreen().catch(() => undefined);
    }
  } catch {
    // Fullscreen unavailable — the exam still runs with proctoring active.
  }
}

/** Leave full-screen if we are currently in it. */
export function exitExamFullscreen() {
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      document.exitFullscreen().catch(() => undefined);
    }
  } catch {
    // Ignore.
  }
}
