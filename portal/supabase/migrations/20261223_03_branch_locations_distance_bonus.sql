-- Regional portal: Branch Codes with location, and a KPI distance bonus (23 Dec 2026)
--   * public.branches gains lat / lng. Admins enter them on the Branch Codes page.
--   * Three KPI rules (KHQR / POS / Sound Box new installation far from the branch). The distance, the points and the first
--     day are typed in Settings -> KPI Points & Rules. They start switched OFF: no KPI figure changes when this file is run.
--   * Distance = straight line from the branch of the record to the merchant location recorded by the app.
--   * The bonus is added on top: booth / standby sharing is not affected. POS / Sound Box follow "once per submission".
--   * KHQR details older than the retention period: only date, staff, branch and location are kept, so the bonus stays.
-- Existing records, points and rules are not changed or deleted. Safe to run more than once.

begin;

-- 1 -- branch location ------------------------------------------------------------------------------------------------
alter table public.branches add column if not exists lat double precision;
alter table public.branches add column if not exists lng double precision;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'branches_location_ok') then
    alter table public.branches add constraint branches_location_ok
      check ((lat is null) = (lng is null) and (lat is null or (lat between 9 and 15 and lng between 102 and 108)));
  end if;
end $$;

-- 2 -- the rules ------------------------------------------------------------------------------------------------------
create table if not exists public.kpi_distance_rules (
  code       text primary key references public.kpi_point_rules(code),
  min_km     numeric(6, 2) not null default 20 check (min_km > 0 and min_km <= 500),
  start_on   date not null default date '2027-01-01',
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.kpi_distance_rules enable row level security;
revoke all on public.kpi_distance_rules from public, anon, authenticated;

insert into public.kpi_point_rules (code, category, sub_category, description, points, unit, active, is_system, sort_order, updated_by) values
  ('KHQR_FAR_BONUS', 'KHQR',         'KHQR Distance Bonus',      'New KHQR installation far from the branch (distance set in Distance bonus)',      1, 'per merchant',   false, true, 160, 'SQL 20261223_03'),
  ('POS_FAR_BONUS',  'POS Terminal', 'POS Distance Bonus',       'New POS installation far from the branch (distance set in Distance bonus)',       2, 'per submission', false, true, 161, 'SQL 20261223_03'),
  ('SB_FAR_BONUS',   'Sound Box',    'Sound Box Distance Bonus', 'New Sound Box installation far from the branch (distance set in Distance bonus)', 2, 'per submission', false, true, 162, 'SQL 20261223_03')
on conflict (code) do nothing;
insert into public.kpi_distance_rules (code) values ('KHQR_FAR_BONUS'), ('POS_FAR_BONUS'), ('SB_FAR_BONUS') on conflict (code) do nothing;

-- 3 -- KHQR locations kept when the details are removed after the retention period ---------------------------------------
create table if not exists app.qr_distance_kept (
  id        bigint generated always as identity primary key,
  day       date not null,
  staff_id  text, staff_name text, branch_id text, branch_text text,
  latitude  double precision not null,
  longitude double precision not null
);
create index if not exists qr_distance_kept_day_idx on app.qr_distance_kept (day);
alter table app.qr_distance_kept enable row level security;
revoke all on app.qr_distance_kept from public, anon, authenticated;

-- 4 -- distance ---------------------------------------------------------------------------------------------------------
create or replace function app.km_between(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns numeric language sql immutable strict parallel safe set search_path to '' as $$
  select round((12742 * asin(least(1, sqrt(power(sin(radians(b_lat - a_lat) / 2), 2)
         + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)))))::numeric, 2)
$$;

-- every new installation of the period with its distance (km is null when the branch or the merchant has no location)
create or replace function app.install_distances(p_from timestamptz, p_to timestamptz)
returns table(code text, ts timestamptz, staff_id text, staff_name text, branch_id text, branch_text text, rec text, merchant text,
              lat double precision, lng double precision, km numeric)
language sql stable security definer set search_path to '' as $$
  with src as (
    select 'KHQR_FAR_BONUS' as code, q.submitted_at as ts, q.staff_id::text, q.staff_name::text, q.branch_id::text, q.branch_text::text,
           q.record_id::text as rec, q.merchant_name::text as merchant, q.latitude::double precision as lat, q.longitude::double precision as lng
      from public.qr_installations q
     where q.activity = 'NEW_INSTALLATION' and q.submitted_at >= p_from and (p_to is null or q.submitted_at < p_to)
    union all
    select 'KHQR_FAR_BONUS', (k.day + time '12:00') at time zone 'Asia/Phnom_Penh', k.staff_id, k.staff_name, k.branch_id, k.branch_text, null, null, k.latitude, k.longitude
      from app.qr_distance_kept k
     where k.day >= (p_from at time zone 'Asia/Phnom_Penh')::date and (p_to is null or (k.day + time '12:00') at time zone 'Asia/Phnom_Penh' < p_to)
    union all
    select case when f.device_type = 'Sound Box' then 'SB_FAR_BONUS' else 'POS_FAR_BONUS' end, coalesce(f.recorded_at, f.received_at),
           f.staff_id::text, f.staff_name::text, f.branch_id::text, f.branch_text::text, f.source_record_id::text,
           coalesce(nullif(f.outlet_name, ''), f.terminal_name)::text, f.latitude::double precision, f.longitude::double precision
      from app.kpi_field_events f
     where f.kind = 'INSTALL' and f.status in ('APPROVED', 'PENDING')
       and coalesce(f.recorded_at, f.received_at) >= p_from and (p_to is null or coalesce(f.recorded_at, f.received_at) < p_to)
  )
  select s.code, s.ts, coalesce(nullif(btrim(s.staff_id), ''), 'UNKNOWN'), nullif(btrim(s.staff_name), ''), coalesce(r.id, 'UNASSIGNED'),
         nullif(btrim(s.branch_text), ''), s.rec, s.merchant, s.lat, s.lng,
         case when s.lat between 9 and 15 and s.lng between 102 and 108 then app.km_between(b.lat, b.lng, s.lat, s.lng) end
    from src s
    cross join lateral (select coalesce(s.branch_id, app.resolve_branch(s.branch_text)) as id) r
    left join public.branches b on b.id = r.id
$$;

-- the installations that earn the bonus, one row each (read by the KPI calculation)
create or replace function app.kpi_distance_rows(p_from timestamptz, p_to timestamptz)
returns table(d date, staff_id text, staff_name text, branch_id text, branch_text text, code text)
language plpgsql stable security definer set search_path to '' as $$
declare v_start date;
begin
  select min(k.start_on) into v_start from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code where r.active;
  if v_start is null or (p_to is not null and p_to <= (v_start::timestamp at time zone 'Asia/Phnom_Penh')) then return; end if;
  return query
  select (x.ts at time zone 'Asia/Phnom_Penh')::date, x.staff_id, x.staff_name, x.branch_id, x.branch_text, x.code
    from app.install_distances(greatest(coalesce(p_from, '-infinity'::timestamptz), v_start::timestamp at time zone 'Asia/Phnom_Penh'), p_to) x
    join public.kpi_distance_rules k on k.code = x.code
    join public.kpi_point_rules r on r.code = x.code and r.active
   where x.km >= k.min_km and (x.ts at time zone 'Asia/Phnom_Penh')::date >= k.start_on;
end $$;

-- 5 -- the KPI calculation reads the bonus rows (one added block in each function; the rest is left exactly as it is) ----
do $patch$
declare v text; n text;
begin
  -- today / one day
  v := replace(pg_get_functiondef('app.kpi_dashboard_staff_only(date,date)'::regprocedure), E'\r', '');
  if position('kpi_distance_rows' in v) = 0 then
    n := replace(v, E'\n  ),\n  agg_staff_code as materialized (', E'\n\n    union all\n\n    select x.staff_id, x.staff_name, x.branch_id, x.branch_text, x.d,\n      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,\n      0, 0, 0, 0, 0, 0, 0, x.code, false\n    from app.kpi_distance_rows(v_since_ts, v_until_ts) x   -- (23 Dec 2026) distance bonus\n  ),\n  agg_staff_code as materialized (');
    if length(n) - length(v) not between 200 and 400 then raise exception 'STOPPED: app.kpi_dashboard_staff_only is not the expected version (nothing changed)'; end if;
    execute n;
  end if;
  -- the summary and the stored history
  v := replace(pg_get_functiondef('app.kpi_ev_raw(timestamptz,timestamptz,jsonb)'::regprocedure), E'\r', '');
  if position('kpi_distance_rows' in v) = 0 then
    n := replace(v, E'\n    ) x(d, staff_id,', E'\n\n    union all\n\n    select x.d, x.staff_id, x.staff_name, x.branch_id, x.branch_text,\n      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, x.code, false\n    from app.kpi_distance_rows(p_from, p_to) x   -- (23 Dec 2026) distance bonus\n    ) x(d, staff_id,');
    if length(n) - length(v) not between 180 and 400 then raise exception 'STOPPED: app.kpi_ev_raw is not the expected version (nothing changed)'; end if;
    execute n;
  end if;
  -- the stored history is rebuilt when a distance rule or a branch location changes
  v := replace(pg_get_functiondef('app.kpi_hist_sig()'::regprocedure), E'\r', '');
  if position('kpi_distance_rules' in v) = 0 then
    n := replace(v, E'where m.region = ''Regional''), '''')\n', E'where m.region = ''Regional''), '''')\n    || ''#'' || coalesce((select string_agg(k.code || ''|'' || k.min_km::text || ''|'' || k.start_on::text, '','' order by k.code) from public.kpi_distance_rules k), '''')\n    || ''#'' || coalesce((select string_agg(b.id || ''|'' || b.lat::text || ''|'' || b.lng::text, '','' order by b.id) from public.branches b where b.lat is not null), '''')\n');
    if length(n) - length(v) not between 200 and 500 then raise exception 'STOPPED: app.kpi_hist_sig is not the expected version (nothing changed)'; end if;
    execute n;
  end if;
  -- KHQR retention: keep date, staff, branch and location of new installations
  v := replace(pg_get_functiondef('app.qr_archive_range(timestamptz,timestamptz,integer)'::regprocedure), E'\r', '');
  if position('qr_distance_kept' in v) = 0 then
    n := replace(v, E'q.status, q.qr_count, q.failed_attempts\n  ), daily as (', E'q.status, q.qr_count, q.failed_attempts, q.latitude, q.longitude\n  ), kept as (                                                      -- (23 Dec 2026) KPI distance bonus\n    insert into app.qr_distance_kept (day, staff_id, staff_name, branch_id, branch_text, latitude, longitude)\n    select (submitted_at at time zone ''Asia/Phnom_Penh'')::date, staff_id, staff_name, branch_id::text, branch_text, latitude, longitude\n      from del where activity = ''NEW_INSTALLATION'' and latitude is not null and longitude is not null\n    returning 1\n  ), daily as (');
    if length(n) - length(v) not between 300 and 700 then raise exception 'STOPPED: app.qr_archive_range is not the expected version (nothing changed)'; end if;
    execute n;
  end if;
  v := replace(pg_get_functiondef('app.qr_delete_month_totals(date)'::regprocedure), E'\r', '');
  if position('qr_distance_kept' in v) = 0 then
    n := replace(v, E'begin\n  delete from public.qr_daily_entries', E'begin\n  delete from app.qr_distance_kept where day >= p_month and day < v_to;\n  delete from public.qr_daily_entries');
    if length(n) - length(v) not between 50 and 120 then raise exception 'STOPPED: app.qr_delete_month_totals is not the expected version (nothing changed)'; end if;
    execute n;
  end if;
end $patch$;

-- 6 -- Settings -> KPI Points & Rules -> Distance bonus -------------------------------------------------------------------
create or replace function public.kpi_distance_get() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can see the distance bonus rules.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'rules', (select jsonb_agg(jsonb_build_object('code', k.code, 'name', r.sub_category, 'active', r.active, 'min_km', k.min_km,
                'points', coalesce(r.points_regional, r.points), 'start_on', k.start_on,
                'base', (select coalesce(b.points_regional, b.points) from public.kpi_point_rules b
                          where b.active and b.code = case k.code when 'KHQR_FAR_BONUS' then 'KHQR_INSTALL' when 'POS_FAR_BONUS' then 'POS_INSTALL' else 'SB_INSTALL' end),
                'updated_by', k.updated_by, 'updated_at', k.updated_at) order by r.sort_order)
                from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code),
    -- installations of the last 30 days by whole kilometre: the page shows how many would qualify while typing
    'last30', (select coalesce(jsonb_object_agg(z.code, z.h), '{}'::jsonb) from (
                 select y.code, jsonb_object_agg(coalesce(y.k::text, 'none'), y.n) as h from (
                   select x.code, floor(x.km)::int as k, count(*) as n from app.install_distances(now() - interval '30 days', null) x group by 1, 2) y
                  group by y.code) z));
