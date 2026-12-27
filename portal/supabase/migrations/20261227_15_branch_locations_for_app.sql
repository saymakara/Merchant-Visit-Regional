-- SQL 15 (Regional, 27 Dec 2026): the Merchant Visit Regional app reads the branch locations, to fill "Distance from branch (km)"
-- on the Booth Event form (app 4.16.36), as in Phnom Penh.
-- New read-only function public.mv_branch_locations; only the app's server can call it. No table, record or other function is changed.
-- Before it is applied the app works as before (staff type the distance). Can be run again.
-- Undo: drop function public.mv_branch_locations(jsonb);

create or replace function public.mv_branch_locations(p jsonb default '{}'::jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'lat', b.lat, 'lng', b.lng) order by b.id)
                            from public.branches b where b.active is not false), '[]'::jsonb),
    'aliases', coalesce((select jsonb_object_agg(a.alias_norm, a.branch_id) from public.branch_aliases a), '{}'::jsonb),
    'hash', md5(coalesce((select string_agg(b.id || ':' || coalesce(b.name, '') || ':' || coalesce(b.lat::text, '') || ',' || coalesce(b.lng::text, ''), '|' order by b.id)
                            from public.branches b where b.active is not false), '')));
$$;

revoke all on function public.mv_branch_locations(jsonb) from public, anon, authenticated;
grant execute on function public.mv_branch_locations(jsonb) to service_role;
notify pgrst, 'reload schema';
