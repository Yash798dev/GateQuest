import { useEffect, useState } from 'react';

/** Minimum viewport width (px) on which mock exams may be taken. */
export const EXAM_MIN_WIDTH = 1024;

const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle|Opera Mini/i;

function check(): boolean {
  if (typeof window === 'undefined') return true;
  if (MOBILE_UA.test(navigator.userAgent)) return false;
  // iPadOS reports a desktop UA; detect it by touch points on a Mac platform.
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return false;
  // Phones/tablets: coarse primary pointer and no hover.
  if (window.matchMedia?.('(pointer: coarse) and (hover: none)').matches) return false;
  return window.innerWidth >= EXAM_MIN_WIDTH;
}

/** True only on a laptop/desktop-class device with a wide enough window. */
export function useDesktopOnly(): boolean {
  const [ok, setOk] = useState(check);
  useEffect(() => {
    const update = () => setOk(check());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return ok;
}