end $$;

create or replace function public.kpi_distance_save(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me public.staff_profiles; v_start date; e jsonb; v_code text; v_km numeric; v_pts numeric; v_on boolean; v_n int := 0;
begin
  select * into me from public.staff_profiles where user_id = auth.uid() and active and not must_change_password;
  if not found or me.role <> 'SUPER_ADMIN' then raise exception 'Only a Super Admin can change these KPI settings.' using errcode = '42501'; end if;
  if coalesce(p->>'start_on', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose the first day of the bonus.' using errcode = '22023'; end if;
  v_start := (p->>'start_on')::date;
  if jsonb_typeof(p->'rules') is distinct from 'array' then raise exception 'No rules were sent.' using errcode = '22023'; end if;
  for e in select value from jsonb_array_elements(p->'rules') loop
    v_code := e->>'code'; v_on := coalesce((e->>'active')::boolean, false);
    if coalesce(e->>'min_km', '') !~ '^\d{1,3}(\.\d{1,2})?$' or coalesce(e->>'points', '') !~ '^\d{1,3}(\.\d{1,2})?$' then
      raise exception 'Enter the distance and the points as numbers (up to 2 decimals).' using errcode = '22023'; end if;
    v_km := (e->>'min_km')::numeric; v_pts := (e->>'points')::numeric;
    if v_km <= 0 or v_km > 500 then raise exception 'The distance must be from 0.01 to 500 km.' using errcode = '22023'; end if;
    if v_pts <= 0 or v_pts > 100 then raise exception 'The bonus points must be from 0.01 to 100.' using errcode = '22023'; end if;
    update public.kpi_distance_rules set min_km = v_km, start_on = v_start, updated_by = me.name, updated_at = now() where code = v_code;
    if not found then raise exception 'Unknown distance rule.' using errcode = '22023'; end if;
    update public.kpi_point_rules set points = v_pts, points_regional = null, active = v_on, updated_by = me.name, updated_at = now() where code = v_code;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'No rules were sent.' using errcode = '22023'; end if;
  perform app.kpi_cache_reset();
  insert into public.audit_logs (title, detail, branch_id, action, target, actor_id, actor_emp, actor_name, role, status)
  select 'KPI Distance Bonus', string_agg(r.sub_category || ': ' || case when r.active then k.min_km || ' km or more, +' || r.points || ' pts' else 'off' end, ' · ' order by r.sort_order) || ' · from ' || v_start,
         '100', 'KPI_DISTANCE_SAVE', 'kpi_distance_rules', me.user_id, me.emp_id, me.name, me.role, 'Success'
    from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code;
  return public.kpi_distance_get();
end $$;

-- 7 -- Branch Codes page --------------------------------------------------------------------------------------------------
create or replace function public.branch_locations() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if app.role() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  return (
    with st as (
      select coalesce(m.branch_id, app.resolve_branch(m.branch_text)) as id, substring(btrim(m.branch_text) from '^\d{3}') as code, m.branch_text
        from public.mv_staff m where m.active
    )
    select coalesce(jsonb_agg(to_jsonb(z) order by z.code), '[]'::jsonb) from (
      select b.id::text as id, b.code::text as code, b.name::text as name, b.lat, b.lng, true as listed,
             (select count(*) from st where st.id = b.id)::int as staff, b.updated_at
        from public.branches b where b.active and b.id <> '100' and b.region is distinct from 'Phnom Penh'
      union all
      -- a branch written in the staff list that is not a Branch Code yet
      select st.code, st.code, btrim(regexp_replace(max(st.branch_text), '^\s*\d{3}\s*-?\s*', '')), null, null, false, count(*)::int, null
        from st where st.id is null and st.code is not null group by st.code
    ) z);
end $$;

create or replace function public.branch_location_save(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_code text := btrim(coalesce(p->>'code', '')); v_name text := left(btrim(coalesce(p->>'name', '')), 120);
        v_lat double precision; v_lng double precision; v_new boolean; b public.branches; v_linked int := 0;
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can change Branch Codes.' using errcode = '42501'; end if;
  if v_code !~ '^\d{3}$' then raise exception 'The branch code must be 3 digits.' using errcode = '22023'; end if;
  if v_name = '' then raise exception 'Enter the branch name.' using errcode = '22023'; end if;
  if coalesce(p->>'lat', '') <> '' or coalesce(p->>'lng', '') <> '' then
    if coalesce(p->>'lat', '') !~ '^\d{1,3}(\.\d+)?$' or coalesce(p->>'lng', '') !~ '^\d{1,3}(\.\d+)?$' then
      raise exception 'Enter both latitude and longitude as numbers.' using errcode = '22023'; end if;
    v_lat := (p->>'lat')::double precision; v_lng := (p->>'lng')::double precision;
    if v_lat not between 9 and 15 or v_lng not between 102 and 108 then
      raise exception 'This location is not in Cambodia. Latitude is about 10 to 14 and longitude about 102 to 107.' using errcode = '22023'; end if;
  end if;
  select * into b from public.branches where id = v_code for update;
  v_new := not found;
  if v_new then
    if not coalesce((p->>'create')::boolean, false) then raise exception 'Branch Code % does not exist.', v_code using errcode = '22023'; end if;
    insert into public.branches (id, code, name, region, active, lat, lng) values (v_code, v_code, v_name, 'Provincial', true, v_lat, v_lng);
    -- staff already written with this code get the link
    update public.mv_staff m set branch_id = v_code where m.branch_id is null and substring(btrim(m.branch_text) from '^\d{3}') = v_code;
    get diagnostics v_linked = row_count;
  else
    if coalesce((p->>'create')::boolean, false) then raise exception 'Branch Code % already exists.', v_code using errcode = '22023'; end if;
    if b.region = 'Phnom Penh' then raise exception 'This is not a Regional branch.' using errcode = '22023'; end if;
    update public.branches set name = v_name, lat = v_lat, lng = v_lng, updated_at = now() where id = v_code;
  end if;
  perform app.kpi_cache_reset();
  insert into public.audit_logs (title, detail, action, target, branch_id)
  values (case when v_new then 'Branch Code Created' else 'Branch Code Updated' end,
          v_code || ' ' || v_name || case when v_lat is null then ' · no location' else ' · ' || v_lat || ', ' || v_lng end, 'BRANCH_SAVE', v_code, v_code);
  return jsonb_build_object('ok', true, 'created', v_new, 'staff_linked', v_linked);
end $$;

-- the far installations of a period, for review (Admin)
create or replace function public.kpi_distance_list(p jsonb) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_from date := coalesce(nullif(p->>'from', '')::date, (now() at time zone 'Asia/Phnom_Penh')::date - 6);
        v_to date := coalesce(nullif(p->>'to', '')::date, (now() at time zone 'Asia/Phnom_Penh')::date);
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can see this list.' using errcode = '42501'; end if;
  if v_to < v_from or v_to - v_from > 92 then raise exception 'Choose a period of up to 3 months.' using errcode = '22023'; end if;
  return (
    with a as materialized (
      select x.*, k.min_km, (x.ts at time zone 'Asia/Phnom_Penh')::date as d, r.active, k.start_on, coalesce(r.points_regional, r.points) as pts
        from app.install_distances(v_from::timestamp at time zone 'Asia/Phnom_Penh', (v_to + 1)::timestamp at time zone 'Asia/Phnom_Penh') x
        join public.kpi_distance_rules k on k.code = x.code join public.kpi_point_rules r on r.code = x.code
    ), far as (select * from a where a.km >= a.min_km order by a.ts desc limit 3000)
    select jsonb_build_object('from', v_from, 'to', v_to,
      'total', (select count(*) from a), 'far', (select count(*) from a where a.km >= a.min_km), 'no_location', (select count(*) from a where a.km is null),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('code', f.code, 'ts', f.ts, 'rec', f.rec, 'merchant', f.merchant, 'staff_id', f.staff_id, 'staff', f.staff_name,
                 'branch', coalesce(b.code || '-' || b.name, f.branch_text), 'km', f.km, 'lat', f.lat, 'lng', f.lng,
                 'points', case when f.active and f.d >= f.start_on then f.pts else 0 end,
                 'near', case when nb.km < 10 then nb.code || '-' || nb.name end, 'near_km', case when nb.km < 10 then nb.km end) order by f.ts desc), '[]'::jsonb)
                 from far f left join public.branches b on b.id = f.branch_id
                 left join lateral (select o.code, o.name, app.km_between(o.lat, o.lng, f.lat, f.lng) as km from public.branches o
                                     where o.active and o.lat is not null and o.id <> f.branch_id order by 3 limit 1) nb on true)));
end $$;

revoke all on function app.km_between(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function app.install_distances(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function app.kpi_distance_rows(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.kpi_distance_get() from public, anon;
revoke all on function public.kpi_distance_save(jsonb) from public, anon;
revoke all on function public.branch_locations() from public, anon;
revoke all on function public.branch_location_save(jsonb) from public, anon;
revoke all on function public.kpi_distance_list(jsonb) from public, anon;
grant execute on function public.kpi_distance_get(), public.kpi_distance_save(jsonb), public.branch_locations(), public.branch_location_save(jsonb), public.kpi_distance_list(jsonb) to authenticated, service_role;

commit;
