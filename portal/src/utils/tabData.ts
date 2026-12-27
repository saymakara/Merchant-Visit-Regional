/** (26 Dec 2026) Pages that can read their figures while the pointer is still on their menu item. A page registers itself once downloaded. */
export const tabDataById = new Map<string, () => void>();

/** One request at a time per key: a second caller (the page opening while its menu item's read is running) gets the same answer. */
const running = new Map<string, Promise<unknown>>();
export function shareRequest<T>(key: string, run: () => Promise<T>): Promise<T> {
  const had = running.get(key) as Promise<T> | undefined;
  if (had) return had;
  const p = run().finally(() => { running.delete(key); });
  running.set(key, p);
  return p;
}
