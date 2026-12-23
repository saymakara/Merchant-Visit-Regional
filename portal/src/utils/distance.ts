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
