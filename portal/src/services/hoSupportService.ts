/**
 * (4 Dec 2026) HO Support tasks. HO Support staff have no task in the Merchant Visit app, so an admin records their work
 * in the portal (sidebar -> Back Office KPI). Each HO task is a KPI rule "MV_HO_<NAME>", made in Settings -> KPI Points
 * & Rules ("Back Office task") with its own points and category; an entry is saved as Merchant Visit task(s) of that staff member, so every KPI figure counts it the
 * same way as a phone app task. Database: 20261204_01_mv_4_13_ho_support_staff_zone_leads.sql.
 */
import { supabase } from '../lib/supabase';
import { emitPortalSync, registerPortalCacheInvalidator } from '../utils/portalSync';
import { cacheOwner, clearOnUserChange } from '../utils/userScopedCache';

/** (5 Dec 2026) Back Office KPI is kept apart for Phnom Penh and Regional: a task belongs to one of them (its code says
 *  which: MV_HO_REG_<NAME> = Regional, any other MV_HO_<NAME> = Phnom Penh), and each portal user sees only the tasks of their
 *  own user type (Settings -> Staff Accounts -> User type). */
export type HoRegion = 'PP' | 'REG';
export const HO_REG_PREFIX = 'MV_HO_REG_';
export const hoTaskRegion = (code: string): HoRegion => (String(code || '').startsWith(HO_REG_PREFIX) ? 'REG' : 'PP');
export const HO_REGION_LABEL: Record<HoRegion, string> = { PP: 'Phnom Penh', REG: 'Regional' };

export interface HoTask {
  code: string;
  name: string;
  points: number;
  pointsRegional: number | null;
  active: boolean;
}
export interface HoStaff {
  staffId: string;
  name: string;
  branch: string;
}
/** The signed-in portal user (SQL 20261204_03): every portal user records only their own daily KPI.
 *  inKpi: the Staff ID is in the KPI staff list (only then the tasks count in KPI Performance).
 *  days: how far back an entry can be dated. */
export interface HoMe {
  staffId: string;
  name: string;
  inKpi: boolean;
  days: number;
  /** (5 Dec 2026) the user type of the portal account (Phnom Penh unless set to Regional) */
  region: HoRegion;
}
export interface HoEntry {
  batch: string;
  staffId: string;
  staffName: string;
  code: string;
  task: string;
  qty: number;
  day: string;
  note: string;
  recordedBy: string;
  at: string;
}

export const HO_SQL_MSG = 'Run the SQL of 4 Dec 2026 (20261204_01_mv_4_13_ho_support_staff_zone_leads.sql) first.';
export const HO_SQL3_MSG = 'My Daily KPI needs the SQL 20261204_03_my_daily_kpi_all_users.sql. Please ask Super Admin to run it.';
const missing = (m: string) => /ho_support_setup|ho_entry_|does not exist|schema cache/i.test(m);

/** A Back Office task's KPI code (made in Settings -> KPI Points & Rules, "Back Office task"). */
export const isHoTaskCode = (code: string): boolean => /^MV_HO_[A-Z0-9_]+$/.test(String(code || ''));

/** The KPI code of an HO task name: "Stock count" -> MV_HO_STOCK_COUNT, or MV_HO_REG_STOCK_COUNT for Regional
 *  ('' = not a usable name). */
export function hoTaskCode(name: string, region: HoRegion = 'PP'): string {
  const core = String(name || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!core) return '';
  return ((region === 'REG' ? HO_REG_PREFIX : 'MV_HO_') + core).slice(0, 40).replace(/_+$/, '');
}

export interface HoSetupPayload {
  tasks: HoTask[];
  staff: HoStaff[];
  me: HoMe | null;
}

const HO_SETUP_STORAGE_KEY = 'my_daily_kpi_setup_v1';
const HO_ENTRIES_STORAGE_PREFIX = 'my_daily_kpi_entries_v1:';
const HO_FRESH_MS = 45_000;
const HO_DISK_TTL_MS = 24 * 60 * 60_000;

let setupMem: { data: HoSetupPayload; at: number } | null = null;
let setupInflight: Promise<HoSetupPayload> | null = null;
const entriesMem = new Map<number, { data: HoEntry[]; at: number }>();
const entriesInflight = new Map<number, Promise<HoEntry[]>>();

