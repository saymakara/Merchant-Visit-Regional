import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { saveTicks } from '../services/evaluationService';
import { EVAL_PARTS, applyTicks, branchCode, leaveHint, monthText, num, scoreOf, tickState, type EvalItem, type EvalPage, type EvalStaff, type Ticks } from '../utils/evaluation';
import { SortTh, type SortState } from '../utils/sort';

const th = 'px-1 py-2.5 !text-xs font-semibold align-middle !normal-case !tracking-normal !whitespace-normal leading-snug';
const td = 'px-1 py-1.5 text-sm align-middle';
/** a small screen scrolls sideways: the names stay */
const side = 'md:sticky md:left-0 md:z-10';
/** Short headings; the full sentence of the evaluation sheet shows when the pointer is on the heading. */
const SHORT: Record<string, string> = { COMPLAINT: 'No complaints', COMPLIMENT: 'Positive compliments', REPORTS: 'Timely reports', SUPPORT: 'Merchant support', TEAMWORK: 'Collaboration',
  NO_MISTAKE: 'No mistakes', COMPLIANCE: 'Compliance tasks', MISTAKE: '*Mistake, no loss', MISTAKE_LOSS: '**Mistake, with loss', LEAVE: 'Leave policy', HOURS: 'Working hours', UNIFORM: 'Uniform', BEHAVIOR: 'Behavior' };
/** Ticks not saved yet, per manager and month: they stay when another tab is opened. */
const kept = new Map<string, Ticks>();

