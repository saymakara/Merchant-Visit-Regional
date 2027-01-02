/** (1 Jan 2027) Staff Performance Evaluation 2027 (SQL 120): the score of one staff member for one month.
 *  KPI achievement x 70, no maximum, plus 30 for parts 2 to 4. Every item starts at its full points and deductions take points off;
 *  only the compliments item starts at 0 and a manager adds points (SQL 121). So everyone starts with 26.
 *  Regional (SQL 21): every staff member has the target of the own grade; there are no leave records, so nothing goes to 0 by itself.
 *  No item goes below 0; an operational mistake (* and **) comes off part 3, which does not go below 0. */
export interface EvalItem { code: string; part: number; text: string; weight: number; /** starts at 0, points are added */ add?: boolean }
export interface EvalStaff { id: string; name: string; branch: string; /** SQL 122 */ branch_code?: string | null; /** SQL 26: A to D */ grade?: string | null; zone_lead: string | null; /** the monthly target of the grade */ target?: number; pts: number }
export interface EvalMinus { id: number; staff_id: string; item: string; day: string; pts: number; reason: string; by: string; /** SQL 125: not there for points taken off from the leave records */ at?: string; /** from the leave records, not by a manager */ auto?: boolean; ended_by: string | null; ended_at: string | null }
export interface EvalLeave { id?: number; time?: string | null; note?: string | null; /** a manager decided: points off, or no deduction */ checked?: boolean; staff_id: string; kind: string; from: string; to: string }
export interface EvalPage { can: boolean; me: string | null; month: string; target: number; now: string; open: boolean; items: EvalItem[]; staff: EvalStaff[]; minus: EvalMinus[]; leave: EvalLeave[] }

/** The names of the four parts, word for word as in the evaluation sheet. */
export const EVAL_PARTS = [
  { n: 1, title: 'Business Target Achievement', note: '(Highest achievement rate across merchant enablement and operational support KPIs)', weight: 70 },
  { n: 2, title: 'Service Quality & Stakeholder Feedback', note: '', weight: 10 },
  { n: 3, title: 'Operational Compliance & Risk Management', note: '', weight: 10 },
  { n: 4, title: 'Comply with Bank Policy, Procedures & Code of Ethics', note: '', weight: 10 },
];
export interface EvalScore { staff: EvalStaff; /** KPI points to reach and reached (a year: added up over the months) */ target: number; pts: number; /** % of the target */ kpi: number; parts: [number, number, number, number]; total: number; /** deductions by a manager (not compliments, not what the leave records set to 0) */ count: number; /** parts with a deduction */ off: boolean[]; months?: number; /** a year: the total of every month, the running one too: { '2027-01': 96 } */ byMonth?: Record<string, number> }

const r1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;
/** The average of numbers with one decimal, counted in tenths: an exact half always rounds up. */
export const mean = (l: number[]) => (l.length ? Math.round(Math.round(l.reduce((a, x) => a + x, 0) * 10) / l.length) / 10 : 0);
export const num = (n: number) => r1(n).toLocaleString('en-US', { maximumFractionDigits: 1 });

