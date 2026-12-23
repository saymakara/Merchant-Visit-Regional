/**
 * (2 Dec 2026) Staff Directory -> Merchant Visit Staff: the Staff tab of the Merchant Visit app (Phnom Penh AND Regional),
 * mirrored in the portal. KPI Performance and the Dashboard count every staff member of this list.
 * "Sync from Merchant Visit" asks the app to send its Staff tab now (its 5-minute timer does it; this page follows).
 * The app also sends it by itself whenever the Staff tab changes. No portal sign-in is created for these staff.
 * (3 Dec 2026) KPI Grade: each Regional staff member's grade (A / B / C, named in Settings -> KPI -> Regional),
 * set here by a Super Admin; no grade = the default grade.
 * (3 Dec 2026) KPI Role (Branch Staff / HO Support / Management, Team lead) and the Telegram handle are set here (Admin):
 * this list is the KPI staff list. Staff accounts are portal sign-in only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Building2, CheckCircle2, ChevronDown, Loader2, MapPin, Pencil, RefreshCw, Search, Smartphone, Trash2, UserCheck } from 'lucide-react';
import { deleteMvStaff, fetchMvStaff, mvBranchCode, requestMvStaffSync, useMvStaff, type MvStaff } from '../services/mvStaffService';
import {
  fetchFastKpiSettings, getCachedKpiSettings, kpiOwnGradeId, setKpiStaffGradesOnServer,
  type KpiGradeId, type KpiRegionalGrades,
} from '../services/kpiService';
import { onPortalSync } from '../utils/portalSync';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import { KPI_LEVEL_LABEL } from '../utils/kpiManagementUtils';
import { KpiRoleBadges, LEVEL_RANK, MvKpiRoleDialog, TelegramTag, useKpiRoles } from './MvKpiRole';
import { GRADE_TONE } from '../utils/kpiGrades';
import {
  PillMotion,
  CAPSULE_TRACK_COMPACT_CLS,
  CAPSULE_PILL_CLS,
  CAPSULE_BTN_ACTIVE_CLS,
  CAPSULE_BTN_INACTIVE_CLS,
  CAPSULE_COUNT_ACTIVE_CLS,
  CAPSULE_COUNT_INACTIVE_CLS,
} from './PillMotion';
import { SPRING_TAB_PILL } from '../utils/animationRules';
import { usePager } from '../utils/usePager';
import { Pager } from './Pager';
import { useSort, SortTh } from '../utils/sort';
import { ExportCsvButton } from './ExportCsvButton';
import { downloadCsv } from '../utils/exportCsv';
import { todayPP } from '../utils/time';
import type { Branch } from '../types';
import { IS_REGIONAL } from '../lib/edition';

type RegionTab = 'ALL' | 'Phnom Penh' | 'Regional' | 'Special Shift';
type GradeFilter = 'ALL' | KpiGradeId | 'NONE';
/** (10 Dec 2026) the Regional portal has Regional staff only: every staff member there is Regional (no region split) */
const isRegionalMv = (s: { region: string }): boolean => IS_REGIONAL || s.region === 'Regional';
const POLL_MS = 20_000;
const WAIT_MS = 8 * 60_000;

