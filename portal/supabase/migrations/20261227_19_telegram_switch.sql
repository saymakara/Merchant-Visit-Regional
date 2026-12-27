-- SQL 19 (Regional, 27 Dec 2026) Send to Telegram: On / Off, switched by a Super Admin in Settings.
-- Off: the Merchant Visit app (4.16.40) skips the Telegram groups, saves the entry as usual and holds the post (photos too) in
-- Google Drive. On again: the held posts go out by themselves, at once or from 20:00. An older app ignores the switch.
-- The app is told at once (the web address the Credit Card review already uses) and asks again with its 5-minute check-in.
-- Nothing existing is changed except mv_staff_poll, which also carries the switch. Can be run again.
-- Undo: update app.tg_switch set sending = true, send_from = null;  (then the switch has no effect)

create table if not exists app.tg_switch (
  id smallint primary key default 1 check (id = 1),
  sending boolean not null default true,
  send_from timestamptz,                         -- held posts go out from this time (null: at once)
  off_at timestamptz, on_at timestamptz,         -- the last switch off / on
  changed_by text, changed_at timestamptz,
  app_state jsonb, app_at timestamptz);          -- what the app told last: { on, from, waiting, ms, free_mb, version }
insert into app.tg_switch (id) values (1) on conflict (id) do nothing;
alter table app.tg_switch enable row level security;
revoke all on app.tg_switch from public, anon, authenticated;

/** The switch as the app reads it (times in ms; 0 = none). */
create or replace function app.tg_switch_for_app() returns jsonb
 language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object('on', s.sending,
           'from', coalesce(floor(extract(epoch from s.send_from) * 1000), 0)::bigint,
           'off_at', coalesce(floor(extract(epoch from s.off_at) * 1000), 0)::bigint,
           'on_at', coalesce(floor(extract(epoch from s.on_at) * 1000), 0)::bigint)
    from app.tg_switch s where s.id = 1;
$function$;
revoke all on function app.tg_switch_for_app() from public, anon, authenticated;

/** Tells the app that the switch changed. Never blocks the change: the app also asks by itself. */
create or replace function app.tg_switch_ping() returns void
 language plpgsql security definer set search_path to ''
as $function$
declare v_url text;
begin
  select value into v_url from public.cc_settings where key = 'notify_url';
  if v_url is null then return; end if;
  perform net.http_post(url := v_url || '&tg=1', body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 20000);
exception when others then null;
end $function$;
revoke all on function app.tg_switch_ping() from public, anon, authenticated;

