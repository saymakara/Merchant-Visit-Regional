/**
 * (26 Dec 2026) The line above the figures of the Performance Report: how recent the figures are and
 * whether newer ones are on the way. It always has the same height, so the page does not move when loading starts or ends.
 */
import React from 'react';
import { stampPP, todayPP } from '../utils/time';
import { dayLong } from '../utils/reportPeriods';

const when = (at: number) => { const [day, time] = stampPP(new Date(at)).split(' '); return day === todayPP() ? time : `${dayLong(day)} ${time}`; };

export const ReportStatus: React.FC<{ busy: boolean; at: number | null; sameView: boolean; muted: string }> = ({ busy, at, sameView, muted }) => (
  <div className="relative h-5 -my-1.5 flex items-end justify-end" data-report-status>
    {busy && (
      <div className="absolute inset-x-0 top-0 h-1 rounded-full overflow-hidden bg-slate-200/70 dark:bg-white/10" role="progressbar" aria-label="Loading">
        <div className="h-full w-1/3 rounded-full bg-[#0B3D5C] dark:bg-[#5cc8ff] animate-[perfbar_1.1s_ease-in-out_infinite]" />
      </div>
    )}
    <span className={`text-[11px] leading-4 tabular-nums truncate ${muted}`} aria-live="polite">
      {!at ? '' : busy ? (sameView ? `Figures of ${when(at)}, updating…` : 'Loading the chosen dates and filters…') : sameView ? `Updated ${when(at)}` : 'Figures of the view before'}
    </span>
  </div>
);
