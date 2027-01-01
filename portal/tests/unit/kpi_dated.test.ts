// (2 Jan 2027) Points valid from a date: days before the change keep their old points.
// Run: npx tsx tests/unit/kpi_dated.test.ts
import { computeKpiPoints, rulePtsOn } from '../../src/utils/kpiPoints';
import type { KpiPointRule, KpiRawCounts } from '../../src/services/kpiService';
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const r = { code: 'SB_INSTALL', category: 'Sound Box', subCategory: 'x', description: '', points: 15, unit: '', active: true, isSystem: true, sortOrder: 1,
  updatedBy: null, updatedAt: null, history: [{ until: '2027-01-01', points: 5 }] } as unknown as KpiPointRule;
ok(rulePtsOn(r, '2026-12-31') === 5 && rulePtsOn(r, '2027-01-01') === 15, 'old points to 31 December, new points from 1 January');
const c = { posInstall: 0, posReplace: 0, posBattery: 0, sbInstall: 3, sbReplace: 0, sbMaint: 0, sbReturn: 0, khqrInstall: 0, khqrReplace: 0, khqrMaterials: 0,
  ccPrimary: 0, ccSupp: 0, mvInspection: 0, extra: {}, pastPts: { SB_INSTALL: -20 } } as unknown as KpiRawCounts;   // 2 old (5) + 1 new (15)
const p = computeKpiPoints(c, new Map([['SB_INSTALL', r]]));
ok(p.sbPoints === 25 && p.totalPoints === 25, `2 old and 1 new = 25 points (got ${p.sbPoints}, ${p.totalPoints})`);
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log('all passed');
