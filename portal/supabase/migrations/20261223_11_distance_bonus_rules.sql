-- Regional portal: Distance bonus per sub-category, with add and delete (23 Dec 2026)
--   * A bonus rule belongs to one KPI sub-category (base_code), e.g. KHQR New Installation. Super Admin can add a rule for any
--     sub-category whose records have a location, and delete a rule. The three rules of today stay exactly as they are.
--   * Not offered: Back Office tasks and credit card entries (no location), Booth Event and Standby VIP (shared points).
--   * Lists: the "km or more" filter follows the installation rule, otherwise the shortest rule of the product, otherwise 20 km.
-- No record, point or rule is changed when this file is run. Safe to run more than once. Run after 20261223_03 and _08.

begin;

alter table public.kpi_distance_rules add column if not exists base_code text;
update public.kpi_distance_rules set base_code = case code when 'KHQR_FAR_BONUS' then 'KHQR_INSTALL' when 'POS_FAR_BONUS' then 'POS_INSTALL' when 'SB_FAR_BONUS' then 'SB_INSTALL' end
 where base_code is null and code in ('KHQR_FAR_BONUS', 'POS_FAR_BONUS', 'SB_FAR_BONUS');
alter table public.kpi_distance_rules alter column base_code set not null;
create unique index if not exists kpi_distance_rules_base_uq on public.kpi_distance_rules (base_code);

-- KHQR retention: the location of replacements is kept too (rows kept so far are new installations)
alter table app.qr_distance_kept add column if not exists activity text not null default 'NEW_INSTALLATION';
do $patch$
declare v text; n text;
begin
  v := replace(pg_get_functiondef('app.qr_archive_range(timestamptz,timestamptz,integer)'::regprocedure), E'\r', '');
  if position('longitude, activity)' in v) = 0 then
    n := replace(v, 'branch_text, latitude, longitude)', 'branch_text, latitude, longitude, activity)');
    n := replace(n, E'branch_text, latitude, longitude\n      from del where activity = ''NEW_INSTALLATION'' and', E'branch_text, latitude, longitude, activity\n      from del where activity in (''NEW_INSTALLATION'', ''QR_REPLACEMENT'') and');
    if length(n) - length(v) <> 41 then raise exception 'STOPPED: app.qr_archive_range is not the expected version (nothing changed)'; end if;
    execute n;
  end if;
end $patch$;

-- the KPI sub-category of a visit: the same list as in app.kpi_ev_raw
create or replace function app.kpi_visit_base(p_activity text, p_answers jsonb, p_remarks text) returns text language sql immutable set search_path to '' as $$
  select case
        when p_activity ilike '%POS Operational Support%' or p_activity ilike '%POS Request%' then
          case
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%inspect%' then 'POS_OP_INSPECT'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%train%' then 'POS_OP_TRAIN'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%paper%' then 'POS_OP_PAPER'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%add%mat%' then 'POS_OP_ADD_MAT'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%return%mat%' then 'POS_OP_RET_MAT'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%other%' then 'POS_OP_OTHERS'
            else 'POS_MAINT'
          end
        when p_activity ilike '%SB Operational Support%' or p_activity ilike '%Sound Box Operational%' or p_activity ilike '%Sound Box Request%' then
          case
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%inspect%' then 'SB_OP_INSPECT'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%train%' then 'SB_OP_TRAIN'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%battery%' then 'SB_OP_BATTERY'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%add%mat%' then 'SB_OP_ADD_MAT'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%return%mat%' then 'SB_OP_RET_MAT'
            when coalesce(p_answers->>'Request Type', p_answers->>'request_type', p_remarks) ilike '%other%' then 'SB_OP_OTHERS'
            else 'SB_MAINT'
          end
        when p_activity = 'POS Terminal Inspection' then 'POS_OP_INSPECT'
        when p_activity in ('POS Refreshment Training', 'Refreshment Training') then 'POS_OP_TRAIN'
        when p_activity = 'Request Paper Roll' then 'POS_OP_PAPER'
        when p_activity = 'Request Add Material' then 'POS_OP_ADD_MAT'
        when p_activity = 'Request Return Materials' then 'POS_OP_RET_MAT'
        when p_activity = 'SB Inspection' then 'SB_OP_INSPECT'
        when p_activity = 'SB Refresh Training' then 'SB_OP_TRAIN'
        when p_activity = 'Battery Replacement' and (p_answers->>'Sound Box Request' is not null or p_activity ilike '%SB%') then 'SB_OP_BATTERY'
        when p_activity = 'Add Material' and (p_answers->>'Sound Box Request' is not null or p_activity ilike '%SB%') then 'SB_OP_ADD_MAT'
        when p_activity = 'Returns Material' and (p_answers->>'Sound Box Request' is not null or p_activity ilike '%SB%') then 'SB_OP_RET_MAT'
        when p_activity in ('Declined – Cash Only (No QR)', 'Declined - Cash Only (No QR)') then 'MV_DECLINED_CASH_ONLY_NO_QR'
        else app.kpi_visit_code(p_activity, p_answers)
      end
