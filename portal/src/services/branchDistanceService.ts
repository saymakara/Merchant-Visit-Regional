/**
 * (23 Dec 2026) Regional portal: Branch Codes with their location, and the KPI distance bonus.
 * Database functions from 20261223_03_branch_locations_distance_bonus.sql. Every rule is checked again on the server.
 */
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { emitPortalSync } from '../utils/portalSync';
import { clearKpiSummaryCache } from './kpiService';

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

export type DistanceCode = 'KHQR_FAR_BONUS' | 'POS_FAR_BONUS' | 'SB_FAR_BONUS';
export const DISTANCE_LABEL: Record<DistanceCode, string> = { KHQR_FAR_BONUS: 'KHQR', POS_FAR_BONUS: 'POS Terminal', SB_FAR_BONUS: 'Sound Box' };
export interface DistanceRule {
  code: DistanceCode; active: boolean; min_km: number; points: number; start_on: string; base: number | null; updated_by: string | null;
}
export interface DistanceSettings {
  rules: DistanceRule[];
  /** installations of the last 30 days per whole kilometre ("none": no branch or merchant location) */
  last30: Partial<Record<DistanceCode, Record<string, number>>>;
}
export const fetchDistanceSettings = (): Promise<DistanceSettings> => call('kpi_distance_get');
export async function saveDistanceSettings(startOn: string, rules: { code: DistanceCode; active: boolean; min_km: string; points: string }[]): Promise<DistanceSettings> {
  const r = await call<DistanceSettings>('kpi_distance_save', { p: { start_on: startOn, rules } });
  clearKpiSummaryCache();
  emitPortalSync(['kpi'], { broadcast: true });
  return r;
}

export interface FarInstall {
  code: DistanceCode; ts: string; rec: string | null; merchant: string | null; staff_id: string; staff: string | null; branch: string | null;
  km: number; lat: number; lng: number; points: number; near: string | null; near_km: number | null;
}
export interface FarList { from: string; to: string; total: number; far: number; no_location: number; rows: FarInstall[] }
export const fetchFarInstalls = (from: string, to: string): Promise<FarList> => call('kpi_distance_list', { p: { from, to } });
