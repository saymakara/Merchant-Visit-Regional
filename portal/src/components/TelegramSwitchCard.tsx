import { memo, useCallback, useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { TelegramSwitch, telegramSwitch } from '../services/telegramSwitchService';

/**
 * (27 Dec 2026, owner) Settings › Security: Send to Telegram On / Off. Off: the Merchant Visit app saves entries as usual and holds
 * the group posts in Google Drive; On: the held posts go out by themselves, now or from 20:00. Super Admin only.
 */
const TZ = 'Asia/Phnom_Penh';
const time = (s: string) => new Date(s).toLocaleString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const hourNow = () => Number(new Date().toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }));
const BTN = 'px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed';
const WHITE = `${BTN} bg-white border-slate-200 text-slate-700 hover:bg-slate-50`;
const MAIN = `${BTN} bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] border-[#c3e0da]`;

export const TelegramSwitchCard = memo(function TelegramSwitchCard({ toast }: { toast: (m: string) => void }) {
  const [s, setS] = useState<TelegramSwitch | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const load = useCallback(async () => {
    try { setS(await telegramSwitch()); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // read again while something moves: every 4 s until the app confirms, every minute while posts are held
  const waitingApp = !!s?.app && !s.applied;
  const held = s?.app?.waiting || 0;
  const every = waitingApp ? 4000 : s && (!s.on || held) ? 60000 : 0;
  useEffect(() => {
    if (!every) return;
    const t = window.setInterval(() => { if (!document.hidden) load(); }, every);
    return () => window.clearInterval(t);
  }, [every, load]);

  const change = async (on: boolean, when: 'now' | 'night' = 'now') => {
    setBusy(true);
    try {
      setS(await telegramSwitch({ on, when }));
      setErr(''); setAsk(false);
      toast(on ? (when === 'night' ? 'Telegram is on. Held posts go out from 20:00.' : 'Telegram is on.') : 'Telegram is off. Posts are held.');
    } catch (e) { toast(`Not changed: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setBusy(false); }
  };

  const facts: [string, string, boolean?][] = !s?.app ? [] : [
    ['Posts waiting', held.toLocaleString('en-US')],
    ['Average saving time', s.app.saveMs ? `${(s.app.saveMs / 1000).toFixed(1)} s` : '–'],
    ['Google Drive free', s.app.freeMb == null ? '–' : `${(s.app.freeMb / 1024).toFixed(1)} GB`, s.app.freeMb != null && s.app.freeMb < 1024],
    ['Merchant Visit app', s.applied ? `Updated ${time(s.app.at)}` : 'Updating…'],
  ];
  const later = !!s?.on && !!s.from && held > 0 && new Date(s.from).getTime() > Date.now();

  return (
    <section className="surface-card p-5 rounded-2xl shadow-xs border border-slate-200/80 space-y-4" aria-label="Send to Telegram">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center shrink-0"><Send className="w-4 h-4" /></div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-zinc-900">Send to Telegram</h3>
            <p className="text-[11px] text-slate-500">Posts from the Merchant Visit app to the Telegram groups</p>
          </div>
        </div>
        {s && (
          <button type="button" role="switch" aria-checked={s.on} aria-label="Send to Telegram" disabled={busy || !s.app}
            onClick={() => (s.on || held ? setAsk(true) : change(true))}
            className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
            <span>{s.on ? 'On' : 'Off'}</span>
            <span className={`relative w-12 h-7 rounded-full transition-colors ${s.on ? 'bg-[#2f8f83]' : 'bg-slate-300'}`}>
              <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${s.on ? 'translate-x-5' : ''}`} />
            </span>
          </button>
        )}
      </div>
      {err ? <p className="text-xs text-amber-700" role="alert">{err}</p> : !s ? (
        <p className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</p>
      ) : (
        <>
          {!s.app && <p className="text-xs text-slate-500">Ready to use once the Merchant Visit app is updated to 4.16.40.</p>}
          {!s.on && (
            <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
              Off since {s.offAt ? time(s.offAt) : '–'}. Entries are saved as usual and the posts are held in Google Drive.
            </p>
          )}
          {later && (
            <p className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-800 flex flex-wrap items-center justify-between gap-2">
              <span>Held posts go out from {time(s.from!)}.</span>
              <button type="button" className="font-semibold underline cursor-pointer" disabled={busy} onClick={() => change(true)}>Send now</button>
            </p>
          )}
          {s.app && (
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {facts.map(([k, v, low]) => (
                <div key={k} className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <dt className="text-[11px] text-slate-500">{k}</dt>
                  <dd className={`text-sm font-semibold tabular-nums ${low ? 'text-amber-700' : 'text-slate-800'}`}>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {s.changedAt && <p className="text-[11px] text-slate-500">Last changed {time(s.changedAt)} by {s.changedBy}</p>}
        </>
      )}
      {ask && s && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40" role="dialog" aria-modal="true" aria-labelledby="tgSwitchTitle"
          onClick={(e) => { if (e.target === e.currentTarget && !busy) setAsk(false); }} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) setAsk(false); }}>
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 p-5 space-y-4">
            <h4 id="tgSwitchTitle" className="text-base font-bold text-slate-900">{s.on ? 'Switch Telegram off?' : 'Switch Telegram on?'}</h4>
            {s.on ? (
              <ul className="text-sm text-slate-600 space-y-1.5 list-disc pl-5">
                <li>Staff submit as usual. Portal and KPI are not affected.</li>
                <li>Photos and posts are held in Google Drive.</li>
                <li>They go to the groups after you switch Telegram on.</li>
              </ul>
            ) : (
              <p className="text-sm text-slate-600">{held.toLocaleString('en-US')} held {held === 1 ? 'post' : 'posts'} will go to the Telegram groups, oldest first. New entries are posted at once.</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={WHITE} disabled={busy} onClick={() => setAsk(false)}>Cancel</button>
              {s.on ? <button type="button" autoFocus className={MAIN} disabled={busy} onClick={() => change(false)}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Switch off</button> : (
                <>
                  {hourNow() >= 5 && hourNow() < 20 && <button type="button" className={WHITE} disabled={busy} onClick={() => change(true, 'night')}>Send from 20:00</button>}
                  <button type="button" autoFocus className={MAIN} disabled={busy} onClick={() => change(true)}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Send now</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
});
