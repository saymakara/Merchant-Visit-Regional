-- REGIONAL PORTAL ONLY. SQL 25 (2 Jan 2027): the Distance bonus card opens faster.
-- Two new functions that only read: the rules (at once) and the 30-day counts of the items on the card (a moment later).
-- kpi_distance_get, the rules, the points and the records stay as they are. Undo: supabase/undo/20270102_25_distance_bonus_faster_undo.sql
create or replace function public.kpi_distance_rules_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can see the distance bonus rules.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'base_code', k.base_code, 'name', coalesce(b.sub_category, r.sub_category), 'category', r.category,
                'active', r.active, 'min_km', k.min_km, 'points', coalesce(r.points_regional, r.points), 'start_on', k.start_on,
                'base', case when b.active then coalesce(b.points_regional, b.points) end,
                'updated_by', k.updated_by, 'updated_at', k.updated_at) order by r.sort_order, r.code), '[]'::jsonb)
                from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code left join public.kpi_point_rules b on b.code = k.base_code),
    'options', (select coalesce(jsonb_agg(jsonb_build_object('base_code', o.code, 'name', o.sub_category, 'category', o.category, 'base', coalesce(o.points_regional, o.points)) order by o.sort_order, o.code), '[]'::jsonb)
                  from public.kpi_point_rules o where o.active and app.kpi_distance_can(o.code, o.category)),
    'last30', '{}'::jsonb);
end $function$;

-- p: {"codes": [...]}: records of the last 30 days per item and whole kilometre, as in kpi_distance_get
create or replace function public.kpi_distance_counts(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare v_codes text[];
begin
  if not app.is_admin() then raise exception 'Only Admin HQ can see the distance bonus rules.' using errcode = '42501'; end if;
  select array_agg(value) into v_codes from jsonb_array_elements_text(case when jsonb_typeof(p->'codes') = 'array' then p->'codes' else '[]'::jsonb end);
  if v_codes is null then return '{}'::jsonb; end if;
  return (select coalesce(jsonb_object_agg(z.code, z.h), '{}'::jsonb) from (
            select y.code, jsonb_object_agg(coalesce(y.k::text, 'none'), y.n) as h from (
              select x.code, floor(x.km)::int as k, count(*) as n from app.record_distances(now() - interval '30 days', null, v_codes) x group by 1, 2) y
             group by y.code) z);
end $function$;

revoke all on function public.kpi_distance_rules_get() from public, anon;
revoke all on function public.kpi_distance_counts(jsonb) from public, anon;
grant execute on function public.kpi_distance_rules_get(), public.kpi_distance_counts(jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
