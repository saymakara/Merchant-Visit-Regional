import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronRight, FileSpreadsheet, FileText, Minus, Plus, Search, X } from 'lucide-react';
import { fetchEvaluation, saveMinus } from '../services/evaluationService';
import { EVAL_PARTS, dayText, evalMonths, itemScore, lastDay, leaveHint, monthScores, monthText, branchCode, num, pointsLeft, scoreOf, yearMonths, yearScores, type EvalItem, type EvalMinus, type EvalPage, type EvalScore } from '../utils/evaluation';
import { annualSheet, evaluationWorkbook, staffEvaluationSheet } from '../utils/evaluationExcel';
import { annualReport, monthlyReport } from '../utils/evaluationReport';
import { downloadXlsx } from '../utils/xlsx';
import { todayPP } from '../utils/time';
import { SortTh, sortRows, type Accessors, type SortState } from '../utils/sort';
import { usePager } from '../utils/usePager';
import { Pager } from './Pager';
import { EvaluationTicks } from './EvaluationTicks';

const th = 'px-3 py-2.5 !text-xs font-semibold align-middle !normal-case !tracking-normal !whitespace-normal leading-snug';
const td = 'px-3 py-2.5 text-sm align-middle';
const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1e5b88]/30 focus:border-[#1e5b88]';
const plain = 'text-sm font-semibold text-[#1e5b88] hover:underline cursor-pointer';
/** the green button of the portal (Refresh and others) */
const action = 'inline-flex items-center gap-2 px-4 py-2 rounded-xl font-semibold text-xs sm:text-sm border shadow-2xs cursor-pointer bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] hover:text-[#144741] border-[#c3e0da] disabled:opacity-50 disabled:cursor-default';
type Row = EvalScore & { rank: number };
const code = (s: Row) => { const c = branchCode(s.staff.branch_code); return /^\d+$/.test(c) ? Number(c) : c; };
/** What a click on a heading sorts by; m-01 to m-12 are the months of Annually. */
const ORDER: Accessors<Row> = { rank: (s) => s.rank, name: (s) => s.staff.name, id: (s) => s.staff.id, branch: (s) => s.staff.branch, code, grade: (s) => s.staff.grade || '', target: (s) => s.target, pts: (s) => s.pts, kpi: (s) => s.kpi, total: (s) => s.total,
  score: (s) => s.parts[1] + s.parts[2] + s.parts[3], ...Object.fromEntries([0, 1, 2, 3].map((i) => [`p${i}`, (s: Row) => s.parts[i]])),
...Object.fromEntries(yearMonths('').map(([m]) => [`m${m}`, (s: Row) => Object.entries(s.byMonth || {}).find(([k]) => k.endsWith(m))?.[1]])) };
type View = 'month' | 'tick' | 'year' | 'best';
/** By branch code, then by name; Staff of the Year by rank. */
const HOME: Record<View, SortState> = { month: { key: 'code', dir: 'asc' }, tick: { key: 'code', dir: 'asc' }, year: { key: 'code', dir: 'asc' }, best: { key: 'rank', dir: 'asc' } };
const signed = (n: number) => (n < 0 ? `−${num(-n)}` : num(n));
/** Staff of the Year: how many people are listed */
const BEST = 10;
const PART_W = ['@min-[1560px]:w-[128px] @min-[1850px]:w-[150px] @min-[2050px]:w-auto', '@min-[1560px]:w-auto', '@min-[1560px]:w-auto', '@min-[1560px]:w-[210px] @min-[1850px]:w-[230px] @min-[2050px]:w-auto'];
/** the part names stay on two rows, however wide the screen is */
const PART_TEXT = ['[&_button]:max-w-[130px]', '[&_button]:max-w-[170px]', '[&_button]:max-w-[170px]', '[&_button]:max-w-[215px]'];
const amber = 'font-semibold text-amber-700';

interface Props { branch: string; zoneLead: string; staff: string; sameBranch: (a: string, b: string) => boolean; toast: (m: string) => void }

/** (1 Jan 2027) Performance Report › Staff Evaluation (SQL 21): KPI achievement x 70 and the 30 points everyone starts with.
 *  The Zone-Lead, Branch and Staff filters of the page apply; the month is chosen here. */
export function StaffEvaluation({ branch, zoneLead, staff, sameBranch, toast }: Props) {
  const today = todayPP(), months = useMemo(() => evalMonths(today), [today]);
  const [view, setView] = useState<View>('month'), year = view === 'year' || view === 'best', [month, setMonth] = useState(months[0]);
  const [pages, setPages] = useState<EvalPage[]>([]), [err, setErr] = useState(''), [loading, setLoading] = useState(true);
  const [who, setWho] = useState('');
  const seq = useRef(0), want = useMemo(() => (!year ? [month] : months.filter((m) => m.slice(0, 4) === month.slice(0, 4))), [year, month, months]);
  const load = useCallback(async (fresh = false) => {
    const my = ++seq.current;
    setLoading(true); setErr('');
    try {
      const got: EvalPage[] = [];
      for (const m of want) { got.push(await fetchEvaluation(m, fresh)); if (my !== seq.current) return; }   // one after another: a year stays light for the database
      setPages(got);
    } catch (e) { if (my === seq.current) setErr(e instanceof Error ? e.message : String(e)); } finally { if (my === seq.current) setLoading(false); }
  }, [want]);
  useEffect(() => { void load(); return () => { seq.current++; }; }, [load]);

  const ready = pages.length === want.length && pages.every((p, i) => p.month === want[i]), page = ready && !year ? pages[0] : null;
  const all = useMemo(() => (!ready ? [] : year ? yearScores(pages) : monthScores(pages[0])), [ready, year, pages]);
  /** name, ID, branch or code; Staff of the Year is a list of ten and has no search */
  const [find, setFind] = useState(''), look = view === 'best' ? '' : find.trim().toLowerCase();
  const rows = useMemo(() => all.map((s, i) => ({ ...s, rank: i + 1 })).filter((s) => (!zoneLead || (s.staff.zone_lead || '').toLowerCase() === zoneLead.toLowerCase())
    && (!branch || sameBranch(s.staff.branch, branch)) && (!staff || s.staff.id === staff)
    && (!look || `${s.staff.name} ${s.staff.id} ${s.staff.branch || ''} ${branchCode(s.staff.branch_code)}`.toLowerCase().includes(look))).slice(0, view === 'best' ? BEST : undefined), [all, view, zoneLead, branch, staff, sameBranch, look]);
  const [orders, setOrders] = useState<Partial<Record<View, SortState>>>({}), sort = orders[view] || HOME[view];   // each view keeps its own order
  const onSort = (key: string) => setOrders((o) => ({ ...o, [view]: sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : undefined }));
  /** the rows as shown, numbered from 1 (Staff of the Year keeps the rank). Evaluate sorts by the saved score: a row does not move while ticking. */
  const list = useMemo(() => {
    const home = view === 'best' ? rows : sortRows([...rows].sort((a, b) => a.staff.name.localeCompare(b.staff.name)), HOME.month, ORDER);
    const l = sortRows(home, sort, ORDER);
    return view === 'best' ? l : l.map((s, i) => ({ ...s, rank: i + 1 }));
  }, [rows, view, sort]);
  const ticks = useMemo(() => list.map((r) => r.staff), [list]), head = { sort, onSort, flow: true };
  const pg = usePager(rows.length, [view, month, zoneLead, branch, staff, look, sort.key, sort.dir]);
  const one = page && page.staff.find((s) => s.id === who), finished = pages.filter((p) => p.month < p.now).length;
  const facts: Array<[string, string]> = [['Staff', String(rows.length)], ['Average total', `${num(rows.reduce((a, s) => a + s.total, 0) / (rows.length || 1))}%`],
    ['Total of 100% or more', String(rows.filter((s) => s.total >= 100).length)], ['Staff with deductions', String(rows.filter((s) => s.count).length)]];
  const [making, setMaking] = useState(false), [choose, setChoose] = useState(false);
  const title = !year ? monthText(month) : view === 'year' ? `Year ${month.slice(0, 4)}` : `Staff of the Year ${month.slice(0, 4)}, top ${BEST}`;

  /** what the average of a year counts */
  const yearNote = !year || !pages.length ? '' : finished ? `Average of ${finished} finished ${finished === 1 ? 'month' : 'months'}.${pages.some((p) => p.month === p.now) ? ` ${monthText(pages[0].now)} is still running and is not in the average yet.` : ''}` : `${monthText(pages[0].now)} is still running. KPI achievement is compared with the target of the full month.`;

  const download = () => {
    const name = one ? `Staff_Evaluation_${one.id}_${month}.xlsx` : `${view === 'best' ? 'Staff_of_the_Year' : 'Staff_Evaluation'}_${year ? month.slice(0, 4) : month}.xlsx`;
    downloadXlsx(name, one && page ? [staffEvaluationSheet(page, one)] : view === 'year' ? [annualSheet(month.slice(0, 4), yearNote, list)] : evaluationWorkbook(title, list, page));
    toast('Excel downloaded: ' + name);
  };

  /** For management and HR: all staff of the month, compared with the month before (January 2027 has none). */
  const report = async (detail: number[], annual: boolean) => {
    setMaking(true); setErr('');
    try {
      const got: EvalPage[] = [];   // the year, or the month and the month before it
      for (const m of months.filter((x) => (annual ? x.slice(0, 4) === month.slice(0, 4) : x === month || x === months[months.indexOf(month) + 1]))) got.push(await fetchEvaluation(m));
      const name = annual ? `Annual_Evaluation_Report_${month.slice(0, 4)}.xlsx` : `Monthly_Evaluation_Report_${month}.xlsx`;
      downloadXlsx(name, annual ? annualReport(got, todayPP(), detail) : monthlyReport(got[0], got[1] || null, todayPP(), detail)); toast('Report downloaded: ' + name);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setMaking(false); setChoose(false); }
  };

  return (
    <div className="flex flex-col">
      <div className="px-4 py-3.5 flex flex-wrap items-center gap-3">
        {one ? (
          <button type="button" onClick={() => setWho('')} className={`inline-flex items-center gap-1.5 py-2 ${plain}`}><ArrowLeft className="w-4 h-4" aria-hidden />All staff</button>
        ) : (<>
          {year ? <select aria-label="Year" value={month.slice(0, 4)} onChange={(e) => setMonth(months.find((m) => m.slice(0, 4) === e.target.value)!)} className={field}>{[...new Set(months.map((m) => m.slice(0, 4)))].map((y) => <option key={y}>{y}</option>)}</select>
            : <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className={field}>{months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</select>}
          <div role="group" aria-label="View" className="flex flex-wrap gap-2">
            {([['tick', 'Evaluate'], ['month', 'Monthly'], ['year', 'Annually'], ['best', 'Staff of the Year']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${view === id ? 'bg-[#eaf4f2] text-[#1d5c55] border-[#c3e0da]' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'}`}>{label}</button>
            ))}
          </div>
        </>)}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto max-sm:w-full">
          {!one && view !== 'best' && <label className="flex items-center gap-2 w-full sm:w-60 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus-within:border-[#8fbdb5]">
            <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search name, ID or branch" aria-label="Search staff" className="min-w-0 w-full bg-transparent text-sm !outline-none !shadow-none" />
            {find && <button type="button" onClick={() => setFind('')} aria-label="Clear search" className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-4 h-4" aria-hidden /></button>}
          </label>}
          <button type="button" onClick={download} disabled={!ready || !rows.length} className={action}><FileSpreadsheet className="w-3.5 h-3.5" aria-hidden />Export Excel</button>
          {ready && !one && <button type="button" onClick={() => setChoose(true)} disabled={!all.length} title="All staff, for management and HR" className={action}><FileText className="w-3.5 h-3.5" aria-hidden />Report</button>}
          {choose && <ReportChoice month={month} start={year ? 'year' : 'month'} busy={making} close={() => setChoose(false)} go={(d, y) => void report(d, y)} />}
        </div>
      </div>
      {err && <p role="alert" className="mx-4 mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{err} <button type="button" onClick={() => void load(true)} className="ml-1 font-semibold underline cursor-pointer">Try again</button></p>}
      {!ready && !err && <p className="px-4 pb-6 text-sm text-slate-500" aria-live="polite">Loading…</p>}

      {page && !one && view === 'tick' && (<>
        <EvaluationTicks key={page.month} page={page} staff={ticks} head={head} start={pg.start} end={pg.drawEnd} reload={() => load(true)} toast={toast} />
        <Pager pg={pg} label="staff" />
      </>)}
      {ready && !one && view !== 'tick' && (<>
        {!!rows.length && view !== 'best' && <dl className="grid grid-cols-2 gap-y-4 border-t border-slate-200 px-4 py-4 sm:grid-cols-4">
          {facts.map(([label, value]) => <div key={label} className="flex flex-col-reverse sm:border-l sm:border-slate-200 sm:pl-4 sm:first:border-l-0 sm:first:pl-0"><dt className="text-xs text-slate-500">{label}</dt><dd className="text-xl font-semibold tabular-nums text-[#002F4A]">{value}</dd></div>)}
        </dl>}
        <div className={`@container overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
          {view === 'year' ? <YearTable year={month.slice(0, 4)} now={pages[0].now} finished={finished} head={head} rows={list.slice(pg.start, pg.drawEnd)} /> : (
          <table className="w-full md:min-w-[940px] @min-[1560px]:table-fixed @min-[1850px]:[&_td]:!px-3 @min-[1850px]:[&_th]:!px-3 md:[&_td]:!px-1.5 md:[&_th]:!px-1.5 text-left">
            <thead><tr>{view === 'best' ? <SortTh k="rank" {...head} align="center" className={`${th} text-center md:w-12 @min-[1560px]:w-14`}>No.</SortTh> : <th className={`${th} text-center md:w-9 @min-[1560px]:w-11 @min-[1850px]:w-14`}>No.</th>}<SortTh k="name" {...head} className={`${th} @min-[1560px]:w-[170px] @min-[1850px]:w-[200px]`}>Staff Name</SortTh><SortTh k="id" {...head} align="center" className={`${th} text-center md:w-[58px] @min-[1560px]:w-[72px] @min-[1850px]:w-[90px]`}>Staff ID</SortTh><SortTh k="branch" {...head} className={`${th} @min-[1560px]:w-[190px] @min-[1850px]:w-[230px]`}>Branch Name</SortTh><SortTh k="code" {...head} align="center" className={`${th} text-center md:!whitespace-nowrap md:w-[86px] @min-[1560px]:w-[94px] @min-[1850px]:w-[110px]`}>Branch Code</SortTh><SortTh k="grade" {...head} align="center" className={`${th} text-center md:w-[52px] @min-[1560px]:w-[64px] @min-[1850px]:w-[80px]`}>Grade</SortTh>
              {[view === 'month' ? 'Monthly Target' : 'Year Target', 'Actual Performance', 'KPI Percentage'].map((x, i) => <SortTh key={x} k={['target', 'pts', 'kpi'][i]} {...head} align="center" className={`${th} text-center md:w-[84px] @min-[1560px]:w-[92px] @min-[1850px]:w-[120px]`}>{x}</SortTh>)}
              {EVAL_PARTS.map((p) => <SortTh key={p.n} k={`p${p.n - 1}`} {...head} align="center" className={`${th} text-center md:w-[84px] ${PART_W[p.n - 1]} ${PART_TEXT[p.n - 1]}`}>{p.title} <span className="font-normal opacity-80">({p.weight})</span></SortTh>)}
              <SortTh k="total" {...head} align="center" className={`${th} text-center md:w-[74px] @min-[1560px]:w-[90px] @min-[1850px]:w-[110px]`}>Total</SortTh>{view === 'month' && <th className={`${th} md:w-7 @min-[1560px]:w-10`}><span className="sr-only">Action</span></th>}</tr></thead>
            <tbody>
              {list.slice(pg.start, pg.drawEnd).map((s) => (
                <tr key={s.staff.id} onClick={view === 'month' ? () => setWho(s.staff.id) : undefined} className={`border-t border-slate-100 ${view === 'month' ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
                  <td className={`${td} text-center tabular-nums text-slate-500`}>{s.rank}</td>
                  <td className={`${td} font-medium text-slate-900`}>{s.staff.name}</td><td className={`${td} text-center tabular-nums text-slate-700`}>{s.staff.id}</td>
                  <td className={`${td} text-slate-700`}>{s.staff.branch}</td><td className={`${td} text-center tabular-nums text-slate-700`}>{branchCode(s.staff.branch_code) || '—'}</td><td className={`${td} text-center text-slate-700`} data-eval-grade>{s.staff.grade || '—'}</td>
                  {[num(s.target), num(s.pts), `${num(s.kpi)}%`].map((v, i) => <td key={i} className={`${td} text-center tabular-nums text-slate-700`}>{v}</td>)}
                  {s.parts.map((v, i) => <td key={i} className={`${td} text-center tabular-nums ${s.off[i] ? amber : 'text-slate-700'}`}>{num(v)}</td>)}
                  <td className={`${td} text-center tabular-nums`}><span className="text-[15px] font-semibold text-[#002F4A]">{num(s.total)}%</span>{!!s.count && <div className="text-xs text-slate-500">{s.count} {s.count === 1 ? 'deduction' : 'deductions'}</div>}</td>
                  {view === 'month' && <td className={`${td} text-center`}><button type="button" aria-label={`Open ${s.staff.name}`} onClick={(e) => { e.stopPropagation(); setWho(s.staff.id); }} className="inline-flex items-center gap-1 rounded-md p-1 text-sm font-semibold text-[#1e5b88] cursor-pointer"><span className="md:sr-only">Open</span><ChevronRight className="w-4 h-4" aria-hidden /></button></td>}
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={15} className={`${td} py-8 text-center text-slate-500`}>No staff found.</td></tr>}
            </tbody>
          </table>
          )}
        </div>
        <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">{year ? `${view === 'best' ? `The ${BEST} highest averages. ` : ''}${yearNote}`
          : month === pages[0].now ? `${monthText(pages[0].now)} is still running. KPI achievement is compared with the target of the full month.` : 'Everyone starts with 26 of the 30 points in parts 2 to 4. A manager takes points off when something happened and adds up to 4 points for compliments.'}</p>
        <Pager pg={pg} label="staff" />
      </>)}
      {page && one && <OneStaff key={one.id + page.month} page={page} id={one.id} reload={() => load(true)} toast={toast} />}
    </div>
  );
}

/** One staff member: the sheet of the month, with Minus on each item. */
function OneStaff({ page, id, reload, toast }: { page: EvalPage; id: string; reload: () => Promise<void>; toast: (m: string) => void }) {
  const s = page.staff.find((x) => x.id === id)!, mine = page.minus.filter((m) => m.staff_id === id), score = scoreOf(s, page, page.minus);
  const leave = page.leave.filter((l) => l.staff_id === id), own = !!page.me && page.me === id, may = page.can && page.open && !own;
  const ended = mine.filter((m) => m.ended_at), max = lastDay(page.month, todayPP());
  const [see, setSee] = useState('');   // the item whose records are open in the small window, or 'ended'
  const [edit, setEdit] = useState<{ item: EvalItem; was?: EvalMinus } | null>(null), [day, setDay] = useState(''), [pts, setPts] = useState(''), [why, setWhy] = useState(''), [bad, setBad] = useState(''), [busy, setBusy] = useState(false);
  const open = (item: EvalItem, was?: EvalMinus) => { setEdit({ item, was }); setDay(was?.day || max); setPts(was ? String(was.pts) : ''); setWhy(was?.reason || ''); setBad(''); };
  const send = async (p: Parameters<typeof saveMinus>[0], said: string) => {
    setBusy(true); setBad('');
    try { await saveMinus(p); toast(said); setEdit(null); await reload(); } catch (e) { setBad(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const { item, was } = edit, n = Number(pts), left = pointsLeft(item, id, page.minus) + Number(was?.pts || 0);
    if (!day || day.slice(0, 7) !== page.month || day > max) { setBad(`Choose a date in ${monthText(page.month)}, up to today.`); return; }
    if (item.weight > 0 && !(n >= 0.5 && n <= left && Number.isInteger(n * 2))) { setBad(`Enter 0.5 to ${num(left)} points, in steps of 0.5.`); return; }
    if (why.trim().length < 5) { setBad('Write the reason, for example: no uniform during a branch visit, or a merchant thanked them.'); return; }
    void send({ staff_id: id, item: item.code, day, pts: item.weight > 0 ? n : undefined, reason: why, id: was?.id, add: item.add }, `Saved for ${s.name}.`);
  };
  const line = (item: EvalItem) => {
    const list = mine.filter((m) => m.item === item.code && !m.ended_at), auto = list.some((m) => m.auto), off = list.filter((m) => !m.auto).reduce((a, m) => a + Number(m.pts), 0), now = itemScore(item, mine);
    const hint = leaveHint(item.code, leave), kpi = item.part === 1, on = edit?.item.code === item.code;
    const canMinus = may && !kpi && item.code !== 'NO_MISTAKE' && pointsLeft(item, id, page.minus) > 0;
    return (
      <React.Fragment key={item.code}>
        <tr className="border-t border-slate-100">
          <td className={`${td} md:!px-4`}>{item.text}
            {kpi && <div className="text-xs text-slate-500">{num(s.pts)} of {num(score.target)} points: {num(score.kpi)}%</div>}
          </td>
          <td className={`${td} text-center tabular-nums`}>{signed(item.weight)}</td>
          <td className={`${td} text-center tabular-nums ${off ? '' : 'text-slate-300'}`}>{off ? <button type="button" aria-haspopup="dialog" aria-label={`Details: ${item.text}`} title="Show date and reason" onClick={() => setSee(item.code)} className={`rounded-md md:px-2 md:py-1 font-semibold underline decoration-dotted underline-offset-4 hover:bg-slate-100 cursor-pointer ${item.add ? 'text-[#1e5b88]' : 'text-amber-700'}`}>{item.add ? '+' : '−'}{num(off)}</button> : '—'}</td>
          <td className={`${td} text-center font-semibold tabular-nums`}>{kpi ? num(score.parts[0]) : item.weight < 0 ? <span className="font-normal text-slate-400">—</span>
            : auto ? <button type="button" aria-haspopup="dialog" aria-label={`Reason: ${item.text}`} title="Show the reason" onClick={() => setSee(item.code)} className="rounded-md md:px-2 md:py-1 font-semibold underline decoration-dotted underline-offset-4 hover:bg-slate-100 cursor-pointer">0</button> : num(now)}</td>
          <td className={`${td} text-center`}>{canMinus && !on && <button type="button" aria-label={`${item.add ? 'Add' : 'Minus'}: ${item.text}`} onClick={() => open(item)} className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-sm font-semibold text-[#1e5b88] hover:bg-[#eaf3f9] cursor-pointer">{item.add ? <><Plus className="w-3.5 h-3.5" aria-hidden />Add</> : <><Minus className="w-3.5 h-3.5" aria-hidden />Minus</>}</button>}</td>
        </tr>
        {on && (
          <tr className="bg-[#f3f8fb]"><td colSpan={5} className="px-3 py-3">
            <form noValidate onSubmit={save} className="flex flex-wrap items-end gap-3">
              {hint && <p className="basis-full text-xs text-slate-600">{hint}</p>}
              <label className="flex flex-col gap-1 text-xs text-slate-600">Date<input type="date" min={`${page.month}-01`} max={max} value={day} onChange={(e) => { setDay(e.target.value); setBad(''); }} className={field} /></label>
              {item.weight > 0 ? <label className="flex flex-col gap-1 text-xs text-slate-600">{item.add ? 'Points to add' : 'Points to minus'}<input autoFocus type="number" inputMode="decimal" min={0.5} max={item.weight} step={0.5} value={pts} onChange={(e) => { setPts(e.target.value); setBad(''); }} className={`${field} w-28 text-center tabular-nums`} /></label>
                : <div className="flex flex-col gap-1 text-xs text-slate-600">Points to minus<span className="py-2 text-center text-sm font-semibold text-slate-900">{num(-item.weight)}</span></div>}
              <label className="flex flex-col gap-1 text-xs text-slate-600 grow basis-64">Reason<input type="text" maxLength={300} value={why} onChange={(e) => { setWhy(e.target.value); setBad(''); }} className={field} /></label>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="rounded-lg bg-[#1e5b88] px-4 py-2 text-sm font-semibold text-white hover:bg-[#184a70] disabled:opacity-60 cursor-pointer">{busy ? 'Saving…' : 'Save'}</button>
                <button type="button" disabled={busy} onClick={() => setEdit(null)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 cursor-pointer">Cancel</button>
              </div>
            </form>
          </td></tr>
        )}
      </React.Fragment>
    );
  };
  const about = page.items.find((i) => i.code === see), records = mine.filter((m) => m.item === see && !m.ended_at);
  return (
    <section aria-label={`Evaluation of ${s.name}`}>
      {about && !!records.length && <Records item={about} list={records} may={may} close={() => setSee('')}
        change={(m) => { setSee(''); open(about, m); }} remove={(m) => { setSee(''); void send({ id: m.id, remove: true }, 'Removed.'); }} />}
      <div className="px-4 pb-4 flex items-end gap-4">
        <div><h3 className="text-base font-semibold text-[#002F4A]">{s.name}</h3><p className="text-xs text-slate-500">{s.branch}, {monthText(page.month)}{s.zone_lead ? `. Supervisor: ${s.zone_lead}` : ''}</p></div>
        <div className="ml-auto text-right"><div className="text-2xl font-semibold tabular-nums text-[#0F5078]">{num(score.total)}%</div><div className="text-xs text-slate-500">Total score</div></div>
      </div>
      {own && <p className="px-4 pb-3 text-xs text-amber-700">This is your own score. Another manager can change it.</p>}
      {bad && <p role="alert" className="mx-4 mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{bad}</p>}
      <div className="overflow-x-auto">
        <table className="w-full md:min-w-[640px] text-left">
          <thead><tr><th className={`${th} md:!px-4`}>Definition</th><th className={`${th} text-center`}>Weight</th><th className={`${th} text-center whitespace-nowrap`}>Minus / Add</th><th className={`${th} text-center`}>Score</th><th className={`${th} w-28`}><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {EVAL_PARTS.map((p) => (
              <React.Fragment key={p.n}>
                <tr className="bg-[#f3f8fb] border-t border-slate-200"><td colSpan={3} className={`${td} md:!px-4 font-semibold text-[#002F4A]`}>{p.n}. {p.title}{p.note && <span className="block text-xs font-normal text-slate-500">{p.note}</span>}</td>
                  <td className={`${td} text-center max-md:!text-left font-semibold tabular-nums whitespace-nowrap`}>{num(score.parts[p.n - 1])} <span className="font-normal text-slate-500">of {p.weight}</span></td><td /></tr>
                {page.items.filter((i) => i.part === p.n).map(line)}
              </React.Fragment>
            ))}
            <tr className="border-t border-slate-200"><td className={`${td} md:!px-4 font-semibold`}>Total</td><td className={`${td} text-center font-semibold`}>100</td><td /><td className={`${td} text-center font-semibold tabular-nums`}>{num(score.total)}%</td><td /></tr>
          </tbody>
        </table>
      </div>
      {!!ended.length && (
        <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500"><button type="button" aria-expanded={see === 'ended'} onClick={() => setSee(see === 'ended' ? '' : 'ended')} className="font-semibold text-slate-600 hover:underline cursor-pointer">Changed or removed ({ended.length})</button>
          {see === 'ended' && ended.map((m) => <p key={m.id} className="mt-1">{dayText(m.day)}: {page.items.find((i) => i.code === m.item)?.text} {page.items.find((i) => i.code === m.item)?.add ? '+' : '−'}{num(Number(m.pts))}, {m.reason} ({m.by}). Ended by {m.ended_by}.</p>)}
        </div>
      )}
    </section>
  );
}

/** The records behind the points of one item: date, reason, manager. */
/** A small window over the page: Escape, the X or a click outside closes it. */
function SmallWindow({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const shut = useRef(close); shut.current = close;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null, onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') shut.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); back?.focus?.({ preventScroll: true }); };
  }, []);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="eval-records" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/40 p-4">
      <div className="modal-glide flex max-h-[80vh] w-full max-w-md flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-start gap-3 px-5 pt-4 pb-3"><h2 id="eval-records" className="grow text-sm font-semibold leading-snug text-[#002F4A]">{title}</h2>
          <button type="button" autoFocus aria-label="Close" onClick={close} className="-mr-1.5 -mt-0.5 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="h-4 w-4" aria-hidden /></button></div>
        {children}
      </div>
    </div>, document.body);
}
/** What was taken off or added for one item. */
function Records({ item, list, may, close, change, remove }: { item: EvalItem; list: EvalMinus[]; may: boolean; close: () => void; change: (m: EvalMinus) => void; remove: (m: EvalMinus) => void }) {
  return (
    <SmallWindow title={item.text} close={close}>
      <ul className="overflow-y-auto px-5 pb-3">
        {list.map((m) => (
          <li key={m.id} className="border-t border-slate-100 py-3">
            <div className="flex items-start gap-3 text-sm text-slate-800"><span className="grow break-words">{m.reason}</span>{!m.auto && <span className={`font-semibold tabular-nums ${item.add ? 'text-[#1e5b88]' : 'text-amber-700'}`}>{item.add ? '+' : '−'}{num(Number(m.pts))}</span>}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500"><span className="grow">{dayText(m.day)}, {m.by}</span>
              {may && !m.auto && <><button type="button" onClick={() => change(m)} className={plain}>Change</button><button type="button" onClick={() => remove(m)} className="text-sm font-semibold text-slate-600 hover:underline cursor-pointer">Remove</button></>}</div>
          </li>
        ))}
      </ul>
    </SmallWindow>
  );
}
/** Annually: the total of every month from January to December, and the average. The running month is grey: it still changes. */
function YearTable({ year, now, finished, rows, head }: { year: string; now: string; finished: number; rows: Row[]; head: { sort: SortState; onSort: (k: string) => void; flow: boolean } }) {
  const months = yearMonths(year), n = 'text-center tabular-nums';
  return (
    <table className="w-full md:min-w-[940px] @min-[1560px]:table-fixed md:[&_td]:!px-1 md:[&_th]:!px-1 md:[&_:is(td,th):nth-child(2)]:!pl-3 @min-[1560px]:[&_:is(td,th)]:!px-2 text-left">
      <thead><tr><th className={`${th} text-center md:w-9 @min-[1560px]:w-12`}>No.</th><SortTh k="name" {...head} className={`${th} @min-[1560px]:w-[190px]`}>Staff Name</SortTh><SortTh k="id" {...head} align="center" className={`${th} text-center md:w-[58px] @min-[1560px]:w-[80px]`}>Staff ID</SortTh>
        <SortTh k="branch" {...head} className={`${th} @min-[1560px]:w-[220px]`}>Branch Name</SortTh><SortTh k="code" {...head} align="center" className={`${th} text-center md:!whitespace-nowrap md:w-[88px] @min-[1560px]:w-[104px]`}>Branch Code</SortTh><SortTh k="grade" {...head} align="center" className={`${th} text-center md:w-[52px] @min-[1560px]:w-[64px]`}>Grade</SortTh>
        {months.map(([m, name]) => <SortTh key={m} k={`m${m.slice(4)}`} {...head} align="center" className={`${th} text-center`}>{name}</SortTh>)}<SortTh k="total" {...head} align="center" className={`${th} text-center md:w-[74px] @min-[1560px]:w-[110px]`}>Average</SortTh></tr></thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.staff.id} className="border-t border-slate-100 hover:bg-slate-50">
            <td className={`${td} ${n} text-slate-500`}>{s.rank}</td><td className={`${td} font-medium text-slate-900`}>{s.staff.name}</td><td className={`${td} ${n} text-slate-700`}>{s.staff.id}</td>
            <td className={`${td} text-slate-700`}>{s.staff.branch}</td><td className={`${td} ${n} text-slate-700`}>{branchCode(s.staff.branch_code) || '—'}</td><td className={`${td} ${n} text-slate-700`} data-eval-grade>{s.staff.grade || '—'}</td>
            {months.map(([m]) => { const v = s.byMonth?.[m]; return <td key={m} className={`${td} md:!text-[13px] ${n} ${v == null ? 'text-slate-300' : m === now && finished ? 'text-slate-400' : 'text-slate-700'}`}>{v == null ? '—' : `${num(v)}%`}</td>; })}
            <td className={`${td} ${n}`}><span className="text-[15px] font-semibold text-[#002F4A]">{num(s.total)}%</span></td>
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={19} className={`${td} py-8 text-center text-slate-500`}>No staff found.</td></tr>}
      </tbody>
    </table>
  );
}

/** Report: one month or the year, and the parts of the 30 points to show item by item. */
function ReportChoice({ month, start, busy, close, go }: { month: string; start: 'month' | 'year'; busy: boolean; close: () => void; go: (detail: number[], year: boolean) => void }) {
  const [on, setOn] = useState<number[]>([]), [kind, setKind] = useState(start);
  return (
    <SmallWindow title="Report for management and HR" close={close}>
      <div role="group" aria-label="Period" className="mx-5 mb-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
        {([['month', 'Monthly', monthText(month)], ['year', 'Annual', month.slice(0, 4)]] as const).map(([k, name, when]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-md px-3 py-1.5 text-sm cursor-pointer ${kind === k ? 'bg-white font-semibold text-[#1e5b88] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{name}<span className="block text-xs font-normal text-slate-500">{when}</span></button>
        ))}
      </div>
      <fieldset className="px-5 pb-1"><legend className="pb-2 text-sm text-slate-600">Show full detail in the staff list for:</legend>
        {EVAL_PARTS.slice(1).map((p) => (
          <label key={p.n} className="flex items-center gap-3 border-t border-slate-100 py-3 text-sm text-slate-800 cursor-pointer">
            <input type="checkbox" checked={on.includes(p.n)} onChange={() => setOn((l) => (l.includes(p.n) ? l.filter((n) => n !== p.n) : [...l, p.n]))} className="h-4 w-4 shrink-0 accent-[#1e5b88]" />
            <span className="grow">{p.title}</span><span className="tabular-nums text-slate-500">{p.weight}</span></label>
        ))}
      </fieldset>
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5">
        <button type="button" onClick={() => setOn(on.length === 3 ? [] : [2, 3, 4])} className={plain}>{on.length === 3 ? 'Clear all' : 'Select all'}</button>
        <button type="button" disabled={busy} onClick={() => go(on, kind === 'year')} className="rounded-lg bg-[#1e5b88] px-4 py-2 text-sm font-semibold text-white hover:bg-[#17496e] disabled:opacity-50 cursor-pointer">{busy ? 'Preparing…' : 'Download'}</button></div>
    </SmallWindow>
  );
}
