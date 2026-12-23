-- Merchant Visit Regional (23 Dec 2026): the Merchant Visit app (4.16.24) reads POS Terminal, Sound Box and Credit Card
-- from the portal first, as the Phnom Penh app does. The Google Sheet is still written, and is the backup when the portal
-- cannot be read.
--   1. mv_dash_counts: the Management dashboard (every form, per day, branch and staff)
--   2. mv_my_records: My numbers and My recent records of one staff member
--   3. sheet_copy_*: a copy of the POS / Sound Box / Credit Card / Booth tabs, for Export and the Management report
-- Only new functions and two new tables: no record is changed or deleted. Safe to run more than once.
-- The app's server key only: nobody else can call these functions or read these tables.

-- 1. Dashboard
create or replace function public.mv_dash_counts(p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set statement_timeout to '25s'
 set work_mem to '8MB'
 set max_parallel_workers_per_gather to '0'
as $function$
declare
  v_from timestamptz := greatest(coalesce(nullif(p->>'from', '')::timestamptz, now() - interval '62 days'), now() - interval '100 days');
  v_key text := 'MVC|MDC|' || to_char(v_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI');   -- (MVC|: removed by the hourly housekeeping)
  v_res jsonb;
begin
  select c.result into v_res from app.kpi_summary_cache c where c.k = v_key and c.built_at > now() - interval '1 minute';
  if v_res is not null then return v_res; end if;

  with f as (
    select (e.recorded_at at time zone 'Asia/Phnom_Penh')::date d, coalesce(e.branch_text, '') br, coalesce(e.staff_id, '') sid,
           case upper(split_part(coalesce(e.source_record_id, ''), '-', 1))
             when 'POS' then 'pos' when 'SB' then 'sb' when 'BAT' then 'bat'
             when 'PAM' then case when e.kind = 'REPLACE' then null else 'pam' end
             when 'PIM' then 'pim' when 'PRT' then 'prt' when 'POC' then 'poc' when 'SBM' then 'sbm'
             when 'SBO' then case when e.kind = 'REPLACE' then null else 'sbo' end
             when 'SRT' then 'srt'
           end k,
           case when e.kind = 'REPLACE' then 1 else 0 end fl, 1 n
      from public.field_events e
     where e.recorded_at >= v_from and e.status not in ('SUPERSEDED', 'CANCELLED')
  ),
  c as (
    select (x.submitted_at at time zone 'Asia/Phnom_Penh')::date d, coalesce(x.branch_text, '') br, coalesce(x.staff_id, '') sid, 'cc' k,
           case when x.card_status = 'Onboarding Failed' then 1 else 0 end fl,
           1 + coalesce(jsonb_array_length(case when jsonb_typeof(x.supplementary) = 'array' then x.supplementary end), 0) n
      from public.cc_entries x
     where x.submitted_at >= v_from
  ),
  v as (
    select (x.submitted_at at time zone 'Asia/Phnom_Penh')::date d, coalesce(x.branch_text, '') br, coalesce(x.staff_id, '') sid,
           case when x.record_id like 'PRF-%' then 'prf'
                when x.activity = 'Booth Event' then 'booth' when x.activity = 'Standby VIP Merchant' then 'vip'
                when x.activity = 'Delivery Merchant Credit Card' then 'ccd' end k,
           0 fl, 1 n
      from public.mv_visits x
     where x.submitted_at >= v_from
       and (x.record_id like 'PRF-%' or x.activity in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card'))
  ),
  a as (select * from f where k is not null union all select * from c union all select * from v where k is not null)
  select coalesce(jsonb_agg(jsonb_build_array(to_char(g.d, 'YYYY-MM-DD'), g.br, g.sid, g.k, g.fl, g.n)), '[]'::jsonb) into v_res
    from (select d, br, sid, k, fl, sum(n)::int n from a group by 1, 2, 3, 4, 5) g;

  insert into app.kpi_summary_cache as c (k, ver, built_at, result) values (v_key, 0, now(), v_res)
  on conflict (k) do update set built_at = excluded.built_at, result = excluded.result;
  return v_res;
end $function$;
revoke all on function public.mv_dash_counts(jsonb) from public, anon, authenticated;
grant execute on function public.mv_dash_counts(jsonb) to service_role;

-- 2. My records
create or replace function public.mv_my_records(p jsonb)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
 set statement_timeout to '10s'
as $function$
declare
  v_sid text := btrim(coalesce(p->>'staff_id', ''));
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'Asia/Phnom_Penh')::date;
  v_mstart date := date_trunc('month', (v_now at time zone 'Asia/Phnom_Penh'))::date;
  v_floor timestamptz := (least(v_mstart, v_today - 1)::timestamp at time zone 'Asia/Phnom_Penh');   -- recent: also the day before the 1st
  v_pos jsonb; v_cc jsonb;
begin
  if v_sid = '' then return jsonb_build_object('pos', null, 'cc', null); end if;

  with e as (
    select e.source_record_id rid, upper(split_part(e.source_record_id, '-', 1)) pfx, e.kind,
           e.recorded_at at_, (e.recorded_at at time zone 'Asia/Phnom_Penh')::date d,
           coalesce(nullif(btrim(e.outlet_name), ''), nullif(btrim(e.terminal_name), ''), '') nm,
           coalesce(e.payload->'entry'->>'request_type', '') rt
      from public.field_events e
     where e.staff_id = v_sid and e.recorded_at >= v_floor and e.recorded_at <= v_now + interval '1 day'
       and e.status not in ('SUPERSEDED', 'CANCELLED')
       and not (upper(split_part(e.source_record_id, '-', 1)) in ('PAM', 'SBO') and e.kind = 'REPLACE')   -- a swapped terminal: not a second unit
  ),
  m as (select *, d = v_today t, d >= v_mstart mo, kind = 'REPLACE' rep from e where pfx in ('POS', 'SB')),
  n as (
    select jsonb_build_object(
      'today', count(*) filter (where t), 'todayNew', count(*) filter (where t and not rep), 'todayRep', count(*) filter (where t and rep),
      'month', count(*) filter (where mo), 'monthNew', count(*) filter (where mo and not rep), 'monthRep', count(*) filter (where mo and rep)) j,
      pfx from m group by rollup (pfx)
  ),
  svc as (
    select jsonb_build_object(
      'todayBat', count(*) filter (where pfx = 'BAT' and d = v_today), 'monthBat', count(*) filter (where pfx = 'BAT' and d >= v_mstart),
      'todaySbm', count(*) filter (where pfx = 'SBM' and d = v_today), 'monthSbm', count(*) filter (where pfx = 'SBM' and d >= v_mstart)) j
      from e
  ),
  r as (   -- one line per entry: its units, its newest time, its outlet / terminal name
    select rid, pfx, max(at_) at_, count(*) n, max(nm) nm, max(rt) rt, bool_or(kind = 'REPLACE') rep from e group by rid, pfx
    union all
    select x.record_id, 'PRF', x.submitted_at, 1, coalesce(btrim(x.merchant_name), ''), '', false
      from public.mv_visits x
     where x.staff_id = v_sid and x.submitted_at >= v_floor and x.record_id like 'PRF-%'
  ),
  rr as (
    select r.*, case when pfx in ('SB', 'SBM', 'SBO', 'SRT') then 'sb' else 'pos' end dev from r
  ),
  rk as (select rr.*, row_number() over (partition by dev order by at_ desc, rid desc) k from rr)
  select jsonb_build_object(
           'today', 0, 'todayNew', 0, 'todayRep', 0, 'month', 0, 'monthNew', 0, 'monthRep', 0)
         || coalesce((select j from n where pfx is null), '{}'::jsonb)
         || jsonb_build_object(
           'dev', jsonb_build_object(
             'pos', coalesce((select j from n where pfx = 'POS'), '{"today":0,"todayNew":0,"todayRep":0,"month":0,"monthNew":0,"monthRep":0}'::jsonb),
             'sb', coalesce((select j from n where pfx = 'SB'), '{"today":0,"todayNew":0,"todayRep":0,"month":0,"monthNew":0,"monthRep":0}'::jsonb)),
           'svc', (select j from svc),
           'recent', coalesce((select jsonb_agg(jsonb_build_object(
               'id', rid, 'at', to_char(at_ at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'name', nm, 'n', n,
               'head', case pfx
                 when 'POS' then 'POS ' || case when rep then 'Replacement' when rt <> '' then rt else 'New Installation' end
                 when 'SB' then 'Sound Box ' || case when rep then 'Replacement' when rt <> '' then rt else 'New Installation' end
                 when 'BAT' then 'POS Battery Replacement'
                 when 'SBM' then 'Sound Box Maintenance'
                 when 'PAM' then 'POS Operational Support'
                 when 'PIM' then 'POS In-Active Maintenance'
                 when 'PRT' then 'POS Return & Terminate'
                 when 'POC' then 'POS Offline Count'
                 when 'PRF' then 'POS Refreshment Training'
                 when 'SBO' then 'Sound Box Operational Support'
                 when 'SRT' then 'Sound Box Return & Terminate'
                 else pfx end) order by at_ desc, rid desc)
             from rk where k <= 5), '[]'::jsonb))
    into v_pos;

  with c as (
    select x.record_id, x.submitted_at at_, (x.submitted_at at time zone 'Asia/Phnom_Penh')::date d,
           1 + coalesce(jsonb_array_length(case when jsonb_typeof(x.supplementary) = 'array' then x.supplementary end), 0) cards,
           x.card_status = 'Onboarding Failed' failed, coalesce(btrim(x.full_name), '') nm,
           x.request_type = 'Add Supplementary Only' supp
      from public.cc_entries x
     where x.staff_id = v_sid and x.submitted_at >= v_floor and x.submitted_at <= v_now + interval '1 day'
  )
  select jsonb_build_object(
           'today', coalesce(sum(cards) filter (where d = v_today), 0),
           'todayOk', coalesce(sum(cards) filter (where d = v_today and not failed), 0),
           'todayFail', coalesce(sum(cards) filter (where d = v_today and failed), 0),
           'month', coalesce(sum(cards) filter (where d >= v_mstart), 0),
           'monthOk', coalesce(sum(cards) filter (where d >= v_mstart and not failed), 0),
           'monthFail', coalesce(sum(cards) filter (where d >= v_mstart and failed), 0),
           'recent', coalesce((select jsonb_agg(jsonb_build_object('id', y.record_id, 'at', to_char(y.at_ at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                                 'name', y.nm, 'cards', y.cards, 'supp', y.supp) order by y.at_ desc, y.record_id desc)
                                 from (select * from c order by at_ desc, record_id desc limit 5) y), '[]'::jsonb))
    into v_cc from c;

  return jsonb_build_object('pos', v_pos, 'cc', v_cc);
end $function$;

revoke all on function public.mv_my_records(jsonb) from public, anon, authenticated;
grant execute on function public.mv_my_records(jsonb) to service_role;

-- 3. Copy of the tabs
create table if not exists public.sheet_copy_tabs (
  tab           text primary key,
  heads         jsonb not null default '[]'::jsonb,
  complete_from timestamptz,
  updated_at    timestamptz not null default now()
);

create table if not exists public.sheet_row_copy (
  tab          text not null,
  record_id    text not null,
  row_no       int  not null,
  staff_id     text not null default '',
  branch       text not null default '',
  submitted_at timestamptz not null,
  cells        jsonb not null,
  copied_at    timestamptz not null default now(),
  primary key (tab, record_id, row_no)
);
create index if not exists sheet_row_copy_time_idx on public.sheet_row_copy (tab, submitted_at);
create index if not exists sheet_row_copy_staff_idx on public.sheet_row_copy (tab, staff_id, submitted_at);
create index if not exists sheet_row_copy_rid_idx on public.sheet_row_copy (record_id);

alter table public.sheet_copy_tabs enable row level security;
alter table public.sheet_row_copy enable row level security;
revoke all on table public.sheet_copy_tabs, public.sheet_row_copy from anon, authenticated;

create or replace function public.sheet_copy_put(p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set statement_timeout to '25s'
as $function$
declare
  v_tab text := btrim(coalesce(p->>'tab', ''));
  v_recs jsonb := case when jsonb_typeof(p->'records') = 'array' then p->'records' else '[]'::jsonb end;
  v_ids text[];
  n int;
begin
  if v_tab = '' then return jsonb_build_object('ok', false, 'error', 'no tab'); end if;
  if jsonb_typeof(p->'heads') = 'array' and jsonb_array_length(p->'heads') > 0 then
    insert into public.sheet_copy_tabs as t (tab, heads, updated_at) values (v_tab, p->'heads', now())
    on conflict (tab) do update set heads = excluded.heads, updated_at = now() where t.heads is distinct from excluded.heads;
  end if;
  select array_agg(distinct btrim(r->>'record_id')) into v_ids
    from jsonb_array_elements(v_recs) r where coalesce(btrim(r->>'record_id'), '') <> '';
  if v_ids is null then return jsonb_build_object('ok', true, 'rows', 0); end if;

  delete from public.sheet_row_copy c where c.tab = v_tab and c.record_id = any (v_ids);
  insert into public.sheet_row_copy (tab, record_id, row_no, staff_id, branch, submitted_at, cells)
  select v_tab, btrim(r->>'record_id'), x.ord::int, left(coalesce(x.row->>'staff_id', ''), 40), left(coalesce(x.row->>'branch', ''), 120),
         (x.row->>'at')::timestamptz, x.row->'cells'
    from jsonb_array_elements(v_recs) r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r->'rows') = 'array' then r->'rows' else '[]'::jsonb end) with ordinality x(row, ord)
   where coalesce(btrim(r->>'record_id'), '') <> '' and coalesce(x.row->>'at', '') <> '' and jsonb_typeof(x.row->'cells') = 'object'
     and not exists (select 1 from public.deleted_phone_records d where d.record_id = btrim(r->>'record_id'))   -- deleted: never copied back
  on conflict (tab, record_id, row_no) do update set staff_id = excluded.staff_id, branch = excluded.branch,
     submitted_at = excluded.submitted_at, cells = excluded.cells, copied_at = now();
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'rows', n);
end $function$;

create or replace function public.sheet_copy_rows(p jsonb)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
 set statement_timeout to '25s'
as $function$
declare
  v_tab text := btrim(coalesce(p->>'tab', ''));
  v_from timestamptz := coalesce(nullif(p->>'from', '')::timestamptz, '-infinity');
  v_to timestamptz := coalesce(nullif(p->>'to', '')::timestamptz, 'infinity');
  v_ids text[] := case when jsonb_typeof(p->'staff_ids') = 'array'
                       then array(select btrim(x) from jsonb_array_elements_text(p->'staff_ids') x) end;
  v_off int := greatest(coalesce(nullif(p->>'offset', '')::int, 0), 0);
  v_lim int := least(greatest(coalesce(nullif(p->>'limit', '')::int, 2000), 1), 5000);
  v_heads jsonb; v_done timestamptz; v_rows jsonb; v_n int;
begin
  select t.heads, t.complete_from into v_heads, v_done from public.sheet_copy_tabs t where t.tab = v_tab;
  if v_heads is null then return jsonb_build_object('heads', '[]'::jsonb, 'complete_from', null, 'rows', '[]'::jsonb, 'more', false); end if;
  with r as (
    select c.cells from public.sheet_row_copy c
     where c.tab = v_tab and c.submitted_at >= v_from and c.submitted_at < v_to
       and (v_ids is null or c.staff_id = any (v_ids))
     order by c.submitted_at, c.record_id, c.row_no
     offset v_off limit v_lim + 1
  ), k as (select r.cells, row_number() over () i from r)
  select coalesce(jsonb_agg((select coalesce(jsonb_agg(coalesce(k.cells->(h.v #>> '{}'), '""'::jsonb) order by h.o), '[]'::jsonb)
                               from jsonb_array_elements(v_heads) with ordinality h(v, o)) order by k.i) filter (where k.i <= v_lim), '[]'::jsonb),
         count(*)
    into v_rows, v_n from k;
  return jsonb_build_object('heads', v_heads, 'complete_from', v_done, 'rows', v_rows, 'more', v_n > v_lim);
end $function$;

create or replace function public.sheet_copy_done(p jsonb)
 returns jsonb
 language sql
 security definer
 set search_path to ''
as $function$
  update public.sheet_copy_tabs t set complete_from = (p->>'from')::timestamptz, updated_at = now()
   where t.tab = btrim(coalesce(p->>'tab', '')) and coalesce(p->>'from', '') <> ''
  returning jsonb_build_object('ok', true, 'tab', t.tab, 'complete_from', t.complete_from);
$function$;

-- a deleted entry leaves the copy at once
create or replace function app.sheet_copy_forget()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  delete from public.sheet_row_copy c where c.record_id = new.record_id;
  return null;
end $function$;
drop trigger if exists sheet_copy_forget on public.deleted_phone_records;
create trigger sheet_copy_forget after insert on public.deleted_phone_records
  for each row when (new.source in ('FIELD', 'CC')) execute function app.sheet_copy_forget();

revoke all on function public.sheet_copy_put(jsonb) from public, anon, authenticated;
revoke all on function public.sheet_copy_rows(jsonb) from public, anon, authenticated;
revoke all on function public.sheet_copy_done(jsonb) from public, anon, authenticated;
grant execute on function public.sheet_copy_put(jsonb), public.sheet_copy_rows(jsonb), public.sheet_copy_done(jsonb) to service_role;
revoke all on function app.sheet_copy_forget() from public, anon, authenticated;

-- several tabs in one call (the Export file): { tabs: [..], from, to, staff_ids, limit } -> { tabs: { tab: <sheet_copy_rows reply> } }
create or replace function public.sheet_copy_rows_many(p jsonb)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to ''
 set statement_timeout to '25s'
as $function$
  select jsonb_build_object('tabs', coalesce(jsonb_object_agg(t.tab, public.sheet_copy_rows((p - 'tabs' - 'offset') || jsonb_build_object('tab', t.tab))), '{}'::jsonb))
    from (select distinct btrim(x) tab from jsonb_array_elements_text(case when jsonb_typeof(p->'tabs') = 'array' then p->'tabs' else '[]'::jsonb end) x
           where btrim(x) <> '' limit 20) t;
$function$;
revoke all on function public.sheet_copy_rows_many(jsonb) from public, anon, authenticated;
grant execute on function public.sheet_copy_rows_many(jsonb) to service_role;

notify pgrst, 'reload schema';