$$;

-- sub-categories that can have a distance bonus
create or replace function app.kpi_distance_can(p_code text, p_category text) returns boolean language sql immutable set search_path to '' as $$
  select p_category in ('POS Terminal', 'Sound Box', 'KHQR', 'Merchant Visit', 'Credit Card')
     and p_code !~ '(_FAR_BONUS$|^MV_HO_|^CC_|^MV_BOOTH_EVENT_|^MV_STANDBY_VIP_|_FAIL$|^KHQR_PRINT_LAMINATE$)'
$$;

-- every record of the period with its sub-category and distance (km is null when the branch or the merchant has no location)
drop function if exists app.install_distances(timestamptz, timestamptz);
create or replace function app.record_distances(p_from timestamptz, p_to timestamptz, p_only text[] default null)
returns table(code text, ts timestamptz, staff_id text, staff_name text, branch_id text, branch_text text, rec text, merchant text,
              lat double precision, lng double precision, km numeric)
language sql stable security definer set search_path to '' as $$
  with fc as materialized (
    select coalesce(jsonb_object_agg(r.code, true), '{}'::jsonb) as on_codes from public.kpi_point_rules r where r.active
  ), src as (
    select case q.activity when 'NEW_INSTALLATION' then 'KHQR_INSTALL' else 'KHQR_REPLACE' end as code, q.submitted_at as ts, q.staff_id::text, q.staff_name::text,
           q.branch_id::text, q.branch_text::text, q.record_id::text as rec, q.merchant_name::text as merchant, q.latitude::double precision as lat, q.longitude::double precision as lng
      from public.qr_installations q
     where q.activity in ('NEW_INSTALLATION', 'QR_REPLACEMENT') and q.submitted_at >= p_from and (p_to is null or q.submitted_at < p_to)
       and (p_only is null or p_only && array['KHQR_INSTALL', 'KHQR_REPLACE'])
    union all
    select case k.activity when 'NEW_INSTALLATION' then 'KHQR_INSTALL' else 'KHQR_REPLACE' end, (k.day + time '12:00') at time zone 'Asia/Phnom_Penh',
           k.staff_id, k.staff_name, k.branch_id, k.branch_text, null, null, k.latitude, k.longitude
      from app.qr_distance_kept k
     where k.day >= (p_from at time zone 'Asia/Phnom_Penh')::date and (p_to is null or (k.day + time '12:00') at time zone 'Asia/Phnom_Penh' < p_to)
    union all
    select case when f.kind in ('INSTALL', 'REPLACE') then case when f.device_type = 'Sound Box' then 'SB_' else 'POS_' end || f.kind
                when f.kind = 'BATTERY' then case when f.device_type = 'Sound Box' then null else 'POS_BATTERY' end
                when f.kind = 'SB_RETURN' then case when f.device_type = 'Sound Box' then 'SB_RETURN' end
                else app.kpi_field_code(f.kind, f.device_type, f.source_record_id, f.payload, f.remarks, fc.on_codes) end, coalesce(f.recorded_at, f.received_at),
           f.staff_id::text, f.staff_name::text, f.branch_id::text, f.branch_text::text, f.source_record_id::text,
           coalesce(nullif(f.outlet_name, ''), f.terminal_name)::text, f.latitude::double precision, f.longitude::double precision
      from app.kpi_field_events f cross join fc
     where f.status in ('APPROVED', 'PENDING')
       and coalesce(f.recorded_at, f.received_at) >= p_from and (p_to is null or coalesce(f.recorded_at, f.received_at) < p_to)
    union all
    select app.kpi_visit_base(m.activity, m.answers, m.remarks), m.submitted_at, m.staff_id::text, m.staff_name::text, m.branch_id::text, m.branch_text::text,
           m.record_id::text, m.merchant_name::text, m.latitude::double precision, m.longitude::double precision
      from public.mv_visits m
     where m.submitted_at >= p_from and (p_to is null or m.submitted_at < p_to)
  )
  select s.code, s.ts, coalesce(nullif(btrim(s.staff_id), ''), 'UNKNOWN'), nullif(btrim(s.staff_name), ''), coalesce(r.id, 'UNASSIGNED'),
         nullif(btrim(s.branch_text), ''), s.rec, s.merchant, s.lat, s.lng,
         case when s.lat between 9 and 15 and s.lng between 102 and 108 then app.km_between(b.lat, b.lng, s.lat, s.lng) end
    from src s
    cross join lateral (select coalesce(s.branch_id, app.resolve_branch(s.branch_text)) as id) r
    left join public.branches b on b.id = r.id
   where s.code is not null and (p_only is null or s.code = any (p_only))
