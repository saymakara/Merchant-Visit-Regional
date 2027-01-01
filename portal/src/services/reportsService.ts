/**
 * (23 Dec 2026) Performance Report: portal data only (no Google Sheet), the same as the Phnom Penh portal.
 * Database functions from 20261223_01_performance_report.sql: perf_report, perf_hours.
 */
import { supabase } from '../lib/supabase';

const NOT_READY = 'The database part is not installed yet. Please run 20261223_01_performance_report.sql in Supabase.';

function rpcError(error: any): Error {
  const code = String(error?.code || '');
  const msg = String(error?.message || error || 'Unknown error');
  if (code === 'PGRST202' || code === '42883' || /could not find the function|does not exist/i.test(msg)) return new Error(NOT_READY);
  return new Error(msg.replace(/^INPUT:\s*/, ''));
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('The portal is not connected to the database.');
  const { data, error } = args === undefined ? await supabase.rpc(fn) : await supabase.rpc(fn, args);
  if (error) throw rpcError(error);
  return data as T;
}

// ------------------------------------------------------------------ Performance Report
/** The counts the app's Performance Report uses (same keys). */
export type PerfKey =
  | 'posNew' | 'posRep' | 'posFix' | 'posMnt' | 'posBat' | 'posTrn' | 'posRet' | 'posOff'
  | 'sbNew' | 'sbRep' | 'sbFix' | 'sbMnt' | 'sbRet'
  | 'qrNew' | 'qrRep' | 'giant' | 'qrFix' | 'visits' | 'onb' | 'acc' | 'loan'
  | 'ccChk' | 'ccOnb' | 'ccDel' | 'booth' | 'vip'
  | `mv:${string}`;   // one Merchant Visit activity, e.g. 'mv:QR Refreshment'
export type PerfCounts = Partial<Record<PerfKey, number>>;

interface PerfStaff {
  id: string; name: string; branch: string; supervisor: string | null; active: boolean; zone_lead: string | null;
  cur: PerfCounts; prev: PerfCounts;
}
interface PerfBoothMember { id: string; name: string; branch: string; hours: string; qr_new: number; qr_rep: number; visits: number; onb: number; acc: number; giant: number; qr_fix: number }
export interface PerfBooth {
  tag: string; name: string; owner: string; day: string; staff: number;
  qr_new: number; qr_rep: number; visits: number; onb: number; acc: number; giant: number; qr_fix: number;
  members: PerfBoothMember[];
}
export interface PerfPerson { id: string; name: string; branch: string; zone_lead: string | null; supervisor?: string | null }
export interface PerfReport {
  period: { from: string; to: string; pfrom: string; pto: string };
  staff: PerfStaff[];
  daily: Array<{ d: string; k: PerfKey; n: number }>;
  pdaily: Array<{ d: string; k: PerfKey; n: number }>;
  branches: string[];
  supervisors: string[];
  booths: PerfBooth[];
  zone_leads?: string[];   // the active Team-Leads
  people?: PerfPerson[];   // everyone in the report, for the Staff drop-down
}

/** (27 Dec 2026) Cross-Sales counts on its own: the database's Merchant Visits also hold New KHQR Onboarding, Account Opening and
 *  (2 Jan 2027) Referral Loan, so these are taken out of them here, once per answer. Total Activities stays the same. */
const LOAN: PerfKey = 'mv:Referral Loan';
function splitCrossSales(r: PerfReport): PerfReport {
  const own = (c?: { visits?: number; onb?: number; acc?: number; loan?: number }) => { if (c?.visits) c.visits -= (c.onb || 0) + (c.acc || 0) + (c.loan || 0); };
  const counts = (c?: PerfCounts) => { if (c?.[LOAN]) { c.loan = c[LOAN]; delete c[LOAN]; } own(c); };
  (r.staff || []).forEach((s) => { counts(s.cur); counts(s.prev); });
  (r.booths || []).forEach((b) => { own(b); (b.members || []).forEach((m) => own(m)); });
  [r.daily, r.pdaily].forEach((rows) => {
    const cross = new Map<string, number>();
    (rows || []).forEach((x) => { if (x.k === LOAN) x.k = 'loan'; if (x.k === 'onb' || x.k === 'acc' || x.k === 'loan') cross.set(x.d, (cross.get(x.d) || 0) + x.n); });
    (rows || []).forEach((x) => { if (x.k === 'visits') x.n -= cross.get(x.d) || 0; });
  });
  return r;
}

