-- Regional portal (23 Dec 2026): KHQR list - column "Distance from branch". The page works the distance out itself from the
-- merchant location it already has; this read-only function gives it the branch locations and the distance typed in
-- Settings -> KPI Points & Rules -> Distance bonus. No record, point or rule is changed. Safe to run more than once.
create or replace function public.branch_distance_ref() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if app.role() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'branches', (select coalesce(jsonb_object_agg(b.id, jsonb_build_array(b.lat, b.lng)), '{}'::jsonb) from public.branches b where b.lat is not null),
    'min_km', (select coalesce(jsonb_object_agg(k.code, k.min_km), '{}'::jsonb) from public.kpi_distance_rules k));
end $$;
revoke all on function public.branch_distance_ref() from public, anon;
grant execute on function public.branch_distance_ref() to authenticated, service_role;