/** (1 Jan 2027) Staff Evaluation › Evaluate (SQL 123): the 13 items of parts 2 to 4 for every staff member, ticked in one table and saved at once. */
export function EvaluationTicks({ page, staff, head, start, end, reload, toast }: { page: EvalPage; staff: EvalStaff[]; head: { sort: SortState; onSort: (k: string) => void; flow: boolean }; start: number; end: number; reload: () => Promise<void>; toast: (m: string) => void }) {
  const key = `${page.me}|${page.month}`, may = page.can && page.open;
  const [draft, setTicks] = useState<Ticks>(() => kept.get(key) || {}), [remark, setRemark] = useState(''), [bad, setBad] = useState(''), [busy, setBusy] = useState(false);
  const [home, setHome] = useState<Element | null>(null);   // the bar stays at the bottom of the screen, whatever the length of the table
  useEffect(() => setHome(document.querySelector('main')), []);
  const keep = (t: Ticks) => { kept.set(key, t); setTicks(t); setBad(''); };
  const items = useMemo(() => page.items.filter((i) => i.part > 1), [page.items]);
  const own = useMemo(() => { const m = new Map<string, EvalPage['minus']>(); page.minus.forEach((x) => { if (!x.ended_at) m.set(x.staff_id, [...(m.get(x.staff_id) || []), x]); }); return m; }, [page.minus]);
  const auto = (id: string, code: string) => !!own.get(id)?.some((m) => m.auto && m.item === code);
  /** an item the leave records decide has no tick of its own, also one made before the record came */
  const ticks: Ticks = Object.fromEntries(Object.entries(draft).map(([id, l]) => [id, Object.fromEntries(Object.entries(l).filter(([code]) => !auto(id, code)))]));
  const saved = (id: string, item: EvalItem) => tickState(item, own.get(id) || []);
  const now = (id: string, item: EvalItem): boolean | number => (item.code === 'NO_MISTAKE' ? !items.some((i) => i.weight < 0 && now(id, i)) : ticks[id]?.[item.code] ?? saved(id, item));
  // only what differs from the saved score counts
  const changes = Object.entries(ticks).flatMap(([staff_id, l]) => items.filter((i) => l[i.code] !== undefined && l[i.code] !== saved(staff_id, i)).map((i) => ({ staff_id, item: i.code, on: l[i.code] })));
  const people = new Set(changes.map((c) => c.staff_id)).size;
  useEffect(() => {
    if (!changes.length) return;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [changes.length]);

  const click = (id: string, item: EvalItem) => {
    const l = { ...ticks[id] }, was = now(id, item);
    if (item.code === 'NO_MISTAKE') { if (was) l.MISTAKE = true; else items.filter((i) => i.weight < 0).forEach((i) => { l[i.code] = false; }); } else {
      // points taken off in part (1 of 2): full, then 0, then as saved again
      if (was === false && typeof saved(id, item) === 'number') delete l[item.code]; else l[item.code] = was !== true;
    }
    keep({ ...ticks, [id]: l });
  };
  const save = async () => {
    setBusy(true); setBad('');
    try { await saveTicks({ month: page.month, remark, changes }); await reload(); keep({}); setRemark(''); toast(`Evaluation saved for ${people} staff.`); }
    catch (e) { setBad(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  const first = (i: EvalItem, n: number) => (n === 0 || items[n - 1].part !== i.part ? 'md:border-l md:border-slate-200' : '');
  return (
    <>
      <div className="@container overflow-x-auto">
        <table className="w-full md:min-w-[1180px] @min-[1560px]:table-fixed md:[&_:is(td,th)]:!px-1 md:[&_:is(td,th):nth-child(2)]:!pl-3 text-left">
          <thead><tr><th className={`${th} text-center md:w-10 @min-[1560px]:w-14`}>No.</th><SortTh k="name" {...head} className={`${th} ${side} bg-[#175687] md:w-[150px] @min-[1560px]:w-[190px] @min-[1850px]:w-[220px]`}>Staff Name</SortTh><SortTh k="id" {...head} align="center" className={`${th} text-center md:w-[56px] @min-[1560px]:w-[74px]`}>Staff ID</SortTh><SortTh k="branch" {...head} className={`${th} md:w-[130px] @min-[1560px]:w-[176px] @min-[1850px]:w-[220px]`}>Branch Name</SortTh><SortTh k="code" {...head} align="center" className={`${th} text-center md:w-[60px] @min-[1560px]:w-[66px]`}>Branch Code</SortTh><SortTh k="grade" {...head} align="center" className={`${th} text-center md:w-[46px] @min-[1560px]:w-[58px]`}>Grade</SortTh>
            {items.map((i) => <th key={i.code} title={`${EVAL_PARTS[i.part - 1].title}: ${i.text}`} className={`${th} text-center`}>{SHORT[i.code] || i.text} <span className="font-normal opacity-80">({i.weight < 0 ? `−${-i.weight}` : i.weight})</span></th>)}
            <SortTh k="score" {...head} align="center" className={`${th} text-center md:!pr-4 md:w-[68px] @min-[1560px]:w-[84px]`}>Score (30)</SortTh></tr></thead>
          <tbody>
            {staff.slice(start, end).map((s, at) => {
              const parts = scoreOf(s, page, applyTicks(items, own.get(s.id) || [], ticks[s.id] || {}, s.id)).parts, self = s.id === page.me;
              return (
                <tr key={s.id} className="group border-t border-slate-100 hover:bg-slate-50">
                  <td className={`${td} text-center tabular-nums text-slate-500`}>{start + at + 1}</td><td className={`${td} font-medium text-slate-900 ${side} bg-white group-hover:bg-slate-50`}>{s.name}{self && <span className="block text-xs font-normal text-slate-500">Your own score</span>}</td><td className={`${td} text-center tabular-nums text-slate-700`}>{s.id}</td>
                  <td className={`${td} text-slate-700`}>{s.branch}</td><td className={`${td} text-center tabular-nums text-slate-700`}>{branchCode(s.branch_code) || '—'}</td><td className={`${td} text-center text-slate-700`} data-eval-grade>{s.grade || '—'}</td>
                  {items.map((i, n) => {
                    const v = now(s.id, i), changed = i.code !== 'NO_MISTAKE' && ticks[s.id]?.[i.code] !== undefined && ticks[s.id][i.code] !== saved(s.id, i);
                    const why = (own.get(s.id) || []).filter((m) => m.item === i.code).map((m) => `${m.reason} (${m.by})`).concat(leaveHint(i.code, page.leave.filter((l) => l.staff_id === s.id)) || []).join('\n');
                    const look = typeof v === 'number' ? 'border-amber-500 bg-amber-50 text-amber-800' : v ? (i.weight < 0 ? 'border-amber-600 bg-amber-600 text-white' : 'border-[#9fd0c7] bg-[#eaf4f2] text-[#1d5c55]') : i.weight < 0 || i.add ? 'border-slate-300 bg-white' : 'border-amber-500 bg-amber-50';
                    return (
                      <td key={i.code} className={`${td} text-center ${first(i, n)}`}>
                        <button type="button" role="checkbox" aria-checked={typeof v === 'number' ? 'mixed' : v} aria-label={`${s.name}: ${i.text}`} title={why || undefined} disabled={!may || self || busy || auto(s.id, i.code)} onClick={() => click(s.id, i)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg enabled:cursor-pointer enabled:hover:bg-slate-100 disabled:opacity-60">
                          <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border text-[11px] font-semibold tabular-nums ${look} ${changed ? 'ring-2 ring-[#1d5c55]/25 ring-offset-1' : ''}`}>{auto(s.id, i.code) ? 0 : typeof v === 'number' ? num(v) : v && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}</span></button>
                      </td>
                    );
                  })}
                  <td className={`${td} text-center text-[15px] font-semibold tabular-nums text-[#002F4A]`}>{num(parts[1] + parts[2] + parts[3])}</td>
                </tr>
              );
            })}
            {!staff.length && <tr><td colSpan={items.length + 7} className={`${td} py-8 text-center text-slate-500`}>No staff found.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">{may ? 'Ticked means full points. Remove a tick to take the points off. Tick Positive compliments to add 4 points, and tick a mistake only when it happened.' : page.can ? `${monthText(page.month)} is closed and can only be viewed.` : 'Only an Admin or Management Level can evaluate.'}</p>
      {(!!changes.length || bad) && home && createPortal(
        <div className="select-bar"><div role="region" aria-label="Changes not saved" className="pointer-events-auto rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-[0_8px_28px_rgba(15,42,61,0.18)]">
          {bad && <p role="alert" className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{bad}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <span aria-live="polite" className="text-sm font-semibold tabular-nums text-[#002F4A]">{changes.length} {changes.length === 1 ? 'change' : 'changes'} for {people} staff</span>
            <input type="text" aria-label="Remark" placeholder="Remark for these changes (optional)" maxLength={300} value={remark} onChange={(e) => setRemark(e.target.value)} className="grow basis-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1e5b88]/30 focus:border-[#1e5b88]" />
            <button type="button" disabled={busy} onClick={() => keep({})} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50 cursor-pointer">Cancel</button>
            <button type="button" disabled={busy || !changes.length} onClick={() => void save()} className="rounded-lg bg-[#1e5b88] px-4 py-2 text-sm font-semibold text-white hover:bg-[#184a70] disabled:opacity-50 cursor-pointer">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div></div>, home)}
    </>
  );
}
