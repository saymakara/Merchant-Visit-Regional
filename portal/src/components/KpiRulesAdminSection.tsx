import React, { memo, useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSort, SortTh, type SortState } from '../utils/sort';
import { backOfficeLabel, compareKpiRules, kpiSubCategory, matrixCategory, shortRuleDescription, standardSubCategory } from '../utils/kpiGroups';
import {
  Settings2,
  Target,
  Calendar,
  ShieldCheck,
  Save,
  Plus,
  Loader2,
  CheckCircle2,
  Calculator,
  Cpu,
  Volume2,
  QrCode,
  CreditCard,
  Layers,
  Trash2,
  ClipboardList,
  AlertTriangle,
  X,
  RefreshCw,
  FileSpreadsheet,
  Pencil,
  Search,
  Handshake,
  Tent,
  Crown,
} from 'lucide-react';
import {
  KpiPointRule,
  KpiTargets,
  KpiCategory,
  saveKpiItemId, saveKpiRuleOnServer,
  deleteKpiRuleOnServer,
  saveKpiTargetsOnServer,
  syncKpiFromMerchantVisitApp,
  type KpiSyncResult,
} from '../services/kpiService';
import { Branch } from '../types';
import {
  PillMotion,
  CAPSULE_TRACK_COMPACT_CLS,
  CAPSULE_PILL_CLS,
  CAPSULE_BTN_ACTIVE_CLS,
  CAPSULE_BTN_INACTIVE_CLS,
} from './PillMotion';
import { SPRING_TAB_PILL } from '../utils/animationRules';
import { KpiEventSettingsCard } from './KpiEventSettingsCard';
import { KpiRegionalGradesCard } from './KpiRegionalGradesCard';
import { KycSwitchCard } from './KycSwitchCard';
import { DistanceBonusCard } from './DistanceBonusCard';
import { isDistanceBonusCode } from '../utils/kpiPoints';
import { KpiRuleEditDialog, type KpiRuleEdit } from './kpi/KpiRuleEditDialog';
import { hoTaskCode as hoCode, isHoTaskCode } from '../services/hoSupportService';
import { BackOfficeTaskBatch } from './BackOfficeTaskBatch';
import { ToggleSwitch } from './ToggleSwitch';
import { getCambodiaHoliday, getMonthWorkDaysSummary } from '../utils/cambodiaHolidays';
import { stampPP, todayPP } from '../utils/time';
import { downloadXlsx, type XRow } from '../utils/xlsx';

const CAT_COLORS: Record<KpiCategory, { hex: string; badge: string; bar: string; dot: string; Icon: React.ElementType }> = {
  'POS Terminal': { hex: '#184e77', badge: 'bg-[#184e77]/10 text-[#184e77] border-[#184e77]/20 font-semibold', bar: 'bg-[#184e77]', dot: 'bg-[#184e77]', Icon: Cpu },
  'Sound Box': { hex: '#4F518C', badge: 'bg-[#4F518C]/10 text-[#4F518C] border-[#4F518C]/20', bar: 'bg-[#4F518C]', dot: 'bg-[#4F518C]', Icon: Volume2 },
  KHQR: { hex: '#1e6091', badge: 'bg-[#1e6091]/10 text-[#1e6091] border-[#1e6091]/20', bar: 'bg-[#1e6091]', dot: 'bg-[#1e6091]', Icon: QrCode },
  'Credit Card': { hex: '#f59e0b', badge: 'bg-amber-50 text-amber-700 border-amber-200/90', bar: 'bg-[#f59e0b]', dot: 'bg-[#f59e0b]', Icon: CreditCard },
  'Merchant Visit': { hex: '#2d6a4f', badge: 'bg-[#2d6a4f]/10 text-[#2d6a4f] border-[#2d6a4f]/20 font-semibold', bar: 'bg-[#2d6a4f]', dot: 'bg-[#2d6a4f]', Icon: ClipboardList },
  Other: { hex: '#64748b', badge: 'bg-slate-50 text-slate-600 border-slate-200', bar: 'bg-slate-500', dot: 'bg-slate-500', Icon: Layers },
};

const ruleLabel = matrixCategory;
/** A Back Office task added here belongs to the Regional staff (MV_HO_REG_...). */
const hoTaskCode = (name: string) => hoCode(name, 'REG');
/** One "Points" column: the Regional points when set, and both are saved with the same value. */
const withPoints = (r: KpiPointRule): KpiPointRule =>
  !isHoTaskCode(r.code) && typeof r.pointsRegional === 'number' && r.pointsRegional !== r.points ? { ...r, points: r.pointsRegional } : r;
const bothPoints = (code: string, points: number) => (isHoTaskCode(code) ? { points } : { points, pointsRegional: points });
/** The category shown in the matrix: a Back Office task shows its product, or Booth / Other when it has none. */
const shownCategory = (r: KpiPointRule): string => (!isHoTaskCode(r.code) ? ruleLabel(r) : backOfficeLabel(r));
/** (1 Jan 2027) Styles of the categories that are names of the matrix only. */
const MATRIX_STYLES: Record<string, { badge: string; Icon: React.ElementType }> = {
  ...CAT_COLORS,
  'Back Office': CAT_COLORS.Other,
  'Cross Sale': { badge: 'bg-[#3f7d6e]/10 text-[#3f7d6e] border-[#3f7d6e]/20', Icon: Handshake },
  Booth: { badge: 'bg-[#b5446e]/10 text-[#b5446e] border-[#b5446e]/20', Icon: Tent },
  Standby: { badge: 'bg-[#7a6a9b]/10 text-[#6a5b8a] border-[#7a6a9b]/20', Icon: Crown },
};
const MATRIX_TABS = ['ALL', 'POS Terminal', 'Sound Box', 'KHQR', 'Credit Card', 'Merchant Visit', 'Cross Sale', 'Booth', 'Standby', 'Back Office'] as const;

/** The KPI rule code of a Merchant Visit activity, as the server counts it: "Account Opening" -> MV_ACCOUNT_OPENING. */
const mvCodeOf = (activity: string): string =>
  ('MV_' + (activity.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'OTHER')).slice(0, 40);

const NF_PTS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });   // supports 2-decimal weights like 0.78
const fmtPts = (n: number) => NF_PTS.format(n);

const KPI_MATRIX_SORT_KEY = 'kpi_matrix_sort_v1';
const VALID_SORT_KEYS = new Set(['category', 'group', 'subCategory', 'description', 'unit', 'points', 'status']);
function loadSavedMatrixSort(): SortState | null {
  try {
    const raw = localStorage.getItem(KPI_MATRIX_SORT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.key === 'string' && VALID_SORT_KEYS.has(parsed.key) && (parsed.dir === 'asc' || parsed.dir === 'desc')) {
      return { key: parsed.key, dir: parsed.dir };
    }
  } catch { /* ignore storage errors */ }
  return null;
}

interface KpiRulesAdminSectionProps {
  isAdmin: boolean;
  rules: KpiPointRule[];
  targets: KpiTargets;
  onRuleSaved: (r: KpiPointRule) => void;
  onRuleDeleted?: (code: string) => void;
  onTargetsSaved: (t: KpiTargets) => void;
  toast: (m: string) => void;
  branches?: Branch[];
}

interface KpiRuleRowProps {
  rule: KpiPointRule;
  index: number;
  isAdmin: boolean;
  onSaveRule: (r: KpiPointRule, nextPoints?: number, nextActive?: boolean, nextGroup?: string) => Promise<void>;
  onSaveItemId: (r: KpiPointRule, id: string) => Promise<boolean>;
  onRequestDelete: (r: KpiPointRule) => void;
  onRequestEdit: (r: KpiPointRule) => void;
  savingCode: string | null;
  deletingCode: string | null;
  /** Added by "Sync from Merchant Visit" in this session: highlighted until the points are set. */
  isNew?: boolean;
}

