import { memo, useCallback, useEffect, useState } from 'react';
import { ChevronDown, Database, Loader2, Save, Trash2, Lock, ShieldCheck, AlertTriangle } from 'lucide-react';
import { KhqrDeleteScope, KhqrRetention, deleteKhqrMonth, fetchKhqrRetention, setKhqrKeepMonths } from '../services/khqrRetentionService';

/**
 * (21 Nov 2026, owner) Settings > Data: KHQR Installation data kept on the server. The details are kept N months (default 2 on Free Tier);
 * older months are deleted at night. A Super Admin chooses N and can delete one month's details now. KPI Performance and the
 * dashboards keep their totals after the night clean-up. (28 Nov 2026) The Delete button removes a month completely, totals included.
 * (13 Dec 2026, owner) Delete asks first: "Details only" (default: KPI Performance and Dashboard still count the month) or
 * "Everything" (the month counts 0). Details only needs regional_khqr_delete_keep_kpi.sql in the database.
 */
interface Props { isSuperAdmin: boolean; toast: (m: string) => void }
const BASE_MONTHS = [1, 2, 3, 6];
const label = (ym: string) => {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : ym;
};
const fmt = (n: number) => n.toLocaleString('en-US');

export const KhqrRetentionSection = memo(function KhqrRetentionSection({ isSuperAdmin, toast }: Props) {
  const [info, setInfo] = useState<KhqrRetention | null>(null);
  const [err, setErr] = useState('');
  const [keep, setKeep] = useState(6);
  const [busy, setBusy] = useState<string>('');            // '' | 'save' | month being deleted
  const [progress, setProgress] = useState('');
  const [ask, setAsk] = useState<{ ym: string; n: number; has: boolean } | null>(null);   // (13 Dec 2026) the Delete choice
  const [scope, setScope] = useState<KhqrDeleteScope>('details');
  const load = useCallback(async () => {
    try { const r = await fetchKhqrRetention(); setInfo(r); setKeep(r.keepMonths); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!info || keep === info.keepMonths) return;
    if (keep < info.keepMonths && !window.confirm(`Keep KHQR details for ${keep} month(s) instead of ${info.keepMonths}?\n\nOlder months' details (entries, merchants, photos, GPS) will be deleted tonight. KPI Performance and dashboard totals stay.`)) return;
    setBusy('save');
    try { await setKhqrKeepMonths(keep); toast(`KHQR details are now kept for ${keep} month(s).`); await load(); }
    catch (e) { toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setBusy(''); }
  };
  const askDelete = (ym: string, n: number, has: boolean) => {
    setScope(has && info?.canKeepTotals ? 'details' : 'all');          // details only is the default whenever it is possible
    setAsk({ ym, n, has });
  };
  const remove = async () => {
    if (!ask) return;
    const { ym } = ask, sc = scope;
    if (sc === 'all' && !window.confirm(`Delete EVERYTHING of ${label(ym)}, totals included?\n\n${label(ym)} will count 0 KHQR on the KHQR page, in KPI Performance and on the Dashboard. Staff points of that month go down.\n\nThis cannot be undone.`)) return;
    setAsk(null); setBusy(ym); setProgress('');
    try {
      const done = await deleteKhqrMonth(ym, sc, (removed, left) => setProgress(left > 0 ? `${fmt(removed)} deleted · ${fmt(left)} to go…` : ''));
      toast(sc === 'all'
        ? `${label(ym)}: KHQR data deleted${done ? ` (${fmt(done)} records)` : ''} · totals removed too: the month now counts 0 in KHQR, KPI Performance and Dashboard.`
        : `${label(ym)}: KHQR details deleted${done ? ` (${fmt(done)} records)` : ''} · totals kept: KPI Performance and Dashboard still count the month.`);
      await load();
    } catch (e) { toast(`Not deleted: ${e instanceof Error ? e.message : String(e)}`); await load(); }
    finally { setBusy(''); setProgress(''); }
  };

  return (
    <section className="surface-card p-5 rounded-2xl shadow-xs border border-slate-200/80 space-y-4" aria-label="KHQR Installation data kept">
      <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100">
        <div className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center"><Database className="w-4 h-4" /></div>
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-zinc-900">KHQR Installation data kept</h3>
          <p className="text-[11px] text-slate-500">Details are kept on the server for the months below; older months are deleted at night. The night clean-up keeps the totals (KPI Performance, Dashboard). <strong>Delete</strong> asks first: details only (totals kept) or everything.</p>
        </div>
      </div>
      {err ? <p className="text-xs text-rose-600" role="alert">{err}</p> : !info ? (
        <p className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-700">
              Keep details for
              <div className="relative mt-1 w-52">
                <select value={keep} onChange={(e) => setKeep(Number(e.target.value))} disabled={!isSuperAdmin || !!busy} aria-label="Months of KHQR details kept"
                  className="w-full appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-9 py-2 text-sm font-semibold text-slate-800 disabled:opacity-60 cursor-pointer">
                  {Array.from(new Set([...BASE_MONTHS, info.keepMonths])).sort((a, b) => a - b).map((m) => (
                    <option key={m} value={m}>
                      {m === 1 ? 'This month only' : m === 2 ? '2 months (Recommended)' : `${m} months`}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
            </label>
            {isSuperAdmin ? (
              <button type="button" onClick={save} disabled={keep === info.keepMonths || !!busy}
                className="px-4 py-2 rounded-xl bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] hover:text-[#144741] border border-[#c3e0da] hover:border-[#9fd0c7] text-xs font-semibold flex items-center gap-2 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition">
                {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
              </button>
            ) : (
              <span className="text-[11px] text-slate-500 flex items-center gap-1.5 pb-2"><Lock className="w-3.5 h-3.5 text-amber-500" /> Super Admin only</span>
            )}
            <p className="text-[11px] text-slate-500 pb-2">
              From {label(info.keepFrom)} · details now use {info.detailsSize}{info.updatedBy ? ` · set by ${info.updatedBy}` : ''}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-100">
                  <th className="py-2 pr-3 font-bold">Month</th><th className="py-2 pr-3 font-bold text-right">Details kept</th>
                  <th className="py-2 pr-3 font-bold text-right">Attempts / wrong scans</th><th className="py-2 pr-3 font-bold">Status</th><th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {info.months.map((m) => {
                  const has = m.entries + m.attempts > 0, totals = m.summaryEntries > 0;
                  const status = m.current ? 'This month' : !has ? 'Totals only (details deleted)' : m.autoDelete ? 'Deleted tonight (totals kept)' : 'Kept';
                  return (
                    <tr key={m.month} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pr-3 font-semibold text-slate-800 whitespace-nowrap">{label(m.month)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{has ? fmt(m.entries) : '—'}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{has ? fmt(m.attempts) : '—'}</td>
                      <td className={`py-2 pr-3 whitespace-nowrap ${!has ? 'text-slate-400' : m.autoDelete ? 'text-amber-600' : 'text-slate-600'}`}>
                        {busy === m.month && progress ? progress : status}
                      </td>
                      <td className="py-2 text-right">
                        {isSuperAdmin && (has || totals) && !m.current && (
                          <button type="button" onClick={() => askDelete(m.month, m.entries + m.attempts, has)} disabled={!!busy}
                            aria-label={`Delete KHQR data of ${label(m.month)}`} title={has ? 'Delete the details of the month (you choose whether the totals stay)' : 'Delete the totals of the month (counts 0 in KPI and Dashboard)'}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed">
                            {busy === m.month ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />} {has ? 'Delete month' : 'Delete totals'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!info.months.length && <tr><td colSpan={5} className="py-3 text-slate-500">No KHQR data yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {ask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40" role="dialog" aria-modal="true" aria-labelledby="khqrDelTitle"
          onClick={(e) => { if (e.target === e.currentTarget) setAsk(null); }} onKeyDown={(e) => { if (e.key === 'Escape') setAsk(null); }}>
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 p-5 space-y-4">
            <div>
              <h4 id="khqrDelTitle" className="text-sm font-extrabold text-zinc-900">Delete KHQR data of {label(ask.ym)}</h4>
              <p className="text-[11px] text-slate-500 mt-0.5">{ask.has ? `${fmt(ask.n)} records (entries, merchant names, photo links, GPS)` : 'Only the totals of this month are left.'}</p>
            </div>
            <div className="space-y-2" role="radiogroup" aria-label="What to delete">
              {ask.has && (
                <label className={`flex gap-3 rounded-xl border p-3 cursor-pointer ${scope === 'details' ? 'border-emerald-400 bg-emerald-50/60' : 'border-slate-200'} ${!info?.canKeepTotals ? 'opacity-50 cursor-not-allowed' : ''}`}>
                  <input type="radio" name="khqrDelScope" className="mt-0.5 accent-emerald-600" checked={scope === 'details'} disabled={!info?.canKeepTotals} onChange={() => setScope('details')} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800"><ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Details only · KPI kept (Recommended)</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{info?.canKeepTotals
                      ? 'The records are deleted. KPI Performance, the Dashboard and the KHQR trend still count this month.'
                      : 'Needs the database update regional_khqr_delete_keep_kpi.sql first.'}</span>
                  </span>
                </label>
              )}
              <label className={`flex gap-3 rounded-xl border p-3 cursor-pointer ${scope === 'all' ? 'border-rose-400 bg-rose-50/60' : 'border-slate-200'}`}>
                <input type="radio" name="khqrDelScope" className="mt-0.5 accent-rose-600" checked={scope === 'all'} onChange={() => setScope('all')} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800"><AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> Everything · totals removed</span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">The month counts 0 on the KHQR page, in KPI Performance and on the Dashboard. Only for test data or a month entered by mistake.</span>
                </span>
              </label>
            </div>
            <p className="text-[11px] text-slate-500">This cannot be undone.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAsk(null)} autoFocus
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
              <button type="button" onClick={remove}
                className={`px-4 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer ${scope === 'all' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
                <Trash2 className="w-3.5 h-3.5" /> {scope === 'all' ? 'Delete everything' : 'Delete details'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
});
