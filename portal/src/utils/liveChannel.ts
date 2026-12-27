import { useEffect, useState } from 'react';

/**
 * (24 Dec 2026, stable live connection) One rule for every live channel of the portal:
 *  - `onLive(true/false)` when the channel starts or stops receiving changes;
 *  - `onBack(downMs)` when it works again after a problem: changes made meanwhile were missed and must be read once.
 * Pass the returned function to `channel.subscribe(...)`.
 */
export function channelStatus(opts: { onLive?: (live: boolean) => void; onBack?: (downMs: number) => void }): (status: string) => void {
  let live = false;
  let downSince = 0;                                                    // 0 = no problem since the last good connection
  return (status) => {
    const on = status === 'SUBSCRIBED';
    if (!on && !downSince) downSince = Date.now();
    if (on !== live) { live = on; opts.onLive?.(on); }
    if (on && downSince) {
      const downMs = Date.now() - downSince;
      downSince = 0;
      opts.onBack?.(downMs);
    }
  };
}

// ---- the state of the main live feed, for the note at the bottom of the page -------------------------------------
let feedLive: boolean | null = null;                                    // null = not opened yet (or signed out)
const watchers = new Set<() => void>();
export function setFeedLive(live: boolean | null): void {
  if (feedLive === live) return;
  feedLive = live;
  watchers.forEach((w) => w());
}

/** True when live updates have been down for `afterMs` (a short drop repairs itself and is not worth a message). */
export function useLiveFeedDown(afterMs = 20_000): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      if (feedLive !== false) { setDown(false); return; }
      timer = window.setTimeout(() => setDown(feedLive === false), afterMs);
    };
    check();
    watchers.add(check);
    return () => { watchers.delete(check); window.clearTimeout(timer); };
  }, [afterMs]);
  return down;
}
