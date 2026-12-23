/**
 * (23 Dec 2026) Regional portal: Branch Codes. The Regional branches with their location (used by the KPI distance bonus).
 * Admins add a branch or change its name and location.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { ArrowUpRight, Building2, FileSpreadsheet, Loader2, MapPin, Pencil, Plus, RefreshCw, Save, Search, X } from 'lucide-react';
import type { ThemeMode, UserRole } from '../types';
import { usePager } from '../utils/usePager';
import { Pager } from './Pager';
import { useSort, SortTh } from '../utils/sort';
import { downloadCsv } from '../utils/exportCsv';
import { onPortalSync } from '../utils/portalSync';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import { fetchMvStaff } from '../services/mvStaffService';
import {
  RightDrawerFrame, SIM_HEADER_CLS, SIM_ICON_BOX_CLS, SIM_CLOSE_BTN_CLS, SIM_BODY_CLS, SIM_CARD_CLS, SIM_FOOTER_CLS, SIM_BTN_CANCEL_CLS, SIM_BTN_PRIMARY_CLS,
} from './RightDrawerShell';
import { fetchBranchLocations, saveBranchLocation, type BranchLocation } from '../services/branchDistanceService';
import { mapUrl, parseLatLng } from '../utils/distance';

interface Props { role: UserRole; theme?: ThemeMode; triggerToast?: (msg: string) => void }
interface Form { create: boolean; code: string; name: string; lat: string; lng: string }
const BRANCH_SORT = {
  code: (b: BranchLocation) => b.code, name: (b: BranchLocation) => b.name, staff: (b: BranchLocation) => b.staff,
  location: (b: BranchLocation) => (b.lat !== null ? 1 : isHeadOffice(b) ? 2 : 0),
};
/** (23 Dec 2026) Head Office is in the list for its staff and can be edited; a location is optional (never counted as missing) */
const isHeadOffice = (b: BranchLocation) => b.code === '100';
const noLocation = (b: BranchLocation) => b.lat === null && !isHeadOffice(b);
/** same number of decimals in every row, so the figures line up (the full value is kept, and exported) */
const coord = (n: number | null) => (n === null ? '—' : n.toFixed(6));

