/** (18 Dec 2026) The periods of the Performance Report and the period it is compared with (Phnom Penh days). */
import { addDaysYmd, diffDaysYmd, todayPP } from './time';

export type PeriodId = 'today' | 'yesterday' | 'week' | 'lastweek' | 'month' | 'lastmonth' | 'custom';
export interface Period { id: PeriodId; from: string; to: string; pfrom: string; pto: string; label: string; vs: string }

export const PERIOD_CHIPS: Array<{ id: PeriodId; label: string }> = [
  { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' }, { id: 'week', label: 'This Week' },
  { id: 'lastweek', label: 'Last Week' }, { id: 'month', label: 'This Month' }, { id: 'lastmonth', label: 'Last Month' },
  { id: 'custom', label: 'Custom' },
];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "14-Dec-2026" */
export const dayLong = (ymd: string) => {
  const [y, m, d] = (ymd || '').split('-').map(Number);
  return y && m && d ? `${String(d).padStart(2, '0')}-${MON[m - 1]}-${y}` : ymd || '—';
};
export const rangeLong = (a: string, b: string) => (a === b ? dayLong(a) : `${dayLong(a)} to ${dayLong(b)}`);

const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m: 1-12
/** Monday of the week of a day. */
const monday = (day: string) => { const w = new Date(`${day}T00:00:00Z`).getUTCDay(); return addDaysYmd(day, -((w + 6) % 7)); };

/** The period and what it is compared with: the same days of the period before (this month: 1st..today of last month). */
export function makePeriod(id: PeriodId, custom?: { from: string; to: string }, today: string = todayPP()): Period {
  const [Y, M, D] = today.split('-').map(Number);
  let from = today, to = today, pfrom = '', pto = '';
  switch (id) {
    case 'today': pfrom = pto = addDaysYmd(today, -1); break;
    case 'yesterday': from = to = addDaysYmd(today, -1); pfrom = pto = addDaysYmd(today, -2); break;
    case 'week': from = monday(today); pfrom = addDaysYmd(from, -7); pto = addDaysYmd(today, -7); break;
    case 'lastweek': from = addDaysYmd(monday(today), -7); to = addDaysYmd(from, 6); pfrom = addDaysYmd(from, -7); pto = addDaysYmd(to, -7); break;
    case 'month': {
      from = ymd(Y, M, 1);
      const py = M === 1 ? Y - 1 : Y, pm = M === 1 ? 12 : M - 1;
      pfrom = ymd(py, pm, 1); pto = ymd(py, pm, Math.min(D, lastDay(py, pm)));   // the same days of last month
      break;
    }
    case 'lastmonth': {
      const ly = M === 1 ? Y - 1 : Y, lm = M === 1 ? 12 : M - 1;
      from = ymd(ly, lm, 1); to = ymd(ly, lm, lastDay(ly, lm));
      const py = lm === 1 ? ly - 1 : ly, pm = lm === 1 ? 12 : lm - 1;
      pfrom = ymd(py, pm, 1); pto = ymd(py, pm, lastDay(py, pm));
      break;
    }
    default: {
      const a = custom?.from || today, b = custom?.to || a;
      from = a <= b ? a : b; to = a <= b ? b : a;
      const n = diffDaysYmd(from, to);
      pto = addDaysYmd(from, -1); pfrom = addDaysYmd(pto, -n);
    }
  }
  const label = PERIOD_CHIPS.find((c) => c.id === id)?.label || 'Custom';
  return { id, from, to, pfrom, pto, label, vs: rangeLong(pfrom, pto) };
}

/** "+12%" / "−5%" / "new" / "0%": the change from the period before. */
export function changeText(cur: number, prev: number): { text: string; dir: 'up' | 'down' | 'same' } {
  if (!prev) return cur ? { text: 'New', dir: 'up' } : { text: '0%', dir: 'same' };
  const p = Math.round(((cur - prev) / prev) * 100);
  return p > 0 ? { text: `+${p}%`, dir: 'up' } : p < 0 ? { text: `−${Math.abs(p)}%`, dir: 'down' } : { text: '0%', dir: 'same' };
}
