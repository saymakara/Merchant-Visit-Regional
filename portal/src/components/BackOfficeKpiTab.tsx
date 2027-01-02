/**
 * (4 Dec 2026, 4.14) Sidebar -> My Daily KPI: EVERY portal user (Super Admin, Admin, Branch) records their own daily
 * KPI tasks here with their own sign-in (back office staff do not use the Merchant Visit app; field staff use the app).
 *   - one view only: the signed-in user's own tasks, today or up to 7 days back; they see and can delete only their own
 *     entries of the last 7 days. Nobody records, sees or deletes for someone else here.
 *   (decided and checked on the server: SQL 20261204_03_my_daily_kpi_all_users.sql)
 *   - the tasks and their points: only Super Admin, in Settings -> KPI Points & Rules ("Back Office task", code MV_HO_<NAME>)
 *   - the results (points, task count, targets, ranking): KPI Performance
 * Each entry is saved as Merchant Visit task(s) of that staff member, so KPI Performance counts it like an app task.
 * (5 Dec 2026) My KPI points: today, each of the last days and this month, with the targets - the SAME figures as
 * KPI Performance (its KPI summary, read with the user's own sign-in; points of every task: app tasks and these).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IS_REGIONAL } from '../lib/edition';
import {
  BarChart3, Briefcase, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, FileSpreadsheet, ListChecks, Loader2, Minus, Plus, RefreshCw, Save,
  Search, Settings, Trash2, Trophy, AlertTriangle, Target, X,
} from 'lucide-react';
import {
  addHoEntry, deleteHoEntry, fetchHoEntries, fetchHoSetup,
  getCachedHoEntries, getCachedHoSetup, isHoEntriesFresh, isHoSetupFresh,
  HO_SQL3_MSG, HO_REGION_LABEL, hoTaskRegion, type HoEntry, type HoMe, type HoTask,
} from '../services/hoSupportService';
import { createRefreshScheduler, emitPortalSync, onPortalSync } from '../utils/portalSync';
import { useEveryWhileVisible } from '../utils/useEveryWhileVisible';
import { todayPP, addDaysYmd } from '../utils/time';
import { getCambodiaHoliday, getMonthWorkDaysSummary, isWeekendDay } from '../utils/cambodiaHolidays';
import { MeasuredChart } from './MeasuredChart';
import { downloadCsv } from '../utils/exportCsv';
import { UserRole } from '../types';
import { rulePtsOn } from '../utils/kpiPoints';
import { fetchKpiSummary, getCachedKpiSummary, kpiPeriodRange, computeKpiPoints, kpiRegionalRuleMap, kpiGradeForStaff, kpiTargetsOn, type KpiDashboardData, type KpiPointRule } from '../services/kpiService';

const normId = (v: string) => String(v || '').trim().toLowerCase();
const pct = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);

const LOAD_DAYS = 31;                                   // own entries of the last 31 days
const MAX_QTY = 50;
const ROWS_STEP = 100;

const fmtDay = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};
const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US');
const INPUT = 'w-full mt-1 px-3 py-2 text-[13px] rounded-xl border border-slate-200 bg-white text-slate-900 outline-none focus:border-[#1e5b88] focus:ring-2 focus:ring-[#1e5b88]/10 disabled:opacity-60';
const CARD = 'rounded-3xl border border-slate-200 bg-white shadow-sm';
const BTN2 = 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border shadow-2xs cursor-pointer disabled:opacity-50';

type Range = 'today' | '7' | '31';
const RANGES: Array<{ id: Range; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7', label: 'Last 7 days' },
  { id: '31', label: 'Last 31 days' },
];

export interface BackOfficeKpiTabProps {
  role: UserRole;
  triggerToast: (m: string) => void;
  /** Settings -> KPI Points & Rules (where the Back Office tasks and points are set) */
  onOpenKpiSettings?: () => void;
  /** KPI Performance (where the results are) */
  onOpenKpiPerformance?: () => void;
}

