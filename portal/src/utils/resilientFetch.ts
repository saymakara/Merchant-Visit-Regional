/**
 * (17 Dec 2026) A database READ that fails only because the database was busy for a moment is asked again quietly,
 * up to 2 more times (after 1.5 s, then 4 s), instead of showing an error and writing an [ERROR] row to the
 * Change Review Log.
 *   - "busy" = statement timeout (57014 / "canceling statement"), "upstream request timeout", or a gateway answer
 *     502 / 503 / 504 / 520-524 / 544, or no answer at all (network blip)
 *   - only READS are asked again: GET / HEAD on the database API, and the database functions listed below that only
 *     read. A save, edit, delete or approval is NEVER sent twice.
 *   - a request cancelled on purpose (screen closed, newer search) is never asked again.
 */
import { monitoredFetch } from './perfMonitor';

/** database functions that only read (asking them again cannot change anything) */
const READ_RPCS = new Set([
  'cc_counts', 'cc_docs', 'cc_list',
  'device_page_bounds', 'devices_page_compact', 'get_device_stage_counts', 'get_monthly_install_summary',
  'get_portal_settings', 'get_pos_battery_summary',
  'ho_entry_list',
  'kpi_dashboard_summary', 'kpi_dashboard_summary_lite', 'kpi_dashboard_staff_slice', 'kpi_dashboard_staff_slice_lite',
  'kpi_dashboard_summary_now', 'kpi_get_settings_fast', 'kpi_management_list', 'kpi_team_lead_list',
  'mv_staff_list', 'mv_visit_summary',
  'pending_field_event_groups',
  'qr_month_history', 'qr_retention_info', 'qr_shared_mids', 'qr_summary',
]);
const GATEWAY_BUSY = new Set([502, 503, 504, 520, 521, 522, 523, 524, 544]);
const BUSY_TEXT = /57014|statement timeout|canceling statement|upstream request timeout/i;
const WAITS_MS = [1500, 4000];

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** true when asking again cannot change any data */
export function isReadRequest(url: string, method: string): boolean {
  if (!url.includes('/rest/v1/')) return false;                     // only the database API (not sign-in, files)
  if (method === 'GET' || method === 'HEAD') return true;
  const m = /\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/.exec(url);
  return method === 'POST' && !!m && READ_RPCS.has(m[1]);
}

/** true when the answer says "the database was busy", not "your request is wrong" */
export async function isBusyAnswer(res: Response): Promise<boolean> {
  if (GATEWAY_BUSY.has(res.status)) return true;
  if (res.status !== 500) return false;
  try { return BUSY_TEXT.test(await res.clone().text()); } catch { return false; }
}

const isAbort = (err: unknown, init?: RequestInit) =>
  Boolean(init?.signal?.aborted) || (err instanceof DOMException && err.name === 'AbortError');

const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

export const resilientFetch: typeof fetch = async (input, init) => {
  const method = (init?.method || (typeof input === 'object' && 'method' in input ? (input as Request).method : 'GET') || 'GET').toUpperCase();
  if (!isReadRequest(urlOf(input), method)) return monitoredFetch(input, init);
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= WAITS_MS.length;
    try {
      const res = await monitoredFetch(input, init);
      if (last || init?.signal?.aborted || !(await isBusyAnswer(res))) return res;
    } catch (err) {
      if (last || isAbort(err, init)) throw err;
    }
    await sleep(WAITS_MS[attempt], init?.signal);
    if (init?.signal?.aborted) return monitoredFetch(input, init);   // cancelled while waiting: let it fail as cancelled
  }
};