/** Free Item ID, edited like the Sub-Category: click the text, type, Enter saves and opens the next row (leaving the field saves too). */
function ItemIdField({ rule, onSave }: { rule: KpiPointRule; onSave: (r: KpiPointRule, id: string) => Promise<boolean> }) {
  const saved = rule.itemId || '';
  const [draft, setDraft] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelled = useRef(false);
  useEffect(() => { setDraft(saved); }, [saved]);

  const commit = async () => {
    setEditing(false);
    if (cancelled.current) return;
    const next = draft.trim().replace(/\s+/g, ' ');
    setDraft(next);
    if (next === saved) return;
    setBusy(true);
    await onSave(rule, next);   // not saved: the text stays, marked, to try again
    setBusy(false);
  };

  if (editing) {
    return (
      <input
        autoFocus
        aria-label={`Item ID for ${rule.subCategory}`}
        maxLength={40}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            cancelled.current = true;
            setDraft(saved);
            setEditing(false);
          }
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const next = e.currentTarget.closest('tr')?.nextElementSibling?.querySelector<HTMLButtonElement>('[data-item-id]');
          if (next) next.click();   // the next field takes the focus, which saves this one
          else e.currentTarget.blur();
        }}
        className="h-8 w-32 -ml-2 px-2 text-[13px] text-slate-900 rounded-lg border border-[#002F4A]/50 bg-white ring-2 ring-[#002F4A]/10 outline-none"
      />
    );
  }
  const unsaved = !busy && draft !== saved;
  return (
    <button
      type="button"
      data-item-id={rule.code}
      disabled={busy}
      onClick={() => { cancelled.current = false; setEditing(true); }}
      aria-label={`Edit Item ID for ${rule.subCategory}: ${draft || 'empty'}`}
      title={unsaved ? 'Not saved yet, click to try again' : `${draft || 'No Item ID'} — click to edit`}
      className={`group/sub h-8 -ml-2 px-2 min-w-20 rounded-lg text-left whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
        unsaved ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200' : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900'
      }`}
    >
      <span className={draft ? '' : 'text-slate-400'}>{draft || '–'}</span>
      {busy
        ? <Loader2 className="w-3 h-3 shrink-0 animate-spin text-slate-400" aria-label="Saving" />
        : <Pencil className="w-3 h-3 shrink-0 text-slate-400 opacity-0 group-hover/row:opacity-55 group-hover/sub:opacity-100 group-hover/sub:text-[#002F4A] transition-opacity" aria-hidden />}
    </button>
  );
}

