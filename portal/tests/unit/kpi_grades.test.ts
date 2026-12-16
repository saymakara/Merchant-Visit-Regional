import assert from 'node:assert/strict';
import {
  GRADE_TONE,
  KPI_GRADE_IDS,
  kpiDefaultGrade,
  kpiGradeForStaff,
  kpiGradeStaffTarget,
  kpiOwnGradeId,
  mapKpiRegionalGrades,
  type KpiRegionalGrades,
} from '../../src/utils/kpiGrades';

const serverPayload = {
  grades: [
    { id: 'A', name: 'Grade A', staff_daily_target: 25, staff_weekly_target: 125, staff_monthly_target: 450, staff_quarterly_target: 1350 },
    { id: 'B', name: 'Grade B', staff_daily_target: 20, staff_weekly_target: 100, staff_monthly_target: 360, staff_quarterly_target: 1080 },
    { id: 'C', name: 'Grade C', staff_daily_target: 18, staff_weekly_target: 90, staff_monthly_target: 324, staff_quarterly_target: 972 },
    { id: 'D', name: 'Grade D', staff_daily_target: 14, staff_weekly_target: 70, staff_monthly_target: 252, staff_quarterly_target: 756 },
  ],
  staff: {
    '1001': 'A',
    '1002': 'd',
    '1003': 'Z', // invalid grade ignored safely
  },
  default: 'A',
};

const mapped = mapKpiRegionalGrades(serverPayload);
assert.ok(mapped, 'Mapped 4-grade payload should not be null');
assert.deepEqual([...KPI_GRADE_IDS], ['A', 'B', 'C', 'D']);
assert.equal(mapped.grades.length, 4);
for (const id of KPI_GRADE_IDS) {
  assert.ok(GRADE_TONE[id]?.badge && GRADE_TONE[id]?.active, `Missing GRADE_TONE for ${id}`);
}
console.log('PASS server mapping + grade IDs A/B/C/D and tones present');

// Grade D lookup (case/whitespace insensitive) and period targets
assert.equal(kpiOwnGradeId(mapped, ' 1002 '), 'D');
assert.equal(kpiOwnGradeId(mapped, '1003'), null);
const gD = kpiGradeForStaff(mapped, '1002');
assert.equal(gD?.id, 'D');
assert.equal(gD?.name, 'Grade D');
assert.equal(kpiGradeStaffTarget(gD!, 'daily'), 14);
assert.equal(kpiGradeStaffTarget(gD!, 'weekly'), 70);
assert.equal(kpiGradeStaffTarget(gD!, 'monthly'), 252);
assert.equal(kpiGradeStaffTarget(gD!, 'quarterly'), 756);
console.log('PASS Grade D staff lookup and daily/weekly/monthly/quarterly targets');

// Ungraded staff falls back to defaultGrade (including when defaultGrade is D)
assert.equal(kpiOwnGradeId(mapped, '9999'), null);
assert.equal(kpiGradeForStaff(mapped, '9999')?.id, 'A');
const defaultD: KpiRegionalGrades = { ...mapped, defaultGrade: 'D' };
assert.equal(kpiDefaultGrade(defaultD)?.id, 'D');
assert.equal(kpiGradeForStaff(defaultD, '9999')?.id, 'D');
assert.equal(kpiGradeStaffTarget(kpiGradeForStaff(defaultD, '9999')!, 'daily'), 14);
console.log('PASS defaultGrade = D fallback works for ungraded staff');

// Backward compatibility before SQL runs (only A/B/C returned by server)
const mapped3 = mapKpiRegionalGrades({ ...serverPayload, grades: serverPayload.grades.slice(0, 3) });
assert.ok(mapped3);
assert.equal(mapped3.grades.length, 3);
assert.equal(kpiGradeForStaff(mapped3, '1001')?.id, 'A');
assert.equal(kpiGradeForStaff(mapped3, '1002')?.id, 'A'); // falls back cleanly to first grade if D not yet in grades
console.log('PASS backward compatibility with 3-grade server payload');

// Mixed-grade branch rollup: Grade A (25/450), Grade B (20/360), Grade C (18/324), Grade D (16/352), + ungraded (default A) + Management (exempt)
const customMonthlyPayload = mapKpiRegionalGrades({
  grades: [
    { id: 'A', name: 'Grade A', staff_daily_target: 25, staff_weekly_target: 125, staff_monthly_target: 450, staff_quarterly_target: 1350 },
    { id: 'B', name: 'Grade B', staff_daily_target: 20, staff_weekly_target: 100, staff_monthly_target: 360, staff_quarterly_target: 1080 },
    { id: 'C', name: 'Grade C', staff_daily_target: 18, staff_weekly_target: 90, staff_monthly_target: 324, staff_quarterly_target: 972 },
    { id: 'D', name: 'Grade D', staff_daily_target: 16, staff_weekly_target: 80, staff_monthly_target: 352, staff_quarterly_target: 1056 },
  ],
  staff: { '2001': 'A', '2002': 'B', '2003': 'C', '2004': 'D' },
  default: 'A',
})!;
const branchRoster = [
  { staffId: '2001', isManagement: false }, // Grade A: 25 / 450
  { staffId: '2002', isManagement: false }, // Grade B: 20 / 360
  { staffId: '2003', isManagement: false }, // Grade C: 18 / 324
  { staffId: '2004', isManagement: false }, // Grade D: 16 / 352
  { staffId: '2005', isManagement: false }, // Default (A): 25 / 450
  { staffId: '2006', isManagement: true },  // Management: exempt (0)
];
const branchDailySum = branchRoster
  .filter((s) => !s.isManagement)
  .reduce((acc, s) => acc + kpiGradeStaffTarget(kpiGradeForStaff(customMonthlyPayload, s.staffId)!, 'daily'), 0);
const branchMonthlySum = branchRoster
  .filter((s) => !s.isManagement)
  .reduce((acc, s) => acc + kpiGradeStaffTarget(kpiGradeForStaff(customMonthlyPayload, s.staffId)!, 'monthly'), 0);
assert.equal(branchDailySum, 25 + 20 + 18 + 16 + 25);
assert.equal(branchMonthlySum, 450 + 360 + 324 + 352 + 450);
console.log('PASS mixed A/B/C/D + default + management-exempt branch target sum is exact');

console.log('ALL PASSED');
