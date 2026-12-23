import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Search, User, X } from 'lucide-react';

/**
 * (23 Dec 2026) Performance Report: find a branch or a staff member by name, code or ID. Choosing one filters the whole
 * report, the same as the Branch and Staff lists beside it. The Search button (or Enter) takes the marked result.
 */
type Hit = { kind: 'branch' | 'staff'; value: string; label: string };
interface Props {
  branches: string[]; people: { id: string; name: string }[];
  inputCls: string; menuCls: string; muted: string;
  onBranch: (b: string) => void; onStaff: (id: string) => void;
}
export const PerfSearch = ({ branches, people, inputCls, menuCls, muted, onBranch, onStaff }: Props) => {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [open]);
  const hits = useMemo<Hit[]>(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const ok = (t: string) => { const s = t.toLowerCase(); return words.every((w) => s.includes(w)); };
    return [
      ...branches.filter(ok).slice(0, 6).map((b): Hit => ({ kind: 'branch', value: b, label: b })),
      ...people.filter((p) => ok(`${p.name} ${p.id}`)).slice(0, 8).map((p): Hit => ({ kind: 'staff', value: p.id, label: `${p.name} (${p.id})` })),
    ];
  }, [q, branches, people]);
  const pick = (h: Hit | undefined) => {
    if (!h) { setOpen(true); return; }
    if (h.kind === 'branch') onBranch(h.value); else onStaff(h.value);
    setQ(''); setAt(0); setOpen(false);
  };
  return (
    <form ref={box} role="search" className="relative flex flex-col text-xs gap-1 w-full md:w-[340px]" data-perf-search
      onSubmit={(e) => { e.preventDefault(); pick(hits[at]); }}>
      <label htmlFor="perf-search">Search</label>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <input id="perf-search" value={q} autoComplete="off" placeholder="Branch, staff name or ID" role="combobox" aria-expanded={open && !!q.trim()} aria-controls="perf-search-list"
            onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) { e.preventDefault(); setOpen(true); setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length); }
            }}
            className={`${inputCls} w-full rounded-lg pl-2.5 pr-8 py-2 text-sm`} />
          {q && <button type="button" aria-label="Clear search" onClick={() => { setQ(''); setAt(0); }} className={`absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer ${muted}`}><X className="w-4 h-4" /></button>}
        </div>
        <button type="submit" className="btn btn-primary px-3.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"><Search className="w-4 h-4" aria-hidden="true" /> Search</button>
      </div>
      {open && q.trim() && (
        <ul id="perf-search-list" role="listbox" className={`${menuCls} absolute left-0 right-0 top-full mt-1 z-30 max-h-72 overflow-y-auto rounded-xl py-1 shadow-lg text-sm`}>
          {hits.map((h, i) => (
            <li key={h.kind + h.value} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onClick={() => pick(h)}
              className={`flex items-center gap-2 px-3 py-2 cursor-pointer ${i === at ? 'bg-[#155484]/10' : ''}`}>
              {h.kind === 'branch' ? <Building2 className={`w-4 h-4 shrink-0 ${muted}`} aria-hidden="true" /> : <User className={`w-4 h-4 shrink-0 ${muted}`} aria-hidden="true" />}
              <span className="truncate">{h.label}</span>
              <span className={`ml-auto text-xs ${muted}`}>{h.kind === 'branch' ? 'Branch' : 'Staff'}</span>
            </li>
          ))}
          {!hits.length && <li className={`px-3 py-2 ${muted}`}>No branch or staff matches.</li>}
        </ul>
      )}
    </form>
  );
};