function readScopedStorage<T>(key: string): { data: T; at: number } | null {
  const owner = cacheOwner();
  for (const store of [typeof sessionStorage !== 'undefined' ? sessionStorage : null, typeof localStorage !== 'undefined' ? localStorage : null]) {
    if (!store) continue;
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { at?: number; uid?: string | null; data?: T };
      if (!parsed || parsed.data === undefined || typeof parsed.at !== 'number') continue;
      if (Date.now() - parsed.at > HO_DISK_TTL_MS) continue;
      if (owner !== undefined && parsed.uid !== owner) continue;
      return { data: parsed.data, at: parsed.at };
    } catch { /* ignore malformed storage */ }
  }
  return null;
}

function writeScopedStorage(key: string, data: unknown, at: number): void {
  const blob = JSON.stringify({ at, uid: cacheOwner() ?? null, data });
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, blob); } catch { /* ignore */ }
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, blob); } catch { /* ignore */ }
}

function clearHoStorage(): void {
  for (const store of [typeof sessionStorage !== 'undefined' ? sessionStorage : null, typeof localStorage !== 'undefined' ? localStorage : null]) {
    if (!store) continue;
    try {
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k && (k === HO_SETUP_STORAGE_KEY || k.startsWith(HO_ENTRIES_STORAGE_PREFIX))) store.removeItem(k);
      }
    } catch { /* ignore */ }
  }
}

clearOnUserChange(() => {
  setupMem = null;
  setupInflight = null;
  entriesMem.clear();
  entriesInflight.clear();
  clearHoStorage();
});

registerPortalCacheInvalidator(['kpi', 'mv', 'ho', 'staff'], () => {
  if (setupMem) setupMem = { data: setupMem.data, at: 0 };
  entriesMem.forEach((v, k) => entriesMem.set(k, { data: v.data, at: 0 }));
});

export function getCachedHoSetup(): HoSetupPayload | null {
  if (setupMem) return setupMem.data;
  const hit = readScopedStorage<HoSetupPayload>(HO_SETUP_STORAGE_KEY);
  if (hit && hit.data && Array.isArray(hit.data.tasks)) {
    setupMem = hit;
    return hit.data;
  }
  return null;
}

export function isHoSetupFresh(maxAgeMs = HO_FRESH_MS): boolean {
  if (!setupMem) getCachedHoSetup();
  return Boolean(setupMem && Date.now() - setupMem.at < maxAgeMs);
}

export function getCachedHoEntries(days = 31): HoEntry[] | null {
  const mem = entriesMem.get(days);
  if (mem) return mem.data;
  const hit = readScopedStorage<HoEntry[]>(`${HO_ENTRIES_STORAGE_PREFIX}${days}`);
  if (hit && Array.isArray(hit.data)) {
    entriesMem.set(days, hit);
    return hit.data;
  }
  return null;
}

export function isHoEntriesFresh(days = 31, maxAgeMs = HO_FRESH_MS): boolean {
  if (!entriesMem.has(days)) getCachedHoEntries(days);
  const mem = entriesMem.get(days);
  return Boolean(mem && Date.now() - mem.at < maxAgeMs);
}

