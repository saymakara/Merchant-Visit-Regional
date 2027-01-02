/* The one sorting rule of the KPI tables gives the same order as the three separate blocks it replaced. */
import assert from 'node:assert';
import { rowValue, sortRows } from '../../src/utils/tableSort';

const old = (rows: any[], key: string, dir: string, natural: boolean) => [...rows].sort((a, b) => {
  const av = a[key]; const bv = b[key];
  if (typeof av === 'string') {
    const cmp = natural ? String(av).localeCompare(String(bv), 'en', { numeric: true }) : String(av).localeCompare(String(bv));
    return dir === 'asc' ? cmp : -cmp;
  }
  const numA = Number(av) || 0; const numB = Number(bv) || 0;
  return dir === 'asc' ? numA - numB : numB - numA;
});
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rows = Array.from({ length: 400 }, (_, i) => ({ i, code: String(Math.floor(rnd() * 300)), day: `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-01`,
  pts: Math.round(rnd() * 50) / 2, pct: rnd() < 0.2 ? null : Math.floor(rnd() * 9) }));
for (const key of ['code', 'day', 'pts', 'pct']) for (const dir of ['asc', 'desc'] as const) for (const natural of [true, false])
  assert.deepEqual(sortRows(rows, (r) => rowValue(r, key, 'pts'), dir, natural).map((r) => r.i), old(rows, key, dir, natural).map((r) => r.i), `${key} ${dir} ${natural}`);
assert.deepEqual(sortRows(rows, (r) => rowValue(r, 'gone', 'pts'), 'desc').map((r) => r.i), old(rows, 'pts', 'desc', true).map((r) => r.i));
assert.equal(rows[5].i, 5, 'the list itself is not changed');
console.log('table sort: PASS');
