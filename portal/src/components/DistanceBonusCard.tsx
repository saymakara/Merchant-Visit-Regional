import { memo, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Save, Info, Plus, Trash2, ChevronDown } from 'lucide-react';
import { ToggleSwitch } from './ToggleSwitch';
import { REVIEW_SELECT_CLS } from './ClearFiltersButton';
import {
  fetchDistanceCounts, fetchDistanceSettings, saveDistanceSettings,
  type DistanceSettings,
} from '../services/branchDistanceService';
import { matrixCategory } from '../utils/kpiGroups';
import { countFrom, typedNumber } from '../utils/distance';

/**
 * (23 Dec 2026) Regional portal, Settings > KPI Points & Rules (Super Admin): extra KPI points when a record is far
 * from the branch. One rule per KPI item; the distance and the points are typed freely. Rules can be added and
 * deleted; nothing changes until Save rules.
 */
/** code: null while a new rule is not saved */
type Row = { code: string | null; id: string; name: string; active: boolean; km: string; pts: string; base: number | null };
/** the groups of the KPI table, so an item is found in the same place */
const group = (o: { base_code: string; category: string }) => matrixCategory({ code: o.base_code, category: o.category });
const trim = (n: number) => String(Math.round(n * 100) / 100);
const rowsOf = (s: DistanceSettings): Row[] =>
  s.rules.map((r) => ({ code: r.code, id: r.base_code, name: r.name, active: r.active, km: trim(r.min_km), pts: trim(r.points), base: r.base }));
const key = (rows: Row[], start: string) => JSON.stringify([rows.map((r) => [r.code, r.id, r.active, Number(r.km), Number(r.pts)]), start]);

