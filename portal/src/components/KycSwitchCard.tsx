import { useEffect, useState } from 'react';
import { UserCheck } from 'lucide-react';
import { ToggleSwitch } from './ToggleSwitch';
import { fetchKycSwitch, saveKycSwitch, type KycSwitch } from '../services/kpiService';

const when = (t: string) => new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Phnom_Penh', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** (31 Dec 2026) KYC is not a permanent task: a Super Admin turns it on or off for all staff. Records and points stay. */
export function KycSwitchCard({ toast }: { toast: (m: string) => void }) {
  const [sw, setSw] = useState<KycSwitch | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetchKycSwitch().then((s) => { if (live) setSw(s); }, () => { if (live) setErr('The KYC setting could not be loaded. Please refresh the page.'); });
    return () => { live = false; };
  }, []);
  const change = async (on: boolean) => {
    setBusy(true);
    try {
      setSw(await saveKycSwitch(on));
      toast(`KYC is ${on ? 'on' : 'off'}. Staff phones follow within a few minutes.`);
    } catch (e) { toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(false); }
  };
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs px-5 py-4 flex items-center justify-between gap-4" aria-label="KYC in the Merchant Visit app">
      <div className="flex items-start gap-2.5 min-w-0">
        <UserCheck className="w-4 h-4 mt-0.5 shrink-0 text-[#1e5b88]" aria-hidden />
        <div className="min-w-0">
          <h4 className="text-[13.5px] font-semibold text-slate-900">KYC in the Merchant Visit app</h4>
          <p className={`text-xs mt-0.5 ${err ? 'text-amber-700' : 'text-slate-600'}`} aria-live="polite">
            {err || (!sw ? 'Loading' : sw.on ? 'Staff can record KYC with a KHQR Installation.' : 'Hidden from staff. Past KYC records and points stay.')}
          </p>
          {sw?.updatedBy && sw.updatedAt && <p className="text-[11px] text-slate-500 mt-0.5">Changed by {sw.updatedBy}, {when(sw.updatedAt)}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2.5 shrink-0">
        {sw && <span className="text-xs font-semibold text-slate-700">{sw.on ? 'On' : 'Off'}</span>}
        <ToggleSwitch checked={!!sw?.on} onChange={change} disabled={!sw || busy} label="KYC in the Merchant Visit app" />
      </div>
    </section>
  );
}
