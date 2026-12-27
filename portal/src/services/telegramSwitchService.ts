import { supabase } from '../lib/supabase';

/** (27 Dec 2026, SQL 19) Send to Telegram: On / Off for the Merchant Visit app. Super Admin only (checked in the database). */
export interface TelegramSwitch {
  on: boolean;
  /** held posts go out from this time (null: at once) */
  from: string | null;
  offAt: string | null;
  changedBy: string;
  changedAt: string | null;
  /** the app has confirmed that it uses this setting */
  applied: boolean;
  /** null: the app is older than 4.16.40 and does not know the switch */
  app: { waiting: number; saveMs: number; freeMb: number | null; at: string } | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function telegramSwitch(p: { on?: boolean; when?: 'now' | 'night' } = {}): Promise<TelegramSwitch> {
  const { data, error } = await supabase.rpc('admin_tg_switch', { p });
  if (error) {
    if (/admin_tg_switch|does not exist|schema cache/i.test(error.message)) throw new Error('Run 20261227_19_telegram_switch.sql first.');
    throw new Error(error.message);
  }
  const d: any = data || {}, a: any = d.app;
  return {
    on: d.on !== false, from: d.from || null, offAt: d.off_at || null, changedBy: String(d.changed_by || ''), changedAt: d.changed_at || null,
    applied: d.applied === true,
    app: a ? { waiting: Number(a.waiting) || 0, saveMs: Number(a.ms) || 0, freeMb: a.free_mb == null ? null : Number(a.free_mb), at: String(d.app_at || '') } : null,
  };
}
