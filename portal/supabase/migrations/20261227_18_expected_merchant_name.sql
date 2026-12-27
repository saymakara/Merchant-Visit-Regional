-- SQL 18 (Regional, 27 Dec 2026, as SQL 68 of Phnom Penh) Wrong scans / Failed attempts: the merchant name of the Expected MID is kept with the record.
-- App 4.16.38 sends it (expected_name). For an older app it is looked up: saved KHQR entry, POS / Sound Box request, stock unit.
-- The records already there are filled once from the same places and Merchant Visit; nothing else is changed. Can be run again.
-- Undo: run qr_log_attempt of the earlier file again, then alter table public.qr_attempts drop column expected_name;

alter table public.qr_attempts add column if not exists expected_name text;
grant select (expected_name) on public.qr_attempts to authenticated;

create or replace function app.mid_merchant_name(p_mid text) returns text
 language sql stable security definer set search_path to ''
as $function$
  select left(coalesce(
    (select nullif(btrim(q.merchant_name), '') from public.qr_installations q where q.mid = p_mid and btrim(coalesce(q.merchant_name, '')) <> '' order by q.submitted_at desc limit 1),
    (select coalesce(nullif(btrim(f.outlet_name), ''), nullif(btrim(f.terminal_name), '')) from public.field_events f
      where f.mid = p_mid and btrim(coalesce(f.outlet_name, '') || coalesce(f.terminal_name, '')) <> '' order by f.id desc limit 1),
    (select nullif(btrim(d.merchant_name), '') from public.devices d where d.mid = p_mid and d.mid <> '' and btrim(coalesce(d.merchant_name, '')) <> '' limit 1),
    (select nullif(btrim(d.merchant_name), '') from public.devices d where d.custom_fields->>'outletMid' = p_mid and btrim(coalesce(d.merchant_name, '')) <> '' limit 1)), 160)
   where p_mid ~ '^\d{15}$';
$function$;
revoke all on function app.mid_merchant_name(text) from public, anon, authenticated;

do $do$
declare s text := replace(pg_get_functiondef('public.qr_log_attempt(jsonb)'::regprocedure), E'\r', ''); n text;
begin
  if position('expected_name' in s) > 0 then return; end if;
  n := replace(s, 'expected_mid, got_mid, got_name, scanned_count, client_at, kind)', 'expected_mid, expected_name, got_mid, got_name, scanned_count, client_at, kind)');
  if n = s then raise exception 'SQL 18: qr_log_attempt is not the expected version. Nothing was changed.'; end if;
  s := n;
  n := replace(s, $a$left(p->>'expected_mid', 20), left(p->>'got_mid', 20)$a$,
    $b$left(p->>'expected_mid', 20), coalesce(nullif(btrim(left(p->>'expected_name', 160)), ''), app.mid_merchant_name(p->>'expected_mid')), left(p->>'got_mid', 20)$b$);
  if n = s then raise exception 'SQL 18: qr_log_attempt is not the expected version. Nothing was changed.'; end if;
  execute n;
end $do$;

-- the records already there: only the empty new column is filled
update public.qr_attempts a set expected_name = x.name
  from (select m.mid, coalesce(app.mid_merchant_name(m.mid),
                 (select left(btrim(g.got_name), 160) from public.qr_attempts g where g.got_mid = m.mid and btrim(coalesce(g.got_name, '')) <> '' order by g.id desc limit 1),
                 v.name) as name
          from (select distinct expected_mid as mid from public.qr_attempts where expected_name is null and expected_mid <> '') m
          left join (select distinct on (v.mid) v.mid, left(btrim(v.merchant_name), 160) as name from public.mv_visits v
                      where v.mid in (select expected_mid from public.qr_attempts where expected_name is null) and btrim(coalesce(v.merchant_name, '')) <> ''
                      order by v.mid, v.id desc) v on v.mid = m.mid) x
 where x.mid = a.expected_mid and a.expected_name is null and x.name is not null;

notify pgrst, 'reload schema';
