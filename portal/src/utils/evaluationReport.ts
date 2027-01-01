import { colName, type XCell, type XRow, type XSheet } from './xlsx';
import { branchCode, EVAL_PARTS, dayText, itemScore, lastDay, mean, monthScores, monthText, num, yearPages, yearScores, type EvalPage, type EvalScore } from './evaluation';

/** (1 Jan 2027) Staff Evaluation › Report (one month, or a year as the average of its months): for management and HR, to print on A4. All staff, whatever the filters of the page say.
 *  Two sheets: Summary (2 pages) · Staff KPI Performance.
 *  `detail`: the parts (2 to 4) shown item by item in the staff list. `prev` is the month before; January 2027 has none. */
const SUPPORT = 60, W = 9, NONE = 'No Supervisor';
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const dateText = (d: string) => `${dayText(d)} ${d.slice(0, 4)}`;

/** Score groups, the highest first: [name, from, below]. */
const GROUPS: Array<[string, number, number]> = [['100% or more', 100, Infinity], ['80% to 99.9%', 80, 100], [`${SUPPORT}% to 79.9%`, SUPPORT, 80], [`Below ${SUPPORT}%`, -Infinity, SUPPORT]];

/** The figures of one month, or of a year (several months, or `year`). */
export function reportFigures(pages: EvalPage[], year = false) {
  const page = pages[pages.length - 1], list = year ? yearScores(pages) : monthScores(page), ids = new Set(list.map((s) => s.staff.id)), item = new Map(page.items.map((i) => [i.code, i]));
  const records = pages.flatMap((x) => x.minus).filter((m) => !m.ended_at && ids.has(m.staff_id)).sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
  const down = records.filter((m) => !item.get(m.item)?.add), zones = new Map<string, EvalScore[]>(), items = new Map<string, { text: string; n: number; pts: number }>();
  list.forEach((s) => { const z = s.staff.zone_lead?.trim() || NONE; zones.set(z, [...(zones.get(z) || []), s]); });
  down.forEach((m) => { const x = items.get(m.item) || { text: item.get(m.item)?.text || m.item, n: 0, pts: 0 }; x.n++; x.pts += Number(m.pts); items.set(m.item, x); });
  return {
    list, records, down: down.length, praise: records.length - down.length, total: mean(list.map((s) => s.total)), kpi: mean(list.map((s) => s.kpi)),
    groups: GROUPS.map(([name, from, to]) => ({ name, n: list.filter((s) => s.total >= from && s.total < to).length })),
    zones: [...zones].map(([name, l]) => ({ name, n: l.length, kpi: mean(l.map((s) => s.kpi)), total: mean(l.map((s) => s.total)), full: l.filter((s) => s.total >= 100).length, down: down.filter((m) => l.some((s) => s.staff.id === m.staff_id)).length }))
      .sort((a, b) => Number(a.name === NONE) - Number(b.name === NONE) || b.total - a.total || a.name.localeCompare(b.name)),
    items: [...items.values()].sort((a, b) => b.n - a.n || b.pts - a.pts || a.text.localeCompare(b.text)),
  };
}

export const monthlyReport = (page: EvalPage, prev: EvalPage | null, today: string, detail: number[] = []) => report([page], prev, today, detail, false);
export const annualReport = (pages: EvalPage[], today: string, detail: number[] = []) => report(yearPages(pages), null, today, detail, true);