export const BranchLocationsTab: React.FC<Props> = ({ role, theme = 'light', triggerToast }) => {
  const isLight = theme === 'light';
  const isAdmin = role === 'SUPER_ADMIN' || role === 'ADMIN';
  const [list, setList] = useState<BranchLocation[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadBranches = useCallback(async () => {
    setLoading(true);
    try { setList(await fetchBranchLocations()); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadBranches(); }, [loadBranches]);
  useEffect(() => onPortalSync(['branches', 'staff'], () => { void loadBranches(); }), [loadBranches]);

  // staff and branches change in the Merchant Visit app too: the list, the count and the page footer follow by themselves
  useAutoRefresh(() => { void loadBranches(); void fetchMvStaff().catch(() => undefined); });

  const missing = useMemo(() => (list || []).filter(noLocation).length, [list]);
  const located = useMemo(() => (list || []).filter((b) => b.lat !== null).length, [list]);
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (list || []).filter((b) => (!missingOnly || noLocation(b)) && (!q || `${b.code} ${b.name}`.toLowerCase().includes(q))), [list, missingOnly, q]);
  const bSort = useSort(shown, BRANCH_SORT);
  const bPg = usePager(shown.length, [q, missingOnly]);

  const openForm = (b?: BranchLocation) => {
    setFormError('');
    setForm(b ? { create: !b.listed, code: b.code, name: b.name, lat: b.lat === null ? '' : String(b.lat), lng: b.lng === null ? '' : String(b.lng) }
      : { create: true, code: '', name: '', lat: '', lng: '' });
  };
  // both numbers pasted into one field ("11.4772, 104.9420" or a Google Maps link) fill the two fields
  const setCoord = (k: 'lat' | 'lng', v: string) => {
    setFormError('');
    const both = parseLatLng(v);
    setForm((f) => (f ? { ...f, ...(both || { [k]: v.trim() }) } : f));
  };
  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || saving) return;
    setSaving(true); setFormError('');
    try {
      const r = await saveBranchLocation({ ...form, code: form.code.trim(), name: form.name.trim() });
      triggerToast?.(`Branch ${form.code} ${r.created ? 'added' : 'saved'}${r.staff_linked ? ` · ${r.staff_linked} staff linked` : ''}.`);
      setForm(null);
      await loadBranches();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  const exportCsv = () => downloadCsv('Branch_Codes', ['Branch name', 'Branch code', 'Latitude', 'Longitude', 'Staff'],
    bSort.sorted.map((b) => [b.name, b.code, b.lat, b.lng, b.staff]));

  const card = isLight ? 'surface-card-light text-[#002f49]' : 'surface-card-dark text-slate-100';
  const muted = isLight ? 'text-slate-500' : 'text-slate-400';
  const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap text-center';
  const td = 'px-3 py-2.5 text-sm text-center whitespace-nowrap tabular-nums';
  const nameCol = '!text-left w-[24%] min-w-[230px]';                 // names start on one line; the other columns stay centred
  const line = isLight ? 'border-t border-slate-100' : 'border-t border-white/5';
  const inp = `px-3 py-2 rounded-xl text-sm border outline-none focus:border-[#155484] ${isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-800 border-slate-700 text-white'}`;
  const small = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer';
  const action = `${small} bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] border-[#c3e0da]`;
  const map = (lat: number, lng: number) => (
    <a href={mapUrl(lat, lng)} target="_blank" rel="noopener noreferrer" className={`${small} ${isLight ? 'text-[#155484] border-slate-200 bg-white hover:bg-slate-50' : 'text-sky-300 border-slate-600'}`}>
      Open Map <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
    </a>
  );

  return (
    <div className="flex flex-col gap-4" data-branch-locations>
      <section aria-label="Branch Codes header" className={`rounded-3xl p-6 sm:p-8 border shadow-sm ${isLight ? 'bg-slate-100 border-slate-200/90 text-slate-900' : 'bg-gradient-to-br from-slate-900 via-[#001f3f] to-slate-950 text-white border-slate-800'}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-medium tracking-tight flex items-center gap-3 leading-tight">
              <Building2 className={`w-7 h-7 sm:w-8 sm:h-8 shrink-0 ${isLight ? 'text-[#002F4A]' : 'text-[#5cc8ff]'}`} aria-hidden="true" /><span>Branch Codes</span>
            </h1>
            <p className={`text-sm sm:text-base ${isLight ? 'text-slate-600' : 'text-slate-300'}`} data-summary>
              {list ? `${list.length} branches${list.some(isHeadOffice) ? ' including Head Office' : ''} · ${located} with a location · ${missing} missing` : 'Regional branches and their location'}
            </p>
          </div>
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            <button type="button" disabled={loading} onClick={() => { void loadBranches(); }} className={`${action} px-4 py-2 rounded-xl sm:text-sm disabled:opacity-60`}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
            </button>
            <button type="button" onClick={exportCsv} disabled={!shown.length}
              className="btn btn-secondary px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> Export CSV
            </button>
            {isAdmin && <button type="button" onClick={() => openForm()} data-add-branch className={`${action} px-4 py-2 rounded-xl sm:text-sm`}><Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add branch</button>}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${muted}`} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search branch name or code" aria-label="Search" className={`${inp} w-full pl-9`} />
        </label>
        <button type="button" aria-pressed={missingOnly} data-missing onClick={() => setMissingOnly((v) => !v)}
          className={`px-4 py-2 rounded-xl text-sm font-semibold border cursor-pointer ${missingOnly ? 'bg-[#155484] text-white border-[#155484]' : isLight ? 'bg-white text-slate-700 border-slate-200' : 'bg-slate-800 text-slate-200 border-slate-700'}`}>
          Missing location ({missing})
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm px-4 py-3">{error}</p>}

      <div className={`rounded-2xl overflow-hidden ${card}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px]" data-branch-table>
            <thead><tr>
              <th className={th}>No.</th>
              <SortTh k="name" sort={bSort.sort} onSort={bSort.toggle} className={`${th} ${nameCol}`} align="left">Branch name</SortTh>
              <SortTh k="code" sort={bSort.sort} onSort={bSort.toggle} className={th} align="center">Branch code</SortTh>
              <th className={th}>Latitude</th><th className={th}>Longitude</th>
              <SortTh k="staff" sort={bSort.sort} onSort={bSort.toggle} className={th} align="center">Staff</SortTh>
              <SortTh k="location" sort={bSort.sort} onSort={bSort.toggle} className={th} align="center">Location</SortTh>
              <th className={th}>Map</th>{isAdmin && <th className={th}>Action</th>}
            </tr></thead>
            <tbody>
              {bSort.sorted.slice(bPg.start, bPg.drawEnd).map((b, i) => (
                <tr key={b.code} className={line} data-branch={b.code}>
                  <td className={`${td} ${muted}`}>{bPg.start + i + 1}</td>
                  <td className={`${td} ${nameCol} font-medium`}>{b.name}{!b.listed && <span className={`block text-[11px] ${muted}`}>From the staff list, not added yet</span>}</td>
                  <td className={`${td} font-semibold`}>{b.code}</td>
                  <td className={td}>{coord(b.lat)}</td><td className={td}>{coord(b.lng)}</td>
                  <td className={td}>{b.staff}</td>
                  <td className={td}>
                    {isHeadOffice(b) && b.lat === null ? <span className={muted}>Not needed</span> : <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11.5px] border ${b.lat === null ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}`}>{b.lat === null ? 'Missing' : 'Saved'}</span>}
                  </td>
                  <td className={td}>{b.lat !== null && b.lng !== null ? map(b.lat, b.lng) : '—'}</td>
                  {isAdmin && (
                    <td className={td}>
                      <button type="button" onClick={() => openForm(b)} data-edit={b.code} className={action}>
                        {!b.listed ? <><Plus className="w-3 h-3" aria-hidden="true" /> Add branch</> : b.lat === null && !isHeadOffice(b) ? <><MapPin className="w-3 h-3" aria-hidden="true" /> Add location</> : <><Pencil className="w-3 h-3" aria-hidden="true" /> Edit</>}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={9} className={`${td} ${muted} py-8`}>{loading ? 'Loading…' : 'No branch matches.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager pg={bPg} label="branches" />
      </div>

      {createPortal(
        <AnimatePresence>
          {form && (
            <RightDrawerFrame onClose={() => setForm(null)} zClass="z-[9999]" isLight={isLight} busy={saving} ariaLabel={form.create ? 'Add branch' : `Edit branch ${form.code}`}>
              <div className={`${SIM_HEADER_CLS} flex items-center justify-between gap-3`}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className={SIM_ICON_BOX_CLS}><MapPin className="w-4 h-4" aria-hidden="true" /></div>
                  <h3 className="text-base font-bold text-white truncate">{form.create ? 'Add branch' : `${form.code} ${form.name}`}</h3>
                </div>
                <button type="button" onClick={() => setForm(null)} disabled={saving} aria-label="Close" className={SIM_CLOSE_BTN_CLS}><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={saveForm} className="flex-1 flex flex-col min-h-0" data-branch-form>
                <div className={SIM_BODY_CLS}>
                  <div className={SIM_CARD_CLS}>
                    <label className="block text-xs font-semibold">Branch code (3 digits)
                      <input required value={form.code} disabled={!form.create} inputMode="numeric" maxLength={3} pattern="[0-9]{3}" onChange={(e) => setForm({ ...form, code: e.target.value })} name="code" className={`${inp} w-full mt-1 disabled:opacity-60`} />
                    </label>
                    <label className="block text-xs font-semibold">Branch name
                      <input required value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} name="name" className={`${inp} w-full mt-1`} />
                    </label>
                  </div>
                  <div className={SIM_CARD_CLS}>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold">Latitude
                        <input value={form.lat} onChange={(e) => setCoord('lat', e.target.value)} name="lat" placeholder="11.477236" className={`${inp} w-full mt-1`} />
                      </label>
                      <label className="block text-xs font-semibold">Longitude
                        <input value={form.lng} onChange={(e) => setCoord('lng', e.target.value)} name="lng" placeholder="104.942041" className={`${inp} w-full mt-1`} />
                      </label>
                    </div>
                    <p className={`text-xs ${muted}`}>In Google Maps, right-click the branch and copy the two numbers. Paste both into either field. Changing a location works out the distance bonus again.</p>
                    {/^\d+(\.\d+)?$/.test(form.lat) && /^\d+(\.\d+)?$/.test(form.lng) && map(Number(form.lat), Number(form.lng))}
                  </div>
                  {formError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm px-4 py-3">{formError}</p>}
                </div>
                <div className={SIM_FOOTER_CLS}>
                  <button type="button" onClick={() => setForm(null)} disabled={saving} className={SIM_BTN_CANCEL_CLS}>Cancel</button>
                  <button type="submit" disabled={saving} className={SIM_BTN_PRIMARY_CLS}>{saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save branch</button>
                </div>
              </form>
            </RightDrawerFrame>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
};
