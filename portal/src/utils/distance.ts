/** (23 Dec 2026) Branch locations and the distance bonus: small helpers without the database (tested in tests/unit). */

/** a typed distance or points value: up to 2 decimals and within the limit, otherwise null */
export function typedNumber(raw: string, max: number): number | null {
  const t = raw.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= max ? n : null;
}
/** installations at or over the typed distance (counted per whole kilometre, so a decimal starts at the next one) */
export function countFrom(hist: Record<string, number> | undefined, km: number): number {
  return Object.entries(hist || {}).reduce((s, [k, n]) => (k !== 'none' && Number(k) >= km ? s + n : s), 0);
}
/** "11.4772, 104.9420" pasted into one field (also from a Google Maps link): both numbers, or null */
export function parseLatLng(raw: string): { lat: string; lng: string } | null {
  const m = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || raw.match(/(-?\d{1,3}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)/);
  return m ? { lat: m[1], lng: m[2] } : null;
}
export const mapUrl = (lat: number, lng: number): string => `https://www.google.com/maps?q=${lat},${lng}`;

/** Straight line in km with 2 decimals: the same formula as app.km_between in the database */
export function kmBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))) * 100) / 100;
}
/** branch id -> [lat, lng], and the distance typed in Settings per product */
export interface DistanceRef { branches: Record<string, [number, number]>; min_km: Record<string, number> }
/** km from the branch of a record to its merchant; null when one of the two locations is not known (as in the KPI rule) */
export function recordKm(ref: DistanceRef | null, e: { branchId?: string | null; branchText?: string | null; latitude: number | null; longitude: number | null }): number | null {
  const b = ref?.branches[e.branchId || (e.branchText || '').trim().match(/^\d{3}/)?.[0] || ''];
  const { latitude: la, longitude: ln } = e;
  if (!b || la === null || ln === null || la < 9 || la > 15 || ln < 102 || ln > 108) return null;
  return kmBetween(b[0], b[1], la, ln);
}
