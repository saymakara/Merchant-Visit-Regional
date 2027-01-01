/**
 * (23 Dec 2026) Performance Report (OVERVIEW › Performance Report) — Admin and Super Admin only. The page of the Phnom Penh
 * portal; the Team-Lead filter shows once Team-Leads are set up (the Supervisor filter was removed on 23 Dec 2026).
 * Every field form, counted from the portal tables only (Merchant Visits, KHQR, POS / Sound Box, Credit Card, Booth / VIP /
 * CC Delivery): the same counts as the Merchant Visit app's Performance Report. Everything submitted counts (Pending,
 * Approved / Confirmed, Rejected); an older copy of an edited entry and entries deleted in the app do not.
 * Tabs: By Product · By Branch · By Staff · Booth Events. Compared with the same days of the period before. Excel only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PerfSearch } from './PerfSearch';
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AlertTriangle, BarChart3, Building2, ChevronDown, ChevronRight, ClipboardCheck, FileSpreadsheet, Lock, Minus, Package, RefreshCw, Search,
  Store, TrendingDown, TrendingUp, Users,
} from 'lucide-react';
import type { ThemeMode, UserRole } from '../types';
import { MeasuredChart } from './MeasuredChart';
import { Pager } from './Pager';
import {
  PERF_GROUPS, PERF_SECTIONS, PERF_TOTAL_KEYS, addCounts, fetchPerfHours, fetchPerfPage, perfSectionKeys, perfSectionLines, perfTotal, sumKeys,
  type PerfBooth, type PerfCounts, type PerfKey, type PerfPerson, type PerfReport,
  type PerfHours,
} from '../services/reportsService';
import { PERIOD_CHIPS, changeText, dayLong, makePeriod, rangeLong, type PeriodId } from '../utils/reportPeriods';
import { addDaysYmd, todayPP } from '../utils/time';
import { shareRequest, tabDataById } from '../utils/tabData';
import { ReportStatus } from './ReportStatus';
import { usePager } from '../utils/usePager';
import { downloadXlsx, type XRow, type XSheet } from '../utils/xlsx';
import { StaffEvaluation } from './StaffEvaluation';
import { IS_REGIONAL } from '../lib/edition';

type TabId = 'product' | 'branch' | 'staff' | 'booth' | 'eval';
const TABS: Array<{ id: TabId; label: string; icon: React.ElementType }> = [
  { id: 'product', label: 'By Product', icon: Package },
  { id: 'branch', label: 'By Branch', icon: Building2 },
  { id: 'staff', label: 'By Staff', icon: Users },
  { id: 'booth', label: 'Booth Events', icon: Store },
  { id: 'eval', label: 'Staff Evaluation', icon: ClipboardCheck },
];
const sameBranch = (a: string, b: string) => branchKey(a) === branchKey(b);
const CARDS: Array<{ label: string; keys: PerfKey[] | 'total' }> = [
  { label: 'Total Activities', keys: 'total' },
  ...PERF_GROUPS.filter((g) => g.id !== 'qrRep').map((g) => (g.id === 'qrNew'
    ? { label: 'KHQR', keys: ['qrNew', 'qrRep'] as PerfKey[] }
    : { label: g.id === 'pos' ? 'POS Terminal' : g.id === 'visits' ? 'Merchant Visits' : g.label, keys: g.keys })),
];
const DEPT = 'Merchant Support Department';
/** (SQL 20) one entry per branch: names that differ only in capitals or spaces are the same branch. */
const branchKey = (b: string) => b.trim().replace(/\s+/g, ' ').toLowerCase();
const uniqueSorted = (list: string[]) => {
  const m = new Map<string, string>();
  const caps = (x: string) => (x.match(/[A-Z]/g) || []).length;          // keep the properly capitalised spelling
  list.filter(Boolean).forEach((b) => {
    const k = branchKey(b), v = b.trim().replace(/\s+/g, ' '), had = m.get(k);
    if (!had || caps(v) > caps(had)) m.set(k, v);
  });
  return [...m.values()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
};
const CACHE_MS = 2 * 60 * 1000;
// (19 Dec 2026) kept while the portal is open (not only while this page is shown): coming back to the page shows the last
// view at once; a result older than CACHE_MS is shown too and refreshed quietly in the background
const perfCache = new Map<string, { at: number; r: PerfReport }>();
type PerfLists = { branches: string[]; zoneLeads: string[]; people: PerfPerson[] };
// (23 Dec 2026) the hours of an open report: read once per report, only when Peak Hour is chosen
const hoursCache = new WeakMap<PerfReport, PerfHours>();
const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
const perfView: { chart: 'day' | 'hour';  periodId: PeriodId; custom: { from: string; to: string } | null; branch: string; zoneLead: string; staff: string; tab: TabId;
  lists: PerfLists } = { chart: 'day', periodId: 'month', custom: null, branch: '', zoneLead: '', staff: '', tab: 'product', lists: { branches: [], zoneLeads: [], people: [] } };
// the filters sent to the database: Team-Lead, branch and one staff member
const perfArgs = (p: { from: string; to: string; pfrom: string; pto: string }, branch: string, zoneLead: string, staff: string) =>
  ({ from: p.from, to: p.to, pfrom: p.pfrom, pto: p.pto, branch, zone_lead: zoneLead, staff });
const perfKey = (a: object) => JSON.stringify(a);
function keepPerf(key: string, got: { age: number; r: PerfReport }): number {
  const at = Date.now() - got.age * 1000;
  perfCache.delete(key); perfCache.set(key, { at, r: got.r });
  if (perfCache.size > 30) perfCache.delete(perfCache.keys().next().value as string);
  return at;
}
/** The last result of a view, kept in perfCache. This Week / This Month without a result of today: the one of up to 3 days ago (SQL 14). */
function quickPerf(p: ReturnType<typeof makePeriod>, branch: string, zoneLead: string, staff: string) {
  const args = perfArgs(p, branch, zoneLead, staff), key = perfKey(args);
  const prev = p.id !== 'week' && p.id !== 'month' ? [] : [1, 2, 3].map((n) => makePeriod(p.id, undefined, addDaysYmd(p.to, -n)))
    .filter((x) => x.from === p.from).map((x) => perfArgs(x, branch, zoneLead, staff));
  return shareRequest(`perf|${key}`, async () => { const got = await fetchPerfPage(args, true, prev); keepPerf(key, got); return got; });
}
tabDataById.set('performance_report', () => {   // the pointer is on the menu item: read the view the page will open with
  const v = perfView, day = todayPP(), custom = v.custom || { from: day, to: day };
  const p = makePeriod(v.periodId, custom);
  if (!perfCache.has(perfKey(perfArgs(p, v.branch, v.zoneLead, v.staff)))) quickPerf(p, v.branch, v.zoneLead, v.staff).catch(() => {});
});

interface Props { role: UserRole; theme?: ThemeMode; triggerToast?: (msg: string) => void }

export const PerformanceReportTab: React.FC<Props> = ({ role, theme = 'light', triggerToast }) => {
  const isLight = theme === 'light';
  const allowed = role === 'SUPER_ADMIN' || role === 'ADMIN';
  const [periodId, setPeriodId] = useState<PeriodId>(perfView.periodId);
  const [custom, setCustom] = useState(() => perfView.custom || { from: todayPP(), to: todayPP() });
  const [branch, setBranch] = useState(perfView.branch);
  const [zoneLead, setZoneLead] = useState(perfView.zoneLead);
  const [staff, setStaff] = useState(perfView.staff);
  const [tab, setTab] = useState<TabId>(perfView.tab);
  const [chartView, setChartView] = useState(perfView.chart);
  const [first] = useState(() => {
    const p = makePeriod(perfView.periodId, perfView.custom || { from: todayPP(), to: todayPP() });
    const key = perfKey(perfArgs(p, perfView.branch, perfView.zoneLead, perfView.staff)), hit = perfCache.get(key);
    return hit ? { key, ...hit } : null;
  });
  const [data, setData] = useState<PerfReport | null>(first?.r ?? null);
  const [view, setView] = useState<{ key: string; at: number } | null>(first);   // the view the figures on the page belong to
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);   // any read on the way, also a quiet one
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [openBooth, setOpenBooth] = useState<string | null>(null);
  const [boothQ, setBoothQ] = useState('');        // (20 Dec 2026) Booth Events: search booth, Tag, owner or staff
  const [boothDay, setBoothDay] = useState('');    // (20 Dec 2026) Booth Events: one date ('' = all dates)
  const [lists, setLists] = useState<PerfLists>(perfView.lists);
  useEffect(() => { Object.assign(perfView, { periodId, custom, branch, zoneLead, staff, tab, lists, chart: chartView }); }, [periodId, custom, branch, zoneLead, staff, tab, lists, chartView]);

  const period = useMemo(() => makePeriod(periodId, custom), [periodId, custom]);

  // Smooth loading: the last answer wins (a slower, older answer is ignored). Results already seen show at once, also after
  // leaving the page and coming back; one older than 2 minutes is then refreshed quietly. Refresh always asks the server again.
  const seq = useRef(0);
  const load = useCallback(async (fresh = false) => {
    if (!allowed) return;
    const args = perfArgs(period, branch, zoneLead, staff);
    const key = perfKey(args);
    const my = ++seq.current;
    const apply = (r: PerfReport, at: number) => {
      setData(r); setView({ key, at });
      // (the lists always hold everyone, whatever is chosen)
      setLists({ branches: uniqueSorted(r.branches || []), zoneLeads: uniqueSorted(r.zone_leads || []), 
        people: [...(r.people || [])].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })) });
    };
    const hit = perfCache.get(key);
    if (!fresh && hit) {
      apply(hit.r, hit.at); setError(''); setLoading(false);
      if (Date.now() - hit.at < CACHE_MS) { setBusy(false); return; }
    } else {
      setLoading(true); setError('');
    }
    setBusy(true);
    try {
      // (26 Dec 2026) first open of a view: the last result from the database shows at once; an older one is then refreshed,
      // with the loading line on top until the fresh figures are in
      let got = !fresh && !hit ? await quickPerf(period, branch, zoneLead, staff) : await fetchPerfPage(args, false);
      const show = () => { const at = keepPerf(key, got); if (my === seq.current) apply(got.r, at); };
      show();
      if (got.age * 1000 >= CACHE_MS && my === seq.current) { got = await fetchPerfPage(args, false); show(); }
    } catch (e: any) {
      if (my === seq.current) setError(String(e?.message || e));
    } finally {
      if (my === seq.current) { setLoading(false); setBusy(false); }
    }
  }, [allowed, period, branch, zoneLead, staff]);
  useEffect(() => { void load(); }, [load]);

  const sameView = view?.key === perfKey(perfArgs(period, branch, zoneLead, staff));   // only figures of another view are dimmed

  const totals = useMemo(() => {
    const cur: PerfCounts = {}, prev: PerfCounts = {};
    (data?.staff || []).forEach((s) => { addCounts(cur, s.cur); addCounts(prev, s.prev); });
    return { cur, prev };
  }, [data]);

  const byBranch = useMemo(() => {
    const m = new Map<string, { branch: string; staff: number; cur: PerfCounts; prev: PerfCounts }>();
    (data?.staff || []).forEach((s) => {
      const k = s.branch || '—';
      const b = m.get(k) || { branch: k, staff: 0, cur: {}, prev: {} };
      if (s.active || perfTotal(s.cur)) b.staff++;
      addCounts(b.cur, s.cur); addCounts(b.prev, s.prev);
      m.set(k, b);
    });
    return [...m.values()].sort((a, b) => perfTotal(b.cur) - perfTotal(a.cur) || a.branch.localeCompare(b.branch));
  }, [data]);

  const staffRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.staff || [])
      .filter((s) => s.active || perfTotal(s.cur) || perfTotal(s.prev))
      .filter((s) => !q || `${s.name} ${s.id} ${s.branch} ${s.supervisor || ''} ${s.zone_lead || ''}`.toLowerCase().includes(q))
      .sort((a, b) => perfTotal(b.cur) - perfTotal(a.cur) || a.name.localeCompare(b.name));
  }, [data, search]);

  // The Staff drop-down: the people of the chosen Team-Lead and branch
  const staffOptions = useMemo(() => lists.people.filter((p) =>
    (!branch || branchKey(p.branch || '') === branchKey(branch)) && (!zoneLead || (p.zone_lead || '').toLowerCase() === zoneLead.toLowerCase())),
  [lists.people, branch, zoneLead]);
  const staffName = useMemo(() => lists.people.find((p) => p.id === staff)?.name || staff, [lists.people, staff]);

  const chart = useMemo(() => {
    if (!data) return [];
    const days: string[] = [];
    for (let d = period.from; d <= period.to; d = addDay(d)) days.push(d);
    const tot = (rows: PerfReport['daily'], d: string) => rows.filter((r) => r.d === d && PERF_TOTAL_KEYS.includes(r.k)).reduce((a, r) => a + r.n, 0);
    const pdays: string[] = [];
    for (let d = period.pfrom; d <= period.pto; d = addDay(d)) pdays.push(d);
    return days.map((d, i) => ({
      day: dayLong(d).slice(0, 2), full: dayLong(d), Current: tot(data.daily, d), Previous: pdays[i] ? -tot(data.pdaily, pdays[i]) : null,   // (20 Dec 2026) mirror chart: previous drawn below the line
    }));
  }, [data, period]);

  // (23 Dec 2026, SQL 41) Peak Hour: the same activities by hour of submission. Always the hours of the report on screen.
  const [hours, setHours] = useState<{ of: PerfReport; r?: PerfHours; error?: string } | null>(null);
  useEffect(() => {
    if (chartView !== 'hour' || !data) return;
    const hit = hoursCache.get(data);
    if (hit) { setHours({ of: data, r: hit }); return; }
    let on = true;
    fetchPerfHours(data).then((r) => { hoursCache.set(data, r); if (on) setHours({ of: data, r }); })
      .catch((e: any) => { if (on) setHours({ of: data, error: String(e?.message || e) }); });
    return () => { on = false; };
  }, [chartView, data]);
  const hourInfo = hours && hours.of === data ? hours : null;
  const hourChart = useMemo(() => {
    const cur = new Map((hourInfo?.r?.cur || []).map((x) => [x.h, x.n])), prev = new Map((hourInfo?.r?.prev || []).map((x) => [x.h, x.n]));
    const sum = [...cur.values()].reduce((a, n) => a + n, 0), psum = [...prev.values()].reduce((a, n) => a + n, 0);
    // 07:00 to 20:00 always; a quieter hour outside is added when it holds 1% or more of either period
    const big = (h: number) => (cur.get(h) || 0) >= Math.max(1, sum * 0.01) || (prev.get(h) || 0) >= Math.max(1, psum * 0.01);
    let lo = 7, hi = 19;
    for (let h = 0; h < 24; h++) if (big(h)) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const rows = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map((h) => ({
      day: hh(h), full: `${hh(h)} to ${hh(h + 1)}`, Current: cur.get(h) || 0, Previous: prev.has(h) ? -(prev.get(h) as number) : null }));
    const top = Math.max(0, ...cur.values());
    const peak = top ? [...cur].filter(([, n]) => n === top).map(([h]) => h).sort((a, b) => a - b)[0] : null;
    const out = [...cur].filter(([h]) => h < lo || h > hi).reduce((a, [, n]) => a + n, 0);
    return { rows, peak, top, sum, out, lo, hi };
  }, [hourInfo]);
  const shown = chartView === 'hour' ? hourChart.rows : chart;

  // (20 Dec 2026) Booth Events: the dates in this period, and the booths after the search and the date filter
  const boothDays = useMemo(() => Array.from(new Set((data?.booths || []).map((b) => b.day))).sort().reverse(), [data]);
  const booths = useMemo(() => {
    const q = boothQ.trim().toLowerCase();
    return (data?.booths || []).filter((b) => (!boothDay || b.day === boothDay) && (!q ||
      [b.name, b.tag, b.owner, ...b.members.flatMap((m) => [m.name, m.id, m.branch])].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [data, boothQ, boothDay]);
  const branchPg = usePager(byBranch.length, [period.from, period.to, branch, zoneLead, staff], tab);
  const staffPg = usePager(staffRows.length, [period.from, period.to, branch, zoneLead, staff, search], tab);
  const boothPg = usePager(booths.length, [period.from, period.to, branch, zoneLead, staff, boothQ, boothDay], tab);
  // (20 Dec 2026) Daily chart: each bar's colour follows its number - light for a low day, deep navy for a high day
  // Shade from the lowest normal working day (pale) to the highest day (strong blue).
  const [chartMin, chartMax] = useMemo(() => {
    const all = shown.map((c) => c.Current || 0), top = Math.max(0, ...all);
    // Near-empty days (under a quarter of the top day) stay pale and don't stretch the scale.
    const v = all.filter((n) => n >= top / 4 && n > 0);
    return v.length ? [Math.min(...v), top] : [0, 1];
  }, [shown]);
  const barShade = (n: number) => {
    const t = chartMax > chartMin ? Math.min(1, Math.max(0, (n - chartMin) / (chartMax - chartMin))) : 1;
    const lo = isLight ? [171, 205, 234] : [44, 78, 110], hi = isLight ? [3, 74, 140] : [92, 200, 255];
    return `rgb(${lo.map((v, i) => Math.round(v + (hi[i] - v) * t)).join(',')})`;
  };

  const exportExcel = () => {
    if (!data) return;
    const scope = [zoneLead && `Team-Lead ${zoneLead}`, branch && `Branch ${branch}`, staff && `Staff ${staffName} (${staff})`].filter(Boolean).join(' · ') || 'All branches';
    const head = (title: string, _n: number): XRow[] => [
      { s: 14, c: [DEPT] }, { s: 1, c: [title] },
      { s: 8, c: [`${rangeLong(period.from, period.to)} · compared with ${period.vs} · ${scope}`] }, { c: [] },
    ];
    const sheets: XSheet[] = [];
    // Summary
    const sum: XRow[] = [...head('Performance Report', 4), { s: 2, w: 5, c: ['Activity', { t: 'Current', s: 16 }, { t: 'Previous', s: 16 }, { t: 'Change', s: 16 }, { t: 'Change %', s: 16 }] }];
    PERF_SECTIONS.forEach((sec) => {
      const counted = perfSectionKeys(sec);
      const sc = sumKeys(totals.cur, counted), sp = sumKeys(totals.prev, counted);
      sum.push({ s: 3, w: 5, c: [sec.title, { n: sc }, { n: sp }, { n: sc - sp }, { t: changeText(sc, sp).text, s: 3 }] });
      perfSectionLines(sec, totals.cur, totals.prev).forEach((l) => {
        const c = totals.cur[l.k] || 0, p = totals.prev[l.k] || 0;
        sum.push({ s: 12, w: 5, c: [`   ${l.label}${l.sub ? ' *' : ''}`, { n: c }, { n: p }, { n: c - p }, { t: changeText(c, p).text, s: 12 }] });
      });
    });
    const tc = perfTotal(totals.cur), tp = perfTotal(totals.prev);
    sum.push({ s: 5, w: 5, c: ['Total Activities', { n: tc }, { n: tp }, { n: tc - tp }, { t: changeText(tc, tp).text, s: 5 }] });
    sum.push({ c: [] }, { s: 8, c: ['* Counted inside another line (not added to the total).'] },
      { s: 8, c: ['Counts Pending, Approved and Rejected entries. Edited copies and deleted entries are excluded.'] });
    sheets.push({ name: 'Summary', rows: sum, widths: [46, 12, 12, 12, 12], fit: true });
    // By Branch
    const gh = PERF_GROUPS.map((g) => ({ t: g.label, s: 16 }));
    const br: XRow[] = [...head('Results by Branch', 4), { s: 2, w: 14, c: ['No.', 'Branch', { t: 'Staff', s: 16 }, ...gh, { t: 'Total', s: 16 }, { t: 'Previous', s: 16 }, { t: 'Change %', s: 16 }] }];
    byBranch.forEach((b, i) => {
      const t = perfTotal(b.cur), p = perfTotal(b.prev);
      br.push({ s: 12, w: 14, c: [{ n: i + 1, s: 20 }, b.branch, { n: b.staff }, ...PERF_GROUPS.map((g) => ({ n: sumKeys(b.cur, g.keys) })), { n: t }, { n: p }, { t: changeText(t, p).text, s: 12 }] });
    });
    br.push({ s: 5, w: 14, c: ['', 'Total', { n: byBranch.reduce((a, b) => a + b.staff, 0) }, ...PERF_GROUPS.map((g) => ({ n: sumKeys(totals.cur, g.keys) })), { n: tc }, { n: tp }, { t: changeText(tc, tp).text, s: 5 }] });
    sheets.push({ name: 'By Branch', rows: br, widths: [6, 30, 8, 9, 11, 10, 11, 9, 11, 12, 12, 10, 11, 10], freeze: 5, filter: true, filterRow: 5, fit: true });
    // By Staff
    const st: XRow[] = [...head('Results by Staff', 4), { s: 2, w: 15, c: ['No.', 'Staff ID', 'Staff Name', 'Branch', 'Supervisor', ...gh, { t: 'Total', s: 16 }, { t: 'Previous', s: 16 }] }];
    staffRows.forEach((s, i) => {
      st.push({ s: 12, w: 15, c: [{ n: i + 1, s: 20 }, s.id, s.name, s.branch, s.supervisor || '—', ...PERF_GROUPS.map((g) => ({ n: sumKeys(s.cur, g.keys) })), { n: perfTotal(s.cur) }, { n: perfTotal(s.prev) }] });
    });
    sheets.push({ name: 'By Staff', rows: st, widths: [6, 10, 26, 24, 20, 8, 10, 10, 10, 9, 11, 11, 10, 9, 10], freeze: 5, filter: true, filterRow: 5 });
    // Booth Events
    const bt: XRow[] = [...head('Booth Event Results', 4), { s: 2, w: 12, c: ['No.', 'Date', 'Booth', 'Booth Tag', 'Owner', { t: 'Staff', s: 16 }, { t: 'KHQR New', s: 16 }, { t: 'KHQR Repl.', s: 16 }, { t: 'Visits', s: 16 }, { t: 'Onboarding', s: 16 }, { t: 'Acc. Opening', s: 16 }, { t: 'Total', s: 16 }] }];
    (data.booths || []).forEach((b, i) => {
      bt.push({ s: 12, w: 12, c: [{ n: i + 1, s: 20 }, dayLong(b.day), b.name, b.tag, b.owner, { n: b.staff }, { n: b.qr_new }, { n: b.qr_rep }, { n: b.visits }, { n: b.onb }, { n: b.acc }, { n: b.qr_new + b.qr_rep + b.visits + b.onb + b.acc }] });
    });
    sheets.push({ name: 'Booth Events', rows: bt, widths: [6, 13, 28, 20, 18, 8, 10, 10, 9, 11, 12, 9], freeze: 5, filter: true, filterRow: 5 });
    const bm: XRow[] = [...head('Booth Event Results by Staff', 4), { s: 2, w: 11, c: ['Date', 'Booth', 'Staff ID', 'Staff Name', 'Branch', 'Hours', { t: 'KHQR New', s: 16 }, { t: 'KHQR Repl.', s: 16 }, { t: 'Visits', s: 16 }, { t: 'Onboarding', s: 16 }, { t: 'Acc. Opening', s: 16 }] }];
    (data.booths || []).forEach((b) => b.members.forEach((m) => {
      bm.push({ s: 12, w: 11, c: [dayLong(b.day), b.name, m.id, m.name, m.branch, m.hours || 'Whole day', { n: m.qr_new }, { n: m.qr_rep }, { n: m.visits }, { n: m.onb }, { n: m.acc }] });
    }));
    sheets.push({ name: 'Booth by Staff', rows: bm, widths: [13, 28, 10, 26, 24, 16, 10, 10, 9, 11, 12], freeze: 5, filter: true, filterRow: 5 });
    const name = `Performance_Report_${period.from === period.to ? dayLong(period.from) : `${dayLong(period.from)}_to_${dayLong(period.to)}`}.xlsx`;
    downloadXlsx(name, sheets);
    triggerToast?.('Excel downloaded: ' + name);
  };

  // ---------------------------------------------------------------- styles
  const card = isLight ? 'surface-card-light text-[#002f49]' : 'surface-card-dark text-slate-100';
  const cardHeader = isLight ? 'sb-card-header-light' : 'sb-card-header-dark';
  const navy = isLight ? 'text-[#002F4A]' : 'text-[#5cc8ff]';
  const muted = isLight ? 'text-slate-500' : 'text-slate-400';
  const inset = isLight ? 'surface-inset-light text-[#002f49]' : 'surface-inset-dark text-white';
  const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap'; // portal-wide navy header, white text
  const td = 'px-3 py-2 text-sm whitespace-nowrap';
  const rowLine = isLight ? 'border-t border-slate-100' : 'border-t border-white/5';
  const chip = (on: boolean) => `px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${on
    ? 'bg-[#eaf4f2] text-[#1d5c55] border-[#c3e0da]'
    : isLight ? 'bg-white text-slate-600 border-slate-200 hover:border-slate-300' : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/20'}`;

  if (!allowed) {
    return (
      <div className={`${card} rounded-2xl p-8 flex flex-col items-center text-center gap-3`}>
        <Lock className={`w-8 h-8 ${navy}`} aria-hidden="true" />
        <h2 className="text-lg font-semibold">Performance Report</h2>
        <p className={`text-sm ${muted}`}>Only Admin HQ and Super Admin can open the Performance Report.</p>
      </div>
    );
  }

  const Change: React.FC<{ cur: number; prev: number }> = ({ cur, prev }) => {
    const c = changeText(cur, prev);
    const cls = c.dir === 'up' ? 'text-emerald-600 dark:text-emerald-400' : c.dir === 'down' ? 'text-rose-600 dark:text-rose-400' : muted;
    const Icon = c.dir === 'up' ? TrendingUp : c.dir === 'down' ? TrendingDown : Minus;
    return <span className={`inline-flex items-center gap-1 text-xs font-semibold ${cls}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{c.text}</span>;
  };

  return (
    <div className="flex flex-col gap-4">
      <section
        className={`relative overflow-hidden rounded-3xl p-6 sm:p-8 border shadow-sm ${isLight
          ? 'bg-slate-100 border-slate-200/90 text-slate-900'
          : 'bg-gradient-to-br from-slate-900 via-[#001f3f] to-slate-950 text-white border-slate-800'}`}
        aria-label="Performance Report header"
      >
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-3xl">
            <h1 className="text-2xl sm:text-3xl font-medium tracking-tight flex items-center gap-3 leading-tight">
              <BarChart3 className={`w-7 h-7 sm:w-8 sm:h-8 shrink-0 ${navy}`} aria-hidden="true" />
              <span>Performance Report</span>
            </h1>
            <p className={`text-sm sm:text-base leading-relaxed ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
              All field activities, compared with the same days of the previous period.
            </p>
          </div>
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            <button type="button" onClick={() => void load(true)} disabled={loading}
              className="group inline-flex items-center gap-2 px-4 py-2 rounded-xl font-semibold text-xs sm:text-sm border shadow-2xs cursor-pointer bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] border-[#c3e0da] disabled:opacity-60 disabled:cursor-wait">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{loading ? 'Loading…' : 'Refresh'}</span>
            </button>
            <button type="button" onClick={exportExcel} disabled={!data || loading}
              className="btn btn-secondary px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Download Excel</span>
            </button>
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className={`${card} rounded-2xl p-4 flex flex-col gap-3`}>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {PERIOD_CHIPS.map((c) => (
            <button key={c.id} type="button" className={chip(periodId === c.id)} aria-pressed={periodId === c.id} onClick={() => setPeriodId(c.id)}>{c.label}</button>
          ))}
        </div>
        <div className="flex flex-col md:flex-row md:items-end gap-3">
          {periodId === 'custom' && (
            <div className="flex gap-2">
              <label className="flex flex-col text-xs gap-1">From
                <input type="date" value={custom.from} max={todayPP()} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className={`${inset} rounded-lg px-2.5 py-2 text-sm`} />
              </label>
              <label className="flex flex-col text-xs gap-1">To
                <input type="date" value={custom.to} max={todayPP()} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className={`${inset} rounded-lg px-2.5 py-2 text-sm`} />
              </label>
            </div>
          )}
          {!IS_REGIONAL && (lists.zoneLeads.length > 0 || zoneLead) && (
            <label className="flex flex-col text-xs gap-1 min-w-[180px]">Team-Lead
              <select value={zoneLead} onChange={(e) => { setZoneLead(e.target.value); setStaff(''); }} className={`${inset} rounded-lg px-2.5 py-2 text-sm`}>
                <option value="">All Team-Leads</option>
                {lists.zoneLeads.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col text-xs gap-1 min-w-[200px]">Branch
            <select value={branch} onChange={(e) => { setBranch(e.target.value); setStaff(''); }} className={`${inset} rounded-lg px-2.5 py-2 text-sm`}>
              <option value="">All branches</option>
              {lists.branches.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="flex flex-col text-xs gap-1 min-w-[220px]">Staff
            <select value={staff} onChange={(e) => setStaff(e.target.value)} className={`${inset} rounded-lg px-2.5 py-2 text-sm`}>
              <option value="">All staff</option>
              {staff && !staffOptions.some((p) => p.id === staff) && <option value={staff}>{staffName}</option>}
              {staffOptions.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id})</option>)}
            </select>
          </label>
          <PerfSearch branches={lists.branches} people={lists.people} inputCls={inset} muted={muted}
            menuCls={isLight ? 'bg-white border border-slate-200 text-slate-900' : 'bg-slate-800 border border-slate-700 text-slate-100'}
            onBranch={(b) => { setBranch(b); setStaff(''); }} onStaff={(id) => { setBranch(''); setZoneLead(''); setStaff(id); }} />
          <p className={`text-xs md:ml-auto ${muted}`}>
            <span className="font-semibold">{rangeLong(period.from, period.to)}</span> · compared with {period.vs}
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800 p-3.5 flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}</span>
          <button type="button" onClick={() => void load(true)} className="px-3 py-1.5 rounded-lg font-bold bg-rose-700 hover:bg-rose-800 text-white text-xs cursor-pointer">Try again</button>
        </div>
      )}

      <ReportStatus busy={busy} at={view?.at ?? null} sameView={sameView} muted={muted} />
      <div className={`flex flex-col gap-4 transition-opacity duration-200 ${data && !sameView ? 'opacity-60' : ''}`}>
      {/* KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3" aria-busy={loading}>
        {CARDS.map((c) => {
          const cur = c.keys === 'total' ? perfTotal(totals.cur) : sumKeys(totals.cur, c.keys);
          const prev = c.keys === 'total' ? perfTotal(totals.prev) : sumKeys(totals.prev, c.keys);
          return (
            <div key={c.label} className={`${card} rounded-2xl p-4 flex flex-col gap-1 ${c.keys === 'total' ? 'ring-1 ring-[#002F4A]/15 dark:ring-[#5cc8ff]/20' : ''}`}>
              <span className={`text-xs font-semibold ${muted}`}>{c.label}</span>
              {loading && !data
                ? <span className="h-7 w-16 rounded-md bg-slate-200/70 dark:bg-white/10 animate-pulse" />
                : <span className="text-2xl font-semibold tabular-nums">{cur.toLocaleString()}</span>}
              <span className="flex items-center gap-2"><Change cur={cur} prev={prev} /><span className={`text-[11px] ${muted}`}>vs {prev.toLocaleString()}</span></span>
            </div>
          );
        })}
      </div>

      {/* Daily chart */}
      <div className={`${card} rounded-2xl overflow-hidden`}>
        <div className={`${cardHeader} px-4 py-2.5 flex flex-wrap items-center gap-2`}>
          <BarChart3 className={`w-4 h-4 ${navy}`} aria-hidden="true" />
          <span className={`text-sm ${navy}`}>{chartView === 'hour' ? 'Activities by hour' : 'Daily activities'} · current period (above) vs previous period (below)</span>
          <div className="ml-auto flex gap-1.5" role="group" aria-label="Chart view">
            <button type="button" aria-pressed={chartView === 'day'} className={chip(chartView === 'day')} onClick={() => setChartView('day')}>Daily</button>
            <button type="button" aria-pressed={chartView === 'hour'} className={chip(chartView === 'hour')} onClick={() => setChartView('hour')}>Peak Hour</button>
          </div>
        </div>
        {chartView === 'hour' && (
          <p className="px-4 pt-3 text-sm min-h-8" aria-live="polite">
            {hourInfo?.error ? <span className="text-rose-700 dark:text-rose-300">Could not load the hours: {hourInfo.error}</span>
              : !hourInfo ? <span className={muted}>Loading hours…</span>
                : hourChart.peak == null ? <span className={muted}>No activities in this period.</span>
                  : <><span className="font-semibold">Peak hour {hh(hourChart.peak)} to {hh(hourChart.peak + 1)}</span>
                    <span className={muted}> · {hourChart.top.toLocaleString()} activities ({Math.round((hourChart.top / hourChart.sum) * 100)}% of the {hourInfo?.r?.no_hour ? 'activities with an hour' : 'period'}) · by time of submission{hourChart.out ? ` · ${hourChart.out.toLocaleString()} outside ${hh(hourChart.lo)} to ${hh(hourChart.hi + 1)} not shown` : ''}
                      {hourInfo?.r?.no_hour ? ` · ${hourInfo.r.no_hour.toLocaleString()} older KHQR entries (both periods) are kept as daily totals without an hour, so they are not in this chart` : ''}</span></>}
          </p>
        )}
        <div className="p-3">
          <MeasuredChart height={260}>
            {(w) => (
              <ComposedChart width={w} height={260} data={shown as typeof chart} stackOffset="sign" margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isLight ? '#e2e8f0' : 'rgba(255,255,255,0.08)'} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: isLight ? '#64748b' : '#94a3b8' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis interval={0} allowDecimals={false} tickFormatter={(v: number) => String(Math.abs(v))} tick={{ fontSize: 11, fill: isLight ? '#64748b' : '#94a3b8' }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v) => Math.abs(Number(v)).toLocaleString()} labelFormatter={(_l, p) => (p && p[0] && (p[0].payload as { full?: string }).full) || _l} contentStyle={{ borderRadius: 10, fontSize: 12, background: isLight ? '#fff' : '#0f172a', border: '1px solid rgba(148,163,184,.3)', color: isLight ? '#0f172a' : '#e2e8f0' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: isLight ? '#475569' : '#cbd5e1' }}>{v}</span>} />
                <ReferenceLine y={0} stroke={isLight ? '#475569' : '#94a3b8'} />
                <Bar dataKey="Current" stackId="m" fill={isLight ? '#034a8c' : '#5cc8ff'} radius={[2, 2, 0, 0]} maxBarSize={28} animationDuration={350}>
                  {shown.map((c, i) => <Cell key={i} fill={barShade(c.Current || 0)} />)}
                </Bar>
                <Bar dataKey="Previous" stackId="m" fill={isLight ? '#cbd5e1' : 'rgba(148,163,184,0.45)'} radius={[0, 0, 2, 2]} maxBarSize={28} animationDuration={350} />
              </ComposedChart>
            )}
          </MeasuredChart>
        </div>
      </div>

      {/* Tabs */}
      <div className={`${card} rounded-2xl overflow-hidden`}>
        <div className={`${cardHeader} px-3 pt-3 flex flex-wrap gap-1 border-b ${isLight ? 'border-slate-200' : 'border-white/10'}`} role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold rounded-t-lg border-b-2 -mb-px cursor-pointer ${tab === t.id
                ? `border-[#002F4A] dark:border-[#5cc8ff] ${navy}` : `border-transparent ${muted} hover:text-current`}`}>
              <t.icon className="w-4 h-4" aria-hidden="true" />{t.label}
            </button>
          ))}
        </div>

        {tab === 'eval' && <StaffEvaluation branch={branch} zoneLead="" staff={staff} sameBranch={sameBranch} toast={(m) => triggerToast?.(m)} />}
        {tab === 'product' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr><th className={th}>Activity</th><th className={`${th} text-right`}>Current</th><th className={`${th} text-right`}>Previous</th><th className={`${th} text-right`}>Change</th></tr></thead>
              <tbody>
                {PERF_SECTIONS.map((sec) => {
                  const counted = perfSectionKeys(sec);
                  return (
                    <React.Fragment key={sec.title}>
                      <tr className={`${rowLine} ${isLight ? 'bg-[#E3EEF6]/60' : 'bg-white/[0.04]'}`}>
                        <td className={`${td} font-semibold`}>{sec.title}</td>
                        <td className={`${td} text-right font-semibold tabular-nums`}>{counted.length ? sumKeys(totals.cur, counted).toLocaleString() : '—'}</td>
                        <td className={`${td} text-right tabular-nums ${muted}`}>{counted.length ? sumKeys(totals.prev, counted).toLocaleString() : '—'}</td>
                        <td className={`${td} text-right`}>{counted.length ? <Change cur={sumKeys(totals.cur, counted)} prev={sumKeys(totals.prev, counted)} /> : null}</td>
                      </tr>
                      {perfSectionLines(sec, totals.cur, totals.prev).map((l) => (
                        <tr key={l.k} className={rowLine}>
                          <td className={`${td} pl-7`}>{l.label}{l.sub && <span className={`ml-1.5 text-[11px] ${muted}`}>(included above)</span>}</td>
                          <td className={`${td} text-right tabular-nums`}>{(totals.cur[l.k] || 0).toLocaleString()}</td>
                          <td className={`${td} text-right tabular-nums ${muted}`}>{(totals.prev[l.k] || 0).toLocaleString()}</td>
                          <td className={`${td} text-right`}><Change cur={totals.cur[l.k] || 0} prev={totals.prev[l.k] || 0} /></td>
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                })}
                <tr className={`${rowLine} border-t-2`}>
                  <td className={`${td} font-bold`}>Total Activities</td>
                  <td className={`${td} text-right font-bold tabular-nums`}>{perfTotal(totals.cur).toLocaleString()}</td>
                  <td className={`${td} text-right tabular-nums ${muted}`}>{perfTotal(totals.prev).toLocaleString()}</td>
                  <td className={`${td} text-right`}><Change cur={perfTotal(totals.cur)} prev={perfTotal(totals.prev)} /></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {tab === 'branch' && (
          <div className="flex flex-col">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead><tr>
                  <th className={`${th} text-center`}>No.</th><th className={th}>Branch</th><th className={`${th} text-right`}>Staff</th>
                  {PERF_GROUPS.map((g) => <th key={g.id} className={`${th} text-right`}>{g.label}</th>)}
                  <th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Change</th>
                </tr></thead>
                <tbody>
                  {byBranch.slice(branchPg.start, branchPg.drawEnd).map((b, i) => (
                    <tr key={b.branch} className={rowLine}>
                      <td className={`${td} text-center tabular-nums ${muted}`}>{branchPg.start + i + 1}</td>
                      <td className={`${td} font-medium`}>{b.branch}</td>
                      <td className={`${td} text-right tabular-nums`}>{b.staff}</td>
                      {PERF_GROUPS.map((g) => <td key={g.id} className={`${td} text-right tabular-nums`}>{sumKeys(b.cur, g.keys).toLocaleString()}</td>)}
                      <td className={`${td} text-right font-semibold tabular-nums`}>{perfTotal(b.cur).toLocaleString()}</td>
                      <td className={`${td} text-right`}><Change cur={perfTotal(b.cur)} prev={perfTotal(b.prev)} /></td>
                    </tr>
                  ))}
                  {!byBranch.length && <tr><td colSpan={PERF_GROUPS.length + 5} className={`${td} text-center ${muted} py-8`}>{loading ? 'Loading…' : 'No results for this period.'}</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager pg={branchPg} label="branches" />
          </div>
        )}

        {tab === 'staff' && (
          <div className="flex flex-col">
            <div className="p-3">
              <label className={`${inset} rounded-lg flex items-center gap-2 px-3 py-2 max-w-sm`}>
                <Search className={`w-4 h-4 ${muted}`} aria-hidden="true" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, ID, branch or supervisor" className="bg-transparent outline-none text-sm w-full" aria-label="Search staff" />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead><tr>
                  <th className={`${th} text-center`}>No.</th><th className={th}>Staff</th><th className={th}>Branch</th>
                  {PERF_GROUPS.map((g) => <th key={g.id} className={`${th} text-right`}>{g.label}</th>)}
                  <th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Change</th>
                </tr></thead>
                <tbody>
                  {staffRows.slice(staffPg.start, staffPg.drawEnd).map((s, i) => (
                    <tr key={s.id} className={rowLine}>
                      <td className={`${td} text-center tabular-nums ${muted}`}>{staffPg.start + i + 1}</td>
                      <td className={td}><div className="font-medium">{s.name}</div><div className={`text-[11px] ${muted}`}>{s.id}{s.active ? '' : ' · inactive'}</div></td>
                      <td className={td}><div>{s.branch}</div><div className={`text-[11px] ${muted}`}>{s.supervisor || '—'}</div></td>
                      {PERF_GROUPS.map((g) => <td key={g.id} className={`${td} text-right tabular-nums`}>{sumKeys(s.cur, g.keys).toLocaleString()}</td>)}
                      <td className={`${td} text-right font-semibold tabular-nums`}>{perfTotal(s.cur).toLocaleString()}</td>
                      <td className={`${td} text-right`}><Change cur={perfTotal(s.cur)} prev={perfTotal(s.prev)} /></td>
                    </tr>
                  ))}
                  {!staffRows.length && <tr><td colSpan={PERF_GROUPS.length + 5} className={`${td} text-center ${muted} py-8`}>{loading ? 'Loading…' : 'No staff found.'}</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager pg={staffPg} label="staff" />
          </div>
        )}

        {tab === 'booth' && (
          <div className="flex flex-col">
            <div className="p-3 flex flex-wrap items-center gap-2">
              <label className={`${inset} rounded-lg flex items-center gap-2 px-3 py-2 w-full sm:max-w-sm`}>
                <Search className={`w-4 h-4 ${muted}`} aria-hidden="true" />
                <input value={boothQ} onChange={(e) => setBoothQ(e.target.value)} placeholder="Search booth, Tag, owner or staff" className="bg-transparent outline-none text-sm w-full" aria-label="Search booth events" />
              </label>
              <select value={boothDay} onChange={(e) => setBoothDay(e.target.value)} className={`${inset} rounded-lg px-3 py-2 text-sm`} aria-label="Booth date">
                <option value="">All dates</option>
                {boothDays.map((d) => <option key={d} value={d}>{dayLong(d)}</option>)}
              </select>
              {(boothQ || boothDay) && (
                <button type="button" onClick={() => { setBoothQ(''); setBoothDay(''); }} className={`text-sm px-2 py-2 ${muted} hover:underline`}>Clear</button>
              )}
              <span className={`text-xs ${muted} sm:ml-auto`}>{booths.length} of {(data?.booths || []).length} booths</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead><tr>
                  <th className={th}>Booth</th><th className={th}>Tag</th><th className={th}>Date</th><th className={`${th} text-right`}>Staff</th>
                  <th className={`${th} text-right`}>KHQR New</th><th className={`${th} text-right`}>KHQR Repl.</th><th className={`${th} text-right`}>Visits</th>
                  <th className={`${th} text-right`}>Onboarding</th><th className={`${th} text-right`}>Acc. Opening</th><th className={`${th} text-right`}>Total</th>
                </tr></thead>
                <tbody>
                  {booths.slice(boothPg.start, boothPg.drawEnd).map((b: PerfBooth) => {
                    const id = `${b.tag}|${b.day}`, open = openBooth === id;
                    return (
                      <React.Fragment key={id}>
                        <tr className={`${rowLine} cursor-pointer`} onClick={() => setOpenBooth(open ? null : id)} aria-expanded={open}>
                          <td className={td}>
                            <div className="flex items-center gap-1.5 font-medium">{open ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronRight className="w-4 h-4" aria-hidden="true" />}{b.name}</div>
                            {b.owner && <div className={`text-[11px] pl-5 ${muted}`}>{b.owner}</div>}
                          </td>
                          <td className={`${td} font-mono text-xs`}>{b.tag || '—'}</td>
                          <td className={td}>{dayLong(b.day)}</td>
                          <td className={`${td} text-right tabular-nums`}>{b.staff}</td>
                          <td className={`${td} text-right tabular-nums`}>{b.qr_new}</td>
                          <td className={`${td} text-right tabular-nums`}>{b.qr_rep}</td>
                          <td className={`${td} text-right tabular-nums`}>{b.visits}</td>
                          <td className={`${td} text-right tabular-nums`}>{b.onb}</td>
                          <td className={`${td} text-right tabular-nums`}>{b.acc}</td>
                          <td className={`${td} text-right font-semibold tabular-nums`}>{b.qr_new + b.qr_rep + b.visits + b.onb + b.acc}</td>
                        </tr>
                        {open && b.members.map((m) => (
                          <tr key={m.id} className={`${rowLine} ${isLight ? 'bg-slate-50/70' : 'bg-white/[0.02]'}`}>
                            <td className={`${td} pl-9`}><div>{m.name}</div><div className={`text-[11px] ${muted}`}>{m.id} · {m.branch}</div></td>
                            <td className={td} />
                            <td className={`${td} ${muted}`}>{m.hours || 'Whole day'}</td>
                            <td className={td} />
                            <td className={`${td} text-right tabular-nums`}>{m.qr_new}</td>
                            <td className={`${td} text-right tabular-nums`}>{m.qr_rep}</td>
                            <td className={`${td} text-right tabular-nums`}>{m.visits}</td>
                            <td className={`${td} text-right tabular-nums`}>{m.onb}</td>
                            <td className={`${td} text-right tabular-nums`}>{m.acc}</td>
                            <td className={`${td} text-right tabular-nums`}>{m.qr_new + m.qr_rep + m.visits + m.onb + m.acc}</td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                  {!booths.length && <tr><td colSpan={10} className={`${td} text-center ${muted} py-8`}>{loading ? 'Loading…' : (data?.booths || []).length ? 'No booth matches this search or date.' : 'No booth events in this period.'}</td></tr>}
                </tbody>
              </table>
            </div>
            <p className={`px-4 py-2.5 text-[11px] ${muted}`}>Grouped by Tag &amp; date. Counts KHQR and visits during operation hours (tagged visits all day).</p>
            <Pager pg={boothPg} label="booths" />
          </div>
        )}
      </div>
      </div>
      <p className={`text-[11px] px-1 ${muted}`}>
        All statuses counted; old edits and deletions excluded.
      </p>
    </div>
  );
};

function addDay(d: string): string {
  const t = Date.parse(`${d}T00:00:00Z`);
  return new Date(t + 86400000).toISOString().slice(0, 10);
}

export default PerformanceReportTab;
