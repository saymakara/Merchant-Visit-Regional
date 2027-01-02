/**
 * (23 Dec 2026) Regional portal: Branch Codes with their location, and the KPI distance bonus.
 * Database functions from 20261223_03_branch_locations_distance_bonus.sql. Every rule is checked again on the server.
 */
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { emitPortalSync } from '../utils/portalSync';
import { clearKpiSummaryCache } from './kpiService';
import { recordKm, roadPlace, type DistanceRef, type RoadPlace } from '../utils/distance';

const NOT_READY = 'The database part is not installed yet. Please run 20261223_03_branch_locations_distance_bonus.sql in Supabase.';
async function call<T>(fn: string, args?: { p: object }): Promise<T> {
  if (!isSupabaseConfigured) throw new Error('The portal is not connected to the database.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(/PGRST202|42883|Could not find the function|does not exist \(/i.test(`${error.code || ''} ${error.message}`) && !/Branch Code/.test(error.message) ? NOT_READY : error.message);
  return data as T;
}

export interface BranchLocation {
  id: string; code: string; name: string; lat: number | null; lng: number | null;
  /** false: written in the staff list but not a Branch Code yet */
  listed: boolean; staff: number;
}
export const fetchBranchLocations = (): Promise<BranchLocation[]> => call('branch_locations');
export async function saveBranchLocation(b: { code: string; name: string; lat: string; lng: string; create: boolean }): Promise<{ created: boolean; staff_linked: number }> {
  const r = await call<{ created: boolean; staff_linked: number }>('branch_location_save', { p: b });
  clearKpiSummaryCache();
  emitPortalSync(['branches', 'kpi'], { broadcast: true });
  return r;
}

/** the distance used by the lists of each product (a sub-category rule has its own code) */
export type DistanceCode = 'KHQR_FAR_BONUS' | 'POS_FAR_BONUS' | 'SB_FAR_BONUS';
interface DistanceRule {
  code: string; base_code: string; name: string; category: string;
  active: boolean; min_km: number; points: number; start_on: string; base: number | null; updated_by: string | null;
}
interface DistanceOption { base_code: string; name: string; category: string; base: number }
export interface DistanceSettings {
  rules: DistanceRule[];
  /** sub-categories a rule can be added for */
  options: DistanceOption[];
  /** records of the last 30 days by sub-category and whole kilometre ("none": no branch or merchant location) */
  last30: Record<string, Record<string, number>>;
}
/** (2 Jan 2027, SQL 25) the rules only: the counts of the last 30 days follow with fetchDistanceCounts. Before SQL 25: everything at once. */
export async function fetchDistanceSettings(): Promise<DistanceSettings> {
  const s = await call<DistanceSettings>('kpi_distance_rules_get').catch((e) => { if (e instanceof Error && e.message === NOT_READY) return call<DistanceSettings>('kpi_distance_get'); throw e; });
  if (!Array.isArray(s?.options)) throw new Error('The database part is not installed yet. Please run 20261223_11_distance_bonus_rules.sql in Supabase.');
  return s;
}
export const fetchDistanceCounts = (codes: string[]): Promise<DistanceSettings['last30']> => call('kpi_distance_counts', { p: { codes } });
export async function saveDistanceSettings(startOn: string, rules: { code: string | null; base_code: string; active: boolean; min_km: string; points: string }[], deleted: string[]): Promise<DistanceSettings> {
  const r = await call<DistanceSettings>('kpi_distance_save', { p: { start_on: startOn, rules, deleted } });
  clearKpiSummaryCache();
  emitPortalSync(['kpi'], { broadcast: true });
  return r;
}

/** Branch locations + the typed distances for the lists (20261223_08). Kept until a branch or a KPI setting changes. */
let refOnce: Promise<DistanceRef | null> | null = null;
export function fetchDistanceRef(fresh = false): Promise<DistanceRef | null> {
  if (fresh || !refOnce) refOnce = call<DistanceRef>('branch_distance_ref').catch(() => { refOnce = null; return null; });
  return refOnce;
}

/**
 * (27 Dec 2026) Road distances of the records on the page (SQL 16). The cells of one page ask together: one request, answers kept.
 * null = the road is not known yet (or SQL 16 is not installed): the list shows the straight line. Asked again after 5 minutes.
 */
const roadKept = new Map<string, { km: number | null; at: number }>();
let roadAsk: Map<string, { p: RoadPlace; done: ((km: number | null) => void)[] }> | null = null;
const ROAD_AGAIN_MS = 5 * 60_000;
export function clearRoadKm(): void { roadKept.clear(); }
export function fetchRoadKm(p: RoadPlace): Promise<number | null> {
  const key = `${p.b}|${p.a}|${p.o}`, hit = roadKept.get(key);
  if (hit && (hit.km !== null || Date.now() - hit.at < ROAD_AGAIN_MS)) return Promise.resolve(hit.km);
  return new Promise((done) => {
    if (!roadAsk) { roadAsk = new Map(); setTimeout(() => { const m = roadAsk!; roadAsk = null; void sendRoadAsk(m); }, 20); }
    const w = roadAsk.get(key);
    if (w) w.done.push(done); else roadAsk.set(key, { p, done: [done] });
  });
}
type Row = Parameters<typeof roadPlace>[0];
/** the road distances of many records at once (exports, the "20 km or more" filter); then knownKm answers without waiting */
export async function loadRoadKm(ref: DistanceRef | null, rows: Row[]): Promise<void> {
  await Promise.all(rows.filter((e) => recordKm(ref, e) !== null).map((e) => fetchRoadKm(roadPlace(e))));
}
/** by road when known, else the straight line; never shorter than the straight line (as the KPI) */
export function knownKm(ref: DistanceRef | null, e: Row): number | null {
  const line = recordKm(ref, e), p = roadPlace(e);
  return line === null ? null : Math.max(line, roadKept.get(`${p.b}|${p.a}|${p.o}`)?.km ?? 0);
}
async function sendRoadAsk(m: NonNullable<typeof roadAsk>): Promise<void> {
  const all = [...m.entries()];
  if (roadKept.size > 20_000) roadKept.clear();
  for (let i = 0; i < all.length; i += 1000) {
    const part = all.slice(i, i + 1000);
    const { data } = await supabase.rpc('branch_road_km', { p: part.map(([, w]) => w.p) }).then((r) => r, () => ({ data: null }));
    const kms = Array.isArray(data) ? (data as (number | null)[]) : [];
    part.forEach(([key, w], n) => {
      const km = typeof kms[n] === 'number' ? kms[n] : null;
      roadKept.set(key, { km, at: Date.now() });
      w.done.forEach((f) => f(km));
    });
  }
}