const KpiRuleRow = memo(function KpiRuleRow({
  rule,
  index,
  isAdmin,
  onSaveRule,
  onSaveItemId,
  onRequestDelete,
  onRequestEdit,
  savingCode,
  deletingCode,
  isNew,
}: KpiRuleRowProps) {
  const [draft, setDraft] = useState(String(rule.points));
  useEffect(() => {
    setDraft(String(rule.points));
  }, [rule.points]);

  const group = kpiSubCategory(rule);
  const [groupDraft, setGroupDraft] = useState(group);
  const [editingGroup, setEditingGroup] = useState(false);
  useEffect(() => {
    setGroupDraft(group);
    setEditingGroup(false);
  }, [group]);

  const isBackOffice = isHoTaskCode(rule.code);
  // (1 Jan 2027) a Back Office task shows its product; a general one (no product) stays "Back Office"
  const catLabel = shownCategory(rule);
  const catStyle = MATRIX_STYLES[catLabel] || CAT_COLORS.Other;
  const CatIcon = catStyle.Icon;
  const ptsChanged = Number(draft) !== rule.points && !isNaN(Number(draft));
  // emptied, or the standard name typed again: back to the standard sub-category
  const nextGroup = groupDraft.trim().replace(/\s+/g, ' ') || standardSubCategory(rule);
  const groupChanged = nextGroup !== group;
  const changed = ptsChanged || groupChanged;
  const save = () => onSaveRule(rule, Math.max(0, Number(draft) || 0), undefined, groupChanged ? (nextGroup === standardSubCategory(rule) ? '' : nextGroup) : undefined);
  const busy = savingCode === rule.code || deletingCode === rule.code;

  return (
    <tr className={`group/row h-12 hover:bg-slate-50/70 transition-colors ${isNew ? 'bg-sky-50/70' : !rule.active ? 'opacity-60' : ''}`}>
      <td className="py-2 px-3 align-middle text-right tabular-nums text-slate-500 whitespace-nowrap">{index + 1}</td>
      <td className="py-2 px-3 align-middle whitespace-nowrap">
        <span
          className={`inline-flex items-center gap-1.5 text-[13px] px-2.5 py-0.5 rounded-lg border whitespace-nowrap ${catStyle.badge}`}
          title={isBackOffice ? 'Back Office task, recorded in the portal: My Daily KPI' : undefined}
        >
          <CatIcon className="w-3.5 h-3.5 shrink-0" /> {catLabel}
        </span>
      </td>
      <td className="py-2 px-3 align-middle whitespace-nowrap">
        {isAdmin ? (
          editingGroup ? (
            <input
              list="kpi-sub-categories"
              maxLength={60}
              autoFocus
              aria-label={`Sub-Category for ${rule.subCategory}`}
              value={groupDraft}
              disabled={busy}
              onChange={(e) => setGroupDraft(e.target.value)}
              onBlur={() => {
                setGroupDraft(nextGroup);
                setEditingGroup(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  setEditingGroup(false);
                  if (changed) save();
                }
                if (e.key === 'Escape') {
                  setGroupDraft(group);
                  setEditingGroup(false);
                }
              }}
              className="h-8 w-56 -ml-2 px-2 text-[13px] text-slate-900 rounded-lg border border-[#002F4A]/50 bg-white ring-2 ring-[#002F4A]/10 outline-none"
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditingGroup(true)}
              aria-label={`Edit Sub-Category for ${rule.subCategory}: ${nextGroup}`}
              title={`${nextGroup} — click to edit`}
              className={`group/sub h-8 -ml-2 px-2 rounded-lg text-left whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                groupChanged
                  ? 'bg-[#eaf4f2]/85 text-[#1d5c55] ring-1 ring-[#c3e0da] hover:bg-[#d5eae6]/80'
                  : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900'
              }`}
            >
              <span>{nextGroup}</span>
              <Pencil
                className={`w-3 h-3 shrink-0 transition-opacity ${
                  groupChanged
                    ? 'text-[#1d5c55] opacity-80'
                    : 'text-slate-400 opacity-0 group-hover/row:opacity-55 group-hover/sub:opacity-100 group-hover/sub:text-[#002F4A]'
                }`}
                aria-hidden
              />
            </button>
          )
        ) : (
          <span className="text-slate-700 whitespace-nowrap">{group}</span>
        )}
      </td>
      <td className="py-2 px-3 align-middle whitespace-nowrap">
        {isAdmin ? <ItemIdField rule={rule} onSave={onSaveItemId} /> : <span className="text-slate-700">{rule.itemId || '–'}</span>}
      </td>
      <td className="py-2 px-3 align-middle whitespace-nowrap">
        <div className="inline-flex items-center gap-1.5 max-w-[360px] text-slate-900" title={`${rule.subCategory} (${rule.code})`}>
          <span className="truncate">{rule.subCategory}</span>
          {isNew && <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-sky-100 text-sky-700 border border-sky-200">New · set points</span>}
        </div>
      </td>
      <td className="py-2 px-3 align-middle text-slate-600 whitespace-nowrap" title={rule.description || undefined}>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap max-w-[250px]">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="truncate">{shortRuleDescription(rule)}</span>
        </span>
      </td>
      <td className="py-2 px-3 align-middle text-slate-500 whitespace-nowrap">{rule.unit}</td>
      <td className="py-2 px-3 align-middle text-right whitespace-nowrap">
        {isAdmin ? (
          <div className="inline-flex items-center justify-end gap-1">
            <input
              type="number"
              step="0.01"
              min="0"
              max="10000"
              aria-label={`Points for ${rule.subCategory}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-20 h-8 px-2 text-right font-figure font-medium text-slate-900 rounded-lg border border-slate-200 bg-white tabular-nums focus:ring-1 focus:ring-[#002F4A] outline-none"
            />
            <span className="text-slate-500">pts</span>
          </div>
        ) : (
          <span className="font-figure font-medium text-slate-900 tabular-nums">{fmtPts(rule.points)} pts</span>
        )}
      </td>
      <td className="py-2 px-3 align-middle text-center whitespace-nowrap">
        {isAdmin ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onSaveRule(rule, undefined, !rule.active)}
            className={`px-2.5 py-0.5 rounded-full text-[13px] border cursor-pointer transition ${
              rule.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {rule.active ? 'Active' : 'Inactive'}
          </button>
        ) : (
          <span className={`px-2.5 py-0.5 rounded-full text-[13px] border ${
            rule.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'
          }`}>
            {rule.active ? 'Active' : 'Inactive'}
          </span>
        )}
      </td>
      {isAdmin && (
        <td className="py-2 px-3 align-middle text-right whitespace-nowrap">
          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
            <button
              type="button"
              disabled={busy || !changed}
              onClick={save}
              className={`h-8 inline-flex items-center gap-1 px-2.5 rounded-lg text-[13px] cursor-pointer transition border ${
                changed ? 'bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] hover:text-[#144741] border-[#c3e0da] hover:border-[#9fd0c7]' : 'bg-slate-100 text-slate-400 border-transparent cursor-default'
              }`}
            >
              {savingCode === rule.code ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Save
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRequestEdit(rule)}
              data-kpi-edit-rule={rule.code}
              aria-label={`Edit ${rule.subCategory}`}
              title={`Edit ${rule.subCategory}`}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#c3e0da] bg-[#eaf4f2] text-[#1d5c55] hover:bg-[#d5eae6] hover:border-[#9fd0c7] hover:text-[#144741] disabled:opacity-50 cursor-pointer transition"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRequestDelete(rule)}
              data-kpi-delete-rule={rule.code}
              aria-label={`Delete ${rule.subCategory}`}
              title={`Delete ${rule.subCategory} (${rule.code})`}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-rose-200/75 bg-rose-50/40 text-rose-600 hover:bg-rose-50 hover:border-rose-300 disabled:opacity-50 cursor-pointer transition"
            >
              {deletingCode === rule.code ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </td>
      )}
    </tr>
  );
});

export const KpiRulesAdminSection = memo(function KpiRulesAdminSection({
  isAdmin,
  rules: savedRules,
  targets,
  onRuleSaved,
  onRuleDeleted,
  onTargetsSaved,
  toast,
}: KpiRulesAdminSectionProps) {
  const rules = useMemo(() => savedRules.filter((r) => !isDistanceBonusCode(r.code)).map(withPoints), [savedRules]);   // the distance bonus has its own card
  // (3 Dec 2026) Regional grades A / B / C / D (null until the SQL of 3 Dec 2026 is run: the single Regional targets show)
  const regGrades = targets.regionalGrades || null;
  const [catFilter, setCatFilter] = useState<(typeof MATRIX_TABS)[number]>('ALL');
  const [withBo, setWithBo] = useState(true);                           // (2 Jan 2027) Back Office tasks of the chosen category: shown or not
  const [find, setFind] = useState('');                                 // (1 Jan 2027) Search task
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KpiPointRule | null>(null);
  const [editTarget, setEditTarget] = useState<KpiPointRule | null>(null);
  // (22 Nov 2026) Sync from Merchant Visit: the preview, the "also bring back deleted" choice, and the tasks just added
  const [syncPreview, setSyncPreview] = useState<KpiSyncResult | null>(null);
  const [syncBusy, setSyncBusy] = useState<'' | 'check' | 'apply'>('');
  const [syncIncludeDeleted, setSyncIncludeDeleted] = useState(false);
  const [newlySynced, setNewlySynced] = useState<Set<string>>(new Set());
  const [showAdd, setShowAdd] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newCat, setNewCat] = useState<KpiCategory>('POS Terminal');
  const [newSub, setNewSub] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPts, setNewPts] = useState('5');
  const [newUnit, setNewUnit] = useState('per task');
  // (4 Dec 2026) Back Office task: recorded in the portal (sidebar -> My Daily KPI), code MV_HO_<NAME>
  const [newBo, setNewBo] = useState(false);

  const existingCodes = useMemo(() => new Set(rules.map((r) => r.code)), [rules]);
  // (1 Jan 2027, SQL 111) the day from which the points of this list count; earlier months keep the points of then
  const pointsFrom = useMemo(() => {
    const d = rules.flatMap((r) => (r.history || []).map((h) => h.until)).sort().pop();
    return d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }, [rules]);

  // Real calendar weekdays & official Cambodian holidays for the current Phnom Penh month
  const currentCalendar = useMemo(() => {
    const ymd = todayPP();
    const year = parseInt(ymd.slice(0, 4), 10) || new Date().getFullYear();
    const month = parseInt(ymd.slice(5, 7), 10) || (new Date().getMonth() + 1);
    const summary = getMonthWorkDaysSummary(year, month);
    const monFriBaseDays = summary.daysInMonth - summary.weekendDays;
    const monFriHolidays = summary.weekdayHolidays;
    let monSatBaseDays = 0;
    let monSatHolidays = 0;
    for (let d = 1; d <= summary.daysInMonth; d++) {
      const dow = new Date(year, month - 1, d).getDay();
      if (dow !== 0) {
        monSatBaseDays++;
        const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (getCambodiaHoliday(iso)) monSatHolidays++;
      }
    }
    const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    const weekdayHolidayNames = summary.holidaysInMonth.filter((h) => !h.isWeekend).map((h) => `${h.dayNum} ${monthLabel.slice(0, 3)}: ${h.name}`);
    return {
      ...summary,
      monthLabel,
      monFriBaseDays,
      monFriHolidays,
      monFriEffective: Math.max(1, monFriBaseDays - monFriHolidays),
      monSatBaseDays,
      monSatHolidays,
      monSatEffective: Math.max(1, monSatBaseDays - monSatHolidays),
      weekdayHolidayNames,
    };
  }, []);

  // By default (mon_fri / mon_sat), work days & holidays auto-sync to the current month's calendar until the admin switches to custom/manual
  const applyCalendarSync = (t: KpiTargets): KpiTargets => {
    if (t.workingDaysMode === 'custom') return t;
    const isSat = t.workingDaysMode === 'mon_sat';
    const baseDays = isSat ? currentCalendar.monSatBaseDays : currentCalendar.monFriBaseDays;
    const holidays = isSat ? currentCalendar.monSatHolidays : currentCalendar.monFriHolidays;
    return {
      ...t,
      workDaysInMonth: baseDays,
      holidayDaysCount: t.excludeHolidays ? holidays : t.holidayDaysCount,
    };
  };

  const [tForm, setTForm] = useState(() => applyCalendarSync(targets));
  const shownDaily = tForm.regional?.staffDailyTarget ?? tForm.staffDailyTarget;
  const [savingTargets, setSavingTargets] = useState(false);
  useEffect(() => { setTForm(applyCalendarSync(targets)); }, [targets, currentCalendar]);

  const findWords = useMemo(() => find.toLowerCase().split(/\s+/).filter(Boolean), [find]);
  const filteredRules = useMemo(
    () =>
      rules
        .filter((r) => {
          if (!findWords.length) return true;
          const text = [ruleLabel(r), shownCategory(r), kpiSubCategory(r), r.itemId || '', r.subCategory, shortRuleDescription(r), r.description, r.code].join(' ').toLowerCase();
          return findWords.every((w) => text.includes(w));
        })
        .filter((r) =>
          catFilter === 'Back Office' ? isHoTaskCode(r.code) || ruleLabel(r) === 'Other'
            : (withBo || !isHoTaskCode(r.code)) && (catFilter === 'ALL' || shownCategory(r) === catFilter)
        )
        .sort(compareKpiRules),
    [rules, catFilter, findWords, withBo]
  );

  const [initialSort] = useState<SortState | null>(loadSavedMatrixSort);
  const { sorted: sortedRules, sort: ruleSort, toggle: toggleRuleSort } = useSort<KpiPointRule>(filteredRules, {
    category: (r) => (isHoTaskCode(r.code) ? `${ruleLabel(r)} ${r.category}` : ruleLabel(r)),
    group: kpiSubCategory,
    subCategory: (r) => r.subCategory,
    itemId: (r) => r.itemId || '',
    description: shortRuleDescription,
    unit: (r) => r.unit,
    points: (r) => r.points,
    status: (r) => (r.active ? 'Active' : 'Inactive'),
  }, initialSort);

  /** (1 Jan 2027) the tasks on the screen as Excel: same category, search and order; points as saved */
  const exportMatrix = () => {
    const found = find.replace(/\bABA\b\s*/gi, '').trim(), shown = [catFilter === 'ALL' ? 'All categories' : catFilter, !withBo && catFilter !== 'Back Office' && 'without Back Office tasks', found && `search "${found}"`, `${sortedRules.length} tasks`, pointsFrom && `points count from ${pointsFrom}`, `exported ${stampPP()}`].filter(Boolean).join(', ');
    // the bank's name is never written in an export
    const clean = (t?: string) => (t || '').replace(/\bABA\b\s*/gi, '').trim();
    const mid = (n: number) => ({ n, s: 18 }), midText = (t: string) => ({ t, s: 18 }), headMid = (t: string) => ({ t, s: 15 });
    downloadXlsx(`KPI_Point_Matrix_${catFilter === 'ALL' ? '' : `${catFilter.replace(/\W+/g, '_')}_`}${todayPP()}.xlsx`, [{
      name: 'KPI Point Matrix',
      rows: [{ s: 1, c: ['KPI Point Matrix'] }, { s: 8, c: [shown] }, { c: [''] },
        { s: 2, c: [headMid('No.'), 'Category', 'Sub-Category', 'Item ID', 'Items', headMid('KPI Point'), 'Unit', 'Verification & Source Rule', 'Task Description', headMid('Status'), 'System Code'] },
        ...sortedRules.map((r, i): XRow => ({ s: 12, w: 11, c: [mid(i + 1), shownCategory(r), clean(kpiSubCategory(r)), r.itemId || '', clean(r.subCategory), mid(r.points), r.unit, clean(shortRuleDescription(r)), clean(r.description), midText(r.active ? 'Active' : 'Inactive'), r.code] }))],
      widths: [6, 16, 38, 12, 52, 11, 19, 46, 90, 10, 48], freeze: 4, filter: true, filterRow: 4, fit: true }]);
    toast('Excel downloaded');
  };

  useEffect(() => {
    try {
      if (ruleSort) localStorage.setItem(KPI_MATRIX_SORT_KEY, JSON.stringify(ruleSort));
      else localStorage.removeItem(KPI_MATRIX_SORT_KEY);
    } catch { /* ignore storage errors */ }
  }, [ruleSort]);

  const subCategories = useMemo(() => [...new Set(rules.map(kpiSubCategory))].sort((a, b) => a.localeCompare(b)), [rules]);

  const saveRule = async (r: KpiPointRule, nextPoints?: number, nextActive?: boolean, nextGroup?: string) => {
    setSavingCode(r.code);
    try {
      const saved = await saveKpiRuleOnServer({
        code: r.code,
        category: r.category,
        subCategory: r.subCategory,
        description: r.description,
        ...bothPoints(r.code, nextPoints !== undefined ? nextPoints : r.points),
        unit: r.unit,
        active: nextActive !== undefined ? nextActive : r.active,
        sortOrder: r.sortOrder,
        itemGroup: nextGroup,
      });
      onRuleSaved(saved);
      if (saved.active && saved.points > 0) {
        setNewlySynced((prev) => {
          if (!prev.has(saved.code)) return prev;
          const next = new Set(prev);
          next.delete(saved.code);
          return next;
        });
      }
      toast(`Saved ${saved.subCategory}: ${saved.points} pts (${saved.active ? 'Active' : 'Inactive'})`);
    } catch (e) {
      toast(`Could not save KPI rule: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSavingCode(null);
    }
  };

  /** Everything in the Edit window; the Item ID has its own save, as it changes no points. */
  const saveEdit = async (r: KpiPointRule, { itemId, ...edit }: KpiRuleEdit): Promise<boolean> => {
    setSavingCode(r.code);
    try {
      const same = edit.itemGroup === undefined && edit.category === r.category && edit.subCategory === r.subCategory && edit.description === r.description
        && edit.points === r.points && edit.unit === r.unit && edit.active === r.active;
      if (!same) onRuleSaved(await saveKpiRuleOnServer({ code: r.code, sortOrder: r.sortOrder, ...edit, ...bothPoints(r.code, edit.points) }));
      if (itemId !== (r.itemId || '')) onRuleSaved(await saveKpiItemId(r.code, itemId));
      toast(`Saved ${edit.subCategory}`);
      return true;
    } catch (e) {
      toast(`Could not save: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      setSavingCode(null);
    }
  };

  const saveItemId = async (r: KpiPointRule, id: string): Promise<boolean> => {
    try {
      onRuleSaved(await saveKpiItemId(r.code, id));
      return true;
    } catch (e) {
      toast(`Could not save the Item ID of ${r.subCategory}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };

  useEffect(() => {
    if (!deleteTarget) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingCode) setDeleteTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [deleteTarget, deletingCode]);

  const handleConfirmDeleteRule = async () => {
    if (!deleteTarget || deletingCode) return;
    const target = deleteTarget;
    setDeletingCode(target.code);
    try {
      await deleteKpiRuleOnServer(target.code);
      onRuleDeleted?.(target.code);
      setDeleteTarget(null);
      toast(`Deleted KPI type "${target.subCategory}" (${target.code}).`);
    } catch (e) {
      toast(`Could not delete KPI type: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setDeletingCode(null);
    }
  };

  // (28 Nov 2026) one Sync for the whole Merchant Visit app: visit activities + POS Terminal / Sound Box forms
  const handleSyncCheck = async () => {
    if (syncBusy) return;
    setSyncBusy('check');
    try {
      const r = await syncKpiFromMerchantVisitApp(false);
      if (!r.candidates.length && !r.deletedSkipped.length) {
        toast(`Up to date: all ${r.activitiesChecked} tasks in Merchant Visit, POS Terminal, Sound Box, KHQR and Credit Card already have a KPI task.`);
      } else {
        setSyncIncludeDeleted(false);
        setSyncPreview(r);
      }
    } catch (e) {
      toast(`Could not check Merchant Visit app tasks: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncBusy('');
    }
  };

  const handleSyncApply = async () => {
    if (syncBusy || !syncPreview) return;
    setSyncBusy('apply');
    try {
      const r = await syncKpiFromMerchantVisitApp(true, syncIncludeDeleted);
      const fromForms = r.rules.some((x) => x.points > 0 && !x.active);
      r.rules.forEach((rule) => onRuleSaved(rule));
      setNewlySynced((prev) => {
        const next = new Set(prev);
        r.rules.filter((rule) => !rule.active || rule.points === 0).forEach((rule) => next.add(rule.code));
        return next;
      });
      setSyncPreview(null);
      if (r.rules.length) setCatFilter('ALL');
      toast(
        r.added
          ? `Added ${r.added} KPI task(s) from Merchant Visit. They start Inactive${fromForms ? ' (POS & Sound Box tasks at the points these visits earn today, visits at 0 pts)' : ' at 0 pts'}: check the points, Save, then switch them to Active.`
          : 'Nothing to add: the KPI tasks are already up to date.'
      );
    } catch (e) {
      toast(`Could not sync KPI tasks: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncBusy('');
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newSub.trim()) {
      toast('Enter both a Task Code and an Item name.');
      return;
    }
    if (newBo && (!isHoTaskCode(newCode.trim().toUpperCase()) || newCode.trim().toUpperCase() !== hoTaskCode(newSub))) {
      toast('Back Office task: give it a name with letters or digits.');
      return;
    }
    setSavingCode('NEW');
    try {
      const saved = await saveKpiRuleOnServer({
        code: newCode.trim().toUpperCase(),
        category: newCat,
        subCategory: newSub.trim(),
        description: newDesc.trim(),
        ...bothPoints(newCode.trim().toUpperCase(), Math.max(0, Number(newPts) || 0)),
        unit: newUnit.trim() || 'per task',
        active: true,
        sortOrder: 200,
        itemGroup: newGroup.trim(),
      });
      onRuleSaved(saved);
      setShowAdd(false);
      setNewCode('');
      setNewSub('');
      setNewGroup('');
      setNewDesc('');
      setNewBo(false);
      toast(`Added KPI task "${saved.subCategory}" (${saved.points} pts)`);
    } catch (err) {
      toast(`Could not add KPI task: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingCode(null);
    }
  };

  const autoSyncCalendar = tForm.workingDaysMode !== 'custom';

  const calForMode = tForm.workingDaysMode === 'mon_sat'
    ? { baseDays: currentCalendar.monSatBaseDays, holidays: currentCalendar.monSatHolidays, effective: currentCalendar.monSatEffective }
    : { baseDays: currentCalendar.monFriBaseDays, holidays: currentCalendar.monFriHolidays, effective: currentCalendar.monFriEffective };

  const effectiveWorkDays = useMemo(() => {
    const baseDays = Math.max(1, Number(tForm.workDaysInMonth) || 24);
    if (!tForm.excludeHolidays) return baseDays;
    const holidays = Math.max(0, Number(tForm.holidayDaysCount) || 0);
    return Math.max(1, baseDays - holidays);
  }, [tForm.workDaysInMonth, tForm.excludeHolidays, tForm.holidayDaysCount]);

  const handleToggleAutoSync = (enabled: boolean) => {
    if (!enabled) {
      setTForm((prev) => ({ ...prev, workingDaysMode: 'custom' }));
      return;
    }
    const mode: 'mon_fri' | 'mon_sat' = tForm.workingDaysMode === 'mon_sat' ? 'mon_sat' : 'mon_fri';
    const baseDays = mode === 'mon_sat' ? currentCalendar.monSatBaseDays : currentCalendar.monFriBaseDays;
    const holidays = mode === 'mon_sat' ? currentCalendar.monSatHolidays : currentCalendar.monFriHolidays;
    const eff = Math.max(1, baseDays - holidays);
    const staffDaily = Math.max(0, Number(tForm.staffDailyTarget) || 5);
    const branchDaily = staffDaily * 5;
    const weeklyDays = mode === 'mon_fri' ? 5 : 6;
    const staffMonthly = Math.round(staffDaily * eff);
    const branchMonthly = Math.round(branchDaily * eff);

    setTForm((prev) => ({
      ...prev,
      workingDaysMode: mode,
      workDaysInMonth: baseDays,
      excludeHolidays: true,
      holidayDaysCount: holidays,
      ...(regGrades ? {} : {
        branchDailyTarget: branchDaily,
        branchMonthlyTarget: branchMonthly,
        branchWeeklyTarget: Math.round(branchDaily * weeklyDays),
        branchQuarterlyTarget: branchMonthly * 3,
        staffDailyTarget: staffDaily,
        staffMonthlyTarget: staffMonthly,
        staffWeeklyTarget: Math.round(staffDaily * weeklyDays),
        staffQuarterlyTarget: staffMonthly * 3,
      }),
    }));
  };

  const handleAutoCalculateTargets = () => {
    const eff = effectiveWorkDays;
    const staffDaily = Math.max(0, Number(tForm.staffDailyTarget) || 5);
    const staffPerBranchMultiplier = 5;
    const branchDaily = staffDaily * staffPerBranchMultiplier;
    const weeklyDays = tForm.workingDaysMode === 'mon_fri' ? 5 : 6;

    const staffMonthly = Math.round(staffDaily * eff);
    const staffWeekly = Math.round(staffDaily * weeklyDays);
    const staffQuarterly = staffMonthly * 3;

    const branchMonthly = Math.round(branchDaily * eff);
    const branchWeekly = Math.round(branchDaily * weeklyDays);
    const branchQuarterly = branchMonthly * 3;

    setTForm((prev) => ({
      ...prev,
      branchDailyTarget: branchDaily,
      branchMonthlyTarget: branchMonthly,
      branchWeeklyTarget: branchWeekly,
      branchQuarterlyTarget: branchQuarterly,
      staffDailyTarget: staffDaily,
      staffMonthlyTarget: staffMonthly,
      staffWeeklyTarget: staffWeekly,
      staffQuarterlyTarget: staffQuarterly,
    }));
    toast(`Targets auto-calculated: Branch Daily ${branchDaily} pts (${branchMonthly} pts/mo) · Staff Daily ${staffDaily} pts (${staffMonthly} pts/mo) based on ${eff} work days.`);
  };

  const handleScheduleModeChange = (mode: 'mon_fri' | 'mon_sat' | 'custom') => {
    setTForm((prev) => {
      if (mode === 'custom') return { ...prev, workingDaysMode: mode };
      const baseDays = mode === 'mon_fri' ? currentCalendar.monFriBaseDays : currentCalendar.monSatBaseDays;
      const holidays = mode === 'mon_fri' ? currentCalendar.monFriHolidays : currentCalendar.monSatHolidays;
      return {
        ...prev,
        workingDaysMode: mode,
        workDaysInMonth: baseDays,
        ...(prev.excludeHolidays ? { holidayDaysCount: holidays } : {}),
      };
    });
  };

  const handleSaveTargets = async () => {
    setSavingTargets(true);
    try {
      const saved = await saveKpiTargetsOnServer(tForm);
      onTargetsSaved(saved);
      toast(`Updated KPI targets: Staff ${saved.staffMonthlyTarget} pts/mo · Branch ${saved.branchMonthlyTarget} pts/mo (${saved.workDaysInMonth} work days, holidays ${saved.excludeHolidays ? 'excluded' : 'included'}).`);
    } catch (err) {
      toast(`Could not save targets: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingTargets(false);
    }
  };

  return (
    <div className="space-y-5" aria-label="Management KPI and KPI Point Settings">
      {/* ───────────── 1. Booth Event, Standby VIP & Per-Submission Rules ───────────── */}
      {isAdmin && <KycSwitchCard toast={toast} />}
      {isAdmin && <KpiEventSettingsCard toast={toast} />}

      {/* ───────────── 2. KPI Target Points, Work Days & Holiday Settings ───────────── */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden" aria-label="KPI Target Points, Work Days and Holiday Settings">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-slate-900">
            <Target className="w-4 h-4 text-[#002F4A]" />
            <span>KPI Target Points, Work Days &amp; Holiday Settings</span>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200/90 text-xs font-medium text-slate-700"
                title={
                  currentCalendar.weekdayHolidayNames.length
                    ? `Auto-syncs ${currentCalendar.monthLabel}: ${calForMode.baseDays} weekdays − ${calForMode.holidays} Cambodian holiday(s) (${currentCalendar.weekdayHolidayNames.join(', ')}) = ${calForMode.effective}d. Turn off to set custom days.`
                    : `Auto-syncs ${currentCalendar.monthLabel}: ${calForMode.baseDays} weekdays = ${calForMode.effective}d. Turn off to set custom days.`
                }
              >
                <span className="whitespace-nowrap">Auto-sync calendar</span>
                <ToggleSwitch
                  checked={autoSyncCalendar}
                  onChange={handleToggleAutoSync}
                  label="Auto-sync calendar"
                  className="scale-[0.8] origin-right -my-0.5"
                />
              </div>
              {!regGrades && (
              <button
                type="button"
                onClick={handleAutoCalculateTargets}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 shadow-2xs text-xs font-medium cursor-pointer transition"
                title="Auto-calculate Monthly & Quarterly targets: Daily target × Effective Work Days"
              >
                <Calculator className="w-3.5 h-3.5 text-slate-500" />
                <span>Auto-calculate ({effectiveWorkDays}d)</span>
              </button>
              )}
              <button
                type="button"
                disabled={savingTargets}
                onClick={handleSaveTargets}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] hover:text-[#144741] border border-[#c3e0da] hover:border-[#9fd0c7] text-xs font-medium cursor-pointer disabled:opacity-50 transition"
                >
                  {savingTargets ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} {regGrades ? 'Save work days' : 'Save targets'}
                </button>
              </div>
            )}
          </div>

          <div className="p-5 bg-slate-50/40 space-y-3.5">
          {/* Working Days in Month & Exclude/Include Holiday Rules */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            {/* Work Days & Schedule (5 cols) */}
            <div className="md:col-span-5 space-y-1.5 border-b md:border-b-0 md:border-r border-slate-100 pb-2.5 md:pb-0 md:pr-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#1e5b88]" />
                  <span>Work Days in Month</span>
                </label>
                {isAdmin && (
                  <div className={`${CAPSULE_TRACK_COMPACT_CLS} text-[10.5px] shrink-0`} role="tablist" aria-label="Working days mode">
                    {([
                      { id: 'mon_fri' as const, label: `Mon–Fri (${currentCalendar.monFriBaseDays}d)` },
                      { id: 'mon_sat' as const, label: `Mon–Sat (${currentCalendar.monSatBaseDays}d)` },
                      { id: 'custom' as const, label: 'Custom' },
                    ]).map(({ id, label }) => {
                      const active = tForm.workingDaysMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => handleScheduleModeChange(id)}
                          className={`relative px-2 py-0.5 rounded-full cursor-pointer transition-colors whitespace-nowrap ${
                            active ? CAPSULE_BTN_ACTIVE_CLS : CAPSULE_BTN_INACTIVE_CLS
                          }`}
                        >
                          {active && (
                            <PillMotion
                              layoutId="kpi-rules-workdays-pill"
                              aria-hidden
                              transition={SPRING_TAB_PILL}
                              className={CAPSULE_PILL_CLS}
                            />
                          )}
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                {isAdmin ? (
                  <div className="relative flex-1">
                    <input
                      type="number"
                      min="1"
                      max="31"
                      step="0.5"
                      value={tForm.workDaysInMonth}
                      onChange={(e) => setTForm((prev) => ({ ...prev, workingDaysMode: 'custom', workDaysInMonth: Math.max(1, Number(e.target.value) || 0) }))}
                      className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 tabular-nums outline-none focus:border-[#1e5b88]"
                    />
                    <span className="absolute right-2.5 top-1.5 text-xs text-slate-400 pointer-events-none">days / mo</span>
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-slate-800 tabular-nums">{tForm.workDaysInMonth} days / month</span>
                )}
              </div>
            </div>

            {/* Public Holiday Configuration (Exclude or Include Holiday) (4 cols) */}
            <div className="md:col-span-4 space-y-1.5 border-b md:border-b-0 md:border-r border-slate-100 pb-2.5 md:pb-0 md:pr-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-700">Public Holidays</label>
                {isAdmin ? (
                  <div className={`${CAPSULE_TRACK_COMPACT_CLS} text-[10.5px] shrink-0`} role="tablist" aria-label="Public holidays mode">
                    {([
                      { id: true, label: 'Exclude Holidays' },
                      { id: false, label: 'Include Holidays' },
                    ] as const).map(({ id, label }) => {
                      const active = tForm.excludeHolidays === id;
                      return (
                        <button
                          key={label}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTForm((prev) => ({ ...prev, excludeHolidays: id }))}
                          className={`relative px-2 py-0.5 rounded-full cursor-pointer transition-colors whitespace-nowrap ${
                            active ? CAPSULE_BTN_ACTIVE_CLS : CAPSULE_BTN_INACTIVE_CLS
                          }`}
                        >
                          {active && (
                            <PillMotion
                              layoutId="kpi-rules-holidays-pill"
                              aria-hidden
                              transition={SPRING_TAB_PILL}
                              className={CAPSULE_PILL_CLS}
                            />
                          )}
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {tForm.excludeHolidays ? 'Excluded' : 'Included'}
                  </span>
                )}
              </div>

              {tForm.excludeHolidays ? (
                <div className="flex items-center gap-2">
                  {isAdmin ? (
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min="0"
                        max="15"
                        step="0.5"
                        value={tForm.holidayDaysCount}
                        onChange={(e) => setTForm((prev) => ({ ...prev, workingDaysMode: 'custom', holidayDaysCount: Math.max(0, Number(e.target.value) || 0) }))}
                        className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 tabular-nums outline-none focus:border-[#1e5b88]"
                      />
                      <span className="absolute right-2.5 top-1.5 text-xs text-slate-400 pointer-events-none">holidays deducted</span>
                    </div>
                  ) : (
                    <span className="text-xs text-rose-600 font-medium tabular-nums">-{tForm.holidayDaysCount} days deducted</span>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-600 py-1.5">No public holidays deducted from target days.</div>
              )}
            </div>

            {/* Effective Target Days Summary (3 cols) */}
            <div className="md:col-span-3 bg-slate-50 rounded-lg p-2.5 border border-slate-100 flex flex-col justify-center">
              <div className="flex items-center justify-between gap-1.5">
                <div className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-600">Effective Workdays</div>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${
                    autoSyncCalendar
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                  title={
                    currentCalendar.weekdayHolidayNames.length
                      ? `${currentCalendar.monthLabel}: ${currentCalendar.weekdayHolidayNames.join(', ')}`
                      : `${currentCalendar.monthLabel}: No weekday Cambodian holidays`
                  }
                >
                  {autoSyncCalendar ? `Auto · ${currentCalendar.monthLabel}` : 'Manual'}
                </span>
              </div>
              <div className="text-lg font-bold text-[#002F4A] tabular-nums leading-tight">
                {effectiveWorkDays} <span className="text-xs font-normal text-slate-600">days in month</span>
              </div>
              <div className="text-[10.5px] text-slate-600">
                {tForm.excludeHolidays && tForm.holidayDaysCount > 0
                  ? `${tForm.workDaysInMonth} days - ${tForm.holidayDaysCount} holidays`
                  : `${tForm.workDaysInMonth} days full count`}
              </div>
            </div>
          </div>

          {regGrades && (
            <KpiRegionalGradesCard
              canEdit={isAdmin}
              grades={regGrades}
              effectiveWorkDays={effectiveWorkDays}
              workingDaysMode={tForm.workingDaysMode}
              onSaved={onTargetsSaved}
              toast={toast}
            />
          )}
          {!regGrades && (
          <div className="space-y-2 pt-1" data-kpi-regional-targets>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              {([
                { key: 'staffDailyTarget', label: 'Staff · Daily', unit: 'pts/day' },
                { key: 'staffMonthlyTarget', label: 'Staff · Monthly', unit: 'pts/mo' },
                { key: 'branchDailyTarget', label: 'Branch · Daily', unit: 'pts/day' },
                { key: 'branchMonthlyTarget', label: 'Branch · Monthly', unit: 'pts/mo' },
              ] as const).map(({ key, label, unit }) => {
                const v = tForm.regional?.[key];
                return (
                  <div key={key} className="bg-white rounded-lg border border-slate-200 p-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600" htmlFor={`kpi-reg-${key}`}>{label}</label>
                      <span className="text-[10px] font-medium text-slate-500">{unit}</span>
                    </div>
                    {isAdmin ? (
                      <input
                        id={`kpi-reg-${key}`}
                        type="number"
                        min="0"
                        step={key.includes('Daily') ? '1' : '5'}
                        value={typeof v === 'number' ? v : ''}
                        placeholder={String(tForm[key])}
                        data-kpi-regional-target={key}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const val = raw === '' ? null : Math.max(0, Number(raw) || 0);
                          setTForm((prev) => {
                            const eff = effectiveWorkDays;
                            const weeklyDays = prev.workingDaysMode === 'mon_fri' ? 5 : 6;
                            const reg = { ...(prev.regional || {}), [key]: val };
                            // the week / quarter follow the day / month (as for Phnom Penh)
                            if (key === 'staffDailyTarget') {
                              reg.staffWeeklyTarget = val === null ? null : Math.round(val * weeklyDays);
                              if (val !== null && (reg.staffMonthlyTarget === null || reg.staffMonthlyTarget === undefined)) reg.staffMonthlyTarget = Math.round(val * eff);
                            }
                            if (key === 'branchDailyTarget') {
                              reg.branchWeeklyTarget = val === null ? null : Math.round(val * weeklyDays);
                              if (val !== null && (reg.branchMonthlyTarget === null || reg.branchMonthlyTarget === undefined)) reg.branchMonthlyTarget = Math.round(val * eff);
                            }
                            reg.staffQuarterlyTarget = typeof reg.staffMonthlyTarget === 'number' ? reg.staffMonthlyTarget * 3 : null;
                            reg.branchQuarterlyTarget = typeof reg.branchMonthlyTarget === 'number' ? reg.branchMonthlyTarget * 3 : null;
                            return { ...prev, regional: reg };
                          });
                        }}
                        className="mt-1 w-full text-base font-bold text-slate-700 tabular-nums px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-slate-400 outline-none placeholder:text-slate-400 placeholder:font-normal"
                      />
                    ) : (
                      <div className="text-base font-bold text-slate-700 tabular-nums mt-1">
                        {typeof v === 'number' ? <>{fmtPts(v)} <span className="text-xs font-normal text-slate-500">pts</span></> : <span className="text-sm font-medium text-slate-400">Same</span>}
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 mt-1 leading-tight">
                      {typeof v === 'number' ? 'Target' : `Empty: the default target (${fmtPts(tForm[key])} pts)`}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
          )}

          {regGrades ? (
          <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
            <span>
              Individual Target by grade: {regGrades.grades.map((g, i) => (
                <React.Fragment key={g.id}>{i > 0 && ' · '}{g.name} <strong className="text-slate-800">{fmtPts(g.staffDailyTarget)} pts/day</strong></React.Fragment>
              ))}
            </span>
            <span>Branch Target: the sum of its staff&apos;s grade targets</span>
          </div>
          ) : (
          <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
            <span>
              Individual Target: Daily (<strong>{shownDaily} pts</strong>) × {effectiveWorkDays} work days = <strong className="text-slate-800">{Math.round(shownDaily * effectiveWorkDays)} pts/mo</strong>
            </span>
          </div>
          )}
          </div>
      </section>

      {isAdmin && <DistanceBonusCard toast={toast} />}

      {/* ───────────── 4. KPI Point Matrix ───────────── */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden" aria-label="KPI Point Matrix">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#1e5b88] shrink-0" aria-hidden />
            <h3 className="text-[13.5px] font-semibold text-slate-900">KPI Point Matrix</h3>
            <span className="text-[12px] text-slate-500 font-medium">
              · {isAdmin ? 'admin editable point weights' : 'official scoring guide'}
              {pointsFrom ? ` · points count from ${pointsFrom}, earlier months keep their old points` : ''}
            </span>
          </div>

          {catFilter !== 'Back Office' && (
            <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-700 cursor-pointer" title="Show or hide the Back Office tasks of the chosen category" data-kpi-with-bo>
              Include Back Office tasks <ToggleSwitch checked={withBo} onChange={setWithBo} label="Include Back Office tasks" />
            </label>
          )}

          {/* (1 Jan 2027) one row when it fits (1090 px): the search box takes the space left, the button names show when there is room */}
          <div className="@container w-full">
          <div className="flex flex-wrap @[1090px]:flex-nowrap items-center gap-2">
            <div className={`${CAPSULE_TRACK_COMPACT_CLS} text-[11px] @max-[1090px]:flex-wrap @max-[1090px]:!rounded-2xl`} role="tablist" aria-label="KPI category filter">
              {MATRIX_TABS.map((c) => {
                const active = catFilter === c;
                const label = c === 'ALL' ? 'All categories' : c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCatFilter(c)}
                    className={`relative px-2.5 @[1090px]:px-2 @[1400px]:px-2.5 py-1 shrink-0 rounded-full cursor-pointer transition-colors whitespace-nowrap ${
                      active ? CAPSULE_BTN_ACTIVE_CLS : CAPSULE_BTN_INACTIVE_CLS
                    }`}
                  >
                    {active && (
                      <PillMotion
                        layoutId="kpi-rules-cat-pill"
                        aria-hidden
                        transition={SPRING_TAB_PILL}
                        className={CAPSULE_PILL_CLS}
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>
            <label className="inline-flex items-center gap-2 h-[34px] w-full sm:w-52 @[1090px]:w-auto @[1090px]:flex-1 @[1090px]:min-w-[130px] @[1090px]:max-w-60 @[1090px]:ml-auto px-3 rounded-full border border-slate-200 bg-white shadow-2xs cursor-text transition focus-within:border-[#9cc3e6]">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden />
              <input
                value={find}
                onChange={(e) => setFind(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setFind(''); }}
                placeholder="Search task"
                aria-label="Search task"
                data-kpi-find
                className="flex-1 min-w-0 bg-transparent text-xs font-normal text-slate-800 !outline-none !shadow-none placeholder:text-slate-400"
              />
              {find && (
                <button type="button" onClick={() => setFind('')} aria-label="Clear search" className="p-0.5 -mr-1 rounded-full text-slate-400 hover:text-slate-600 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </label>
            {isAdmin && (
              <button type="button" onClick={exportMatrix} disabled={!sortedRules.length} data-kpi-excel aria-label="Excel" title="Download the tasks shown here as Excel" className="btn btn-secondary text-xs py-1.5 px-3 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-60">
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden /> <span className="@[1090px]:hidden @[1240px]:inline">Excel</span>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={handleSyncCheck}
                disabled={Boolean(syncBusy)}
                data-kpi-sync
                aria-label="Sync from Merchant Visit"
                title="Find every Merchant Visit app task (visits, POS Terminal and Sound Box forms) that has no KPI task yet and add it"
                className="btn btn-secondary text-xs py-1.5 px-3 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncBusy === 'check' ? 'animate-spin' : ''}`} /> <span className="@[1090px]:hidden @[1240px]:inline">Sync</span>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                aria-label="Add KPI Task"
                title="Add KPI Task"
                onClick={() => setShowAdd((s) => !s)}
                className="btn btn-primary text-xs py-1.5 px-3 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> <span className="@[1090px]:hidden @[1240px]:inline">Add Task</span>
              </button>
            )}
          </div>
          </div>
        </div>

        {isAdmin && showAdd && (
          <div className="p-4 border-b border-slate-200 bg-slate-50/70">
            <form onSubmit={handleAddRule} className={newBo ? 'block' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 items-end'}>
              <label className="sm:col-span-2 lg:col-span-7 flex items-start gap-2 text-xs text-slate-700 cursor-pointer" data-kpi-bo-toggle>
                <input
                  type="checkbox"
                  checked={newBo}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setNewBo(on);
                    setNewCode(on ? hoTaskCode(newSub) : newCat === 'Merchant Visit' && newSub.trim() ? mvCodeOf(newSub) : '');
                  }}
                  className="mt-0.5"
                />
                <span className="font-semibold">
                  Back Office task
                </span>
              </label>
              {!newBo && (<>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Task Code</label>
                <input
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  readOnly={newBo}
                  placeholder="e.g. POS_TRAINING"
                  className={`w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 font-mono uppercase ${newBo ? 'bg-slate-100 text-slate-500' : 'bg-white'}`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Category</label>
                <select
                  value={newCat}
                  onChange={(e) => {
                    const c = e.target.value as KpiCategory;
                    setNewCat(c);
                    if (c === 'Merchant Visit' && newSub.trim() && !newBo) setNewCode(mvCodeOf(newSub));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                >
                  <option value="POS Terminal">POS Terminal</option>
                  <option value="Sound Box">Sound Box</option>
                  <option value="KHQR">KHQR</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Merchant Visit">Merchant Visit</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Sub-Category</label>
                <input
                  list="kpi-sub-categories"
                  maxLength={60}
                  value={newGroup}
                  onChange={(e) => setNewGroup(e.target.value)}
                  placeholder="Choose or type"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Item Name</label>
                <input
                  value={newSub}
                  onChange={(e) => {
                    setNewSub(e.target.value);
                    if (newBo) setNewCode(hoTaskCode(e.target.value));
                    else if (newCat === 'Merchant Visit') setNewCode(mvCodeOf(e.target.value));
                  }}
                  placeholder={newCat === 'Merchant Visit' ? 'The activity name, exactly as in the app (e.g. Account Opening)' : 'e.g. Merchant Staff Training'}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Description / Rule</label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="How this task is verified"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">KPI Points</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newPts}
                    onChange={(e) => setNewPts(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Unit</label>
                  <input
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="submit" disabled={savingCode === 'NEW'} className="btn btn-primary text-xs py-1.5 px-3 flex-1 justify-center">
                  {savingCode === 'NEW' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
                </button>
                <button type="button" onClick={() => setShowAdd(false)} className="btn btn-secondary text-xs py-1.5 px-2.5">Cancel</button>
              </div>
              </>)}
            </form>
            {newBo && (
              <BackOfficeTaskBatch
                region="REG"
                existingCodes={existingCodes}
                defaultCategory={newCat}
                onSaved={onRuleSaved}
                onClose={() => { setShowAdd(false); setNewBo(false); setNewCode(''); setNewSub(''); }}
                toast={toast}
              />
            )}
          </div>
        )}

        <datalist id="kpi-sub-categories">
          {subCategories.map((g) => <option key={g} value={g} />)}
        </datalist>
        <div className="overflow-x-auto overflow-y-hidden min-h-[380px] transition-all">
          <table className="w-full text-left border-collapse min-w-[1120px]">
            <thead>
              <tr className="glass-table-thead navy-header-bar bg-[#002F4A] text-white text-[11px] font-medium uppercase tracking-wider">
                <th className="py-2.5 px-3 text-right w-11">No.</th>
                <SortTh k="category" sort={ruleSort} onSort={toggleRuleSort} className="py-2.5 px-3 whitespace-nowrap">Category</SortTh>
                <SortTh k="group" sort={ruleSort} onSort={toggleRuleSort} className="py-2.5 px-3 whitespace-nowrap">Sub-Category</SortTh>
                <SortTh k="itemId" sort={ruleSort} onSort={toggleRuleSort} className="py-2.5 px-3 whitespace-nowrap">Item ID</SortTh>
                <SortTh k="subCategory" sort={ruleSort} onSort={toggleRuleSort} className="py-2.5 px-3 whitespace-nowrap">Items</SortTh>
                <SortTh k="description" sort={ruleSort} onSort={toggleRuleSort} className="py-2.5 px-3 whitespace-nowrap">Verification &amp; Source Rule</SortTh>
                <SortTh k="unit" sort={ruleSort} onSort={toggleRuleSort} className="py-2.5 px-3 whitespace-nowrap">Unit</SortTh>
                <SortTh k="points" sort={ruleSort} onSort={toggleRuleSort} align="right" className="py-2.5 px-3 text-right whitespace-nowrap">
                  KPI Point
                </SortTh>
                <SortTh k="status" sort={ruleSort} onSort={toggleRuleSort} align="center" className="py-2.5 px-3 text-center whitespace-nowrap">Status</SortTh>
                {isAdmin && <th className="py-2.5 px-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/90 text-[13px] text-slate-700 silk-rows">
              {sortedRules.map((r, i) => (
                <KpiRuleRow
                  key={r.code}
                  rule={r}
                  index={i}
                  isAdmin={isAdmin}
                  onSaveRule={saveRule}
                  onSaveItemId={saveItemId}
                  onRequestDelete={setDeleteTarget}
                  onRequestEdit={setEditTarget}
                  savingCode={savingCode}
                  deletingCode={deletingCode}
                  isNew={newlySynced.has(r.code)}
                />
              ))}
              {findWords.length > 0 && !sortedRules.length && (
                <tr>
                  <td colSpan={10} className="py-10 px-3 text-center text-slate-500">
                    No task found{catFilter !== 'ALL' ? ' in this category' : ''}.{' '}
                    {catFilter !== 'ALL' && (
                      <button type="button" onClick={() => setCatFilter('ALL')} className="text-[#1e5b88] hover:underline cursor-pointer">Search all categories</button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {syncPreview && (
        createPortal(
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kpi-sync-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !syncBusy) setSyncPreview(null);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-700 shrink-0">
                  <RefreshCw className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="kpi-sync-title" className="text-sm font-bold text-slate-900">Sync KPI tasks from Merchant Visit</h3>
                  <p className="text-[11px] text-slate-500">
                    {syncPreview.activitiesChecked} task type(s) checked across all categories · {syncPreview.alreadyHaveRule} already have a KPI task
                  </p>
                </div>
              </div>
              <button type="button" aria-label="Close" disabled={Boolean(syncBusy)} onClick={() => setSyncPreview(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-50">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 overflow-y-auto flex flex-col gap-3 text-xs">
              {syncPreview.candidates.length > 0 ? (
                <>
                  <p className="text-slate-600">
                    These tasks have <span className="font-semibold">no KPI task of their own yet</span>. They will be added
                    <span className="font-semibold"> Inactive</span>: no KPI total changes until you check the points and switch them on.
                    Visit activities, KHQR and Credit Card tasks start at 0 pts; POS Terminal / Sound Box form tasks (e.g. Sound Box Maintenance) start at the points they earn today.
                  </p>
                  <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100" data-kpi-sync-list>
                    {syncPreview.candidates.map((c) => (
                      <li key={c.code} className="px-3 py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{c.subCategory}</div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">{c.code} · {c.category}{c.source === 'field' ? ' · POS / SB form' : ''}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-slate-800 tabular-nums">{c.visits.toLocaleString('en-US')} {c.source === 'mv' ? 'visit(s)' : 'record(s)'}{c.points != null ? ` · ${c.points} pts` : ''}</div>
                          {c.lastSeen && <div className="text-[11px] text-slate-500">last {new Date(c.lastSeen).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</div>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-slate-600">Every Merchant Visit app task already has a KPI task, except the ones you deleted.</p>
              )}
              {syncPreview.deletedSkipped.length > 0 && (
                <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5 cursor-pointer">
                  <input type="checkbox" checked={syncIncludeDeleted} onChange={(e) => setSyncIncludeDeleted(e.target.checked)} className="mt-0.5" data-kpi-sync-include-deleted />
                  <span className="text-amber-900">
                    Also bring back {syncPreview.deletedSkipped.length} task(s) you deleted, with their old points and setting:{' '}
                    <span className="font-semibold">{syncPreview.deletedSkipped.map((d) => d.subCategory).join(', ')}</span>
                  </span>
                </label>
              )}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setSyncPreview(null)} disabled={Boolean(syncBusy)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={handleSyncApply} data-kpi-sync-apply
                disabled={Boolean(syncBusy) || (!syncPreview.candidates.length && !syncIncludeDeleted)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] hover:text-[#144741] border border-[#c3e0da] hover:border-[#9fd0c7] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer transition">
                {syncBusy === 'apply' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add {syncPreview.candidates.length + (syncIncludeDeleted ? syncPreview.deletedSkipped.length : 0)} KPI task(s)
              </button>
            </div>
          </div>
        </div>,
        document.body
        )
      )}

      {editTarget && <KpiRuleEditDialog key={editTarget.code} rule={editTarget} onSave={saveEdit} onClose={() => setEditTarget(null)} />}

      {deleteTarget && (
        createPortal(
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-kpi-rule-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingCode) setDeleteTarget(null);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="delete-kpi-rule-title" className="text-sm font-bold text-slate-900">
                    Delete KPI Type
                  </h3>
                  <p className="text-[11px] text-slate-500">Permanent rule removal</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingCode && setDeleteTarget(null)}
                disabled={Boolean(deletingCode)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                aria-label="Close delete dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 text-sm">{deleteTarget.subCategory}</span>
                  <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border shrink-0 ${(isHoTaskCode(deleteTarget.code) ? CAT_COLORS.Other : (CAT_COLORS[deleteTarget.category] || CAT_COLORS.Other)).badge}`}>
                    {ruleLabel(deleteTarget)}
                  </span>
                </div>
                <div className="text-slate-600">
                  Code: <span className="font-mono font-semibold text-slate-800">{deleteTarget.code}</span>
                  {' · '}
                  Weight: <span className="font-semibold text-slate-800 tabular-nums">{fmtPts(deleteTarget.points)} pts</span>{' '}
                  <span className="text-slate-500">({deleteTarget.unit})</span>
                </div>
                {deleteTarget.description && (
                  <div className="text-[11px] text-slate-500 leading-snug">{deleteTarget.description}</div>
                )}
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                This permanently removes <span className="font-semibold text-slate-800">{deleteTarget.subCategory}</span> from KPI Points &amp; Rules and stops counting it toward KPI points and tasks. Underlying activity submissions and the Audit Trail are preserved. &quot;Sync from Merchant Visit&quot; will not add it back unless you choose to.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={Boolean(deletingCode)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-kpi-confirm-delete={deleteTarget.code}
                onClick={handleConfirmDeleteRule}
                disabled={Boolean(deletingCode)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {deletingCode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {deletingCode ? 'Deleting...' : 'Delete KPI Type'}
              </button>
            </div>
          </div>
        </div>,
        document.body
        )
      )}
    </div>
  );
});
