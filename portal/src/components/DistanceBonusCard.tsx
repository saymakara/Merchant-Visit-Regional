import { memo, useEffect, useState } from 'react';
import { Loader2, MapPin, Save, Info } from 'lucide-react';
import { ToggleSwitch } from './ToggleSwitch';
import {
  DISTANCE_LABEL, fetchDistanceSettings, saveDistanceSettings,
  type DistanceCode, type DistanceSettings,
} from '../services/branchDistanceService';
import { countFrom, typedNumber } from '../utils/distance';

/**
 * (23 Dec 2026) Regional portal, Settings > KPI Points & Rules (Super Admin): extra KPI points when a new KHQR, POS or
 * Sound Box installation is far from the branch. The distance and the points are typed freely, per product.
 */
type Row = { code: DistanceCode; active: boolean; km: string; pts: string; base: number | null };
const trim = (n: number) => String(Math.round(n * 100) / 100);
const rowsOf = (s: DistanceSettings): Row[] =>
  s.rules.map((r) => ({ code: r.code, active: r.active, km: trim(r.min_km), pts: trim(r.points), base: r.base }));
const key = (rows: Row[], start: string) => JSON.stringify([rows.map((r) => [r.code, r.active, Number(r.km), Number(r.pts)]), start]);

export const DistanceBonusCard = memo(function DistanceBonusCard({ toast }: { toast: (m: string) => void }) {
  const [saved, setSaved] = useState<DistanceSettings | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [start, setStart] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = (s: DistanceSettings) => { setSaved(s); setRows(rowsOf(s)); setStart(s.rules[0]?.start_on || ''); };
  useEffect(() => {
    let live = true;
    fetchDistanceSettings().then((s) => { if (live) apply(s); }, (e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, []);

  const bad = rows.find((r) => typedNumber(r.km, 500) === null || typedNumber(r.pts, 100) === null);
  const problem = !saved ? '' : bad
    ? `${DISTANCE_LABEL[bad.code]}: ${typedNumber(bad.km, 500) === null ? 'enter a distance from 0.01 to 500 km' : 'enter bonus points from 0.01 to 100'} (up to 2 decimals).`
    : !start ? 'Choose the first day of the bonus.' : '';
  const changed = !!saved && !problem && key(rows, start) !== key(rowsOf(saved), saved.rules[0]?.start_on || '');
  const set = (code: DistanceCode, patch: Partial<Row>) => setRows((p) => p.map((r) => (r.code === code ? { ...r, ...patch } : r)));

  const save = async () => {
    setBusy(true);
    try {
      apply(await saveDistanceSettings(start, rows.map((r) => ({ code: r.code, active: r.active, min_km: r.km.trim(), points: r.pts.trim() }))));
      toast('Distance bonus saved. KPI figures are being worked out again.');
    } catch (e) {
      toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap text-center';
  const td = 'px-3 py-2.5 text-center tabular-nums whitespace-nowrap';
  const box = 'inline-flex items-center rounded-lg border bg-white overflow-hidden focus-within:border-[#155484] focus-within:ring-2 focus-within:ring-[#155484]/15';
  const field = 'w-[74px] px-2 py-1.5 text-center text-[13px] font-semibold text-slate-900 bg-transparent outline-none';
  const sample = rows.find((r) => r.active) || rows[0];
  const sKm = sample && typedNumber(sample.km, 500), sPts = sample && typedNumber(sample.pts, 100);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden" aria-label="Distance bonus" data-distance-bonus>
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#1e5b88] shrink-0" aria-hidden />
          <div>
            <h4 className="text-[13.5px] font-semibold text-slate-900">Distance bonus</h4>
            <p className="text-[11.5px] text-slate-500">Extra KPI points when a new installation is far from the branch</p>
          </div>
        </div>
        <button type="button" onClick={save} disabled={!changed || busy} data-distance-save
          className="btn btn-primary text-xs py-1.5 px-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save rules
        </button>
      </div>
      {!saved ? (
        <p className="px-5 py-3.5 text-xs text-slate-500">{error || 'Loading…'}</p>
      ) : (
        <div className="p-5 text-xs flex flex-col gap-4">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[760px]">
              <thead><tr>{['Product', 'On', 'Distance from branch', 'Normal points', 'Bonus points', 'Total', 'Would qualify*', 'Extra points*'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r) => {
                  const km = typedNumber(r.km, 500), pts = typedNumber(r.pts, 100);
                  const n = km === null ? null : countFrom(saved.last30[r.code], km);
                  const dim = r.active ? '' : 'opacity-50';
                  return (
                    <tr key={r.code} className="border-t border-slate-100" data-distance-row={r.code}>
                      <td className={`${td} font-semibold text-slate-900`}>{DISTANCE_LABEL[r.code]}</td>
                      <td className={td}><ToggleSwitch checked={r.active} onChange={(v) => set(r.code, { active: v })} label={`${DISTANCE_LABEL[r.code]} distance bonus`} /></td>
                      <td className={`${td} ${dim}`}>
                        <span className={`${box} ${km === null ? 'border-amber-500' : 'border-slate-300'}`}>
                          <input inputMode="decimal" maxLength={6} className={field} value={r.km} onChange={(e) => set(r.code, { km: e.target.value.replace(',', '.') })} aria-label={`${DISTANCE_LABEL[r.code]} distance in km`} data-km />
                          <span className="pr-2.5 text-slate-500">km or more</span>
                        </span>
                      </td>
                      <td className={`${td} ${dim}`}>{r.base ?? '—'}</td>
                      <td className={`${td} ${dim}`}>
                        <span className={`${box} ${pts === null ? 'border-amber-500' : 'border-slate-300'}`}>
                          <span className="pl-2.5 text-slate-500">+</span>
                          <input inputMode="decimal" maxLength={6} className={field} value={r.pts} onChange={(e) => set(r.code, { pts: e.target.value.replace(',', '.') })} aria-label={`${DISTANCE_LABEL[r.code]} bonus points`} data-pts />
                        </span>
                      </td>
                      <td className={`${td} ${dim} font-semibold text-slate-900`}>{pts === null ? '—' : trim((r.base || 0) + pts)}</td>
                      <td className={`${td} ${dim}`} data-qualify>{n === null ? '—' : n.toLocaleString()}</td>
                      <td className={`${td} ${dim}`}>{n === null || pts === null ? '—' : (Math.round(n * pts * 100) / 100).toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <label className="inline-flex items-center gap-2 text-slate-700 font-semibold">Count from
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} data-start className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-normal" />
            </label>
            <span className="text-slate-500">Installations before this date keep their normal points. A change is applied to every installation from this date.</span>
          </div>
          {problem
            ? <p className="text-amber-700" role="alert" data-problem>{problem}</p>
            : sample && sKm && sPts && (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-700">
                Example: a new {DISTANCE_LABEL[sample.code]} installation {trim(sKm + 3)} km from the branch gives {sample.base ?? 0} + {trim(sPts)} = <b>{trim((sample.base || 0) + sPts)} points</b>.
              </p>
            )}
          <p className="flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
            <span>
              New installations only. Distance is a straight line from the branch to the merchant. A branch without a location gives normal points (see Branch Codes).
              <br />* Installations of the last 30 days, counted per whole kilometre.{saved.rules[0]?.updated_by ? ` Updated by ${saved.rules[0].updated_by}.` : ''}
            </span>
          </p>
        </div>
      )}
    </section>
  );
});
