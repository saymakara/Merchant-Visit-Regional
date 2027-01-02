import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import type { KpiCategory, KpiPointRule } from '../../services/kpiService';
import { isHoTaskCode } from '../../services/hoSupportService';
import { backOfficeLabel, hasFixedRuleText, kpiSubCategory, matrixCategory, shortRuleDescription, standardSubCategory } from '../../utils/kpiGroups';

export interface KpiRuleEdit {
  category: KpiCategory;
  subCategory: string;
  description: string;
  points: number;
  unit: string;
  active: boolean;
  /** Left out: the saved Sub-Category is kept. */
  itemGroup?: string;
  itemId: string;
}

const PRODUCTS: KpiCategory[] = ['POS Terminal', 'Sound Box', 'KHQR', 'Credit Card', 'Merchant Visit', 'Other'];
const clean = (t: string) => t.trim().replace(/\s+/g, ' ');
const FIELD = 'w-full h-9 px-3 text-[13px] text-slate-900 rounded-lg border border-slate-200 bg-white focus:border-[#0F5078]/50 focus:ring-2 focus:ring-[#0F5078]/10 outline-none disabled:bg-slate-50 disabled:text-slate-500';
const SELECT = '!bg-white !py-0 !leading-[calc(2.25rem-2px)] cursor-pointer';

/** (2 Jan 2027) Edit one line of the KPI Point Matrix. Points are counted by the task code, so a new name never moves a record. */
export function KpiRuleEditDialog({ rule, onSave, onClose }: {
  rule: KpiPointRule;
  /** true = saved */
  onSave: (rule: KpiPointRule, edit: KpiRuleEdit) => Promise<boolean>;
  onClose: () => void;
}) {
  const backOffice = isHoTaskCode(rule.code), fixedText = hasFixedRuleText(rule.code), group = kpiSubCategory(rule);
  const [f, setF] = useState({
    name: rule.subCategory, category: rule.category, group, itemId: rule.itemId || '', active: rule.active,
    text: fixedText ? shortRuleDescription(rule) : rule.description, unit: rule.unit, points: String(rule.points),
  });
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((o) => ({ ...o, [k]: e.target.value }));

  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    first.current?.focus();
    return () => { document.body.style.overflow = before; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const points = Number(f.points), badPoints = f.points.trim() === '' || !(points >= 0 && points <= 10000);
  const nextGroup = clean(f.group) || standardSubCategory(rule);
  const ready = !busy && !!clean(f.name) && !badPoints;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const ok = await onSave(rule, {
      category: f.category, subCategory: clean(f.name), description: fixedText ? rule.description : f.text.trim(), points,
      unit: clean(f.unit) || rule.unit, active: f.active, itemId: clean(f.itemId),
      itemGroup: nextGroup === group ? undefined : nextGroup === standardSubCategory(rule) ? '' : nextGroup,
    });
    if (ok) onClose(); else setBusy(false);
  };
  const label = (text: string, field: React.ReactElement<{ 'aria-label'?: string }>, wide = false) => (
    <label className={`flex flex-col gap-1.5 text-xs text-slate-600 ${wide ? 'col-span-2' : ''}`}>{text}{React.cloneElement(field, { 'aria-label': text })}</label>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="kpi-edit-title">
      <form onSubmit={submit} data-kpi-edit={rule.code} className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 id="kpi-edit-title" className="text-base font-semibold text-slate-900">Edit KPI item</h3>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-50"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-6 py-5 grid grid-cols-2 gap-x-4 gap-y-4 overflow-y-auto">
          {label('Item', <input ref={first} className={FIELD} maxLength={120} value={f.name} onChange={set('name')} />, true)}
          {label('Category', backOffice
            ? <select className={`${FIELD} ${SELECT}`} value={f.category} onChange={set('category')}>{PRODUCTS.map((c) => <option key={c} value={c}>{backOfficeLabel({ code: rule.code, category: c })}</option>)}</select>
            : <input className={FIELD} value={matrixCategory(rule)} disabled title="Set by the system: the KPI totals use it" />)}
          {label('Sub-Category', <input className={FIELD} list="kpi-sub-categories" maxLength={60} value={f.group} onChange={set('group')} />)}
          {label('Verification & Source Rule', <textarea className={`${FIELD} !h-auto py-2 leading-relaxed resize-none`} rows={2} maxLength={400} value={f.text} onChange={set('text')} disabled={fixedText} title={fixedText ? 'Set by the system' : undefined} />, true)}
          {label('Item ID', <input className={FIELD} maxLength={40} value={f.itemId} onChange={set('itemId')} placeholder="Optional" />)}
          {label('Unit', <input className={FIELD} maxLength={60} value={f.unit} onChange={set('unit')} />)}
          {label('KPI Point', <input className={`${FIELD} tabular-nums`} type="number" step="0.01" min="0" max="10000" value={f.points} onChange={set('points')} aria-invalid={badPoints} />)}
          {label('Status', <select className={`${FIELD} ${SELECT}`} value={f.active ? '1' : '0'} onChange={(e) => setF((o) => ({ ...o, active: e.target.value === '1' }))}><option value="1">Active</option><option value="0">Inactive</option></select>)}
        </div>
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="h-9 px-4 rounded-lg text-[13px] text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 cursor-pointer">Cancel</button>
          <button type="submit" disabled={!ready} className="h-9 px-4 rounded-lg text-[13px] inline-flex items-center gap-1.5 bg-[#eaf4f2] hover:bg-[#d5eae6] text-[#1d5c55] hover:text-[#144741] border border-[#c3e0da] hover:border-[#9fd0c7] disabled:opacity-50 cursor-pointer transition">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Save
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
