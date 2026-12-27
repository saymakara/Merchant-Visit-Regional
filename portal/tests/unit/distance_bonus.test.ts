// (23 Dec 2026) KPI distance bonus: extra points, never an extra task. Run: npx tsx tests/unit/distance_bonus.test.ts
import { computeKpiPoints } from '../../src/utils/kpiPoints';
import { countFrom, kmBetween, parseLatLng, recordKm, roadPlace, typedNumber } from '../../src/utils/distance';
import type { KpiPointRule, KpiRawCounts } from '../../src/services/kpiService';
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const rule = (code: string, category: KpiPointRule['category'], points: number): [string, KpiPointRule] => [code, {
  code, category, subCategory: code, description: '', points, unit: '', active: true, isSystem: true, sortOrder: 1, updatedBy: null, updatedAt: null }];
const rules = new Map([rule('KHQR_INSTALL', 'KHQR', 1), rule('POS_INSTALL', 'POS Terminal', 5), rule('SB_INSTALL', 'Sound Box', 5),
  rule('KHQR_FAR_BONUS', 'KHQR', 1), rule('POS_FAR_BONUS', 'POS Terminal', 2), rule('SB_FAR_BONUS', 'Sound Box', 1.5)]);
const raw: KpiRawCounts = { posInstall: 1, posReplace: 0, posBattery: 0, sbInstall: 1, sbReplace: 0, sbMaint: 0, sbReturn: 0, khqrInstall: 3, khqrReplace: 0, khqrMaterials: 0, ccPrimary: 0, ccSupp: 0 };
const a = computeKpiPoints(raw, rules);
const b = computeKpiPoints({ ...raw, extra: { KHQR_FAR_BONUS: 2, POS_FAR_BONUS: 1, SB_FAR_BONUS: 1 } }, rules);
ok(a.totalPoints === 13 && a.totalTasks === 5, 'without the bonus: 13 points, 5 tasks');
ok(b.totalPoints === 18.5 && b.totalTasks === 5, `with the bonus: 18.5 points, still 5 tasks (got ${b.totalPoints}, ${b.totalTasks})`);
ok(b.khqrPoints === 5 && b.posPoints === 7 && b.sbPoints === 6.5, 'the bonus counts in its own product');
const rv = new Map([...rules, rule('MV_QR_REFRESHMENT', 'Merchant Visit', 0.5), rule('MV_QR_REFRESHMENT_FAR_BONUS', 'Merchant Visit', 1), rule('KHQR_REPLACE_FAR_BONUS', 'KHQR', 1)]);
const v = computeKpiPoints({ ...raw, extra: { MV_QR_REFRESHMENT: 2, MV_QR_REFRESHMENT_FAR_BONUS: 1, KHQR_REPLACE_FAR_BONUS: 1 } }, rv);
ok(v.totalPoints === 16 && v.totalTasks === 7 && v.mvPoints === 2 && v.khqrPoints === 4 && v.posPoints === 5, 'a rule added for another sub-category: points in its own category, no extra task');
ok(typedNumber('12.5', 500) === 12.5 && typedNumber('0.01', 500) === 0.01 && typedNumber('500', 500) === 500, 'typed distance: whole and decimal');
ok(['', '0', '501', '12.555', 'abc', '-5', '1e3', '12.'].every((x) => typedNumber(x, 500) === null), 'typed distance: wrong values refused');
ok(countFrom({ '19': 4, '20': 3, '35': 1, none: 9 }, 20) === 4 && countFrom({ '19': 4, '20': 3, '35': 1 }, 19.5) === 4, 'would qualify');
ok(JSON.stringify(parseLatLng('11.4772, 104.9420')) === '{"lat":"11.4772","lng":"104.9420"}' && parseLatLng('11.4772') === null
  && parseLatLng('https://www.google.com/maps/place/X/@11.1,104.1,17z/data=!3d11.5!4d104.9')?.lat === '11.5', 'both numbers pasted, or a map link');
const ref = { branches: { '402': [11.5, 104.9] as [number, number] }, min_km: { KHQR_FAR_BONUS: 20 } };
ok(kmBetween(11.5, 104.9, 11.68, 104.9) === 20.02 && kmBetween(11.5, 104.9, 11.5, 104.9) === 0, 'km: same as the database formula');
ok(recordKm(ref, { branchId: '402', latitude: 11.68, longitude: 104.9 }) === 20.02 && recordKm(ref, { branchId: null, branchText: '402-Any Branch', latitude: 11.68, longitude: 104.9 }) === 20.02, 'km of a record, also by the code in the branch name');
ok(recordKm(ref, { branchId: '999', latitude: 11.6, longitude: 104.9 }) === null && recordKm(ref, { branchId: '402', latitude: null, longitude: null }) === null
  && recordKm(ref, { branchId: '402', latitude: 0, longitude: 0 }) === null && recordKm(null, { branchId: '402', latitude: 11.6, longitude: 104.9 }) === null, 'no location: no distance');
ok(JSON.stringify(roadPlace({ branchId: null, branchText: '402-Any', latitude: 11.6809, longitude: 104.9 })) === '{"b":"402","a":11680,"o":104900}', 'place of a road distance: as in the database');
if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log('ALL PASSED');