/** The points of one item after its deductions. The * and ** lines hold no points of their own: what they take off, or 0. */
export function itemScore(item: EvalItem, minus: EvalMinus[]): number {
  const off = minus.filter((m) => m.item === item.code && !m.ended_at).reduce((a, m) => a + Number(m.pts), 0);
  return item.add ? Math.min(item.weight, off) : item.weight < 0 ? 0 - off : Math.max(0, item.weight - off);
}
/** Evaluate: the ticks a manager changed, per staff member and item. */
export type Ticks = Record<string, Record<string, boolean>>;
/** One box: ticked, not ticked, or the points left when only a part was taken off or added. A mistake line is ticked when it happened. */
export function tickState(item: EvalItem, own: EvalMinus[]): boolean | number {
  const n = itemScore(item, own);
  return item.weight < 0 ? n !== 0 : n >= item.weight ? true : n > 0 ? n : false;
}
/** The records of one staff member as they will be after saving these ticks (to show the score at once). */
export function applyTicks(items: EvalItem[], own: EvalMinus[], ticks: Record<string, boolean>, id: string): EvalMinus[] {
  return items.reduce((l, i) => {
    const on = ticks[i.code];
    if (on === undefined || on === tickState(i, own)) return l;
    const rest = l.filter((m) => m.item !== i.code);
    return on === (!!i.add || i.weight < 0) ? [...rest, { id: 0, staff_id: id, item: i.code, day: '', pts: Math.abs(i.weight), reason: '', by: '', at: '', ended_by: null, ended_at: null }] : rest;
  }, own);
}
export function scoreOf(staff: EvalStaff, page: Pick<EvalPage, 'items' | 'target'>, minus: EvalMinus[]): EvalScore {
  const own = minus.filter((m) => m.staff_id === staff.id && !m.ended_at);
  const part = (n: number) => Math.max(0, page.items.filter((i) => i.part === n).reduce((a, i) => a + itemScore(i, own), 0));
  const target = Number(staff.target ?? page.target), kpi = target > 0 ? r1((staff.pts / target) * 100) : 0;
  const parts: EvalScore['parts'] = [r1((kpi * 7) / 10), part(2), part(3), part(4)];
  const down = own.filter((m) => !page.items.find((i) => i.code === m.item)?.add);
  return { staff, target, pts: Number(staff.pts), kpi, parts, off: [1, 2, 3, 4].map((n) => down.some((m) => page.items.find((i) => i.code === m.item)?.part === n)), total: r1(parts[0] + parts[1] + parts[2] + parts[3]), count: down.filter((m) => !m.auto).length };
}
const byTotal = (a: EvalScore, b: EvalScore) => b.total - a.total || b.kpi - a.kpi || a.staff.name.localeCompare(b.staff.name);
/** The points that can still be taken off (or added, for compliments) this month; a mistake line has no limit. */
export function pointsLeft(item: EvalItem, staffId: string, minus: EvalMinus[]): number {
  const now = itemScore(item, minus.filter((m) => m.staff_id === staffId));
  return item.weight < 0 ? Infinity : item.add ? item.weight - now : now;
}
/** The last day of the month a deduction can have: today, or the end of the month. */
export function lastDay(month: string, today: string): string {
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  return end < today ? end : today;
}
export const monthScores = (page: EvalPage) => page.staff.map((s) => scoreOf(s, page, page.minus)).sort(byTotal);

/** The months a year counts: the finished ones (the running month only while there is no finished one). */
export const yearPages = (pages: EvalPage[]) => { const done = pages.filter((p) => p.month < p.now); return [...(done.length ? done : pages)].sort((a, b) => a.month.localeCompare(b.month)); };
/** Staff of the Year: the average of those months. */
export function yearScores(pages: EvalPage[]): EvalScore[] {
  const m = new Map<string, EvalScore[]>();
  yearPages(pages).forEach((p) => p.staff.forEach((s) => { const l = m.get(s.id) || []; l.push(scoreOf(s, p, p.minus)); m.set(s.id, l); }));
  const by = new Map<string, Record<string, number>>();
  pages.forEach((p) => p.staff.forEach((s) => by.set(s.id, { ...by.get(s.id), [p.month]: scoreOf(s, p, p.minus).total })));
  const avg = (l: EvalScore[], f: (x: EvalScore) => number) => mean(l.map(f));
  return [...m.values()].map((l) => ({ staff: l[l.length - 1].staff, target: l.reduce((a, x) => a + x.target, 0), pts: l.reduce((a, x) => a + x.pts, 0), kpi: avg(l, (x) => x.kpi), parts: [0, 1, 2, 3].map((i) => avg(l, (x) => x.parts[i])) as EvalScore['parts'],
    total: avg(l, (x) => x.total), count: l.reduce((a, x) => a + x.count, 0), off: [0, 1, 2, 3].map((i) => l.some((x) => x.off[i])), months: l.length, byMonth: by.get(l[0].staff.id) })).sort(byTotal);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayText = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
/** January to December of a year: ['2027-01', 'Jan'] … */
export const yearMonths = (y: string): Array<[string, string]> => MON.map((m, i) => [`${y}-${String(i + 1).padStart(2, '0')}`, m]);
export const monthText = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** January 2027 to the running month, the newest first */
export function evalMonths(today: string): string[] {
  const out: string[] = [];
  for (let m = '2027-01'; m <= today.slice(0, 7);) { out.unshift(m); const y = Number(m.slice(0, 4)), n = Number(m.slice(5)); m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; }
  return out;
}
/** What the leave records say about an item (to look at; SQL 125 takes the points off). */
export function leaveHint(code: string, list: EvalLeave[]): string {
  const say = (kind: string, name: string) => {
    const l = list.filter((x) => x.kind === kind);
    return l.length ? `${name} ${l.map((x) => (x.from === x.to ? dayText(x.from) : `${dayText(x.from)} to ${dayText(x.to)}`)).join(', ')}` : '';
  };
  const t = code === 'LEAVE' ? [say('ANNUAL', 'Annual Leave'), say('SICK', 'Sick Leave')] : code === 'HOURS' ? [say('LATE', 'late'), say('EARLY', 'left early')] : [];
  const s = t.filter(Boolean).join('; ');
  return s && `Leave records: ${s}`;
}
/** The branch code to show, e.g. 801 */
export const branchCode = (id?: string | null): string => String(id || '').trim();
