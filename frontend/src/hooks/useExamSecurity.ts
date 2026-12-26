import { useEffect, useState } from 'react';

/**
 * Best-effort content protection while an exam is active.
 * Browsers cannot truly block OS-level screenshots, so this layers deterrents:
 * - disables text selection / copying / dragging of all exam content
 * - blocks PrintScreen, Win+Shift+S, Cmd+Shift+3/4/5 and wipes the clipboard
 * - hides the paper whenever the window loses focus (snipping tools steal focus)
 * - rejects screen-capture API requests made from the page
 * - hides the paper when printing
 */
export function useExamSecurity(active: boolean): { shielded: boolean } {
  const [shielded, setShielded] = useState(false);

  useEffect(() => {
    if (!active) {
      setShielded(false);
      return;
    }
    document.documentElement.classList.add('exam-secure');

    const wipeClipboard = () => {
      try {
        void navigator.clipboard?.writeText(' ').catch(() => undefined);
      } catch {
        /* ignore */
      }
    };

    const isEditable = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');

    const onSelectStart = (e: Event) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        wipeClipboard();
        setShielded(true);
        window.setTimeout(() => setShielded(document.hasFocus() ? false : true), 800);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const winSnip = e.metaKey && e.shiftKey && k === 's';
      const macShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(k);
      if (winSnip || macShot) {
        e.preventDefault();
        e.stopPropagation();
        wipeClipboard();
        setShielded(true);
      }
    };
    const onBlur = () => setShielded(true);
    const onFocus = () => setShielded(false);
    const onVisibility = () => setShielded(document.hidden || !document.hasFocus());
    const onBeforePrint = () => setShielded(true);
    const onAfterPrint = () => setShielded(false);

    document.addEventListener('selectstart', onSelectStart, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);

    // Reject screen-capture requests from the page.
    const md = navigator.mediaDevices as MediaDevices | undefined;
    const original = md?.getDisplayMedia;
    if (md && original) {
      md.getDisplayMedia = () => Promise.reject(new DOMException('Screen capture is disabled during the exam', 'NotAllowedError'));
    }

    return () => {
      document.documentElement.classList.remove('exam-secure');
      document.removeEventListener('selectstart', onSelectStart, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      if (md && original) md.getDisplayMedia = original;
    };
  }, [active]);

  return { shielded };
}