export async function fetchHoSetup(force = false): Promise<HoSetupPayload> {
  if (!force && setupMem && Date.now() - setupMem.at < HO_FRESH_MS) return setupMem.data;
  if (!force && setupInflight) return setupInflight;
  let task!: Promise<HoSetupPayload>;
  task = (async () => {
    const { data, error } = await supabase.rpc('ho_support_setup');
    if (error) throw new Error(missing(error.message) ? HO_SQL_MSG : error.message);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d: any = data || {};
    const out: HoSetupPayload = {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tasks: (Array.isArray(d.tasks) ? d.tasks : []).map((t: any) => ({
        code: String(t.code || ''), name: String(t.name || ''), points: Number(t.points) || 0,
        pointsRegional: t.points_regional == null ? null : Number(t.points_regional), active: t.active !== false,
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      staff: (Array.isArray(d.staff) ? d.staff : []).map((s: any) => ({
        staffId: String(s.staff_id || ''), name: String(s.name || s.staff_id || ''), branch: String(s.branch || ''),
      })).filter((s: HoStaff) => s.staffId),
      // null: the SQL of 20261204_03 is not run yet (no in_kpi) -> the page asks for it
      me: d.me && d.me.staff_id && 'in_kpi' in d.me ? {
        staffId: String(d.me.staff_id), name: String(d.me.name || d.me.staff_id), inKpi: d.me.in_kpi === true,
        days: Number(d.me.days) || 7,
        region: /^reg/i.test(String(d.me.region || '')) ? 'REG' : 'PP',   // (5 Dec 2026) before the SQL of 5 Dec: Phnom Penh
      } : null,
    };
    const now = Date.now();
    setupMem = { data: out, at: now };
    writeScopedStorage(HO_SETUP_STORAGE_KEY, out, now);
    return out;
  })();
  setupInflight = task;
  try {
    return await task;
  } finally {
    if (setupInflight === task) setupInflight = null;
  }
}

export async function fetchHoEntries(days = 31, force = false): Promise<HoEntry[]> {
  const mem = entriesMem.get(days);
  if (!force && mem && Date.now() - mem.at < HO_FRESH_MS) return mem.data;
  const existing = entriesInflight.get(days);
  if (!force && existing) return existing;
  let task!: Promise<HoEntry[]>;
  task = (async () => {
    const { data, error } = await supabase.rpc('ho_entry_list', { p: { days } });
    if (error) throw new Error(missing(error.message) ? HO_SQL_MSG : error.message);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list: any[] = Array.isArray((data as any)?.entries) ? (data as any).entries : [];
    const out = list.map((e) => ({
      batch: String(e.batch || ''), staffId: String(e.staff_id || ''), staffName: String(e.staff_name || ''), code: String(e.code || ''),
      task: String(e.task || ''), qty: Number(e.qty) || 0, day: String(e.day || ''), note: String(e.note || ''),
      recordedBy: String(e.recorded_by || ''), at: String(e.at || ''),
    })).filter((e) => e.batch);
    const now = Date.now();
    entriesMem.set(days, { data: out, at: now });
    writeScopedStorage(`${HO_ENTRIES_STORAGE_PREFIX}${days}`, out, now);
    return out;
  })();
  entriesInflight.set(days, task);
  try {
    return await task;
  } finally {
    if (entriesInflight.get(days) === task) entriesInflight.delete(days);
  }
}

/** (6 Dec 2026, speed) Warm My Daily KPI setup + entries on sidebar hover so clicking opens immediately. */
export function prefetchHoKpi(days = 31): Promise<void> {
  return Promise.allSettled([fetchHoSetup(false), fetchHoEntries(days, false)]).then(() => {});
}

export async function addHoEntry(
  e: { staffId: string; code: string; date: string; qty: number; note: string },
  opts?: { silentSync?: boolean }
): Promise<{ batch: string; added: number }> {
  const { data, error } = await supabase.rpc('ho_entry_add', { p: { staff_id: e.staffId, code: e.code, date: e.date, qty: e.qty, note: e.note } });
  if (error) throw new Error(missing(error.message) ? HO_SQL_MSG : error.message);
  entriesMem.forEach((v, k) => entriesMem.set(k, { data: v.data, at: 0 }));
  if (!opts?.silentSync) emitPortalSync(['ho', 'kpi'], { broadcast: true });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { batch: String((data as any)?.batch || ''), added: Number((data as any)?.added) || 0 };
}

export async function deleteHoEntry(batch: string): Promise<number> {
  const { data, error } = await supabase.rpc('ho_entry_delete', { p: { batch } });
  if (error) throw new Error(missing(error.message) ? HO_SQL_MSG : error.message);
  entriesMem.forEach((v, k) => {
    const next = v.data.filter((x) => x.batch !== batch);
    entriesMem.set(k, { data: next, at: Date.now() });
    writeScopedStorage(`${HO_ENTRIES_STORAGE_PREFIX}${k}`, next, Date.now());
  });
  emitPortalSync(['ho', 'kpi'], { broadcast: true });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return Number((data as any)?.deleted) || 0;
}
