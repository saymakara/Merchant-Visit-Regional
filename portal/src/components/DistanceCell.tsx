import { memo, useEffect, useState } from 'react';
import { Milestone } from 'lucide-react';
import { IS_REGIONAL } from '../lib/edition';
import { clearRoadKm, fetchDistanceRef, fetchRoadKm, type DistanceCode } from '../services/branchDistanceService';
import { onPortalSync } from '../utils/portalSync';
import { recordKm, roadPlace, type DistanceRef } from '../utils/distance';

/** (23 Dec 2026) Regional: branch locations + the distances typed in Settings, read once; again when one of them changes */
export function useDistanceRef(): DistanceRef | null {
  const [ref, setRef] = useState<DistanceRef | null>(null);
  useEffect(() => {
    if (!IS_REGIONAL) return;
    let live = true;
    const read = (fresh: boolean) => { void fetchDistanceRef(fresh).then((r) => { if (live && r) setRef(r); }); };
    read(false);
    const off = onPortalSync(['branches', 'kpi'], () => { clearRoadKm(); read(true); });
    return () => { live = false; off(); };
  }, []);
  return ref;
}

export const DistanceHead = () => (
  <span className="text-center leading-tight" title="By road from the branch to the merchant location (≈ straight line until the road distance is known)">Distance from branch</span>
);

/** Column "Distance from branch" of the KHQR, POS Terminal and Sound Box lists; marked from the distance typed in Settings */
export const DistanceCell = memo(function DistanceCell({ distRef, code, e }: { distRef: DistanceRef | null; code: DistanceCode; e: Parameters<typeof recordKm>[1] }) {
  const line = recordKm(distRef, e), min = distRef?.min_km[code];
  const { b, a, o } = roadPlace(e), key = line === null ? '' : `${b}|${a}|${o}|${line}`;
  const [road, setRoad] = useState<{ key: string; km: number | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    void fetchRoadKm({ b, a, o }).then((km) => { if (live) setRoad({ key, km }); });
    return () => { live = false; };
  }, [key, b, a, o]);
  const byRoad = road?.key === key ? road.km : null, wait = line !== null && road?.key !== key;
  const km = line === null ? null : Math.max(line, byRoad ?? 0);           // never shorter than the straight line (as the KPI)
  const far = !wait && km !== null && !!min && km >= min;
  return (
    <span className="text-center tabular-nums whitespace-nowrap" data-km={wait ? '' : km ?? ''} data-road={byRoad !== null || undefined} data-far={far || undefined}
      title={km === null ? 'The branch or the merchant has no location' : `${km} km ${byRoad === null ? 'in a straight line (road distance not known yet)' : 'by road'} from the branch${far ? ` · ${min} km or more (Settings → Distance bonus)` : ''}`}>
      {km === null ? <span className="text-slate-300">—</span> : (
        <span className={far ? 'inline-block px-2 py-0.5 rounded-full border border-[#155484]/30 bg-sky-50 text-[#155484] font-semibold' : ''}>{wait ? '…' : `${byRoad === null ? '≈ ' : ''}${km.toFixed(1)} km`}</span>
      )}
    </span>
  );
});

/** Filter of the same lists: only the records at or over the distance typed in Settings */
export const FarFilterButton = ({ min, on, onChange }: { min: number | undefined; on: boolean; onChange: (v: boolean) => void }) => (!IS_REGIONAL || !min ? null : (
  <button type="button" aria-pressed={on} data-far-filter onClick={() => onChange(!on)} title={on ? 'Show every distance' : `Show only records ${min} km or more from the branch`}
    className={`btn-press inline-flex items-center gap-1.5 h-[34px] px-3 rounded-xl text-xs border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
      on ? 'bg-[#155484] text-white border-[#155484]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>
    <Milestone className="w-3.5 h-3.5" aria-hidden="true" />{min} km or more
  </button>
));
