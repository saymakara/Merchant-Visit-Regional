/**
 * (23 Dec 2026) Regional portal: Branch Codes with their location, and the KPI distance bonus.
 * Database functions from 20261223_03_branch_locations_distance_bonus.sql. Every rule is checked again on the server.
 */
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { emitPortalSync } from '../utils/portalSync';
import { clearKpiSummaryCache } from './kpiService';
import type { DistanceRef } from '../utils/distance';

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
export interface DistanceRule {
  code: string; base_code: string; name: string; category: string;
  active: boolean; min_km: number; points: number; start_on: string; base: number | null; updated_by: string | null;
}
export interface DistanceOption { base_code: string; name: string; category: string; base: number }
export interface DistanceSettings {
  rules: DistanceRule[];
  /** sub-categories a rule can be added for */
  options: DistanceOption[];
  /** records of the last 30 days by sub-category and whole kilometre ("none": no branch or merchant location) */
  last30: Record<string, Record<string, number>>;
}
export async function fetchDistanceSettings(): Promise<DistanceSettings> {
  const s = await call<DistanceSettings>('kpi_distance_get');
  if (!Array.isArray(s?.options)) throw new Error('The database part is not installed yet. Please run 20261223_11_distance_bonus_rules.sql in Supabase.');
  return s;
}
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
