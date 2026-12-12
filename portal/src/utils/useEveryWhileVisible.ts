import { useEffect, useRef } from 'react';

/**
 * (12 Dec 2026) Runs `fn` every `ms` while the page is shown. A tab in the background waits; when it is shown again
 * after `ms` or more, `fn` runs at once. The latest `fn` is always used (no restart when it changes).
 */
export function useEveryWhileVisible(fn: () => void, ms: number, enabled = true): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    let last = Date.now();
    const run = () => { last = Date.now(); ref.current(); };
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (Date.now() - last >= ms - 1000) run();
    }, Math.min(ms, 30_000));
    const onVisible = () => { if (!document.hidden && Date.now() - last >= ms) run(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [ms, enabled]);
}