function report(pages: EvalPage[], prev: EvalPage | null, today: string, detail: number[], year: boolean): XSheet[] {
  const page = pages[pages.length - 1], f = reportFigures(pages, year), p = prev && reportFigures([prev]), title = monthText(page.month), short = (m: string) => monthText(m).split(' ')[0];
  const full = f.groups[0].n, low = f.groups[3].n, n = f.list.length, zones = f.zones.filter((z) => z.name !== NONE), best = zones[0], last = zones[zones.length - 1], top = f.items[0];
  const open = page.month === page.now, month = open ? `${title}, not finished: figures up to ${dateText(lastDay(page.month, today))}` : title;
  const when = !year ? month : open ? `${page.month.slice(0, 4)}, ${month}` : `${page.month.slice(0, 4)}, ${pages.length > 1 ? `average of ${pages.length} finished months, ${short(pages[0].month)} to ${short(page.month)}` : `${short(page.month)} only`}`;
  const name = `${year ? 'Annual ' : ''}Staff Performance Evaluation Report`, byMonth = year ? pages.map((x) => ({ m: short(x.month), ...reportFigures([x]) })) : [];
  const rows: XRow[] = [], merges: string[] = [];
  const add = (r: XRow, ...m: string[]) => { rows.push({ w: W, ...r }); m.forEach((x) => { const [a, b] = x.split(':'); merges.push(`${a}${rows.length}:${b}${rows.length}`); }); };
  const gap = () => rows.push({ c: [] }), head = (t: string) => add({ s: 22, h: 22, c: [t] });
  const say = (t: string) => add({ s: 33, h: t.length > 150 ? 33 : 19, c: [t] }, 'A:I');
  const c = (t: string): XCell => ({ t, s: 25 }), l = (t: string): XCell => ({ t, s: 24 }), v = (x: number, s = 26): XCell => ({ n: x, s }), t = (x: string, s = 23): XCell => ({ t: x, s });

  add({ s: 21, h: 28, w: 0, c: [name, '', '', '', '', '', '', '', t('Confidential', 35)] });
  rows.push({ s: 8, c: [`Merchant Support Department | ${when}`] }); gap();

  head('1. Executive Summary');
  const dir = p ? (f.total > p.total ? `increased from ${num(p.total)}% in ${short(prev!.month)} to ${num(f.total)}%` : f.total < p.total ? `decreased from ${num(p.total)}% in ${short(prev!.month)} to ${num(f.total)}%` : `stayed at ${num(f.total)}%, the same as ${short(prev!.month)}`) : `is ${num(f.total)}%`;
  say(`•  ${count(n, 'staff member was', 'staff were')} evaluated. The average total score ${dir}.`);
  say(`•  ${count(full, 'staff member', 'staff')} (${n ? Math.round((full / n) * 100) : 0}%) reached 100% or more. ${count(low, 'staff member', 'staff')} scored below ${SUPPORT}%.`);
  if (byMonth.length > 1) { const o = [...byMonth].sort((a, b) => b.total - a.total), z = o[o.length - 1]; if (o[0].total > z.total) say(`•  ${o[0].m} had the highest average total (${num(o[0].total)}%) and ${z.m} had the lowest (${num(z.total)}%).`); }
  if (zones.length > 1) say(`•  Supervisor ${best.name} has the highest average (${num(best.total)}%) and ${last.name} has the lowest (${num(last.total)}%).`);
  say(`•  ${count(f.down, 'deduction')} and ${count(f.praise, 'compliment')} ${f.down + f.praise === 1 ? 'was' : 'were'} recorded.${top ? ` The most common deduction: ${top.text} (${count(top.n, 'record')}).` : ''}`);
  gap();

  head(year ? '2. KPI Summary by Month' : '2. KPI Summary');
  if (year) {
    add({ s: 24, h: 18, c: [l('Month'), '', c('Staff'), c('Average KPI'), '', c('Average total'), '', c('100% or more'), c('Deductions')] }, 'A:B', 'D:E', 'F:G');
    byMonth.forEach((x) => add({ s: 23, h: 17, c: [x.m, '', v(x.list.length), v(x.kpi, 28), '', v(x.total, 28), '', v(x.groups[0].n), v(x.down)] }, 'A:B', 'D:E', 'F:G'));
    add({ s: 23, h: 17, c: ['Year', '', v(n, 27), v(f.kpi, 29), '', v(f.total, 29), '', v(full, 27), v(f.down, 27)] }, 'A:B', 'D:E', 'F:G');
  } else {
    add({ s: 24, h: 18, c: [l('Measure'), '', '', c(short(page.month)), '', c(prev ? short(prev.month) : 'Previous month'), '', c('Change'), ''] }, 'A:C', 'D:E', 'F:G', 'H:I');
    const kpi = (name: string, a: number, b: number | undefined, pct = false) => add({ s: 23, h: 17, c: [name, '', '', v(a, pct ? 29 : 27), '', b == null ? t('—', 26) : v(b, pct ? 28 : 26), '', b == null ? t('—', 26) : v(Math.round((a - b) * 10) / 10, pct ? 32 : 31), ''] }, 'A:C', 'D:E', 'F:G', 'H:I');
    kpi('Staff evaluated', n, p?.list.length); kpi('Average total score', f.total, p?.total, true); kpi('Average KPI achievement', f.kpi, p?.kpi, true);
    kpi('Staff at 100% or more', full, p?.groups[0].n); kpi(`Staff below ${SUPPORT}%`, low, p?.groups[3].n); kpi('Deductions recorded', f.down, p?.down); kpi('Compliments recorded', f.praise, p?.praise);
  }
  gap();

  head('3. Results by Score');
  add({ s: 24, h: 18, c: [l('Total score'), '', '', c('Staff'), '', c('Share of staff'), '', '', ''] }, 'A:C', 'D:E', 'F:I');
  f.groups.forEach((g) => add({ s: 23, h: 17, c: [g.name, '', '', v(g.n, 27), '', v(n ? Math.round((g.n / n) * 1000) / 10 : 0, 28), '', '', ''] }, 'A:C', 'D:E', 'F:I'));
  gap();

  head('4. Supervisor Comparison');
  add({ s: 24, h: 18, c: [c('No.'), l('Supervisor'), '', c('Staff'), c('Average KPI'), '', c('Average total'), c('100% or more'), c('Deductions')] }, 'B:C', 'E:F');
  f.zones.forEach((z, i) => add({ s: 23, h: 17, c: [v(i + 1), z.name, '', v(z.n), v(z.kpi, 28), '', v(z.total, 29), v(z.full), v(z.down)] }, 'B:C', 'E:F'));
  const page1 = rows.length; gap();

  head('5. Top 10 Staff and 10 Lowest Scores');
  add({ h: 18, w: 0, c: [t('Top 10 staff', 34), '', '', '', '', t('10 lowest scores', 34)] });
  const cols = [c('Rank'), l('Staff'), l('Supervisor'), c('Total')]; add({ h: 18, w: 0, c: [...cols, '', ...cols] });
  const who = (k: number): XCell[] => { const s = f.list[k]; return [v(k + 1), t(s.staff.name), t(s.staff.zone_lead?.trim() || '—'), v(s.total, 29)]; };
  for (let i = 0; i < Math.min(10, n); i++) add({ h: 17, w: 0, c: [...who(i), '', ...who(n - 1 - i)] });
  gap();

  head('6. Most Common Deductions');
  if (!top) say('No deductions were recorded.');
  else {
    add({ s: 24, h: 18, c: [c('No.'), l('Item'), '', '', '', '', '', c('Records'), c('Points')] }, 'B:G');
    f.items.slice(0, 5).forEach((x, i) => add({ s: 23, h: 17, c: [v(i + 1), x.text, '', '', '', '', '', v(x.n), v(-x.pts, 30)] }, 'B:G'));
  }
  gap();

  head('7. Recommended Actions');
  const todo: string[] = [];
  if (low && low * 4 > n) todo.push(`${low} of ${n} staff are below ${SUPPORT}%. Review the KPI target and the task allocation before coaching individual staff.`);
  else if (low) todo.push(`Supervisors hold a coaching meeting with the ${count(low, 'staff member', 'staff')} below ${SUPPORT}% and agree a ${year ? 'development plan for next year' : 'target for next month'}.`);
  if (zones.length > 1 && best.total - last.total >= 5) todo.push(`Supervisor ${last.name} reviews the task plan of the team: its average is ${num(best.total - last.total)} points below the highest team.`);
  if (top) todo.push(`Review the most common deduction with all staff: ${top.text} (${count(top.n, 'record')}).`);
  if (year) todo.push('Select the Staff of the Year from the top 10 staff, after a check of their records.');
  else todo.push(full ? `Recognise the ${count(full, 'staff member', 'staff')} at 100% or more in the monthly meeting.` : 'Recognise the top 10 staff in the monthly meeting.');
  todo.forEach((x, i) => say(`${i + 1}.  ${x}`));
  add({ s: 34, h: 20, w: 0, c: ['Manager remarks:'] });
  const box = rows.length + 1; for (let i = 0; i < 3; i++) rows.push({ s: 23, w: W, h: 17, c: [] });
  merges.push(`A${box}:I${box + 2}`); gap();

  head('8. Approval');
  const sign = (s: number, a: XCell[]) => rows.push({ s, h: 17, c: a });
  sign(34, ['Prepared by', '', '', 'Reviewed by', '', '', '', 'Approved by']); gap(); gap();
  const line = t('', 36); rows.push({ h: 17, c: [line, line, '', line, line, line, '', line, line] });
  sign(8, ['Name and position:', '', '', 'Name and position:', '', '', '', 'Name and position:']); sign(8, ['Date:', '', '', 'Date:', '', '', '', 'Date:']);

  const long = (...x: Array<[string, number]>) => (x.some(([a, w]) => a.length > w) ? 31 : 17);
  // the staff list: a part is one column, or its items
  const parts = EVAL_PARTS.map((x) => ({ ...x, items: detail.includes(x.n) ? page.items.filter((i) => i.part === x.n) : [] })), wide = parts.some((x) => x.items.length);
  const info = [c('Rank'), l('Staff Name'), c('Staff ID'), l('Branch Name'), c('Branch Code'), l('Supervisor'), ...(year ? [c('Months')] : []), c(year ? 'Year Target' : 'Monthly Target'), c('Actual Performance'), c('KPI Percentage')];
  const cells = parts.flatMap((x): XCell[] => (x.items.length ? x.items.map((i) => c(`${i.text} (${i.weight})`)) : [c(`${x.title} (${x.weight})`)]));
  const widths = [7, 26, 10, 26, 9, 22, ...(year ? [9] : []), 11, 13, 13, ...parts.flatMap((x, k) => (x.items.length ? x.items.map(() => 17) : [[16, 18, 18, 22][k]])), 10];
  const heads: XRow[] = [{ s: 24, h: wide ? 92 : 48, c: [...info, ...cells, c('Total')] }], listMerges: string[] = [];
  if (wide) {   // one row above, with the name of every part shown in detail
    const over: XCell[] = info.map(() => t(' ', 25));
    parts.forEach((x) => { const from = over.length; over.push(c(x.items.length ? `${x.title} (${x.weight})` : ' '), ...x.items.slice(1).map(() => t(' ', 25))); if (x.items.length) listMerges.push(`${colName(from)}4:${colName(over.length - 1)}4`); });
    heads.unshift({ s: 24, h: 20, c: [...over, t(' ', 25)] });
  }
  const headRow = 3 + heads.length;
  const staff: XRow[] = f.list.map(({ staff: s, target, pts, kpi: pct, parts: got, total }, i) => {
    // the months this person was there: an item is their average
    const mine = pages.filter((x) => x.staff.some((y) => y.id === s.id)).map((x) => x.minus.filter((m) => m.staff_id === s.id));
    return { h: long([s.name, 26], [s.branch, 26], [s.zone_lead || '', 22]),
      c: [v(i + 1), t(s.name), t(s.id, 26), t(s.branch), t(branchCode(s.branch_code) || '—', 26), t(s.zone_lead?.trim() || '—'), ...(year ? [v(mine.length)] : []), v(target, 37), v(pts, 38), v(pct, 28), ...parts.flatMap((x, k): XCell[] => (x.items.length ? x.items.map((it) => v(mean(mine.map((m) => itemScore(it, m))), 30)) : [v(got[k], 30)])), v(total, 29)] };
  });

  return [
    { name: 'Summary', rows, merges, widths: [7, 25, 20, 11, 11, 7, 25, 20, 11], print: { portrait: true, scale: 64, breaks: [page1], footer: 'Confidential' } },
    { name: 'Staff KPI Performance', widths, freeze: headRow, filter: true, filterRow: headRow, fit: true, merges: listMerges, print: { titles: [4, headRow], a3: wide, footer: 'Confidential' },
      rows: [{ s: 1, c: [name] }, { s: 8, c: [`All staff, ranked by total score, ${when}`] }, { c: [] }, ...heads, ...staff] },
  ];
}
