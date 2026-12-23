import { memo, useEffect, useState } from 'react';
import { IS_REGIONAL } from '../lib/edition';
import { fetchDistanceRef, type DistanceCode } from '../services/branchDistanceService';
import { onPortalSync } from '../utils/portalSync';
import { recordKm, type DistanceRef } from '../utils/distance';

/** (23 Dec 2026) Regional: branch locations + the distances typed in Settings, read once; again when one of them changes */
export function useDistanceRef(): DistanceRef | null {
  const [ref, setRef] = useState<DistanceRef | null>(null);
  useEffect(() => {
    if (!IS_REGIONAL) return;
    let live = true;
    const read = (fresh: boolean) => { void fetchDistanceRef(fresh).then((r) => { if (live && r) setRef(r); }); };
    read(false);
    const off = onPortalSync(['branches', 'kpi'], () => read(true));
    return () => { live = false; off(); };
  }, []);
  return ref;
}

export const DistanceHead = () => (
  <span className="text-center leading-tight" title="Straight line from the branch to the merchant location">Distance from branch</span>
);

/** Column "Distance from branch" of the KHQR, POS Terminal and Sound Box lists; marked from the distance typed in Settings */
export const DistanceCell = memo(function DistanceCell({ distRef, code, e }: { distRef: DistanceRef | null; code: DistanceCode; e: Parameters<typeof recordKm>[1] }) {
  const km = recordKm(distRef, e), min = distRef?.min_km[code];
  const far = km !== null && !!min && km >= min;
  return (
    <span className="text-center tabular-nums whitespace-nowrap" data-km={km ?? ''} data-far={far || undefined}
      title={km === null ? 'The branch or the merchant has no location' : `${km} km in a straight line from the branch${far ? ` · ${min} km or more (Settings → Distance bonus)` : ''}`}>
      {km === null ? <span className="text-slate-300">—</span> : (
        <span className={far ? 'inline-block px-2 py-0.5 rounded-full border border-[#155484]/30 bg-sky-50 text-[#155484] font-semibold' : ''}>{km.toFixed(1)} km</span>
      )}
    </span>
  );
});
