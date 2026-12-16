// (3 Dec 2026; 16 Dec 2026: +Grade D) Regional KPI grades A / B / C / D: types, pure helpers, and UI tones
export type KpiGradeId = 'A' | 'B' | 'C' | 'D';
export const KPI_GRADE_IDS: readonly KpiGradeId[] = ['A', 'B', 'C', 'D'];

export interface KpiRegionalGrade {
  id: KpiGradeId;
  name: string;
  staffDailyTarget: number;
  staffWeeklyTarget: number;
  staffMonthlyTarget: number;
  staffQuarterlyTarget: number;
}

export interface KpiRegionalGrades {
  grades: KpiRegionalGrade[];
  /** staff id (trimmed, lower case) -> grade, set in Staff Directory; a staff member not listed uses `defaultGrade` */
  staff: Record<string, KpiGradeId>;
  defaultGrade: KpiGradeId;
}

export type KpiTargetKind = 'daily' | 'weekly' | 'monthly' | 'quarterly';

export const isKpiGradeId = (v: unknown): v is KpiGradeId => v === 'A' || v === 'B' || v === 'C' || v === 'D';

/** The key of a staff member in `KpiRegionalGrades.staff`. */
export const kpiStaffGradeKey = (staffId: string | null | undefined): string => String(staffId ?? '').trim().toLowerCase();

/** The grade set for a staff member in Staff Directory (null = none: the default grade applies). */
export function kpiOwnGradeId(g: KpiRegionalGrades | null | undefined, staffId: string | null | undefined): KpiGradeId | null {
  return (g && g.staff[kpiStaffGradeKey(staffId)]) || null;
}

/** The grade of a Regional staff member (their own, else the default grade); null without grades. */
export function kpiGradeForStaff(g: KpiRegionalGrades | null | undefined, staffId: string | null | undefined): KpiRegionalGrade | null {
  if (!g || !g.grades.length) return null;
  const id = kpiOwnGradeId(g, staffId) || g.defaultGrade;
  return g.grades.find((x) => x.id === id) || g.grades[0];
}

/** The default grade (staff with no grade of their own). */
export function kpiDefaultGrade(g: KpiRegionalGrades | null | undefined): KpiRegionalGrade | null {
  if (!g || !g.grades.length) return null;
  return g.grades.find((x) => x.id === g.defaultGrade) || g.grades[0];
}

/** A grade's staff target for a period kind. */
export function kpiGradeStaffTarget(grade: KpiRegionalGrade, kind: KpiTargetKind): number {
  return kind === 'daily' ? grade.staffDailyTarget
    : kind === 'weekly' ? grade.staffWeeklyTarget
    : kind === 'quarterly' ? grade.staffQuarterlyTarget
    : grade.staffMonthlyTarget;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapKpiRegionalGrades(g: any): KpiRegionalGrades | null {
  if (!g || !Array.isArray(g.grades)) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const grades: KpiRegionalGrade[] = KPI_GRADE_IDS.map((id) => g.grades.find((x: any) => x && String(x.id).toUpperCase() === id)).filter(Boolean)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((x: any) => ({
      id: String(x.id).toUpperCase() as KpiGradeId,
      name: String(x.name || `Grade ${String(x.id).toUpperCase()}`),
      staffDailyTarget: Number(x.staff_daily_target) || 0,
      staffWeeklyTarget: Number(x.staff_weekly_target) || 0,
      staffMonthlyTarget: Number(x.staff_monthly_target) || 0,
      staffQuarterlyTarget: Number(x.staff_quarterly_target) || 0,
    }));
  if (!grades.length) return null;
  const staff: Record<string, KpiGradeId> = {};
  if (g.staff && typeof g.staff === 'object') {
    Object.entries(g.staff).forEach(([k, v]) => {
      const u = String(v).toUpperCase();
      if (isKpiGradeId(u)) staff[kpiStaffGradeKey(k)] = u;
    });
  }
  const def = String(g.default || 'A').toUpperCase();
  return { grades, staff, defaultGrade: isKpiGradeId(def) ? def : 'A' };
}

export const GRADE_TONE: Record<KpiGradeId, { badge: string; ring: string; soft: string; text: string; active: string }> = {
  A: { badge: 'bg-emerald-600 text-white', ring: 'border-emerald-200', soft: 'bg-emerald-50', text: 'text-emerald-700', active: 'bg-emerald-600 text-white border-emerald-600' },
  B: { badge: 'bg-sky-600 text-white', ring: 'border-sky-200', soft: 'bg-sky-50', text: 'text-sky-700', active: 'bg-sky-600 text-white border-sky-600' },
  C: { badge: 'bg-amber-500 text-white', ring: 'border-amber-200', soft: 'bg-amber-50', text: 'text-amber-700', active: 'bg-amber-500 text-white border-amber-500' },
  D: { badge: 'bg-violet-600 text-white', ring: 'border-violet-200', soft: 'bg-violet-50', text: 'text-violet-700', active: 'bg-violet-600 text-white border-violet-600' },
};