export async function fetchPerfReport(args: { from: string; to: string; pfrom: string; pto: string; branch?: string; zone_lead?: string; staff?: string }): Promise<PerfReport> {
  return splitCrossSales(await call<PerfReport>('perf_report', { p: args }));
}

/** quick = the last result of this view, if there is one, with its age in seconds; otherwise fresh figures (age 0).
 *  prev: this view as it was on the days before, used only when quick finds nothing of today. Without SQL 14: the call used before. */
export async function fetchPerfPage(args: Parameters<typeof fetchPerfReport>[0], quick: boolean, prev: object[] = []): Promise<{ age: number; r: PerfReport }> {
  try {
    const got = await call<{ age: number; r: PerfReport }>('perf_page', { p: quick && prev.length ? { ...args, quick, prev } : { ...args, quick } });
    splitCrossSales(got.r);
    return got;
  } catch (e: any) {
    if (String(e?.message || '') !== NOT_READY) throw e;
    return { age: 0, r: await fetchPerfReport(args) };
  }
}

/** Total Activities by hour of submission (Phnom Penh time), for the people and dates of an open report.
 *  no_hour: KHQR entries kept as daily totals only (older than the retention period): they have no hour. */
export interface PerfHours { cur: Array<{ h: number; n: number }>; prev: Array<{ h: number; n: number }>; no_hour?: number }
export const fetchPerfHours = (r: PerfReport) => call<PerfHours>('perf_hours', { p: { ...r.period, staff_ids: r.staff.map((s) => s.id) } });

/** The lines of the report, by section, as the app's message (Style A). sub: counted inside another line, not in the total. */
export type PerfLine = { k: PerfKey; label: string; sub?: boolean };
/** total: the keys of the section's own figure (default: its lines that are not sub). mv: the Merchant Visit activities come first. */
export const PERF_SECTIONS: Array<{ title: string; short: string; lines: PerfLine[]; total?: PerfKey[]; mv?: boolean }> = [
  { title: 'POS Terminal Operation', short: 'POS Terminal', lines: [
    { k: 'posNew', label: 'POS Installations' }, { k: 'posRep', label: 'POS Replacements' },
    { k: 'posFix', label: 'POS Issue Fixes (Operational Support)' }, { k: 'posMnt', label: 'POS Maintenance (In-Active)' },
    { k: 'posBat', label: 'Battery Replacements' }, { k: 'posTrn', label: 'Refreshment Trainings' },
    { k: 'posRet', label: 'Return & Terminate' }, { k: 'posOff', label: 'Offline Counts' }] },
  { title: 'Sound Box Operation', short: 'Sound Box', lines: [
    { k: 'sbNew', label: 'Sound Box Installations' }, { k: 'sbRep', label: 'Sound Box Replacements' },
    { k: 'sbFix', label: 'Sound Box Issue Fixes (Operational Support)' }, { k: 'sbMnt', label: 'Sound Box Maintenance' },
    { k: 'sbRet', label: 'Return & Terminate' }] },
  { title: 'Static KHQR Operation', short: 'Static KHQR', lines: [
    { k: 'qrNew', label: 'KHQR New Installation' }, { k: 'qrRep', label: 'KHQR Replacement' }] },
  // (19 Dec 2026) Merchant Visit: its own section, one line per activity. Onboarding, Account Opening and Referral Loan count under Cross-Sales,
  // Booth / VIP / Credit Card Delivery in their own sections; the section figure is every other Merchant Visit.
  { title: 'Merchant Visit', short: 'Merchant Visit', total: ['visits'], mv: true, lines: [
    { k: 'giant', label: 'Giant KHQR Reviews' }, { k: 'qrFix', label: 'KHQR Issue Fixes' }] },
  { title: 'Cross-Sales', short: 'Cross-Sales', lines: [
    { k: 'onb', label: 'New KHQR Onboarding' }, { k: 'acc', label: 'Account Openings' }, { k: 'loan', label: 'Referral Loans' }] },
  { title: 'Credit Card', short: 'Credit Card', lines: [
    { k: 'ccChk', label: 'Merchants Checked' }, { k: 'ccOnb', label: 'Merchants Onboarded', sub: true }, { k: 'ccDel', label: 'Cards Delivered' }] },
  { title: 'Promotion / Booth Events', short: 'Booth / VIP', lines: [
    { k: 'booth', label: 'Booth Events' }, { k: 'vip', label: 'Standby VIP' }] },
];