const fmtWhen = (iso: string | null): string => {
  if (!iso) return 'never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Phnom_Penh', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const branchKeyOf = (s: MvStaff) => mvBranchCode(s) || s.branchText.trim();

export const MvStaffSection: React.FC<{
  isAdmin: boolean;
  /** (3 Dec 2026) Super Admin: may set the KPI grade of Regional staff */
  isSuperAdmin?: boolean;
  branches: Branch[];
  portalEmpIds: Set<string>;
  triggerToast: (m: string) => void;
  quickJump?: { seq: number; target: 'kpi_staff' | 'kpi_branch' | 'mv_staff'; query: string; branchId?: string } | null;
}> = ({ isAdmin, isSuperAdmin = false, branches, portalEmpIds, triggerToast, quickJump }) => {
  const data = useMvStaff();
  // (23 Dec 2026) the list and its counts follow by themselves: a branch added, another person's change, the app's sync
  useAutoRefresh(() => { void fetchMvStaff(true).catch(() => undefined); });
  useEffect(() => onPortalSync(['branches', 'staff'], (changed, info) => {
    if (changed.has('branches') || !info.local) void fetchMvStaff(true).catch(() => undefined);
  }), []);
  const [region, setRegion] = useState<RegionTab>('ALL');
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('ALL');
  // (3 Dec 2026) Regional KPI grades (null: the SQL of 3 Dec 2026 is not run - no KPI Grade column)
  const [grades, setGrades] = useState<KpiRegionalGrades | null>(() => getCachedKpiSettings()?.targets?.regionalGrades || null);
  const [gradeBusy, setGradeBusy] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    const load = (force = false) => {
      void fetchFastKpiSettings(force).then((d) => { if (alive) setGrades(d?.targets?.regionalGrades || null); }).catch(() => undefined);
    };
    load();
    const off = onPortalSync('kpicfg', (_changed, info) => {
      if (!alive) return;
      if (!info.local) {
        load(true);
        return;
      }
      setGrades(getCachedKpiSettings()?.targets?.regionalGrades || null);
    });
    return () => { alive = false; off(); };
  }, []);
  const gradeName = useCallback((id: KpiGradeId) => grades?.grades.find((g) => g.id === id)?.name || `Grade ${id}`, [grades]);
  const gradeIdOf = useCallback((s: MvStaff): KpiGradeId | 'NONE' => kpiOwnGradeId(grades, s.staffId) || 'NONE', [grades]);
  // (3 Dec 2026) KPI Role + Telegram (moved here from Staff accounts)
  const { levelOf, teamLeadOf, kpiErr, loadTeamLeads } = useKpiRoles(isAdmin, triggerToast);
  const [editing, setEditing] = useState<MvStaff | null>(null);
  const [q, setQ] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');             // (23 Dec 2026) branch drop-down beside the search
  const sectionRef = useRef<HTMLElement | null>(null);
  const lastJumpSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!quickJump || quickJump.target !== 'mv_staff' || quickJump.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = quickJump.seq;
    setGradeFilter('ALL');
    setBranchFilter('ALL');
    setQ(quickJump.query);
    window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [quickJump]);
  const [showRemoved, setShowRemoved] = useState(false);
  const [waiting, setWaiting] = useState<string | null>(null);         // requested_at we wait for
  const [err, setErr] = useState('');
  const pollRef = useRef<number | null>(null);
  // (4 Dec 2026) delete staff from this list (Admin) - KPI history kept; staff still in the app's Staff tab come back
  const [deleting, setDeleting] = useState<Set<string>>(new Set());
  const removeStaff = useCallback(async (list: MvStaff[]) => {
    if (!list.length) return;
    const live = list.filter((s) => s.inSheet).length;
    const who = list.length === 1 ? `${list[0].name || list[0].staffId} (${list[0].staffId})` : `${list.length} staff`;
    const msg = `Delete ${who} from Merchant Visit Staff?\n\nTheir KPI history is kept (their tasks stay under their Staff ID).`
      + (live ? `\n\n${live === 1 && list.length === 1 ? 'This staff member is' : `${live} of them are`} still in the Merchant Visit app's Staff tab and will come back with the next sync. Remove them in the app first (or set Active = No).` : '');
    if (!window.confirm(msg)) return;
    const ids = list.map((s) => s.staffId);
    setDeleting((prev) => new Set([...prev, ...ids]));
    try {
      const r = await deleteMvStaff(ids);
      triggerToast(`${r.deleted} staff deleted from Merchant Visit Staff.` + (r.stillInApp ? ` ${r.stillInApp} still in the app's Staff tab: they come back with the next sync.` : ''));
    } catch (e) {
      triggerToast(`Not deleted: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setDeleting((prev) => { const n = new Set(prev); ids.forEach((x) => n.delete(x)); return n; });
    }
  }, [triggerToast]);

  const branchName = useMemo(() => {
    const m = new Map<string, string>();
    branches.forEach((b) => m.set(String(b.id), b.name));
    return m;
  }, [branches]);

  const all = useMemo(() => data?.staff || [], [data]);
  const counts = useMemo(() => {
    const live = all.filter((s) => s.inSheet);
    return {
      all: live.length,
      // Regional: the same list as Branch Codes and the page footer
      branches: IS_REGIONAL ? branches.length : new Set(live.map(branchKeyOf).filter(Boolean)).size,
      pp: live.filter((s) => s.region === 'Phnom Penh' && levelOf(s.staffId) !== 'SPECIAL_SHIFT').length,
      reg: live.filter(isRegionalMv).length,
      ss: live.filter((s) => levelOf(s.staffId) === 'SPECIAL_SHIFT').length,
      removed: all.length - live.length,
    };
  }, [all, levelOf, branches]);
  const gradesOn = !!grades && counts.reg + (showRemoved ? counts.removed : 0) > 0;

  const regionRows = useMemo(() => {
    return all.filter((s) => {
      if (!showRemoved && !s.inSheet) return false;
      const isSS = levelOf(s.staffId) === 'SPECIAL_SHIFT';
      if (region === 'Special Shift' && !isSS) return false;
      if (region === 'Phnom Penh' && (s.region !== 'Phnom Penh' || isSS)) return false;
      if (region === 'Regional' && s.region !== 'Regional') return false;
      return true;
    });
  }, [all, region, showRemoved, levelOf]);

  // Branches of the staff in the list, by branch code, with their staff count (a chosen branch stays in the list)
  const branchOptions = useMemo(() => {
    const m = new Map<string, { key: string; label: string; n: number }>();
    if (IS_REGIONAL) for (const b of branches) m.set(String(b.id), { key: String(b.id), label: `${b.id} ${b.name}`, n: 0 });
    for (const s of all) {
      const key = branchKeyOf(s);
      if (!key || m.has(key)) continue;
      const name = branchName.get(s.branchId) || (s.branchId ? s.branchText.replace(/^\s*\d+\s*-\s*/, '') : s.branchText);
      m.set(key, { key, label: s.branchId ? `${s.branchId} ${name}`.trim() : name, n: 0 });
    }
    for (const s of regionRows) { const o = m.get(branchKeyOf(s)); if (o) o.n += 1; }
    const listed = new Set(IS_REGIONAL ? branches.map((b) => String(b.id)) : []);   // a branch without staff shows (0)
    return [...m.values()].filter((o) => o.n > 0 || o.key === branchFilter || listed.has(o.key))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [all, regionRows, branchName, branchFilter, branches]);

  const regionFiltered = useMemo(
    () => (branchFilter === 'ALL' ? regionRows : regionRows.filter((s) => branchKeyOf(s) === branchFilter)),
    [regionRows, branchFilter]);

  const gradeCounts = useMemo(() => {
    const c: Record<'ALL' | KpiGradeId | 'NONE', number> = { ALL: 0, A: 0, B: 0, C: 0, D: 0, NONE: 0 };
    if (!gradesOn) return c;
    for (const s of regionFiltered) {
      if (!isRegionalMv(s)) continue;
      c.ALL += 1;
      c[gradeIdOf(s)] += 1;
    }
    return c;
  }, [regionFiltered, gradesOn, gradeIdOf]);

  const matched = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return regionFiltered.filter((s) => {
      if (gradesOn && gradeFilter !== 'ALL') {
        if (!isRegionalMv(s) || gradeIdOf(s) !== gradeFilter) return false;
      }
      if (!qq) return true;
      const kpiRole = KPI_LEVEL_LABEL[levelOf(s.staffId)] + (teamLeadOf(s.staffId) ? (IS_REGIONAL ? ' regional report' : ' team lead') : '');
      const ownG = gradeIdOf(s);
      const gradeTxt = gradesOn && isRegionalMv(s)
        ? (ownG === 'NONE' ? `default ${gradeName(grades?.defaultGrade || 'A')}` : `${ownG} ${gradeName(ownG)}`)
        : '';
      return `${s.staffId} ${s.name} ${s.branchText} ${s.branchId} ${branchName.get(s.branchId) || ''} ${s.supervisor} ${s.region} ${kpiRole} ${gradeTxt} ${s.telegram ? '@' + s.telegram : ''}`.toLowerCase().includes(qq);
    });
  }, [regionFiltered, q, branchName, levelOf, teamLeadOf, gradesOn, gradeFilter, gradeIdOf, gradeName, grades?.defaultGrade]);

  const { sorted, sort, toggle } = useSort<MvStaff>(matched, {
    id: (s) => s.staffId,
    name: (s) => s.name,
    branch: (s) => branchName.get(s.branchId) || s.branchText,
    region: (s) => s.region,
    grade: (s) => (isRegionalMv(s) ? (gradeIdOf(s) === 'NONE' ? 'Z' : gradeIdOf(s)) : '~'),
    // Management first, then Team leads, then frontline staff
    kpi: (s) => LEVEL_RANK[levelOf(s.staffId)] * 2 + (teamLeadOf(s.staffId) ? 0 : 1),
    status: (s) => (s.inSheet ? (s.active ? 'Active' : 'Inactive') : 'Removed'),
  });
  const pg = usePager(sorted.length, [q, region, showRemoved, gradeFilter, branchFilter]);

  // (3 Dec 2026) set the grade of one or more Regional staff (null: back to the default grade)
  const setGrade = useCallback(async (ids: string[], g: KpiGradeId | null) => {
    if (!ids.length) return;
    setGradeBusy((prev) => new Set([...prev, ...ids]));
    try {
      const t = await setKpiStaffGradesOnServer(ids, g);
      setGrades(t.regionalGrades || null);
      const nextDefault = t.regionalGrades?.defaultGrade || grades?.defaultGrade || 'A';
      const who = ids.length === 1 ? (all.find((s) => s.staffId === ids[0])?.name || ids[0]) : `${ids.length} staff`;
      triggerToast(g ? `KPI grade: ${who} → ${g} · ${gradeName(g)}` : `KPI grade: ${who} → default grade (${gradeName(nextDefault)})`);
    } catch (e) {
      triggerToast(`Could not set the KPI grade: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setGradeBusy((prev) => { const n = new Set(prev); ids.forEach((id) => n.delete(id)); return n; });
    }
  }, [all, gradeName, grades?.defaultGrade, triggerToast]);

  const stopPoll = () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
  };
  useEffect(() => stopPoll, []);

  // waiting for the app: the list is read again every 20 s until it has been sent after the request
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    stopPoll();
    pollRef.current = window.setInterval(() => {
      void fetchMvStaff(true).then((d) => {
        const last = d.state.lastSyncAt ? Date.parse(d.state.lastSyncAt) : 0;
        if (last && last >= Date.parse(waiting)) {
          stopPoll();
          setWaiting(null);
          const r = d.state.lastResult || {};
          triggerToast(`Merchant Visit staff synced: ${d.state.lastCount ?? d.staff.length} staff${IS_REGIONAL ? '' : ` (${d.state.lastRegional ?? 0} Regional)`} · ${r.added ?? 0} new, ${r.changed ?? 0} changed, ${r.removed ?? 0} removed`);
        } else if (Date.now() - started > WAIT_MS) {
          stopPoll();
          setWaiting(null);
          setErr('The Merchant Visit app has not answered yet. It needs version 4.12.1 or later (it sends the Staff tab on its 5-minute timer). In the Merchant Visit Sheet, use the menu Portal > "Send staff list to the portal now" to send it at once.');
        }
      }).catch(() => undefined);
    }, POLL_MS);
    return stopPoll;
  }, [waiting, triggerToast]);

  const onSync = useCallback(async () => {
    setErr('');
    try {
      const st = await requestMvStaffSync();
      setWaiting(st.requestedAt || new Date().toISOString());
      triggerToast('Sync requested: the Merchant Visit app sends its Staff tab within 5 minutes.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [triggerToast]);

  const onExportCsv = useCallback(async (): Promise<number> => {
    if (!sorted.length) return 0;
    const tag = (region === 'ALL' ? '' : `-${region.toLowerCase().replace(/\s+/g, '-')}`)
      + (branchFilter === 'ALL' ? '' : `-${branchFilter.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
    const headers = [
      'No.', 'Staff ID', 'Name', 'Telegram', 'Branch ID', 'Branch', ...(IS_REGIONAL ? [] : ['Region']),
      ...(gradesOn ? ['KPI Grade'] : []),
      'KPI Role', IS_REGIONAL ? 'Regional Report (branches)' : 'Team Lead', 'Access', 'Portal Sign-In', 'Status',
    ];
    const rows = sorted.map((s, idx) => {
      const branchLabel = branchName.get(s.branchId) || (s.branchId ? s.branchText.replace(/^\s*\d+\s*-\s*/, '') : s.branchText) || '';
      const ownGrade = gradeIdOf(s);
      const gradeLabel = !isRegionalMv(s)
        ? ''
        : ownGrade === 'NONE'
          ? `Default · ${gradeName(grades?.defaultGrade || 'A')}`
          : gradeName(ownGrade);
      const tl = teamLeadOf(s.staffId);
      const tlLabel = tl ? `${tl.branchIds.join(', ')}${tl.memberIds.length ? ` (+${tl.memberIds.length} staff)` : ''}${tl.active ? '' : ' [Off]'}` : '';
      const access = [s.manager ? 'Management' : '', s.zoneLead ? 'Zone-Lead' : '', s.branchReport ? 'Branch report' : ''].filter(Boolean).join(' · ') || 'Staff';
      const portal = portalEmpIds.has(s.staffId.toLowerCase()) ? 'Yes' : 'No';
      const status = !s.inSheet ? 'Removed' : s.active ? 'Active' : 'Inactive';
      return [
        idx + 1,
        s.staffId,
        s.name || '',
        s.telegram ? `@${s.telegram}` : '',
        s.branchId || '',
        branchLabel,
        ...(IS_REGIONAL ? [] : [s.region]),
        ...(gradesOn ? [gradeLabel] : []),
        KPI_LEVEL_LABEL[levelOf(s.staffId)],
        tlLabel,
        access,
        portal,
        status,
      ];
    });
    downloadCsv(`merchant-visit-staff${tag}-${todayPP()}`, headers, rows);
    return rows.length;
  }, [sorted, region, gradesOn, branchName, gradeIdOf, gradeName, grades?.defaultGrade, teamLeadOf, portalEmpIds, levelOf, branchFilter]);

  const tabs: Array<{ id: RegionTab; label: string; n: number }> = IS_REGIONAL
    ? []                                                            // (10 Dec 2026) Regional portal: one region, no tabs
    : [
      { id: 'ALL', label: 'All', n: counts.all },
      { id: 'Phnom Penh', label: 'Phnom Penh', n: counts.pp },
      { id: 'Regional', label: 'Regional', n: counts.reg },
      { id: 'Special Shift', label: 'Special Shift', n: counts.ss },
    ];

  return (
    <section ref={sectionRef} className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden" aria-label="Merchant Visit staff" data-mv-staff>
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#1e5b88]" aria-hidden />
            Merchant Visit Staff
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums whitespace-nowrap">{counts.all} staff</span>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums whitespace-nowrap" data-mv-branch-count>{counts.branches} {counts.branches === 1 ? 'branch' : 'branches'}</span>
          </h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            {IS_REGIONAL ? 'Synced field staff for KPI & Telegram.' : 'Synced field staff (Phnom Penh & Regional) for KPI & Telegram.'}
            {' '}Last sync: <strong className="font-semibold text-slate-700" data-mv-staff-last>{fmtWhen(data?.state.lastSyncAt || null)}</strong>
            {data?.state.lastPollAt && (
              <span data-mv-staff-checkin>
                {' '}· Check-in: <strong className="font-semibold text-slate-700">{fmtWhen(data.state.lastPollAt)}</strong>
                {data.state.lastPoll?.version ? ` (${data.state.lastPoll.version.split(' ')[0]})` : ''}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <ExportCsvButton
            onExport={onExportCsv}
            toast={triggerToast}
            title="Export the filtered Merchant Visit Staff list to CSV"
          />
          {isAdmin && (
            <button
              type="button"
              onClick={onSync}
              disabled={!!waiting || data?.ready === false}
              data-mv-staff-sync
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-[#c3e0da] bg-[#eaf4f2] text-[#1d5c55] hover:bg-[#d5eae6] disabled:opacity-60 cursor-pointer"
            >
              {waiting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              {waiting ? 'Waiting for the app…' : 'Sync from Merchant Visit'}
            </button>
          )}
        </div>
      </div>

      {data?.ready === false && (
        <div className="mx-5 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          The Merchant Visit staff list is not set up yet: run the SQL of 2 Dec 2026 (20261202_01_regional_staff_and_kpi.sql), then press Sync.
        </div>
      )}
      {waiting && (
        <div className="mx-5 mt-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800" role="status">
          Sync requested at {fmtWhen(waiting)}. The app sends its Staff tab on its 5-minute timer; this list updates by itself.
        </div>
      )}
      {err && <div className="mx-5 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">{err}</div>}
      {/* (03 Dec 2026) the app's own check-in (4.12.1+): a problem it reported, or no check-in at all */}
      {isAdmin && data?.ready !== false && data?.state.lastPoll?.error && (
        <div className="mx-5 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert" data-mv-staff-app-error>
          The Merchant Visit app reported a problem at {fmtWhen(data.state.lastPollAt)}: {data.state.lastPoll.error}
        </div>
      )}
      {isAdmin && !waiting && !err && data?.ready !== false && !data?.state.lastSyncAt && data?.state.requestedAt
        && Date.now() - Date.parse(data.state.requestedAt) > 10 * 60_000 && (
        <div className="mx-5 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status" data-mv-staff-never>
          Sync was requested at {fmtWhen(data.state.requestedAt)}, but the Merchant Visit app has never sent its Staff tab
          {data.state.lastPollAt ? '.' : ', and it has never checked in.'}
          {' '}Install Merchant Visit <strong>4.12.1</strong> (Code.gs only), then in the Merchant Visit Sheet use the menu
          Portal &gt; <strong>Send staff list to the portal now</strong>: it sends the list at once, or shows why it cannot.
        </div>
      )}

      <div className="px-5 py-3 flex flex-wrap items-center gap-2">
        {tabs.length > 0 && <div className={`${CAPSULE_TRACK_COMPACT_CLS} text-xs`} role="tablist" aria-label="Merchant Visit staff region">
          {tabs.map((t) => {
            const on = region === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setRegion(t.id)}
                className={`relative px-3 py-1 rounded-full inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  on ? CAPSULE_BTN_ACTIVE_CLS : CAPSULE_BTN_INACTIVE_CLS
                }`}
              >
                {on && (
                  <PillMotion
                    layoutId="mv-staff-region-pill"
                    aria-hidden
                    className={CAPSULE_PILL_CLS}
                    transition={SPRING_TAB_PILL}
                  />
                )}
                {t.id !== 'ALL' && (
                  <MapPin
                    className={`relative z-10 w-3 h-3 shrink-0 ${t.id === 'Regional' ? 'text-amber-500' : t.id === 'Special Shift' ? 'text-teal-600' : 'text-sky-600'}`}
                    aria-hidden
                  />
                )}
                <span className="relative z-10">{t.label}</span>
                <span
                  className={`relative z-10 font-figure tabular-nums text-[10.5px] px-1.5 py-0.2 rounded-full transition-colors ${
                    on ? CAPSULE_COUNT_ACTIVE_CLS : CAPSULE_COUNT_INACTIVE_CLS
                  }`}
                >
                  {t.n}
                </span>
              </button>
            );
          })}
        </div>}
        <div className="relative flex-1 min-w-[180px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={gradesOn ? 'Search ID, name, branch, grade, KPI role…' : 'Search ID, name, branch, KPI role…'}
            aria-label="Search Merchant Visit staff"
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-[#1e5b88]"
          />
        </div>
        <div className="relative inline-flex items-center max-w-full">
          <Building2 className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden />
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            aria-label="Filter by branch"
            data-mv-branch-filter
            className={`appearance-none w-[220px] max-w-full truncate pl-8 pr-7 py-1.5 text-xs rounded-xl border outline-none cursor-pointer focus:border-[#1e5b88] ${
              branchFilter === 'ALL' ? 'border-slate-200 bg-white text-slate-600' : 'border-[#155484]/35 bg-sky-50/70 text-[#155484] font-medium'
            }`}
          >
            <option value="ALL">All branches ({IS_REGIONAL ? counts.branches : branchOptions.length})</option>
            {branchOptions.map((o) => <option key={o.key} value={o.key}>{o.label} ({o.n})</option>)}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" aria-hidden />
        </div>
        {gradesOn && grades && (
          <div className="inline-flex flex-wrap items-center gap-1" role="group" aria-label="Filter by KPI grade" data-mv-grade-filter>
            <button
              type="button"
              onClick={() => setGradeFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border cursor-pointer transition-colors ${
                gradeFilter === 'ALL'
                  ? 'bg-[#002F4A] text-white border-[#002F4A]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              All <span className="tabular-nums opacity-75 ml-0.5">{gradeCounts.ALL}</span>
            </button>
            {grades.grades.map((g) => {
              const on = gradeFilter === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGradeFilter(on ? 'ALL' : g.id)}
                  title={`${g.name} (${g.staffDailyTarget} pts/day · ${g.staffMonthlyTarget} pts/mo)`}
                  data-mv-grade-filter-btn={g.id}
                  className={`px-2 py-1 rounded-lg text-[11.5px] font-semibold border cursor-pointer transition-colors ${
                    on
                      ? `${GRADE_TONE[g.id].active} border-transparent`
                      : `bg-white ${GRADE_TONE[g.id].text} border-slate-200 hover:bg-slate-50`
                  }`}
                >
                  {g.id} <span className="tabular-nums opacity-75 font-medium ml-0.5">{gradeCounts[g.id]}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setGradeFilter(gradeFilter === 'NONE' ? 'ALL' : 'NONE')}
              title={`Staff using the default grade (${gradeName(grades.defaultGrade)})`}
              data-mv-grade-filter-btn="NONE"
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border cursor-pointer transition-colors ${
                gradeFilter === 'NONE'
                  ? 'bg-slate-700 text-white border-slate-700'
                  : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Default <span className="tabular-nums opacity-75 ml-0.5">{gradeCounts.NONE}</span>
            </button>
          </div>
        )}
        {counts.removed > 0 && (
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
            <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} />
            Show removed ({counts.removed})
          </label>
        )}
        {isAdmin && showRemoved && counts.removed > 0 && (
          <button type="button" data-mv-delete-removed disabled={deleting.size > 0}
            onClick={() => void removeStaff(all.filter((s) => !s.inSheet))}
            title="Delete every staff member no longer in the Merchant Visit app (their KPI history is kept)"
            className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 cursor-pointer disabled:opacity-50">
            <Trash2 className="w-3.5 h-3.5" aria-hidden />Delete all removed ({counts.removed})
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className={`w-full text-left border-collapse ${gradesOn ? 'min-w-[1120px]' : 'min-w-[950px]'} text-[12.5px]`}>
          <thead>
            <tr className="bg-[#002F4A] text-white text-[11px] font-medium uppercase tracking-wider">
              <th className="px-3 py-2.5 w-12 text-center">No.</th>
              <SortTh k="id" sort={sort} onSort={toggle} className="px-3 py-2.5">Staff ID</SortTh>
              <SortTh k="name" sort={sort} onSort={toggle} className="px-3 py-2.5">Name</SortTh>
              <SortTh k="branch" sort={sort} onSort={toggle} className="px-3 py-2.5">Branch</SortTh>
              {!IS_REGIONAL && <SortTh k="region" sort={sort} onSort={toggle} className="px-3 py-2.5">Region</SortTh>}
              {gradesOn && <SortTh k="grade" sort={sort} onSort={toggle} className="px-3 py-2.5">KPI Grade</SortTh>}
              <SortTh k="kpi" sort={sort} onSort={toggle} className="px-3 py-2.5">KPI Role</SortTh>
              <th className="px-3 py-2.5">Access</th>
              <th className="px-3 py-2.5">Portal sign-in</th>
              <SortTh k="status" sort={sort} onSort={toggle} className="px-3 py-2.5">Status</SortTh>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sorted.slice(pg.start, pg.drawEnd).map((s, i) => (
              <tr key={s.staffId} className={`hover:bg-slate-50/70 ${s.inSheet ? '' : 'opacity-55'}`} data-mv-staff-row={s.staffId}>
                <td className="px-3 py-2 text-center font-figure tabular-nums text-slate-400" data-mv-staff-no>{pg.start + i + 1}</td>
                <td className="px-3 py-2 font-figure tabular-nums text-slate-700">{s.staffId}</td>
                <td className="px-3 py-2 text-slate-900">
                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{s.name || '—'}</span>
                    {s.telegram && <TelegramTag handle={s.telegram} />}
                  </span>
                </td>
                <td className="px-3 py-2 text-slate-700">
                  {s.branchId ? <span className="tabular-nums text-slate-500 mr-1">{s.branchId}</span> : null}
                  {branchName.get(s.branchId) || (s.branchId ? s.branchText.replace(/^\s*\d+\s*-\s*/, '') : s.branchText) || '—'}
                </td>
                {!IS_REGIONAL && (
                  <td className="px-3 py-2">
                    <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border ${
                      s.region === 'Regional' ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-sky-50 text-sky-700 border-sky-200'
                    }`}>
                      <MapPin className="w-3 h-3" aria-hidden />{s.region}
                    </span>
                  </td>
                )}
                {gradesOn && (
                  <td className="px-3 py-2 whitespace-nowrap" data-mv-grade-cell={s.staffId}>
                    {!isRegionalMv(s) ? (
                      <span className="text-slate-300" title="Phnom Penh staff use the Phnom Penh target">—</span>
                    ) : (() => {
                      const own = gradeIdOf(s);
                      const busy = gradeBusy.has(s.staffId);
                      if (isSuperAdmin && s.inSheet) {
                        return (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="inline-flex rounded-lg border border-slate-200 overflow-hidden" role="radiogroup" aria-label={`KPI grade of ${s.name || s.staffId}`}>
                              {(grades?.grades || []).map((g) => {
                                const id = g.id;
                                const on = own === id;
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    role="radio"
                                    aria-checked={on}
                                    disabled={busy}
                                    data-mv-grade-pick={`${s.staffId}-${id}`}
                                    onClick={() => void setGrade([s.staffId], on ? null : id)}
                                    title={on ? `${gradeName(id)} · click again to clear (the default grade applies)` : gradeName(id)}
                                    className={`w-7 py-0.5 text-[11px] font-bold cursor-pointer border-r last:border-r-0 border-slate-200 transition-colors disabled:cursor-wait ${on ? GRADE_TONE[id].active : 'bg-white text-slate-500 hover:bg-slate-50'}`}
                                  >
                                    {id}
                                  </button>
                                );
                              })}
                            </span>
                            {busy
                              ? <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" aria-hidden />
                              : <span className={`text-[11px] truncate max-w-[160px] ${own === 'NONE' ? 'text-slate-400' : GRADE_TONE[own].text}`} data-mv-grade-name={s.staffId}>
                                  {own === 'NONE' ? `Default · ${gradeName(grades!.defaultGrade)}` : gradeName(own)}
                                </span>}
                          </span>
                        );
                      }
                      return own === 'NONE' ? (
                        <span className="text-[11px] text-slate-400" data-mv-grade-name={s.staffId}>Default · {gradeName(grades!.defaultGrade)}</span>
                      ) : (
                        <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${GRADE_TONE[own].soft} ${GRADE_TONE[own].text}`} data-mv-grade-name={s.staffId}>
                          <span className={`w-4 h-4 rounded text-[10px] flex items-center justify-center ${GRADE_TONE[own].badge}`}>{own}</span>
                          {gradeName(own)}
                        </span>
                      );
                    })()}
                  </td>
                )}
                <td className="px-3 py-2" data-kpi-role-cell={s.staffId}>
                  <span className="inline-flex items-center gap-1.5">
                    <KpiRoleBadges level={levelOf(s.staffId)} teamLead={teamLeadOf(s.staffId)} />
                    {isAdmin && s.inSheet && (
                      <button type="button" onClick={() => setEditing(s)} data-mv-kpi-edit={s.staffId}
                        title={`Edit the KPI role, Telegram handle and Branch report of ${s.name || s.staffId}`} aria-label={`Edit KPI role of ${s.name || s.staffId}`}
                        className="p-1 rounded-md text-slate-400 hover:text-[#002F4A] hover:bg-slate-100 cursor-pointer">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2 text-[11.5px] text-slate-600">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span>{[s.manager ? 'Management' : '', s.zoneLead ? 'Zone-Lead' : ''].filter(Boolean).join(' · ') || 'Staff'}</span>
                    {s.branchReport && (
                      <span title="Can export the Performance Report of the whole branch in the Merchant Visit app" data-mv-branch-report={s.staffId}
                        className="px-1.5 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-800 text-[10.5px] font-semibold whitespace-nowrap">
                        Branch report
                      </span>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2 text-[11.5px]">
                  {portalEmpIds.has(s.staffId.toLowerCase())
                    ? <span className="inline-flex items-center gap-1 text-emerald-700"><UserCheck className="w-3.5 h-3.5" aria-hidden />Yes</span>
                    : <span className="text-slate-400">No</span>}
                </td>
                <td className="px-3 py-2 text-[11.5px]">
                  <span className="inline-flex items-center gap-1.5">
                    {!s.inSheet
                      ? <span className="text-slate-500">Removed from the Staff tab</span>
                      : s.active
                        ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden />Active</span>
                        : <span className="text-amber-700">Inactive</span>}
                    {isAdmin && (
                      <button type="button" onClick={() => void removeStaff([s])} disabled={deleting.has(s.staffId)} data-mv-staff-delete={s.staffId}
                        title={`Delete ${s.name || s.staffId} from this list (KPI history kept)`} aria-label={`Delete ${s.name || s.staffId}`}
                        className="p-1 rounded-md text-slate-300 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:cursor-wait">
                        {deleting.has(s.staffId) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={(gradesOn ? 10 : 9) - (IS_REGIONAL ? 1 : 0)} className="px-3 py-8 text-center text-xs text-slate-500">
                  {all.length === 0 ? 'No Merchant Visit staff yet. Press "Sync from Merchant Visit".' : 'No staff match these filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-2.5"><Pager pg={pg} label="staff" /></div>
      {editing && (
        <MvKpiRoleDialog
          staff={editing}
          level={levelOf(editing.staffId)}
          teamLead={teamLeadOf(editing.staffId)}
          branches={branches}
          kpiErr={kpiErr}
          onClose={() => setEditing(null)}
          onSaved={(m) => { setEditing(null); triggerToast(m); }}
          reloadTeamLeads={loadTeamLeads}
        />
      )}
    </section>
  );
};
