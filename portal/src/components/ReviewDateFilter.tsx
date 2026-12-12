import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { todayPP } from '../utils/time';

/** Shift a YYYY-MM-DD date by `deltaDays` days (calendar-safe via UTC midnight). */
export function shiftYmdPP(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Month bounds (YYYY-MM-DD) for `monthOffset` (0 = this month up to today, -1 = full last month). */
export function monthBoundsPP(todayYmd: string, monthOffset: number): { from: string; to: string } {
  const [y, m] = todayYmd.split('-').map(Number);
  const start = new Date(Date.UTC(y, (m || 1) - 1 + monthOffset, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  const from = fmt(start);
  const rawTo = fmt(end);
  return { from, to: monthOffset === 0 && rawTo > todayYmd ? todayYmd : rawTo };
}

/** Short human-readable label for a YYYY-MM-DD date, e.g. "Dec 6" or "Nov 28, 2025". */
export function formatShortYmdPP(ymd: string, todayYmd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const sameYear = ymd.slice(0, 4) === todayYmd.slice(0, 4);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}

/** Normalize an optional (dateFrom, dateTo) pair into ordered inclusive YYYY-MM-DD bounds. */
export function normalizeYmdRange(dateFrom: string, dateTo: string): { from: string; to: string } {
  if (!dateFrom && !dateTo) return { from: '', to: '' };
  const f = dateFrom || dateTo;
  const t = dateTo || dateFrom;
  return f <= t ? { from: f, to: t } : { from: t, to: f };
}

/** Convert inclusive Phnom Penh YYYY-MM-DD bounds into ISO { from, to } (UTC+7 inclusive start, exclusive end; null = now). */
export function reviewDateIsoRange(dateFrom: string, dateTo: string): { from: string | null; to: string | null } {
  const { from: lo, to: hi } = normalizeYmdRange(dateFrom, dateTo);
  if (!lo && !hi) return { from: null, to: null };
  const today = todayPP();
  const from = new Date(`${lo}T00:00:00+07:00`).toISOString();
  const to = hi >= today ? null : new Date(`${shiftYmdPP(hi, 1)}T00:00:00+07:00`).toISOString();
  return { from, to };
}

/** Friendly label for the selected date range (e.g. "All Dates", "Today", "This Month", "Dec 2 – Dec 6"). */
export function reviewDateLabel(dateFrom: string, dateTo: string, todayYmd = todayPP()): string {
  const { from, to } = normalizeYmdRange(dateFrom, dateTo);
  if (!from && !to) return 'All Dates';
  const yest = shiftYmdPP(todayYmd, -1);
  const w7 = shiftYmdPP(todayYmd, -6);
  const thisM = monthBoundsPP(todayYmd, 0);
  const lastM = monthBoundsPP(todayYmd, -1);
  if (from === todayYmd && to === todayYmd) return 'Today';
  if (from === yest && to === yest) return 'Yesterday';
  if (from === w7 && to === todayYmd) return 'Last 7 Days';
  if (from === thisM.from && to === thisM.to) return 'This Month';
  if (from === lastM.from && to === lastM.to) return 'Last Month';
  if (from === to) return formatShortYmdPP(from, todayYmd);
  return `${formatShortYmdPP(from, todayYmd)} – ${formatShortYmdPP(to, todayYmd)}`;
}

export interface ReviewDateFilterProps {
  dateFrom: string;
  dateTo: string;
  onChange: (from: string, to: string) => void;
  matchedCount?: number | null;
  loading?: boolean;
  /** Popover horizontal alignment relative to trigger (default 'right' for top-right header bars). */
  align?: 'left' | 'right';
  /** Notify parent when open state changes (useful when parent hero section uses overflow-hidden). */
  onOpenChange?: (open: boolean) => void;
  /** Optional controlled open state (e.g. clicking an external badge to open). */
  open?: boolean;
  /** Optional data attribute for E2E selectors. */
  dataTestId?: string;
}

export const ReviewDateFilter: React.FC<ReviewDateFilterProps> = ({
  dateFrom,
  dateTo,
  onChange,
  matchedCount = null,
  loading = false,
  align = 'right',
  onOpenChange,
  open: controlledOpen,
  dataTestId,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const todayYmd = todayPP();
  const [draftFrom, setDraftFrom] = useState(dateFrom);
  const [draftTo, setDraftTo] = useState(dateTo);

  useEffect(() => {
    setDraftFrom(dateFrom);
    setDraftTo(dateTo);
  }, [dateFrom, dateTo, isOpen]);

  useEffect(() => () => {
    if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
  }, []);

  const effRange = useMemo(() => normalizeYmdRange(draftFrom, draftTo), [draftFrom, draftTo]);
  const committedRange = useMemo(() => normalizeYmdRange(dateFrom, dateTo), [dateFrom, dateTo]);
  const hasDateFilter = Boolean(committedRange.from || committedRange.to);
  const hasPendingDraft = draftFrom !== dateFrom || draftTo !== dateTo;
  const label = useMemo(() => reviewDateLabel(dateFrom, dateTo, todayYmd), [dateFrom, dateTo, todayYmd]);

  const commitNow = (from: string, to: string) => {
    if (stepTimerRef.current) {
      clearTimeout(stepTimerRef.current);
      stepTimerRef.current = null;
    }
    setDraftFrom(from);
    setDraftTo(to);
    if (from !== dateFrom || to !== dateTo) onChange(from, to);
  };

  const stepSingleDay = (delta: -1 | 1) => {
    const base = effRange.from && effRange.from === effRange.to ? effRange.from : todayYmd;
    const raw = shiftYmdPP(base, delta);
    const next = delta > 0 && raw > todayYmd ? todayYmd : raw;
    setDraftFrom(next);
    setDraftTo(next);
    if (stepTimerRef.current) clearTimeout(stepTimerRef.current);
    stepTimerRef.current = setTimeout(() => {
      stepTimerRef.current = null;
      onChange(next, next);
    }, 260);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        if (draftFrom !== dateFrom || draftTo !== dateTo) commitNow(draftFrom, draftTo);
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (stepTimerRef.current) {
          clearTimeout(stepTimerRef.current);
          stepTimerRef.current = null;
        }
        setDraftFrom(dateFrom);
        setDraftTo(dateTo);
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, draftFrom, draftTo, dateFrom, dateTo]);

  const presets = useMemo(() => {
    const yest = shiftYmdPP(todayYmd, -1);
    const w7 = shiftYmdPP(todayYmd, -6);
    const thisM = monthBoundsPP(todayYmd, 0);
    const lastM = monthBoundsPP(todayYmd, -1);
    return [
      { label: 'All Dates', from: '', to: '' },
      { label: 'Today', from: todayYmd, to: todayYmd },
      { label: 'Yesterday', from: yest, to: yest },
      { label: 'Last 7 Days', from: w7, to: todayYmd },
      { label: 'This Month', from: thisM.from, to: thisM.to },
      { label: 'Last Month', from: lastM.from, to: lastM.to },
    ];
  }, [todayYmd]);

  return (
    <div ref={containerRef} className="relative shrink-0" data-testid={dataTestId}>
      <div className="inline-flex items-center">
        <button
          type="button"
          onClick={() => setOpen(!isOpen)}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label="Filter by date"
          className={`btn-press inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm border shadow-2xs transition-all cursor-pointer whitespace-nowrap ${
            hasDateFilter
              ? 'rounded-l-xl bg-white border-[#004e75]/40 text-[#004e75] font-semibold hover:bg-sky-50/70'
              : 'rounded-xl bg-white hover:bg-slate-50 text-slate-800 border-slate-200/90 font-semibold'
          }`}
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#004e75]" aria-hidden />
          ) : (
            <Calendar className={`w-3.5 h-3.5 shrink-0 ${hasDateFilter ? 'text-[#004e75]' : 'text-slate-500'}`} aria-hidden />
          )}
          <span>{label}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            } ${hasDateFilter ? 'text-[#004e75]/80' : 'text-slate-400'}`}
            aria-hidden
          />
        </button>
        {hasDateFilter && (
          <button
            type="button"
            onClick={() => {
              onChange('', '');
              setOpen(false);
            }}
            aria-label="Clear date filter"
            title="Show all dates"
            className="btn-press self-stretch px-2 rounded-r-xl border border-l-0 border-[#004e75]/40 bg-white text-[#004e75] hover:bg-sky-50/80 shadow-2xs transition-colors cursor-pointer inline-flex items-center"
          >
            <X className="w-3.5 h-3.5" aria-hidden />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Select date or date range"
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full mt-2 w-[320px] sm:w-[348px] bg-white rounded-2xl border border-slate-200 shadow-xl p-3.5 z-50 space-y-3 text-left`}
        >
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Quick View
            </div>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((p) => {
                const active =
                  (!p.from && !p.to && !hasDateFilter) ||
                  (Boolean(p.from) && effRange.from === p.from && effRange.to === p.to);
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => commitNow(p.from, p.to)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#004e75] text-white border-[#004e75] font-semibold shadow-2xs'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Select Specific Date
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepSingleDay(-1)}
                aria-label="Previous day"
                title="Previous day"
                className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden />
              </button>
              <input
                type="date"
                value={effRange.from && effRange.from === effRange.to ? effRange.from : ''}
                max={todayYmd}
                onChange={(ev) => {
                  const v = ev.target.value;
                  commitNow(v, v);
                }}
                aria-label="Select date"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl text-xs font-mono border border-slate-200 bg-slate-50 text-slate-800 outline-none focus:border-[#004e75] focus:ring-2 focus:ring-[#004e75]/10"
              />
              <button
                type="button"
                disabled={Boolean(effRange.from && effRange.from === effRange.to && effRange.from >= todayYmd)}
                onClick={() => stepSingleDay(1)}
                aria-label="Next day"
                title="Next day"
                className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none text-slate-600 transition-colors cursor-pointer shrink-0"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden />
              </button>
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Custom Date Range
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">From</label>
                <input
                  type="date"
                  value={draftFrom}
                  max={draftTo || todayYmd}
                  onChange={(ev) => setDraftFrom(ev.target.value)}
                  aria-label="From date"
                  className="w-full px-2 py-1.5 rounded-xl text-[11.5px] font-mono border border-slate-200 bg-slate-50 text-slate-800 outline-none focus:border-[#004e75] focus:ring-2 focus:ring-[#004e75]/10"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">To</label>
                <input
                  type="date"
                  value={draftTo}
                  min={draftFrom || undefined}
                  max={todayYmd}
                  onChange={(ev) => setDraftTo(ev.target.value)}
                  aria-label="To date"
                  className="w-full px-2 py-1.5 rounded-xl text-[11.5px] font-mono border border-slate-200 bg-slate-50 text-slate-800 outline-none focus:border-[#004e75] focus:ring-2 focus:ring-[#004e75]/10"
                />
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              {loading
                ? 'Loading records…'
                : hasPendingDraft
                  ? 'Click Apply to load range'
                  : typeof matchedCount === 'number'
                    ? `${matchedCount.toLocaleString()} record${matchedCount === 1 ? '' : 's'} matched`
                    : label}
            </span>
            <div className="flex items-center gap-1.5">
              {(hasDateFilter || Boolean(draftFrom || draftTo)) && (
                <button
                  type="button"
                  onClick={() => commitNow('', '')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (hasPendingDraft) commitNow(draftFrom, draftTo);
                  setOpen(false);
                }}
                className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-[#004e75] hover:bg-[#003d5c] text-white transition-colors cursor-pointer"
              >
                {hasPendingDraft ? 'Apply' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