/** Every activity once (as the app's total): Giant KHQR and KHQR Issue are visits already. */
export const PERF_TOTAL_KEYS: PerfKey[] = ['posNew', 'posRep', 'posFix', 'posMnt', 'posBat', 'posTrn', 'posRet', 'posOff',
  'sbNew', 'sbRep', 'sbFix', 'sbMnt', 'sbRet', 'qrNew', 'qrRep', 'visits', 'onb', 'acc', 'loan', 'ccChk', 'ccDel', 'booth', 'vip'];

/** The columns of the branch / staff tables (as the app's branch report). */
export const PERF_GROUPS: Array<{ id: string; label: string; keys: PerfKey[] }> = [
  { id: 'pos', label: 'POS', keys: ['posNew', 'posRep', 'posFix', 'posMnt', 'posBat', 'posTrn', 'posRet', 'posOff'] },
  { id: 'sb', label: 'Sound Box', keys: ['sbNew', 'sbRep', 'sbFix', 'sbMnt', 'sbRet'] },
  { id: 'qrNew', label: 'KHQR New', keys: ['qrNew'] },
  { id: 'qrRep', label: 'KHQR Repl.', keys: ['qrRep'] },
  { id: 'visits', label: 'Visits', keys: ['visits'] },
  { id: 'cross', label: 'Cross-Sales', keys: ['onb', 'acc', 'loan'] },
  { id: 'cc', label: 'Credit Card', keys: ['ccChk', 'ccDel'] },
  { id: 'booth', label: 'Booth / VIP', keys: ['booth', 'vip'] },
];

/** The lines of a section; in Merchant Visit, each activity used in either period first (largest first). */
export function perfSectionLines(sec: (typeof PERF_SECTIONS)[number], cur: PerfCounts, prev: PerfCounts): PerfLine[] {
  if (!sec.mv) return sec.lines;
  const keys = [...new Set([...Object.keys(cur), ...Object.keys(prev)])]
    .filter((k) => k.startsWith('mv:') && ((Number(cur[k as PerfKey]) || 0) + (Number(prev[k as PerfKey]) || 0)) > 0) as PerfKey[];
  keys.sort((a, b) => (Number(cur[b]) || 0) - (Number(cur[a]) || 0) || (Number(prev[b]) || 0) - (Number(prev[a]) || 0) || a.localeCompare(b));
  return [...keys.map((k) => ({ k, label: k.slice(3) })), ...sec.lines];
}
export const perfSectionKeys = (sec: (typeof PERF_SECTIONS)[number]) => sec.total || sec.lines.filter((l) => !l.sub).map((l) => l.k);

export const sumKeys = (c: PerfCounts | undefined, keys: PerfKey[]) => keys.reduce((a, k) => a + (Number(c?.[k]) || 0), 0);
export const perfTotal = (c: PerfCounts | undefined) => sumKeys(c, PERF_TOTAL_KEYS);
export function addCounts(into: PerfCounts, c: PerfCounts | undefined): PerfCounts {
  if (c) (Object.keys(c) as PerfKey[]).forEach((k) => { into[k] = (into[k] || 0) + (Number(c[k]) || 0); });
  return into;
}