$$;

-- the records that earn a bonus, one row each (read by the KPI calculation)
create or replace function app.kpi_distance_rows(p_from timestamptz, p_to timestamptz)
returns table(d date, staff_id text, staff_name text, branch_id text, branch_text text, code text)
language plpgsql stable security definer set search_path to '' as $$
declare v_start date; v_only text[];
begin
  select min(k.start_on), array_agg(k.base_code) into v_start, v_only from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code where r.active;
  if v_start is null or (p_to is not null and p_to <= (v_start::timestamp at time zone 'Asia/Phnom_Penh')) then return; end if;
  return query
  select (x.ts at time zone 'Asia/Phnom_Penh')::date, x.staff_id, x.staff_name, x.branch_id, x.branch_text, k.code
    from app.record_distances(greatest(coalesce(p_from, '-infinity'::timestamptz), v_start::timestamp at time zone 'Asia/Phnom_Penh'), p_to, v_only) x
    join public.kpi_distance_rules k on k.base_code = x.code
    join public.kpi_point_rules r on r.code = k.code and r.active
   where x.km >= k.min_km and (x.ts at time zone 'Asia/Phnom_Penh')::date >= k.start_on;
end $$;

create or replace function public.kpi_distance_get() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can see the distance bonus rules.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'base_code', k.base_code, 'name', coalesce(b.sub_category, r.sub_category), 'category', r.category,
                'active', r.active, 'min_km', k.min_km, 'points', coalesce(r.points_regional, r.points), 'start_on', k.start_on,
                'base', case when b.active then coalesce(b.points_regional, b.points) end,
                'updated_by', k.updated_by, 'updated_at', k.updated_at) order by r.sort_order, r.code), '[]'::jsonb)
                from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code left join public.kpi_point_rules b on b.code = k.base_code),
    -- the sub-categories a rule can be added for
    'options', (select coalesce(jsonb_agg(jsonb_build_object('base_code', o.code, 'name', o.sub_category, 'category', o.category, 'base', coalesce(o.points_regional, o.points)) order by o.sort_order, o.code), '[]'::jsonb)
                  from public.kpi_point_rules o where o.active and app.kpi_distance_can(o.code, o.category)),
    -- records of the last 30 days by sub-category and whole kilometre: the page shows how many would qualify while typing
    'last30', (select coalesce(jsonb_object_agg(z.code, z.h), '{}'::jsonb) from (
                 select y.code, jsonb_object_agg(coalesce(y.k::text, 'none'), y.n) as h from (
                   select x.code, floor(x.km)::int as k, count(*) as n from app.record_distances(now() - interval '30 days', null) x group by 1, 2) y
                  group by y.code) z));
end $$;