/** App (server key): what it holds now; answers the switch. */
create or replace function public.mv_tg_switch(p jsonb default '{}'::jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $function$
begin
  if jsonb_typeof(p->'tg') = 'object' then
    update app.tg_switch set app_state = p->'tg', app_at = now() where id = 1;
  end if;
  return app.tg_switch_for_app();
end $function$;
revoke all on function public.mv_tg_switch(jsonb) from public, anon, authenticated;
grant execute on function public.mv_tg_switch(jsonb) to service_role;

/** Portal, Super Admin only. {}: the status. {on:false}: off. {on:true, when:'now'|'night'}: on, held posts now or from 20:00. */
create or replace function public.admin_tg_switch(p jsonb default '{}'::jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $function$
declare s app.tg_switch; v_on boolean; v_from timestamptz; v_local timestamp := now() at time zone 'Asia/Phnom_Penh'; v_changed boolean := false;
begin
  if coalesce(app.role(), '') <> 'SUPER_ADMIN' then
    raise exception 'Only a Super Admin can use the Telegram switch.' using errcode = '42501';
  end if;
  if p ? 'on' then
    if jsonb_typeof(p->'on') <> 'boolean' then raise exception 'on must be true or false.' using errcode = '22023'; end if;
    if coalesce(p->>'when', 'now') not in ('now', 'night') then raise exception 'when must be now or night.' using errcode = '22023'; end if;
    v_on := (p->>'on')::boolean;
    select * into s from app.tg_switch where id = 1 for update;
    if v_on and p->>'when' = 'night' and extract(hour from v_local) between 5 and 19 then
      v_from := (date_trunc('day', v_local) + interval '20 hours') at time zone 'Asia/Phnom_Penh';   -- after 20:00 it is night already: at once
    end if;
    v_changed := s.sending is distinct from v_on or s.send_from is distinct from v_from;
    if v_changed then
      update app.tg_switch set sending = v_on, send_from = v_from,
             off_at = case when s.sending and not v_on then now() else off_at end,
             on_at = case when v_on and not s.sending then now() else on_at end,
             changed_by = app.label(), changed_at = now()
       where id = 1;
      perform app.mat_audit('Telegram Sending ' || case when v_on then 'On' else 'Off' end,
        case when not v_on then 'Merchant Visit posts are held in Google Drive until Telegram is switched on.'
             when v_from is not null then 'Held posts go to the Telegram groups from ' || to_char(v_from at time zone 'Asia/Phnom_Penh', 'DD Mon YYYY HH24:MI') || '.'
             else 'Held posts go to the Telegram groups now.' end, null, 'TELEGRAM_SWITCH', 'telegram');
      perform app.tg_switch_ping();
    end if;
  end if;
  select * into s from app.tg_switch where id = 1;
  return jsonb_build_object('on', s.sending, 'from', s.send_from, 'off_at', s.off_at, 'on_at', s.on_at,
    'changed_by', s.changed_by, 'changed_at', s.changed_at, 'app', s.app_state, 'app_at', s.app_at,
    'applied', coalesce((s.app_state->>'on')::boolean = s.sending
       and coalesce((s.app_state->>'from')::numeric, 0) = (app.tg_switch_for_app()->>'from')::numeric, false));
end $function$;
revoke all on function public.admin_tg_switch(jsonb) from public, anon;
grant execute on function public.admin_tg_switch(jsonb) to authenticated;

/** The 5-minute check-in of the app (as SQL 01, unchanged) + the switch. */
create or replace function public.mv_staff_poll(p jsonb default '{}'::jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $function$
declare s app.mv_staff_sync_state; v_zl jsonb; v_hash text; v_br jsonb; v_br_hash text; v_out jsonb;
begin
  update app.mv_staff_sync_state
     set last_poll_at = now(),
         last_poll = jsonb_build_object(
           'version', left(coalesce(p->>'version', ''), 40),
           'staff', case when coalesce(p->>'staff', '') ~ '^\d{1,6}$' then (p->>'staff')::int end,
           'error', left(coalesce(p->>'error', ''), 300))
   where id = 1
   returning * into s;
  v_zl := app.mv_zone_leads();
  v_hash := md5(v_zl::text);
  v_br := (select coalesce(jsonb_agg(m.staff_id order by m.staff_id), '[]'::jsonb)
             from public.mv_staff m where m.branch_report and m.active and m.in_sheet);
  v_br_hash := md5(v_br::text);
  v_out := jsonb_build_object(
    'wanted', s.requested_at is not null and (s.last_sync_at is null or s.requested_at > s.last_sync_at),
    'last_hash', s.last_hash, 'last_sync_at', s.last_sync_at,
    'edits', (select count(*) from public.phone_record_edits e where e.sheet_status = 'PENDING')::int,
    'zl_hash', v_hash, 'br_hash', v_br_hash,
    'tg', public.mv_tg_switch(p));                                  -- (SQL 19)
  if coalesce(p->>'zl_hash', '') <> v_hash then
    v_out := v_out || jsonb_build_object('zone_leads', v_zl);       -- only when they changed (the app keeps them)
  end if;
  if coalesce(p->>'br_hash', '') <> v_br_hash then
    v_out := v_out || jsonb_build_object('branch_reports', v_br);   -- only when the list changed (the app keeps it)
  end if;
  return v_out;
end $function$;
revoke all on function public.mv_staff_poll(jsonb) from public, anon, authenticated;
grant execute on function public.mv_staff_poll(jsonb) to service_role;