export const BackOfficeKpiTab: React.FC<BackOfficeKpiTabProps> = ({ role, triggerToast, onOpenKpiSettings, onOpenKpiPerformance }) => {
  const today = todayPP();

  const initialSetup = useMemo(() => getCachedHoSetup(), []);
  const initialEntries = useMemo(() => getCachedHoEntries(LOAD_DAYS), []);
  const initialKpi = useMemo(() => {
    const r = kpiPeriodRange('MONTH');
    return getCachedKpiSummary(r.from, r.to) || getCachedKpiSummary(null, null) || null;
  }, []);

  const [tasks, setTasks] = useState<HoTask[]>(() => initialSetup?.tasks || []);
  const [entries, setEntries] = useState<HoEntry[]>(() => initialEntries || []);
  // (4 Dec 2026) the signed-in portal user: records only their own KPI. Checked again on the server.
  const [me, setMe] = useState<HoMe | null>(() => initialSetup?.me || null);
  const [loading, setLoading] = useState(() => !initialSetup?.me);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');
  // (5 Dec 2026) my KPI points: the KPI summary of this month (also holds the day-by-day points of the last months)
  const [kpi, setKpi] = useState<KpiDashboardData | null>(() => initialKpi);
  const [kpiBusy, setKpiBusy] = useState(false);
  const [kpiErr, setKpiErr] = useState('');
  const [kpiAt, setKpiAt] = useState<number>(() => (initialKpi ? Date.now() : 0));

  // daily entry
  const [day, setDay] = useState(today);
  const [staffId, setStaffId] = useState(() => initialSetup?.me?.staffId || '');
  const [qtys, setQtys] = useState<Record<string, number>>({});
  const [taskQ, setTaskQ] = useState('');
  const [taskCat, setTaskCat] = useState<string>('ALL');
  const [showEnteredOnly, setShowEnteredOnly] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  // recorded tasks
  const [range, setRange] = useState<Range>('7');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(ROWS_STEP);
  const [delBusy, setDelBusy] = useState<string | null>(null);
  const [monthlyYear, setMonthlyYear] = useState<string>(() => today.slice(0, 4));
  const [graphMode, setGraphMode] = useState<'daily' | 'monthly'>('daily');
  const [graphMonth, setGraphMonth] = useState<string>(() => today.slice(0, 7));
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  const kpiSeqRef = useRef(0);
  const lastLocalMutationRef = useRef(0);
  // (9 Dec 2026) a save or a delete shows in the points AT ONCE: the change is kept here and added to the server's
  // figures until the server sends figures recalculated after it (its full recalculation can take a minute or two)
  const [pendingAdj, setPendingAdj] = useState<Array<{ day: string; pts: number; tasks: number; at: number }>>([]);
  const loadKpi = useCallback(async (force = false, now: boolean | number = false) => {
    const seq = ++kpiSeqRef.current;
    const askedAt = Date.now();
    const r = kpiPeriodRange('MONTH');
    if (!force) {
      const hit = getCachedKpiSummary(r.from, r.to) || getCachedKpiSummary(null, null);
      if (hit) setKpi((prev) => prev || hit);
    }
    setKpiBusy(true);
    try {
      const fresh = await fetchKpiSummary(r.from, r.to, force, now);
      if (seq !== kpiSeqRef.current) return;
      setKpi(fresh);
      setKpiErr('');
      setKpiAt(Date.now());
      // figures recalculated after a change include it: its local adjustment is no longer needed (kept 5 min at most).
      // (12 Dec 2026) the server says when it calculated them: a change made after that is still added here
      const calcAt = fresh.builtAt ?? askedAt;
      setPendingAdj((list) => list.filter((a) => (fresh.stale || a.at > calcAt) && Date.now() - a.at < 300_000));
      // (9 Dec 2026) still the server's old copy after its retries: ask once more in 20 s (shows a delete / edit)
      if (fresh.stale) window.setTimeout(() => { if (seq === kpiSeqRef.current) void loadKpi(true); }, 20_000);
    } catch (x) {
      if (seq !== kpiSeqRef.current) return;
      setKpiErr(x instanceof Error ? x.message : String(x));
    } finally {
      if (seq === kpiSeqRef.current) setKpiBusy(false);
    }
  }, []);
  useEffect(() => { void loadKpi(false); }, [loadKpi]);
  // (12 Dec 2026) real time: own points (Merchant Visit app records too) recalculated every minute while shown
  // (12 Dec 2026) a copy up to 60 s old is enough here: a phone record shows within about a minute, quota stays low
  useEveryWhileVisible(() => { void loadKpi(true, 60); }, 60_000);
  useEffect(() => {
    const onRestored = () => {
      const r = kpiPeriodRange('MONTH');
      const hit = getCachedKpiSummary(r.from, r.to) || getCachedKpiSummary(null, null);
      if (hit) { setKpi((prev) => prev || hit); setKpiAt((prev) => prev || Date.now()); }
    };
    window.addEventListener('portal:kpi-restored', onRestored);
    return () => window.removeEventListener('portal:kpi-restored', onRestored);
  }, []);

  const load = useCallback(async (force = false, silent = false) => {
    if (!force && isHoSetupFresh() && isHoEntriesFresh(LOAD_DAYS)) {
      const cs = getCachedHoSetup();
      const ce = getCachedHoEntries(LOAD_DAYS);
      if (cs?.me && ce) {
        setTasks(cs.tasks);
        setEntries(ce);
        setMe(cs.me);
        setStaffId(cs.me.staffId);
        setLoading(false);
        return;
      }
    }
    const hasCache = Boolean(getCachedHoSetup()?.me);
    if (!silent && !hasCache) setLoading(true);
    if (force && !silent) setRefreshing(true);
    setErr('');
    try {
      const [s, e] = await Promise.all([fetchHoSetup(force), fetchHoEntries(LOAD_DAYS, force)]);
      setTasks(s.tasks);
      setEntries(e);
      setMe(s.me);
      if (s.me) setStaffId(s.me.staffId);                           // always themselves
      else setErr(HO_SQL3_MSG);
    } catch (x) {
      if (!hasCache) setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  useEffect(() => { void load(false, Boolean(initialSetup?.me)); }, [load, initialSetup]);

  useEffect(() => {
    // (9 Dec 2026, 6,000 entries a day) Others' changes no longer reload this page at once in every open portal: the task
    // list and entries only when tasks / staff changed, and the points by the shared rule (own change at once, others' at
    // most every 2 minutes, a background tab when shown again). Every phone record used to send 4 requests per open portal.
    let timer = 0;
    // (12 Dec 2026) real time: points recalculated now, at most every 30 s when others' records arrive
    const points = createRefreshScheduler(() => { void loadKpi(true, 60); }, { minGapMs: 30_000 });
    const unsub = onPortalSync(['kpi', 'mv', 'ho', 'staff'], (changed, info) => {
      if (Date.now() - lastLocalMutationRef.current < 4000) return;
      if (changed.has('ho') || changed.has('mv') || changed.has('staff')) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void load(true, true); }, 600);
      }
      points.trigger(info);
    });
    return () => { window.clearTimeout(timer); points.dispose(); unsub(); };
  }, [load, loadKpi]);

  const selfMode = !!me;                                          // every portal user, for themselves only
  const backDays = me ? me.days : 7;
  const starting = !me && loading;                                // first load: who is signed in is not known yet

  // (5 Dec 2026) Phnom Penh and Regional Back Office tasks are kept apart: only the tasks of my user type
  const myRegion = IS_REGIONAL ? 'REG' : me?.region || 'PP';     // (10 Dec 2026) Regional portal: every user is Regional
  const activeTasks = useMemo(() => tasks.filter((t) => t.active && hoTaskRegion(t.code) === myRegion), [tasks, myRegion]);
  const taskCategoryOf = useCallback((code: string) => {
    const r = (kpi?.rules || []).find((x) => x.code === code);
    return r?.category || 'Back Office';
  }, [kpi?.rules]);
  const taskCategories = useMemo(() => {
    const counts = new Map<string, number>();
    activeTasks.forEach((t) => {
      const cat = taskCategoryOf(t.code);
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [activeTasks, taskCategoryOf]);
  const enteredTaskCount = useMemo(
    () => activeTasks.reduce((n, t) => n + ((qtys[t.code] || 0) > 0 ? 1 : 0), 0),
    [activeTasks, qtys]
  );
  const visibleTasks = useMemo(() => {
    const s = taskQ.trim().toLowerCase();
    return activeTasks.filter((t) => {
      if (showEnteredOnly && !(qtys[t.code] > 0)) return false;
      if (taskCat !== 'ALL' && taskCategoryOf(t.code) !== taskCat) return false;
      if (s && !t.name.toLowerCase().includes(s) && !t.code.toLowerCase().includes(s)) return false;
      return true;
    }).map((t, idx) => ({ t, num: idx + 1 }));   // (1 Jan 2027) 1, 2, 3… in the list as shown
  }, [activeTasks, taskQ, taskCat, showEnteredOnly, qtys, taskCategoryOf]);

  // HO staff: their own last 7 days (tap a day to record for it)
  const myDays = useMemo(() => {
    const out: Array<{ day: string; qty: number }> = [];
    for (let i = 0; i <= Math.min(backDays, 7); i++) {
      const d = addDaysYmd(today, -i);
      out.push({ day: d, qty: entries.filter((e) => e.day === d && e.staffId === staffId).reduce((n, e) => n + e.qty, 0) });
    }
    return out;
  }, [entries, staffId, today, backDays]);
  // ── (5 Dec 2026) my KPI points: as KPI Performance works them out ──
  const ruleMap = useMemo(() => {
    const m = new Map<string, KpiPointRule>();
    (kpi?.rules || []).forEach((r) => m.set(r.code, r));
    return myRegion === 'REG' ? kpiRegionalRuleMap(m) : m;          // (5 Dec 2026) a Regional user: the Regional points of shared tasks
  }, [kpi, myRegion]);
  const taskPts = useCallback((code: string, on?: string) => {          // (1 Jan 2027) on = the day of the entry: older days keep their points
    const r = ruleMap.get(code);
    if (r) return r.active ? (on ? rulePtsOn(r, on) : r.points) : 0;
    return tasks.find((t) => t.code === code)?.points || 0;
  }, [ruleMap, tasks]);
  const myKey = normId(me?.staffId || '');
  const dayPts = useMemo(() => {
    const m = new Map<string, { pts: number; tasks: number }>();
    if (!myKey) return m;
    (kpi?.dailyStaff || []).forEach((d) => {
      if (normId(d.staffId) !== myKey) return;
      const o = m.get(d.day) || { pts: 0, tasks: 0 };
      o.pts += Number(d.totalPts) || 0;
      o.tasks += Number(d.totalTasks) || 0;
      m.set(d.day, o);
    });
    pendingAdj.forEach((a) => {                                         // (9 Dec 2026) saves / deletes not counted yet
      const o = m.get(a.day) || { pts: 0, tasks: 0 };
      m.set(a.day, { pts: Math.max(0, Math.round((o.pts + a.pts) * 100) / 100), tasks: Math.max(0, o.tasks + a.tasks) });
    });
    return m;
  }, [kpi, myKey, pendingAdj]);
  const monthPts = useMemo(() => {
    const row = myKey ? (kpi?.staff || []).find((x) => normId(x.staffId) === myKey) : undefined;
    const c = row ? computeKpiPoints(row, ruleMap, { splitBooth: true }) : { totalPoints: 0, totalTasks: 0 };
    const m0 = today.slice(0, 7);
    const adj = pendingAdj.filter((a) => a.day.slice(0, 7) === m0);
    return {
      pts: Math.max(0, Math.round((c.totalPoints + adj.reduce((n, a) => n + a.pts, 0)) * 100) / 100),
      tasks: Math.max(0, c.totalTasks + adj.reduce((n, a) => n + a.tasks, 0)),
    };
  }, [kpi, myKey, ruleMap, pendingAdj, today]);
  const todayPts = dayPts.get(today) || { pts: 0, tasks: 0 };
  const myGrade = useMemo(
    () => (myRegion === 'REG' ? kpiGradeForStaff(kpi?.targets?.regionalGrades, me?.staffId) : null),
    [myRegion, kpi?.targets?.regionalGrades, me?.staffId]
  );
  const dailyTarget = Number(myGrade ? myGrade.staffDailyTarget : kpi?.targets?.staffDailyTarget) || 0;
  const dailyTargetOn = useCallback((day: string) => {
    const t = kpiTargetsOn(kpi?.targets, day);
    return Number((myRegion === 'REG' ? kpiGradeForStaff(t?.regionalGrades, me?.staffId)?.staffDailyTarget : undefined) ?? t?.staffDailyTarget) || 0;
  }, [kpi?.targets, myRegion, me?.staffId]);
  const monthlyTarget = Number(myGrade ? myGrade.staffMonthlyTarget : kpi?.targets?.staffMonthlyTarget) || 0;
  const availableMonthlyYears = useMemo(() => {
    const yrs = new Set<string>([today.slice(0, 4)]);
    (kpi?.monthlyStaff || []).forEach((r) => {
      if (r.month && /^\d{4}-/.test(r.month)) yrs.add(r.month.slice(0, 4));
    });
    (kpi?.monthly || []).forEach((m) => {
      if (m.period && /^\d{4}-/.test(m.period)) yrs.add(m.period.slice(0, 4));
    });
    return Array.from(yrs).sort((a, b) => a.localeCompare(b));
  }, [today, kpi]);

  const monthlyAchievement = useMemo(() => {
    const curYm = today.slice(0, 7);
    const yrNum = Number(monthlyYear) || Number(today.slice(0, 4));
    const excludeHolidays = kpi?.targets?.excludeHolidays !== false;
    const byMonth = new Map<string, { pts: number; tasks: number }>();
    if (myKey) {
      (kpi?.monthlyStaff || []).forEach((r) => {
        if (normId(r.staffId) !== myKey || !r.month) return;
        const c = computeKpiPoints(r, ruleMap, { splitBooth: true });
        const prev = byMonth.get(r.month) || { pts: 0, tasks: 0 };
        prev.pts += c.totalPoints;
        prev.tasks += c.totalTasks;
        byMonth.set(r.month, prev);
      });
    }
    const rows = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const ym = `${yrNum}-${String(m).padStart(2, '0')}`;
      const summary = getMonthWorkDaysSummary(yrNum, m);
      const workDays = excludeHolidays ? summary.workDays : summary.workDays + summary.weekdayHolidays;
      const perDay = dailyTargetOn(`${ym}-01`);                          // (1 Jan 2027) an older month keeps its own target
      const target = perDay > 0 ? Math.round(perDay * (workDays || kpi?.targets?.workDaysInMonth || 21)) : monthlyTarget;
      const isCurrent = ym === curYm;
      const isFuture = ym > curYm;
      const val = isCurrent ? monthPts : (byMonth.get(ym) || { pts: 0, tasks: 0 });
      const achievementPct = pct(val.pts, target);
      return { month: ym, label: fmtMonth(ym), isCurrent, isFuture, tasks: val.tasks, pts: val.pts, target, pct: achievementPct };
    });
    const elapsedRows = rows.filter((r) => !r.isFuture);
    const totalTasks = elapsedRows.reduce((s, r) => s + r.tasks, 0);
    const totalPts = elapsedRows.reduce((s, r) => s + r.pts, 0);
    const totalTarget = elapsedRows.reduce((s, r) => s + r.target, 0);
    return { year: String(yrNum), rows, totalTasks, totalPts, totalTarget, totalPct: pct(totalPts, totalTarget) };
  }, [today, monthlyYear, kpi, myKey, ruleMap, dailyTargetOn, monthlyTarget, monthPts]);

  // (7 Dec 2026) Individual performance graph: full calendar month daily bars (with weekend/holiday bands + daily target line)
  const availableGraphMonths = useMemo(() => {
    const curYm = today.slice(0, 7);
    const set = new Set<string>([curYm]);
    (kpi?.dailyStaff || []).forEach((d) => {
      if (d.day && /^\d{4}-\d{2}/.test(d.day)) set.add(d.day.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [kpi, today]);

  const activeGraphMonth = availableGraphMonths.includes(graphMonth) ? graphMonth : today.slice(0, 7);

  const graphDayTarget = dailyTargetOn(`${activeGraphMonth}-01`);
  const dailyGraphData = useMemo(() => {
    const [y, m] = activeGraphMonth.split('-').map(Number);
    const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 31;
    const workingDaysMode = kpi?.targets?.workingDaysMode || 'mon_fri';
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
    const items = Array.from({ length: daysInMonth }, (_, i) => {
      const dd = String(i + 1).padStart(2, '0');
      const iso = `${activeGraphMonth}-${dd}`;
      const rec = dayPts.get(iso) || { pts: 0, tasks: 0 };
      const utcDay = new Date(`${iso}T00:00:00Z`).getUTCDay();
      const holidayName = getCambodiaHoliday(iso);
      const isWeekend = workingDaysMode === 'mon_sat' ? utcDay === 0 : isWeekendDay(iso);
      return {
        iso,
        dd,
        dayOfWeek: weekdays[utcDay],
        pts: Math.round(rec.pts * 100) / 100,
        tasks: rec.tasks,
        isToday: iso === today,
        isWeekend,
        isHoliday: Boolean(holidayName),
        holidayName,
      };
    });
    const totalPts = Math.round(items.reduce((s, d) => s + d.pts, 0) * 100) / 100;
    const totalTasks = items.reduce((s, d) => s + d.tasks, 0);
    const activeDays = items.filter((d) => d.pts > 0 || d.tasks > 0).length;
    const peakPts = items.reduce((mx, d) => Math.max(mx, d.pts), 0);
    const avgPerActiveDay = activeDays > 0 ? Math.round((totalPts / activeDays) * 10) / 10 : 0;
    return { items, totalPts, totalTasks, activeDays, peakPts, avgPerActiveDay };
  }, [activeGraphMonth, dayPts, kpi?.targets?.workingDaysMode, today]);

  const canDelete = (e: HoEntry) => selfMode && e.staffId === me?.staffId && e.day >= addDaysYmd(today, -backDays);

  // ── daily entry ──
  const formQty = useMemo(() => activeTasks.reduce((s, t) => s + (qtys[t.code] || 0), 0), [activeTasks, qtys]);
  const formPts = useMemo(() => activeTasks.reduce((s, t) => s + (qtys[t.code] || 0) * taskPts(t.code, day), 0), [activeTasks, qtys, taskPts, day]);
  const alreadyThatDay = useMemo(() => entries.filter((e) => e.staffId === staffId && e.day === day), [entries, staffId, day]);
  const setQty = (code: string, v: number) => setQtys((m) => ({ ...m, [code]: Math.max(0, Math.min(MAX_QTY, Math.round(Number.isFinite(v) ? v : 0))) }));
  const dayOk = !!day && day <= today && day >= addDaysYmd(today, -backDays);
  const canSave = selfMode && !!staffId && dayOk && formQty > 0 && !saving;

  const saveDaily = async () => {
    if (!canSave) return;
    setSaving(true);
    const list = activeTasks.filter((t) => (qtys[t.code] || 0) > 0);
    const trimmedNote = note.trim();
    const done: string[] = [], failed: string[] = [];
    for (const t of list) {
      try {
        await addHoEntry({ staffId, code: t.code, date: day, qty: qtys[t.code], note: trimmedNote }, { silentSync: true });
        done.push(t.code);
        if (selfMode && staffId === me?.staffId) {
          const add = { day, pts: (qtys[t.code] || 0) * taskPts(t.code, day), tasks: qtys[t.code] || 0, at: Date.now() };
          setPendingAdj((l) => [...l, add]);
        }
      } catch (err) {
        failed.push(`${t.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    setQtys((m) => { const n = { ...m }; done.forEach((c) => { delete n[c]; }); return n; });   // what failed stays, to save again
    if (!failed.length) setNote('');
    if (done.length) {
      lastLocalMutationRef.current = Date.now();
      emitPortalSync(['ho', 'kpi', 'audit'], { broadcast: true });   // (12 Dec 2026) 'audit': Audit Trail shows the new record at once   // (9 Dec 2026) 'ho', not 'mv': no Merchant Visit reload in every portal
      try { setEntries(await fetchHoEntries(LOAD_DAYS, true)); } catch { /* the next refresh shows them */ }
      void loadKpi(true, true);                                     // (12 Dec 2026) own change: points calculated now
      triggerToast(`Saved (${fmtDay(day)}): ${done.length} task${done.length === 1 ? '' : 's'}. KPI Performance updated.`);
    }
    if (failed.length) triggerToast(`Not saved: ${failed.join(' · ')}`);
    setSaving(false);
  };

  // ── recorded tasks ──
  const filtered = useMemo(() => {
    const from = range === 'today' ? today : range === '7' ? addDaysYmd(today, -6) : '';
    const s = q.trim().toLowerCase();
    return entries.filter((e) => (!from || e.day >= from)
      && e.staffId === me?.staffId
      && (!s || `${e.staffName} ${e.staffId} ${e.task} ${e.note} ${e.recordedBy}`.toLowerCase().includes(s)));
  }, [entries, range, q, today, me]);
  useEffect(() => { setShown(ROWS_STEP); }, [range, q]);
  const filteredQty = useMemo(() => filtered.reduce((s, e) => s + e.qty, 0), [filtered]);
  const filteredPts = useMemo(() => filtered.reduce((s, e) => s + e.qty * taskPts(e.code, e.day), 0), [filtered, taskPts]);

  const remove = async (e: HoEntry) => {
    if (!window.confirm(`Delete ${e.task} × ${e.qty} of ${e.staffName} (${fmtDay(e.day)})?\n\nIt is removed from KPI Performance.`)) return;
    setDelBusy(e.batch);
    try {
      await deleteHoEntry(e.batch);
      setEntries((list) => list.filter((x) => x.batch !== e.batch));
      emitPortalSync(['audit'], { broadcast: true });   // (12 Dec 2026) Audit Trail shows the delete at once
      setPendingAdj((list) => [...list, { day: e.day, pts: -e.qty * taskPts(e.code, e.day), tasks: -e.qty, at: Date.now() }]);
      void loadKpi(true, true);                                     // (12 Dec 2026) own change: points calculated now
      triggerToast('Entry deleted. Your points are updated; KPI Performance follows within a minute or two.');
    } catch (x) {
      triggerToast(`Not deleted: ${x instanceof Error ? x.message : String(x)}`);
    } finally {
      setDelBusy(null);
    }
  };

  const exportCsv = () => {
    downloadCsv(`back-office-kpi-${today}`, ['Date', 'Staff ID', 'Staff', 'Task', 'Qty', 'Points', 'Note', 'Recorded by'],
      filtered.map((e) => [e.day, e.staffId, e.staffName, e.task, e.qty, num(e.qty * taskPts(e.code, e.day)), e.note, e.recordedBy]));
  };

  // My recorded tasks (Phnom Penh: in the right column; Regional: full width under the entry card, taller list)
  const recordedTasks = (
              <section className={`${CARD} p-5 sm:p-6 min-w-0`} data-bo-entries>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-[#1e5b88]" aria-hidden />My recorded tasks
          </h2>
          <p className="text-[11.5px] text-slate-500 mt-0.5 tabular-nums">
            {filtered.length} entr{filtered.length === 1 ? 'y' : 'ies'} · {num(filteredQty)} tasks · {num(filteredPts)} pts · delete within {backDays}d
          </p>
        </div>
        <button type="button" onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs cursor-pointer disabled:opacity-45">
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" aria-hidden />CSV
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <select value={range} onChange={(e) => setRange(e.target.value as Range)} aria-label="Period"
          className="px-2.5 py-1.5 text-[12px] rounded-lg border border-slate-200 bg-white text-slate-800 shrink-0 outline-none focus:border-[#1e5b88]">
          {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
        <label className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search task, note…" aria-label="Search recorded tasks"
            className="w-full pl-8 pr-2.5 py-1.5 text-[12px] rounded-lg border border-slate-200 bg-white outline-none focus:border-[#1e5b88]" />
        </label>
      </div>

      <div className={`mt-3 overflow-x-auto overflow-y-auto ${IS_REGIONAL ? 'max-h-[640px]' : 'max-h-[340px]'}`}>
        <table className={`w-full text-left border-collapse ${IS_REGIONAL ? 'text-[13px]' : 'text-[12px]'}`}>
          <thead className="sticky top-0 z-10 bg-white">
            <tr className="text-[10.5px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-2 font-semibold whitespace-nowrap">Date</th>
              <th className="py-2 px-2 font-semibold">Task</th>
              <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">Qty</th>
              <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">Pts</th>
              <th className="py-2 pl-1 w-7" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.slice(0, shown).map((e) => (
              <tr key={e.batch} data-bo-entry={e.batch} className="hover:bg-slate-50/70">
                <td className="py-2 pr-2 tabular-nums text-slate-600 whitespace-nowrap">{fmtDay(e.day)}</td>
                <td className="py-2 px-2 text-slate-800 min-w-0">
                  <div className="font-medium leading-snug">{e.task}</div>
                  {e.note && <div className={`text-[11px] text-slate-400 truncate ${IS_REGIONAL ? 'max-w-[640px]' : 'max-w-[200px]'}`} title={e.note}>{e.note}</div>}
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-slate-700 whitespace-nowrap">{e.qty}</td>
                <td className="py-2 px-2 text-right tabular-nums font-semibold text-slate-800 whitespace-nowrap" data-bo-entry-pts>{num(e.qty * taskPts(e.code, e.day))}</td>
                <td className="py-2 pl-1 text-right">
                  <button type="button" onClick={() => void remove(e)} disabled={delBusy === e.batch || !canDelete(e)} aria-label={`Delete ${e.task} of ${e.staffName}`}
                    title={canDelete(e) ? 'Delete' : `Older than ${backDays} days: locked`}
                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400">
                    {delBusy === e.batch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                </td>
              </tr>
            ))}
            {!filtered.length && (
              <tr><td colSpan={5} className="py-6 text-center text-[12px] text-slate-500">{loading ? 'Loading…' : 'No task recorded in this period.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {filtered.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + ROWS_STEP)}
          className="mt-2.5 text-xs font-semibold text-[#1e5b88] hover:underline cursor-pointer">Show {Math.min(ROWS_STEP, filtered.length - shown)} more</button>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-5 sm:gap-6 apple-tab-panel" aria-label="My Daily KPI" data-bo-kpi>
      {/* header */}
      <section className="relative overflow-hidden rounded-2xl px-5 py-4 border shadow-[0_1px_3px_rgba(15,23,42,0.04)] bg-gradient-to-b from-slate-50/95 to-slate-100/75 border-slate-200/85 text-slate-900 silk-lift">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0 max-w-3xl">
            <div
              className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center bg-white border border-slate-200/90 shadow-2xs text-[#002F4A]"
              aria-hidden
            >
              <Briefcase className="w-[18px] h-[18px]" strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="text-lg sm:text-xl font-bold tracking-[-0.02em] text-slate-900 leading-tight">
                  My Daily KPI
                  {selfMode && <span className="text-slate-400 font-medium text-sm sm:text-[15px] tracking-normal"> · {me!.name}</span>}
                </h1>
                {selfMode && (
                  <span data-bo-region={myRegion} className="sr-only">
                    {HO_REGION_LABEL[myRegion]} — Your user type: {HO_REGION_LABEL[myRegion]} Back Office tasks only
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            <button type="button" onClick={() => { void load(true, false); void loadKpi(true, true); }} disabled={refreshing || starting} aria-label="Refresh My Daily KPI"
              className={`${BTN2} bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] border-[#c3e0da] disabled:cursor-wait`}>
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing || starting ? 'animate-spin' : ''}`} aria-hidden />{refreshing || starting ? 'Refreshing…' : 'Refresh'}
            </button>
            {onOpenKpiPerformance && (
              <button type="button" onClick={onOpenKpiPerformance} className={`${BTN2} bg-white hover:bg-slate-50 text-[#002F4A] border-slate-200`} data-bo-open-kpi>
                <Trophy className="w-3.5 h-3.5 text-[#1e5b88]" aria-hidden />See results in KPI Performance
              </button>
            )}
          </div>
        </div>
      </section>

      {err && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 text-rose-800 p-3.5 flex items-center gap-2 text-xs font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />{err}
        </div>
      )}

      {me && !me.inKpi && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 p-3.5 flex items-start gap-2 text-xs font-semibold" data-bo-not-kpi>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-px" aria-hidden />
          <span>Your Staff ID ({me.staffId}) is not in the KPI staff list yet, so your tasks do not show in KPI Performance. Ask Admin HQ to add you (Staff Directory → KPI role).</span>
        </div>
      )}

      {selfMode && (
        <section className={`${CARD} p-5 sm:p-6 silk-lift`} data-bo-points aria-label="My KPI points">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2"><Trophy className="w-4 h-4 text-[#1e5b88]" aria-hidden />My KPI points</h2>
            <span className="text-[11.5px] text-slate-500" data-bo-points-note>
              {kpiBusy && !kpi ? 'Loading…' : kpiErr && !kpi ? 'Points could not be read now – tap Refresh.' : <>All your KPI tasks (app and portal) · same figures as KPI Performance{kpiAt ? ` · ${new Date(kpiAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}{kpiBusy ? ' · updating…' : ''}</>}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { id: 'today', label: 'Today', v: todayPts, t: dailyTarget, tl: 'Daily target' },
              { id: 'month', label: 'This month', v: monthPts, t: monthlyTarget, tl: 'Monthly target' },
            ].map((x) => {
              const p = pct(x.v.pts, x.t);
              return (
                <div key={x.id} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4" data-bo-pts={x.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">{x.label}</span>
                    <span className="text-[11.5px] text-slate-500 tabular-nums">{num(x.v.tasks)} task{x.v.tasks === 1 ? '' : 's'}</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[28px] leading-none font-semibold text-slate-900 tabular-nums" data-bo-pts-value>{num(x.v.pts)}</span>
                    <span className="text-[13px] text-slate-500">pts</span>
                  </div>
                  {x.t > 0 ? (
                    <>
                      <div className="mt-3 h-2 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={`${x.label}: ${p}% of the ${x.tl.toLowerCase()}`}>
                        <div className={`h-full rounded-full ${p >= 100 ? 'bg-emerald-500' : 'bg-[#1e5b88]'}`} style={{ width: `${Math.min(100, p)}%` }} />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-slate-600">
                        <span className="inline-flex items-center gap-1"><Target className="w-3 h-3" aria-hidden />{x.tl}: {num(x.t)} pts</span>
                        <span className={`font-semibold tabular-nums ${p >= 100 ? 'text-emerald-700' : 'text-slate-700'}`} data-bo-pts-pct>{p}%</span>
                      </div>
                    </>
                  ) : <p className="mt-3 text-[11.5px] text-slate-500">No target set.</p>}
                </div>
              );
            })}
          </div>

          {/* Individual Daily / Monthly Performance Graph */}
          <div className="mt-4 pt-4 border-t border-slate-100" data-bo-perf-graph>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-slate-800 flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-[#1e5b88]" aria-hidden />
                    {graphMode === 'daily' ? `Daily Performance · ${fmtMonth(activeGraphMonth)}` : `Monthly Performance · ${monthlyAchievement.year}`}
                  </span>
                  <span className="text-[11.5px] text-slate-500 tabular-nums">
                    {graphMode === 'daily'
                      ? `${num(dailyGraphData.totalPts)} pts · ${num(dailyGraphData.totalTasks)} tasks · ${dailyGraphData.activeDays} active day${dailyGraphData.activeDays === 1 ? '' : 's'}${dailyGraphData.activeDays > 0 ? ` (avg ${num(dailyGraphData.avgPerActiveDay)}/d)` : ''}`
                      : `${num(monthlyAchievement.totalPts)} pts · ${num(monthlyAchievement.totalTasks)} tasks (${monthlyAchievement.totalPct}% of year target)`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {graphMode === 'daily' ? (
                  availableGraphMonths.length > 1 && (() => {
                    const mIdx = availableGraphMonths.indexOf(activeGraphMonth);
                    const canPrev = mIdx > 0;
                    const canNext = mIdx >= 0 && mIdx < availableGraphMonths.length - 1;
                    return (
                      <div className="inline-flex items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-50 px-1 py-0.5 text-[11px] font-semibold text-slate-700">
                        <button
                          type="button"
                          disabled={!canPrev}
                          onClick={() => { if (canPrev) { setGraphMonth(availableGraphMonths[mIdx - 1]); setHoveredBarIdx(null); } }}
                          className="p-1 rounded-full hover:bg-white disabled:opacity-35 cursor-pointer disabled:cursor-default transition"
                          aria-label="Previous month"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-1.5 tabular-nums">{fmtMonth(activeGraphMonth)}</span>
                        <button
                          type="button"
                          disabled={!canNext}
                          onClick={() => { if (canNext) { setGraphMonth(availableGraphMonths[mIdx + 1]); setHoveredBarIdx(null); } }}
                          className="p-1 rounded-full hover:bg-white disabled:opacity-35 cursor-pointer disabled:cursor-default transition"
                          aria-label="Next month"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })()
                ) : (
                  availableMonthlyYears.length > 1 && (() => {
                    const yIdx = availableMonthlyYears.indexOf(monthlyAchievement.year);
                    const canPrev = yIdx > 0;
                    const canNext = yIdx >= 0 && yIdx < availableMonthlyYears.length - 1;
                    return (
                      <div className="inline-flex items-center gap-0.5 rounded-full border border-slate-200/90 bg-slate-50 px-1 py-0.5 text-[11px] font-semibold text-slate-700">
                        <button
                          type="button"
                          disabled={!canPrev}
                          onClick={() => { if (canPrev) { setMonthlyYear(availableMonthlyYears[yIdx - 1]); setHoveredBarIdx(null); } }}
                          className="p-1 rounded-full hover:bg-white disabled:opacity-35 cursor-pointer disabled:cursor-default transition"
                          aria-label="Previous year"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-1.5 tabular-nums">{monthlyAchievement.year}</span>
                        <button
                          type="button"
                          disabled={!canNext}
                          onClick={() => { if (canNext) { setMonthlyYear(availableMonthlyYears[yIdx + 1]); setHoveredBarIdx(null); } }}
                          className="p-1 rounded-full hover:bg-white disabled:opacity-35 cursor-pointer disabled:cursor-default transition"
                          aria-label="Next year"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })()
                )}
                <div className="inline-flex items-center rounded-full border border-slate-200/90 bg-slate-100/80 p-0.5 text-[11px] font-semibold" role="tablist" aria-label="My performance graph view">
                  {(['daily', 'monthly'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={graphMode === mode}
                      onClick={() => { setGraphMode(mode); setHoveredBarIdx(null); }}
                      className={`px-2.5 py-1 rounded-full cursor-pointer transition ${
                        graphMode === mode ? 'bg-white text-[#002F4A] shadow-2xs' : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {mode === 'daily' ? 'Daily' : 'Monthly'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="relative" onMouseLeave={() => setHoveredBarIdx(null)}>
              <MeasuredChart height={204}>
                {(width) => {
                  const H = 204;
                  const padL = 36;
                  const padR = 14;
                  const padT = 24;
                  const padB = 26;
                  const plotW = Math.max(120, width - padL - padR);
                  const plotH = H - padT - padB;

                  const bars = graphMode === 'daily'
                    ? dailyGraphData.items.map((d) => ({
                        key: d.iso,
                        label: d.dd,
                        fullLabel: `${d.dayOfWeek}, ${fmtDay(d.iso)}`,
                        pts: d.pts,
                        tasks: d.tasks,
                        target: graphDayTarget,
                        isCurrent: d.isToday,
                        isWeekend: d.isWeekend,
                        isHoliday: d.isHoliday,
                        holidayName: d.holidayName,
                      }))
                    : monthlyAchievement.rows.map((r) => ({
                        key: r.month,
                        label: r.label.slice(0, 3),
                        fullLabel: r.label,
                        pts: Math.round(r.pts * 100) / 100,
                        tasks: r.tasks,
                        target: r.target,
                        isCurrent: r.isCurrent,
                        isWeekend: false,
                        isHoliday: false,
                        holidayName: null as string | null,
                      }));

                  const n = Math.max(1, bars.length);
                  const targetRef = graphMode === 'daily' ? graphDayTarget : monthlyTarget;
                  // (1 Jan 2027) round steps: 0, 20, 40, 60, 80, 100 for a daily target up to 100, more steps only for a taller bar
                  const maxPts = Math.max(...bars.map((b) => b.pts), targetRef, 10);
                  const mag = Math.pow(10, Math.floor(Math.log10(maxPts / 8)));
                  const yStep = Math.max(1, ([1, 2, 5, 10].find((m) => m * mag >= maxPts / 8) || 10) * mag);
                  const yTop = Math.ceil(maxPts / yStep) * yStep;
                  // the number on a weekend or holiday bar needs room below the day's label
                  const yMax = bars.some((b) => (b.isWeekend || b.isHoliday) && b.pts > yTop * 0.93) ? yTop + yStep : yTop;
                  const yFor = (v: number) => padT + plotH - (Math.max(0, v) / yMax) * plotH;
                  const slotW = plotW / n;
                  const barW = Math.max(6, Math.min(graphMode === 'daily' ? 16 : 30, slotW * 0.56));
                  const ticks = Array.from({ length: Math.round(yMax / yStep) + 1 }, (_, i) => i * yStep);
                  const targetTagY = yFor(targetRef) - 15 < padT ? yFor(targetRef) + 2 : yFor(targetRef) - 15;   // below the line when it is the top one

                  // Merge consecutive weekend days into single soft bands
                  const bands: Array<{ start: number; end: number; kind: 'wknd' | 'hol' }> = [];
                  if (graphMode === 'daily') {
                    let i = 0;
                    while (i < bars.length) {
                      if (bars[i].isHoliday) {
                        bands.push({ start: i, end: i, kind: 'hol' });
                        i += 1;
                      } else if (bars[i].isWeekend) {
                        const start = i;
                        while (i + 1 < bars.length && bars[i + 1].isWeekend && !bars[i + 1].isHoliday) i += 1;
                        bands.push({ start, end: i, kind: 'wknd' });
                        i += 1;
                      } else {
                        i += 1;
                      }
                    }
                  }

                  const hovered = hoveredBarIdx !== null && hoveredBarIdx >= 0 && hoveredBarIdx < bars.length ? bars[hoveredBarIdx] : null;
                  const hoveredX = hoveredBarIdx !== null ? padL + (hoveredBarIdx + 0.5) * slotW : 0;

                  return (
                    <div className="relative select-none" style={{ width, height: H }}>
                      <svg width={width} height={H} role="img" aria-label={graphMode === 'daily' ? `My daily KPI points for ${fmtMonth(activeGraphMonth)}` : `My monthly KPI points for ${monthlyAchievement.year}`}>
                        <defs>
                          <linearGradient id="bo-bar-navy" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#0C4F7C" />
                            <stop offset="100%" stopColor="#3b82b6" />
                          </linearGradient>
                          <linearGradient id="bo-bar-teal" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#0D9488" />
                            <stop offset="100%" stopColor="#2dd4bf" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal gridlines & Y ticks */}
                        {ticks.map((tv, ti) => {
                          const y = yFor(tv);
                          return (
                            <g key={`${tv}-${ti}`}>
                              <line x1={padL} y1={y} x2={padL + plotW} y2={y} stroke={tv === 0 ? '#cbd5e1' : '#e2e8f0'} strokeDasharray={tv === 0 ? undefined : '3 3'} strokeWidth={1} />
                              <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="#64748b" className="tabular-nums">
                                {tv >= 1000 ? `${(tv / 1000).toFixed(tv % 1000 === 0 ? 0 : 1)}k` : tv}
                              </text>
                            </g>
                          );
                        })}

                        {/* Weekend & Holiday bands */}
                        {bands.map((bd) => {
                          const x0 = padL + bd.start * slotW + 1;
                          const bw = (bd.end - bd.start + 1) * slotW - 2;
                          const isHol = bd.kind === 'hol';
                          return (
                            <g key={`${bd.kind}-${bd.start}`}>
                              <rect
                                x={x0}
                                y={padT}
                                width={Math.max(4, bw)}
                                height={plotH}
                                rx={3}
                                fill={isHol ? '#fff7ed' : '#f1f5f9'}
                                fillOpacity={isHol ? 0.85 : 0.72}
                                stroke={isHol ? '#fdba74' : '#e2e8f0'}
                                strokeDasharray={isHol ? '3 2' : undefined}
                                strokeWidth={1}
                              />
                              {bw >= 16 && (
                                <text
                                  x={x0 + bw / 2}
                                  y={padT - 5}
                                  textAnchor="middle"
                                  fontSize="9"
                                  fontWeight="600"
                                  fill={isHol ? '#c2410c' : '#94a3b8'}
                                >
                                  {isHol ? 'Holiday' : 'Weekend'}
                                </text>
                              )}
                            </g>
                          );
                        })}

                        {/* Target dashed line */}
                        {targetRef > 0 && targetRef <= yMax && (
                          <g>
                            <line
                              x1={padL}
                              y1={yFor(targetRef)}
                              x2={padL + plotW}
                              y2={yFor(targetRef)}
                              stroke="#0D9488"
                              strokeDasharray="5 4"
                              strokeWidth={1.25}
                              opacity={0.75}
                            />
                            <rect
                              x={padL + plotW - 64}
                              y={targetTagY}
                              width={62}
                              height={14}
                              rx={4}
                              fill="#f0fdfa"
                              stroke="#99f6e4"
                              strokeWidth={0.8}
                            />
                            <text
                              x={padL + plotW - 33}
                              y={targetTagY + 9.5}
                              textAnchor="middle"
                              fontSize="9"
                              fontWeight="700"
                              fill="#0f766e"
                            >
                              Target {num(targetRef)}
                            </text>
                          </g>
                        )}

                        {/* Bars + hover hit areas + X labels */}
                        {bars.map((b, idx) => {
                          const cx = padL + (idx + 0.5) * slotW;
                          const bx = cx - barW / 2;
                          const by = yFor(b.pts);
                          const bh = Math.max(0, padT + plotH - by);
                          const metTarget = b.target > 0 && b.pts >= b.target;
                          const isHov = hoveredBarIdx === idx;
                          return (
                            <g
                              key={b.key}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredBarIdx(idx)}
                            >
                              <rect
                                x={padL + idx * slotW}
                                y={padT}
                                width={slotW}
                                height={plotH + padB}
                                fill={isHov ? '#e0f2fe' : 'transparent'}
                                fillOpacity={isHov ? 0.35 : 0}
                                rx={3}
                              />
                              {b.pts > 0 && (
                                <>
                                  <rect
                                    x={bx}
                                    y={by}
                                    width={barW}
                                    height={Math.max(2, bh)}
                                    rx={Math.min(4, barW / 2)}
                                    fill={metTarget ? 'url(#bo-bar-teal)' : 'url(#bo-bar-navy)'}
                                    opacity={hoveredBarIdx !== null && !isHov ? 0.65 : 1}
                                  />
                                  {(slotW >= 22 || isHov) && (
                                    <text
                                      x={cx}
                                      y={Math.max(10, by - 4)}
                                      textAnchor="middle"
                                      fontSize="9.5"
                                      fontWeight="700"
                                      fill={metTarget ? '#0f766e' : '#0f172a'}
                                      className="tabular-nums"
                                    >
                                      {b.pts >= 1000 ? `${(b.pts / 1000).toFixed(1)}k` : num(b.pts)}
                                    </text>
                                  )}
                                </>
                              )}
                              <text
                                x={cx}
                                y={H - 8}
                                textAnchor="middle"
                                fontSize="10"
                                fontWeight={b.isCurrent || isHov ? '700' : '500'}
                                fill={b.isHoliday ? '#c2410c' : b.isCurrent ? '#002F4A' : isHov ? '#0f172a' : '#64748b'}
                                className="tabular-nums"
                              >
                                {b.label}
                              </text>
                            </g>
                          );
                        })}
                      </svg>

                      {hovered && (
                        <div
                          className="pointer-events-none absolute top-1 z-20 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-xs px-3 py-2 shadow-md text-[11.5px] tabular-nums"
                          style={{
                            left: Math.min(Math.max(8, hoveredX - 88), Math.max(8, width - 196)),
                            minWidth: 176,
                          }}
                        >
                          <div className="font-semibold text-slate-900">{hovered.fullLabel}</div>
                          {hovered.holidayName && (
                            <div className="text-[10.5px] font-medium text-amber-700 mt-0.5">{hovered.holidayName}</div>
                          )}
                          <div className="mt-1 flex items-center justify-between gap-3 text-slate-600">
                            <span>Points</span>
                            <span className="font-bold text-[#002F4A]">{num(hovered.pts)} pts</span>
                          </div>
                          <div className="flex items-center justify-between gap-3 text-slate-600">
                            <span>Tasks</span>
                            <span className="font-semibold text-slate-800">{num(hovered.tasks)}</span>
                          </div>
                          {hovered.target > 0 && (
                            <div className="mt-0.5 pt-1 border-t border-slate-100 flex items-center justify-between gap-3 text-slate-500">
                              <span>Target ({num(hovered.target)})</span>
                              <span className={`font-bold ${pct(hovered.pts, hovered.target) >= 100 ? 'text-emerald-700' : 'text-slate-700'}`}>
                                {pct(hovered.pts, hovered.target)}%
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }}
              </MeasuredChart>
            </div>
          </div>
        </section>
      )}

      {selfMode && (
      <div className={`grid grid-cols-1 xl:grid-cols-12 gap-5 silk-lift ${IS_REGIONAL ? 'items-stretch' : 'items-start'}`}>
        {/* daily entry */}
        <section ref={formRef} className={`${CARD} xl:col-span-7 p-5 sm:p-6 scroll-mt-4 ${IS_REGIONAL ? 'flex flex-col' : ''}`} data-bo-form>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#1e5b88]" aria-hidden />
                Daily entry
                {activeTasks.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 tabular-nums">
                    {activeTasks.length} tasks
                  </span>
                )}
              </h2>
              <p className="text-[12px] text-slate-500 mt-0.5">Choose the date, enter how many of each task, then save.</p>
            </div>
            {enteredTaskCount > 0 && (
              <button
                type="button"
                onClick={() => setShowEnteredOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition ${
                  showEnteredOnly
                    ? 'bg-[#eaf4f2] text-[#1d5c55] border-[#c3e0da]'
                    : 'bg-[#f3f8fc] text-[#1e5b88] border-[#cde0ef] hover:bg-[#e5f1fa]'
                }`}
              >
                <span>Entered ({enteredTaskCount})</span>
              </button>
            )}
          </div>

          {loading && !tasks.length && !err ? (
            <div className="py-10 flex items-center justify-center text-xs text-slate-500 gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading…</div>
          ) : err && !tasks.length ? (
            <p className="mt-4 text-[13px] text-slate-600">My Daily KPI could not be opened (see the message above).</p>
          ) : activeTasks.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-[13px] text-slate-700" data-bo-no-tasks>
              <p className="font-semibold text-slate-900">No {IS_REGIONAL ? '' : `${HO_REGION_LABEL[myRegion]} `}Back Office task to record yet.</p>
              <p className="mt-1">
                {role === 'SUPER_ADMIN' ? 'Add them' : 'Super Admin adds them'} in Settings → KPI Points &amp; Rules → <b className="text-slate-900">Add KPI Task</b>, with <b className="text-slate-900">Back Office task</b> ticked{IS_REGIONAL ? '' : <>, on the <b className="text-slate-900">{HO_REGION_LABEL[myRegion]}</b> tab</>} (name, category and points).
                They then appear here.
              </p>
              {onOpenKpiSettings && role === 'SUPER_ADMIN' && (
                <button type="button" onClick={onOpenKpiSettings} className={`${BTN2} mt-3 bg-white hover:bg-slate-100 text-slate-800 border-slate-300`} data-bo-open-settings>
                  <Settings className="w-3.5 h-3.5 text-slate-600" aria-hidden />Open KPI Points &amp; Rules
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="text-[12px] font-medium text-slate-600">Staff
                  <div className={`${INPUT} bg-slate-50 text-slate-700`} data-bo-self>{me!.name} ({me!.staffId})</div>
                </div>
                <label className="text-[12px] font-medium text-slate-600">Date
                  <input type="date" className={INPUT} value={day} min={addDaysYmd(today, -backDays)} max={today}
                    onChange={(e) => setDay(e.target.value)} data-bo-date />
                </label>
              </div>
              {!dayOk && <p className="mt-1.5 text-[11.5px] text-amber-700">Date: today or up to {backDays} days back.</p>}

              <div className="mt-3 relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
                <input
                  type="text"
                  value={taskQ}
                  onChange={(e) => setTaskQ(e.target.value)}
                  placeholder="Search tasks…"
                  aria-label="Search daily entry tasks"
                  data-bo-task-search
                  className="w-full pl-8 pr-20 py-2 text-[13px] rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#1e5b88] focus:ring-2 focus:ring-[#1e5b88]/10"
                />
                {taskQ.trim() && (
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    <span className="text-[11px] font-medium text-slate-400 tabular-nums">{visibleTasks.length}/{activeTasks.length}</span>
                    <button
                      type="button"
                      onClick={() => setTaskQ('')}
                      aria-label="Clear task search"
                      title="Clear search"
                      className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden />
                    </button>
                  </div>
                )}
              </div>

              {taskCategories.length > 1 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTaskCat('ALL')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition ${
                      taskCat === 'ALL'
                        ? 'bg-[#eaf4f2] text-[#1d5c55] border-[#c3e0da]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    All ({activeTasks.length})
                  </button>
                  {taskCategories.map(([cat, count]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTaskCat(cat)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition ${
                        taskCat === cat
                          ? 'bg-[#eaf4f2] text-[#1d5c55] border-[#c3e0da]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cat} ({count})
                    </button>
                  ))}
                </div>
              )}

              <div className={IS_REGIONAL ? 'relative mt-3 flex-1 min-h-[520px]' : ''}>
              <div className={IS_REGIONAL ? 'absolute inset-0 rounded-2xl border border-slate-200 overflow-x-auto overflow-y-auto' : 'mt-3 rounded-2xl border border-slate-200 overflow-x-auto overflow-y-auto max-h-[460px]'} data-bo-tasks>
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs shadow-[0_1px_0_0_rgb(226,232,240)]">
                    <tr className="text-[10.5px] uppercase tracking-wider text-slate-500">
                      <th className="py-2 px-3 w-12 text-center font-semibold">No.</th>
                      <th className="py-2 px-2.5 font-semibold">Task</th>
                      <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">Points</th>
                      <th className="py-2 pl-2 pr-3.5 w-[132px] text-center font-semibold whitespace-nowrap">Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleTasks.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-[12.5px] text-slate-500">
                          No tasks match your current filter.{' '}
                          <button
                            type="button"
                            onClick={() => { setTaskQ(''); setTaskCat('ALL'); setShowEnteredOnly(false); }}
                            className="font-semibold text-[#1e5b88] hover:underline cursor-pointer"
                          >
                            Reset filters
                          </button>
                        </td>
                      </tr>
                    ) : visibleTasks.map(({ t, num: rowNum }) => {
                      const v = qtys[t.code] || 0;
                      const unit = taskPts(t.code, day);
                      return (
                        <tr key={t.code} className={v ? 'bg-[#f5faf9]' : 'hover:bg-slate-50/60'} data-bo-task={t.code}>
                          <td className="py-1.5 px-3 text-center text-xs font-medium text-slate-400 tabular-nums whitespace-nowrap">{rowNum}</td>
                          <td className="py-1.5 px-2.5 text-[13px] font-medium text-slate-900 leading-snug">{t.name}</td>
                          <td className="py-1.5 px-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11.5px] font-medium tabular-nums ${
                                v ? 'bg-[#eaf4f2] text-[#1d5c55]' : 'text-slate-600'
                              }`}
                              data-bo-task-pts
                            >
                              {num(unit)} pts each{v ? ` · ${num(v * unit)} pts` : ''}
                            </span>
                          </td>
                          <td className="py-1.5 pl-2 pr-3.5 whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              <button type="button" onClick={() => setQty(t.code, v - 1)} disabled={!v} aria-label={`Less ${t.name}`}
                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"><Minus className="w-3.5 h-3.5" /></button>
                              <input type="number" inputMode="numeric" min={0} max={MAX_QTY} value={v || ''} placeholder="0" aria-label={`Quantity of ${t.name}`}
                                onChange={(e) => setQty(t.code, Number(e.target.value))}
                                className="w-11 h-7 rounded-lg border border-slate-200 bg-white text-center text-[13px] tabular-nums outline-none focus:border-[#1e5b88]" />
                              <button type="button" onClick={() => setQty(t.code, v + 1)} disabled={v >= MAX_QTY} aria-label={`More ${t.name}`}
                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"><Plus className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </div>

              <label className="block mt-3 text-[12px] font-medium text-slate-600">Note (optional)
                <input type="text" maxLength={300} className={INPUT} value={note} placeholder="What was done" onChange={(e) => setNote(e.target.value)} data-bo-note />
              </label>

              {staffId && alreadyThatDay.length > 0 && (
                <p className="mt-3 text-[11.5px] text-slate-600 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2" data-bo-already>
                  Already recorded on {fmtDay(day)}: {[...alreadyThatDay.reduce((m, e) => m.set(e.task, (m.get(e.task) || 0) + e.qty), new Map<string, number>())].map(([t, n]) => `${t} × ${n}`).join(', ')}. New tasks are added to these.
                </p>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-[12.5px] text-slate-600" data-bo-total>
                    {formQty ? <><b className="text-slate-900 tabular-nums">{num(formQty)}</b> task{formQty === 1 ? '' : 's'} to save · <b className="text-slate-900 tabular-nums" data-bo-form-pts>{num(formPts)}</b> pts</> : 'No task entered'}
                  </span>
                  {formQty > 0 && (
                    <button
                      type="button"
                      onClick={() => { setQtys({}); setShowEnteredOnly(false); }}
                      className="text-[11.5px] font-semibold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button type="button" onClick={() => void saveDaily()} disabled={!canSave} data-bo-save
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-semibold border bg-[#eaf4f2] text-[#1d5c55] border-[#c3e0da] hover:bg-[#d5eae6] hover:text-[#144741] hover:border-[#9fd0c7] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save daily tasks
                </button>
              </div>
            </>
          )}
        </section>

        {/* Right column: My last days + Monthly KPI Achievement */}
        <div className="xl:col-span-5 flex flex-col gap-5 min-w-0">
          <section className={`${CARD} p-5 sm:p-6 min-w-0`} data-bo-mydays>
            <h2 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2"><CalendarDays className="w-4 h-4 text-[#1e5b88]" aria-hidden />My last days</h2>
            <p className="text-[12px] text-slate-500 mt-0.5">Points of each day (all your KPI tasks). Tap a day to record or add tasks for it.</p>
            <ul className="mt-3 divide-y divide-slate-100">
              {myDays.map((d) => (
                <li key={d.day}>
                  <button type="button" onClick={() => { setDay(d.day); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} data-bo-myday={d.day}
                    className={`w-full flex items-center gap-2.5 py-2 px-1.5 text-left rounded-lg cursor-pointer hover:bg-slate-50 ${day === d.day ? 'bg-[#f3f8fc]' : ''}`}>
                    {d.qty > 0 || (dayPts.get(d.day)?.pts || 0) > 0
                      ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-label="Recorded" />
                      : <CircleDashed className="w-4 h-4 text-slate-400 shrink-0" aria-label="Nothing recorded" />}
                    <span className="flex-1 text-[13px] text-slate-900">{d.day === today ? 'Today' : fmtDay(d.day)}</span>
                    {(() => {
                      const dp = dayPts.get(d.day);
                      const pts = dp?.pts || 0, n = Math.max(dp?.tasks || 0, d.qty);
                      return (
                        <span className={`text-[12px] tabular-nums ${pts > 0 || n > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`} data-bo-myday-pts>
                          {pts > 0 || n > 0 ? `${num(pts)} pts · ${num(n)} task${n === 1 ? '' : 's'}` : 'Nothing yet'}
                        </span>
                      );
                    })()}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className={`${CARD} p-5 sm:p-6 min-w-0`} data-bo-monthly aria-label="Monthly KPI Achievement">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#1e5b88]" aria-hidden />Monthly KPI Achievement
              </h2>
              {availableMonthlyYears.length > 1 ? (
                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1 py-0.5 text-[11.5px] font-semibold text-slate-700">
                  <button
                    type="button"
                    aria-label="Previous year"
                    disabled={availableMonthlyYears.indexOf(monthlyYear) <= 0}
                    onClick={() => {
                      const idx = availableMonthlyYears.indexOf(monthlyYear);
                      if (idx > 0) setMonthlyYear(availableMonthlyYears[idx - 1]);
                    }}
                    className="p-0.5 rounded hover:bg-slate-200/70 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1.5 tabular-nums">Jan – Dec {monthlyAchievement.year}</span>
                  <button
                    type="button"
                    aria-label="Next year"
                    disabled={availableMonthlyYears.indexOf(monthlyYear) >= availableMonthlyYears.length - 1}
                    onClick={() => {
                      const idx = availableMonthlyYears.indexOf(monthlyYear);
                      if (idx >= 0 && idx < availableMonthlyYears.length - 1) setMonthlyYear(availableMonthlyYears[idx + 1]);
                    }}
                    className="p-0.5 rounded hover:bg-slate-200/70 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <span className="text-[11.5px] font-medium text-slate-500 tabular-nums">Jan – Dec {monthlyAchievement.year}</span>
              )}
            </div>
            <p className="text-[12px] text-slate-500 mt-0.5">All months ({monthlyAchievement.year}) — points vs. target across all your KPI tasks.</p>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[12.5px] border-collapse">
                <thead>
                  <tr className="text-[10.5px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-2 font-semibold">Month</th>
                    <th className="py-2 px-2 text-right font-semibold">Tasks</th>
                    <th className="py-2 px-2 text-right font-semibold">Points</th>
                    <th className="py-2 px-2 text-right font-semibold">Target</th>
                    <th className="py-2 pl-2 text-right font-semibold">Achievement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyAchievement.rows.map((r) => (
                    <tr key={r.month} className={r.isCurrent ? 'bg-[#f3f8fc]/70' : r.isFuture ? 'opacity-50' : ''}>
                      <td className="py-2 pr-2 whitespace-nowrap font-medium text-slate-900">
                        <span>{r.label}</span>
                        {r.isCurrent && (
                          <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-sky-100 text-[#1e5b88]">Now</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-slate-600">{r.isFuture ? '—' : num(r.tasks)}</td>
                      <td className="py-2 px-2 text-right tabular-nums font-semibold text-slate-900">{r.isFuture ? '—' : num(r.pts)}</td>
                      <td className="py-2 px-2 text-right tabular-nums text-slate-500">{r.target > 0 ? num(r.target) : '—'}</td>
                      <td className="py-2 pl-2 text-right whitespace-nowrap">
                        {!r.isFuture && r.target > 0 ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="hidden sm:block w-14 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${r.pct >= 100 ? 'bg-emerald-500' : r.pct > 0 ? 'bg-[#1e5b88]' : 'bg-slate-300'}`}
                                style={{ width: `${Math.min(100, r.pct)}%` }}
                              />
                            </div>
                            <span className={`inline-flex items-center justify-end min-w-[40px] text-[12px] font-semibold tabular-nums ${
                              r.pct >= 100 ? 'text-emerald-700' : r.pct > 0 ? 'text-[#1e5b88]' : 'text-slate-400'
                            }`}>
                              {r.pct}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold text-slate-900">
                    <td className="py-2.5 pr-2 text-[12px]">{monthlyAchievement.year} Total</td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-[12px]">{num(monthlyAchievement.totalTasks)}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-[12px]">{num(monthlyAchievement.totalPts)}</td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-[12px] text-slate-600">{monthlyAchievement.totalTarget > 0 ? num(monthlyAchievement.totalTarget) : '—'}</td>
                    <td className="py-2.5 pl-2 text-right tabular-nums text-[12px]">
                      {monthlyAchievement.totalTarget > 0 ? (
                        <span className={monthlyAchievement.totalPct >= 100 ? 'text-emerald-700' : monthlyAchievement.totalPct >= 70 ? 'text-[#1e5b88]' : 'text-slate-700'}>
                          {monthlyAchievement.totalPct}%
                        </span>
                      ) : '—'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {!IS_REGIONAL && recordedTasks}
        </div>

      </div>
      )}
      {selfMode && IS_REGIONAL && recordedTasks}

      {starting && (
        <div className="flex flex-col gap-5 silk-lift" aria-busy="true" aria-label="Loading My Daily KPI">
          <div className={`${CARD} p-5 sm:p-6`}>
            <div className="skeleton h-4 w-36 rounded" />
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="skeleton h-3 w-20 rounded" />
                <div className="skeleton h-7 w-28 rounded" />
                <div className="skeleton h-2 w-full rounded-full" />
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="skeleton h-3 w-24 rounded" />
                <div className="skeleton h-7 w-32 rounded" />
                <div className="skeleton h-2 w-full rounded-full" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className={`${CARD} xl:col-span-7 p-5 sm:p-6 space-y-3`}>
              <div className="skeleton h-4 w-32 rounded" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="skeleton h-10 rounded-xl" />
                <div className="skeleton h-10 rounded-xl" />
              </div>
              <div className="skeleton h-9 w-full rounded-xl" />
              <div className="space-y-2 pt-1">
                {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-10 w-full rounded-lg" />)}
              </div>
            </div>
            <div className={`${CARD} xl:col-span-5 p-5 sm:p-6 space-y-2.5`}>
              <div className="skeleton h-4 w-32 rounded" />
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-8 w-full rounded-lg" />)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