export const DistanceBonusCard = memo(function DistanceBonusCard({ toast }: { toast: (m: string) => void }) {
  const [saved, setSaved] = useState<DistanceSettings | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [start, setStart] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** records of the last 30 days per item; null = could not be counted. They come after the rules, as counting takes longer. */
  const [counts, setCounts] = useState<Record<string, Record<string, number> | null>>({});
  const asked = useRef(new Set<string>());

  const apply = (s: DistanceSettings) => { Object.keys(s.last30).forEach((c) => asked.current.add(c)); setCounts((p) => ({ ...p, ...s.last30 })); setSaved(s); setRows(rowsOf(s)); setStart((p) => s.rules[0]?.start_on || p); };
  useEffect(() => {
    let live = true;
    fetchDistanceSettings().then((s) => { if (live) apply(s); }, (e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, []);
  const ids = rows.map((r) => r.id).join('|');
  useEffect(() => {
    const need = ids.split('|').filter((c) => c && !asked.current.has(c));
    if (!need.length) return;
    need.forEach((c) => asked.current.add(c));
    const put = (f: (c: string) => Record<string, number> | null) => setCounts((p) => ({ ...p, ...Object.fromEntries(need.map((c) => [c, f(c)])) }));
    fetchDistanceCounts(need).then((h) => put((c) => h[c] || {}), () => put(() => null));
  }, [ids]);

  const bad = rows.find((r) => typedNumber(r.km, 500) === null || typedNumber(r.pts, 100) === null);
  const problem = !saved ? '' : bad
    ? `${bad.name}: ${typedNumber(bad.km, 500) === null ? 'enter a distance from 0.01 to 500 km' : 'enter bonus points from 0.01 to 100'} (up to 2 decimals).`
    : rows.length && !start ? 'Choose the first day of the bonus.' : '';
  const changed = !!saved && !problem && key(rows, start) !== key(rowsOf(saved), saved.rules.length ? saved.rules[0].start_on : start);
  const set = (id: string, patch: Partial<Row>) => setRows((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  // deleted on screen, not saved yet
  const gone = saved ? rowsOf(saved).filter((r) => !rows.some((x) => x.id === r.id)) : [];
  const free = (saved?.options || []).filter((o) => !rows.some((r) => r.id === o.base_code));
  const add = (id: string) => {
    const back = gone.find((r) => r.id === id), o = free.find((x) => x.base_code === id);
    if (back) setRows((p) => [...p, back]);                            // the same rule again: it comes back as it was
    else if (o) setRows((p) => [...p, { code: null, id, name: o.name, active: false, km: '20', pts: '1', base: o.base }]);
  };

  const save = async () => {
    setBusy(true);
    try {
      apply(await saveDistanceSettings(start, rows.map((r) => ({ code: r.code, base_code: r.id, active: r.active, min_km: r.km.trim(), points: r.pts.trim() })),
        gone.flatMap((r) => (r.code ? [r.code] : []))));
      toast('Distance bonus saved. KPI figures are being worked out again.');
    } catch (e) {
      toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap';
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
            <p className="text-[11.5px] text-slate-500">Extra KPI points when the work is far from the branch</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
        {saved && (
          <div className="relative inline-flex items-center">
            <Plus className="w-3.5 h-3.5 text-[#155484] pointer-events-none absolute left-2.5 z-10" aria-hidden />
            <select value="" disabled={busy || !free.length} onChange={(e) => add(e.target.value)} aria-label="Add a distance rule for an item" data-distance-add
              className={`${REVIEW_SELECT_CLS} !pl-8 !text-[#155484] font-semibold disabled:opacity-50`}>
              <option value="">Add rule</option>
              {[...new Set(free.map(group))].map((c) => (
                <optgroup key={c} label={c}>{free.filter((o) => group(o) === c).map((o) => <option key={o.base_code} value={o.base_code}>{o.name}</option>)}</optgroup>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" aria-hidden />
          </div>
        )}
        <button type="button" onClick={save} disabled={!changed || busy} data-distance-save
          className="btn btn-primary text-xs py-1.5 px-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save rules
        </button>
        </div>
      </div>
      {!saved ? (
        <p className={`px-5 py-3.5 text-xs text-slate-500 ${error ? '' : 'min-h-[290px]'}`}>{error || 'Loading…'}</p>
      ) : (
        <div className="p-5 text-xs flex flex-col gap-4">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[860px]">
              <thead><tr>{['No.', 'Items', 'KPI Point', 'On', 'Distance from branch', 'Bonus points', 'Total', 'Would qualify*', 'Extra points*', 'Delete'].map((h) => <th key={h} className={`${th} ${h === 'Items' ? '!text-left' : 'text-center'}`}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const km = typedNumber(r.km, 500), pts = typedNumber(r.pts, 100);
                  const hist = counts[r.id], n = km === null || !hist ? null : countFrom(hist, km);
                  const wait = hist === undefined ? <span className="text-slate-400" title="Counting">…</span> : '—';
                  const dim = r.active ? '' : 'opacity-50';
                  return (
                    <tr key={r.id} className="border-t border-slate-100" data-distance-row={r.id}>
                      <td className={`${td} text-slate-500`}>{i + 1}</td>
                      <td className={`${td} !text-left font-semibold text-slate-900`}>{r.name}{!r.code && <span className="block text-[11px] font-normal text-slate-500">New, not saved yet</span>}</td>
                      <td className={`${td} ${dim}`}>{r.base ?? '—'}</td>
                      <td className={td}><ToggleSwitch checked={r.active} onChange={(v) => set(r.id, { active: v })} label={`${r.name} distance bonus`} /></td>
                      <td className={`${td} ${dim}`}>
                        <span className={`${box} ${km === null ? 'border-amber-500' : 'border-slate-300'}`}>
                          <input inputMode="decimal" maxLength={6} className={field} value={r.km} onChange={(e) => set(r.id, { km: e.target.value.replace(',', '.') })} aria-label={`${r.name} distance in km`} data-km />
                          <span className="pr-2.5 text-slate-500">km or more</span>
                        </span>
                      </td>
                      <td className={`${td} ${dim}`}>
                        <span className={`${box} ${pts === null ? 'border-amber-500' : 'border-slate-300'}`}>
                          <span className="pl-2.5 text-slate-500">+</span>
                          <input inputMode="decimal" maxLength={6} className={field} value={r.pts} onChange={(e) => set(r.id, { pts: e.target.value.replace(',', '.') })} aria-label={`${r.name} bonus points`} data-pts />
                        </span>
                      </td>
                      <td className={`${td} ${dim} font-semibold text-slate-900`}>{pts === null ? '—' : trim((r.base || 0) + pts)}</td>
                      <td className={`${td} ${dim}`} data-qualify>{n === null ? wait : n.toLocaleString()}</td>
                      <td className={`${td} ${dim}`}>{n === null || pts === null ? wait : (Math.round(n * pts * 100) / 100).toLocaleString()}</td>
                      <td className={td}>
                        <button type="button" disabled={busy} onClick={() => setRows((p) => p.filter((x) => x.id !== r.id))} aria-label={`Delete the ${r.name} rule`} title="Delete this rule" data-distance-delete
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" aria-hidden /></button>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && <tr><td colSpan={10} className={`${td} py-6 text-slate-500`}>No distance rule. Choose an item in Add rule.</td></tr>}
              </tbody>
            </table>
          </div>
          {gone.length > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-800 flex items-center gap-3 flex-wrap" data-distance-gone>
              <span>Deleted when you save: <b>{gone.map((r) => r.name).join(', ')}</b>. Bonus points already given by {gone.length === 1 ? 'this rule' : 'these rules'} are taken away. Records and normal points stay.</span>
              <button type="button" onClick={() => setRows((p) => [...p, ...gone])} className="underline font-semibold cursor-pointer">Undo</button>
            </p>
          )}
          <div className="flex items-center gap-3 flex-wrap">
            <label className="inline-flex items-center gap-2 text-slate-700 font-semibold">Count from
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} data-start className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-normal" />
            </label>
            <span className="text-slate-500">Records before this date keep their normal points. A change is applied to every record from this date.</span>
          </div>
          {problem
            ? <p className="text-amber-700" role="alert" data-problem>{problem}</p>
            : sample && sKm && sPts && (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-700">
                Example: {sample.name}, {trim(sKm + 3)} km from the branch gives {sample.base ?? 0} + {trim(sPts)} = <b>{trim((sample.base || 0) + sPts)} points</b>.
              </p>
            )}
          <p className="flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
            <span>
              One rule per item. Distance is by road from the branch to the merchant (straight line until Google has answered, usually within an hour). A branch without a location gives normal points (see Branch Codes).
              <br />* Records of the last 30 days, counted per whole kilometre.{saved.rules[0]?.updated_by ? ` Updated by ${saved.rules[0].updated_by}.` : ''}
            </span>
          </p>
        </div>
      )}
    </section>
  );
});
