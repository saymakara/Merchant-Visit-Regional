-- Regional portal (23 Dec 2026)
-- 1 -- filter "20 KM or more" on the KHQR, POS Terminal, Sound Box and Merchant Visit lists: branch_km is the distance of one
--      record from its branch (the same formula as the column and the KPI rule), worked out when it is asked for. Nothing is stored.
-- 2 -- Branch Codes: Head Office (100) can be edited (name and location).
-- No record, point or rule is changed. Safe to run more than once.
create or replace function public.branch_km(r public.qr_installations) returns numeric language plpgsql stable security definer set search_path to '' as $$
declare v_lat double precision; v_lng double precision;
begin
  if r.latitude is null or r.longitude is null or r.latitude not between 9 and 15 or r.longitude not between 102 and 108 then return null; end if;
  select b.lat, b.lng into v_lat, v_lng from public.branches b where b.id = coalesce(nullif(r.branch_id, ''), substring(btrim(r.branch_text) from '^\d{3}'));
  return app.km_between(v_lat, v_lng, r.latitude, r.longitude);
end $$;
revoke all on function public.branch_km(public.qr_installations) from public, anon;
grant execute on function public.branch_km(public.qr_installations) to authenticated, service_role;

create or replace function public.branch_km(r public.mv_visits) returns numeric language plpgsql stable security definer set search_path to '' as $$
declare v_lat double precision; v_lng double precision;
begin
  if r.latitude is null or r.longitude is null or r.latitude not between 9 and 15 or r.longitude not between 102 and 108 then return null; end if;
  select b.lat, b.lng into v_lat, v_lng from public.branches b where b.id = coalesce(nullif(r.branch_id, ''), substring(btrim(r.branch_text) from '^\d{3}'));
  return app.km_between(v_lat, v_lng, r.latitude, r.longitude);
end $$;
revoke all on function public.branch_km(public.mv_visits) from public, anon;
grant execute on function public.branch_km(public.mv_visits) to authenticated, service_role;

create or replace function public.branch_km(r public.field_events) returns numeric language plpgsql stable security definer set search_path to '' as $$
declare v_lat double precision; v_lng double precision;
begin
  if r.latitude is null or r.longitude is null or r.latitude not between 9 and 15 or r.longitude not between 102 and 108 then return null; end if;
  select b.lat, b.lng into v_lat, v_lng from public.branches b where b.id = coalesce(nullif(r.branch_id, ''), substring(btrim(r.branch_text) from '^\d{3}'));
  return app.km_between(v_lat, v_lng, r.latitude, r.longitude);
end $$;
revoke all on function public.branch_km(public.field_events) from public, anon;
grant execute on function public.branch_km(public.field_events) to authenticated, service_role;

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
    if b.region = 'Phnom Penh' and v_code <> '100' then raise exception 'This is not a Regional branch.' using errcode = '22023'; end if;
    -- (23 Dec 2026) Head Office can be edited too. Its staff are written by name, without a code: the old name keeps working
    if v_code = '100' and app.norm(b.name) is distinct from app.norm(v_name) then
      insert into public.branch_aliases (alias_norm, branch_id) values (app.norm(b.name), '100') on conflict (alias_norm) do nothing;
    end if;
    update public.branches set name = v_name, lat = v_lat, lng = v_lng, updated_at = now() where id = v_code;
  end if;
  perform app.kpi_cache_reset();
  insert into public.audit_logs (title, detail, action, target, branch_id)
  values (case when v_new then 'Branch Code Created' else 'Branch Code Updated' end,
          v_code || ' ' || v_name || case when v_lat is null then ' · no location' else ' · ' || v_lat || ', ' || v_lng end, 'BRANCH_SAVE', v_code, v_code);
  return jsonb_build_object('ok', true, 'created', v_new, 'staff_linked', v_linked);
end $$;
revoke all on function public.branch_location_save(jsonb) from public, anon;
grant execute on function public.branch_location_save(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
