// (23 Dec 2026) Keeps an open page up to date by itself: every 5 minutes while it is on screen, and when the person comes
// back to it after more than 2 minutes. Nothing is asked while the browser tab is hidden.
import { useEffect, useRef } from 'react';

const EVERY_MS = 5 * 60_000;
const STALE_MS = 2 * 60_000;

export function useAutoRefresh(run: () => void): void {
  const fn = useRef(run);
  useEffect(() => { fn.current = run; });
  useEffect(() => {
    let last = Date.now();
    const go = (minAge: number) => {
      if (document.visibilityState !== 'visible' || Date.now() - last < minAge) return;
      last = Date.now();
      fn.current();
    };
    const timer = window.setInterval(() => go(0), EVERY_MS);
    const onShow = () => go(STALE_MS);
    document.addEventListener('visibilitychange', onShow);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
  }, []);
}