create or replace function public.kpi_distance_save(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare me public.staff_profiles; v_start date; e jsonb; v_code text; v_km numeric; v_pts numeric; v_on boolean; v_n int := 0; b public.kpi_point_rules; v_del text := '';
begin
  select * into me from public.staff_profiles where user_id = auth.uid() and active and not must_change_password;
  if not found or me.role <> 'SUPER_ADMIN' then raise exception 'Only a Super Admin can change these KPI settings.' using errcode = '42501'; end if;
  if jsonb_typeof(p->'rules') is distinct from 'array' then raise exception 'No rules were sent.' using errcode = '22023'; end if;
  -- rules the Super Admin deleted: only the bonus rule goes, never a record or the normal points
  if jsonb_typeof(p->'deleted') = 'array' then
    for v_code in select value from jsonb_array_elements_text(p->'deleted') loop
      delete from public.kpi_distance_rules where code = v_code;
      if found then
        delete from public.kpi_point_rules where code = v_code returning * into b;
        v_del := v_del || ' · deleted: ' || b.sub_category; v_n := v_n + 1;
      end if;
    end loop;
  end if;
  if jsonb_array_length(p->'rules') > 0 then
    if coalesce(p->>'start_on', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose the first day of the bonus.' using errcode = '22023'; end if;
    v_start := (p->>'start_on')::date;
  end if;
  for e in select value from jsonb_array_elements(p->'rules') loop
    v_code := nullif(e->>'code', ''); v_on := coalesce((e->>'active')::boolean, false);
    if coalesce(e->>'min_km', '') !~ '^\d{1,3}(\.\d{1,2})?$' or coalesce(e->>'points', '') !~ '^\d{1,3}(\.\d{1,2})?$' then
      raise exception 'Enter the distance and the points as numbers (up to 2 decimals).' using errcode = '22023'; end if;
    v_km := (e->>'min_km')::numeric; v_pts := (e->>'points')::numeric;
    if v_km <= 0 or v_km > 500 then raise exception 'The distance must be from 0.01 to 500 km.' using errcode = '22023'; end if;
    if v_pts <= 0 or v_pts > 100 then raise exception 'The bonus points must be from 0.01 to 100.' using errcode = '22023'; end if;
    if v_code is null then
      select * into b from public.kpi_point_rules where code = e->>'base_code' and active;
      if not found or not app.kpi_distance_can(b.code, b.category) then raise exception 'Choose a sub-category for the new rule.' using errcode = '22023'; end if;
      if exists (select 1 from public.kpi_distance_rules where base_code = b.code) then raise exception '% already has a distance rule.', b.sub_category using errcode = '22023'; end if;
      v_code := case b.code when 'KHQR_INSTALL' then 'KHQR' when 'POS_INSTALL' then 'POS' when 'SB_INSTALL' then 'SB' else left(b.code, 24) end || '_FAR_BONUS';
      if exists (select 1 from public.kpi_point_rules where code = v_code) then v_code := left(b.code, 24) || '_' || upper(substr(md5(b.code), 1, 4)) || '_FAR_BONUS'; end if;
      insert into public.kpi_point_rules (code, category, sub_category, description, points, unit, active, is_system, sort_order, updated_by)
      values (v_code, b.category, case v_code when 'KHQR_FAR_BONUS' then 'KHQR Distance Bonus' when 'POS_FAR_BONUS' then 'POS Distance Bonus' when 'SB_FAR_BONUS' then 'Sound Box Distance Bonus'
                                  else left(b.sub_category, 100) || ' - Distance Bonus' end,
              left(b.sub_category, 200) || ' far from the branch (distance set in Distance bonus)', v_pts, b.unit, v_on, true,
              case v_code when 'KHQR_FAR_BONUS' then 160 when 'POS_FAR_BONUS' then 161 when 'SB_FAR_BONUS' then 162
                else (select coalesce(max(r.sort_order), 162) + 1 from public.kpi_point_rules r join public.kpi_distance_rules k on k.code = r.code where r.sort_order >= 162) end, me.name);
      insert into public.kpi_distance_rules (code, base_code) values (v_code, b.code);
    end if;
    update public.kpi_distance_rules set min_km = v_km, start_on = v_start, updated_by = me.name, updated_at = now() where code = v_code;
    if not found then raise exception 'Unknown distance rule.' using errcode = '22023'; end if;
    update public.kpi_point_rules set points = v_pts, points_regional = null, active = v_on, updated_by = me.name, updated_at = now() where code = v_code;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'No rules were sent.' using errcode = '22023'; end if;
  perform app.kpi_cache_reset();
  insert into public.audit_logs (title, detail, branch_id, action, target, actor_id, actor_emp, actor_name, role, status)
  values ('KPI Distance Bonus', coalesce((select string_agg(r.sub_category || ': ' || case when r.active then k.min_km || ' km or more, +' || r.points || ' pts' else 'off' end, ' · ' order by r.sort_order)
            from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code), 'no rules') || coalesce(' · from ' || v_start, '') || v_del,
         '100', 'KPI_DISTANCE_SAVE', 'kpi_distance_rules', me.user_id, me.emp_id, me.name, me.role, 'Success');
  return public.kpi_distance_get();
end $$;

create or replace function public.kpi_distance_list(p jsonb) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_from date := coalesce(nullif(p->>'from', '')::date, (now() at time zone 'Asia/Phnom_Penh')::date - 6);
        v_to date := coalesce(nullif(p->>'to', '')::date, (now() at time zone 'Asia/Phnom_Penh')::date);
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can see this list.' using errcode = '42501'; end if;
  if v_to < v_from or v_to - v_from > 92 then raise exception 'Choose a period of up to 3 months.' using errcode = '22023'; end if;
  return (
    with a as materialized (
      select k.code as rule_code, x.*, k.min_km, (x.ts at time zone 'Asia/Phnom_Penh')::date as d, r.active, k.start_on, coalesce(r.points_regional, r.points) as pts
        from app.record_distances(v_from::timestamp at time zone 'Asia/Phnom_Penh', (v_to + 1)::timestamp at time zone 'Asia/Phnom_Penh', (select array_agg(q.base_code) from public.kpi_distance_rules q)) x
        join public.kpi_distance_rules k on k.base_code = x.code join public.kpi_point_rules r on r.code = k.code
    ), far as (select * from a where a.km >= a.min_km order by a.ts desc limit 3000)
    select jsonb_build_object('from', v_from, 'to', v_to,
      'total', (select count(*) from a), 'far', (select count(*) from a where a.km >= a.min_km), 'no_location', (select count(*) from a where a.km is null),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('code', f.rule_code, 'ts', f.ts, 'rec', f.rec, 'merchant', f.merchant, 'staff_id', f.staff_id, 'staff', f.staff_name,
                 'branch', coalesce(b.code || '-' || b.name, f.branch_text), 'km', f.km, 'lat', f.lat, 'lng', f.lng,
                 'points', case when f.active and f.d >= f.start_on then f.pts else 0 end,
                 'near', case when nb.km < 10 then nb.code || '-' || nb.name end, 'near_km', case when nb.km < 10 then nb.km end) order by f.ts desc), '[]'::jsonb)
                 from far f left join public.branches b on b.id = f.branch_id
                 left join lateral (select o.code, o.name, app.km_between(o.lat, o.lng, f.lat, f.lng) as km from public.branches o
                                     where o.active and o.lat is not null and o.id <> f.branch_id order by 3 limit 1) nb on true)));
