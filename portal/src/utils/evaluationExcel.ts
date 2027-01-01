import type { XRow, XSheet } from './xlsx';
import { branchCode, EVAL_PARTS, dayText, itemScore, monthText, scoreOf, yearMonths, type EvalPage, type EvalScore, type EvalStaff } from './evaluation';

const HEAD = 'Merchant Support Department | Staff Performance Evaluation-2027';
const pct = (n: number) => `${Math.round(n * 10) / 10}%`;

/** One staff member in the layout of the evaluation sheet: No., Items, Definition, Weight, Result, Scoring. */
export function staffEvaluationSheet(page: EvalPage, s: EvalStaff): XSheet {
  const mine = page.minus.filter((m) => m.staff_id === s.id && !m.ended_at), score = scoreOf(s, page, page.minus);
  const rows: XRow[] = [{ s: 1, c: [HEAD] }, { s: 8, c: [`${s.name} (${s.id}), ${s.branch}, ${monthText(page.month)}`] }, { c: [] },
    { s: 24, w: 8, c: [{ t: 'No.', s: 15 }, 'Items', 'Definition', { t: 'Weight', s: 15 }, { t: 'Minus / Add', s: 15 }, 'Reason', { t: 'Result', s: 15 }, { t: `Scoring ${s.name}`, s: 15 }] }];
  const merges: string[] = [];
  EVAL_PARTS.forEach((p) => {
    const items = page.items.filter((i) => i.part === p.n), at = rows.length + 1, got = score.parts[p.n - 1];
    items.forEach((i, k) => {
      const list = mine.filter((m) => m.item === i.code), off = list.reduce((a, m) => a + Number(m.pts), 0);
      rows.push({ s: 23, w: 8, c: [k ? '' : { n: p.n, s: 26 }, k ? '' : p.note ? `${p.title} ${p.note}` : p.title, i.text, { n: i.weight, s: 26 }, off ? { n: i.add ? off : -off, s: 30 } : '',
        list.map((m) => `${dayText(m.day)}: ${m.reason} (${m.by})`).join('; '), k ? '' : { t: pct((got / p.weight) * 100), s: 26 }, k ? '' : { t: pct(got), s: 26 }] });
    });
    if (items.length > 1) ['A', 'B', 'G', 'H'].forEach((c) => merges.push(`${c}${at}:${c}${at + items.length - 1}`));
  });
  rows.push({ s: 5, w: 8, c: ['', 'Total', '', { t: '100', s: 19 }, '', '', '', { t: pct(score.total), s: 19 }] });
  return { name: 'Staff Evaluation', rows, widths: [6, 52, 84, 9, 13, 50, 10, 24], merges, freeze: 4, fit: true };
}

/** Annually: the total of every month and the average. */
export function annualSheet(y: string, note: string, list: Array<EvalScore & { rank: number }>): XSheet {
  const c = (t: string) => ({ t, s: 15 }), months = yearMonths(y), w = months.length + 7;
  return { name: 'Annual Results', freeze: 4, filter: true, filterRow: 4, fit: true, widths: [6, 26, 10, 28, 12, 20, ...months.map(() => 9), 11],
    rows: [{ s: 1, c: [HEAD] }, { s: 8, c: [`Total score (%) of every month, ${y}. ${note}`] }, { c: [] },
      { s: 2, w, c: [c('No.'), 'Staff Name', 'Staff ID', 'Branch Name', c('Branch Code'), 'Supervisor', ...months.map(([, m]) => c(m)), c('Average')] },
      ...list.map((s): XRow => ({ s: 12, w, c: [{ n: s.rank, s: 20 }, s.staff.name, s.staff.id, s.staff.branch, { t: branchCode(s.staff.branch_code) || '—', s: 18 }, s.staff.zone_lead || '—',
        ...months.map(([m]) => { const v = s.byMonth?.[m]; return v == null ? c2 : { n: v, s: 30 }; }), { n: s.total, s: 29 }] }))] };
}
const c2 = { t: '—', s: 18 };

/** The list, the score of every item, and the deductions. */
export function evaluationWorkbook(title: string, list: Array<EvalScore & { rank: number }>, page: EvalPage | null): XSheet[] {
  const year = !page, c = (t: string) => ({ t, s: 15 }), n = (v: number) => ({ n: v, s: 20 }), d = (v: number) => ({ n: v, s: 30 });   // d: one decimal, so 99.5 does not read as 100
  const head = (w: string): XRow[] => [{ s: 1, c: [HEAD] }, { s: 8, c: [`${w}, ${title}`] }, { c: [] }];
  const sum: XRow[] = [...head('Results'), { s: 2, w: year ? 16 : 15, c: [c('No.'), 'Staff Name', 'Staff ID', 'Branch Name', c('Branch Code'), 'Supervisor', c(year ? 'Year Target' : 'Monthly Target'), c('Actual Performance'), c('KPI Percentage'), ...EVAL_PARTS.map((p) => c(`${p.title} (${p.weight})`)), c('Total %'), c('Deductions'), ...(year ? [c('Months')] : [])] },
    ...list.map((s): XRow => ({ s: 12, w: year ? 16 : 15, c: [n(s.rank), s.staff.name, s.staff.id, s.staff.branch, { t: branchCode(s.staff.branch_code) || '—', s: 18 }, s.staff.zone_lead || '—', n(s.target), d(s.pts), d(s.kpi), ...s.parts.map(d), d(s.total), n(s.count), ...(year ? [n(s.months || 0)] : [])] }))];
  const out: XSheet[] = [{ name: 'Results', rows: sum, widths: [6, 26, 10, 28, 12, 20, 15, 18, 15, 32, 42, 46, 56, 10, 12, 9], freeze: 4, filter: true, filterRow: 4 }];
  if (!page) return out;
  const own = page.items.filter((i) => i.part > 1);
  out.push({ name: 'By Item', freeze: 4, filter: true, filterRow: 4, widths: [6, 26, 10, ...own.map(() => 30)], rows: [...head('Score of every item'),
    { s: 2, w: own.length + 3, c: [c('No.'), 'Staff Name', 'Staff ID', ...own.map((i) => c(`${i.text} (${i.weight})`))] },
    ...list.map((s): XRow => { const m = page.minus.filter((x) => x.staff_id === s.staff.id); return { s: 12, w: own.length + 3, c: [n(s.rank), s.staff.name, s.staff.id, ...own.map((i) => d(itemScore(i, m)))] }; })] });
  const show = new Map(list.map((s) => [s.staff.id, s.staff]));
  out.push({ name: 'Deductions and Compliments', freeze: 4, filter: true, filterRow: 4, widths: [12, 26, 10, 28, 76, 9, 60, 24], rows: [...head('Deductions and compliments'),
    { s: 2, w: 8, c: ['Date', 'Staff Name', 'Staff ID', 'Branch', 'Item', c('Points'), 'Reason', 'Manager'] },
    ...page.minus.filter((m) => !m.ended_at && show.has(m.staff_id)).map((m): XRow => ({ s: 12, w: 8, c: [`${dayText(m.day)} ${m.day.slice(0, 4)}`, show.get(m.staff_id)!.name, m.staff_id, show.get(m.staff_id)!.branch, page.items.find((i) => i.code === m.item)?.text || m.item, d(page.items.find((i) => i.code === m.item)?.add ? Number(m.pts) : -Number(m.pts)), m.reason, m.by] }))] });
  return out;
}
