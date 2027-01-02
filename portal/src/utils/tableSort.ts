/**
 * (2 Jan 2027) One sorting rule for the KPI tables, used instead of three copies: text is compared as text
 * (codes in number order when `natural`), everything else as a number (an empty value counts as 0). Returns a new list.
 */
export function sortRows<T>(rows: readonly T[], valueOf: (row: T) => unknown, dir: 'asc' | 'desc', natural = true): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = valueOf(a);
    const bv = valueOf(b);
    if (typeof av === 'string') return sign * av.localeCompare(String(bv), natural ? 'en' : undefined, natural ? { numeric: true } : undefined);
    return sign * ((Number(av) || 0) - (Number(bv) || 0));
  });
}

/** The value of a column; a column the row does not have falls back to the table's normal order. */
export const rowValue = <T extends object>(row: T, key: string, fallback: keyof T): unknown =>
  key in row ? (row as Record<string, unknown>)[key] : row[fallback];