end $$;

-- the lists: branch locations and the "km or more" of each product
create or replace function public.branch_distance_ref() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if app.role() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'branches', (select coalesce(jsonb_object_agg(b.id, jsonb_build_array(b.lat, b.lng)), '{}'::jsonb) from public.branches b where b.lat is not null),
    'min_km', (select jsonb_object_agg(c.code, coalesce((select k.min_km from public.kpi_distance_rules k where k.code = c.code),
                 (select min(k.min_km) from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code where r.category = c.category), 20))
                 from (values ('KHQR_FAR_BONUS', 'KHQR'), ('POS_FAR_BONUS', 'POS Terminal'), ('SB_FAR_BONUS', 'Sound Box')) c(code, category)));
end $$;

revoke all on function app.kpi_visit_base(text, jsonb, text) from public, anon, authenticated;
revoke all on function app.kpi_distance_can(text, text) from public, anon, authenticated;
revoke all on function app.record_distances(timestamptz, timestamptz, text[]) from public, anon, authenticated;
revoke all on function app.kpi_distance_rows(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.kpi_distance_get() from public, anon;
revoke all on function public.kpi_distance_save(jsonb) from public, anon;
revoke all on function public.kpi_distance_list(jsonb) from public, anon;
revoke all on function public.branch_distance_ref() from public, anon;
grant execute on function public.kpi_distance_get(), public.kpi_distance_save(jsonb), public.kpi_distance_list(jsonb), public.branch_distance_ref() to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
