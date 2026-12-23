-- Merchant Visit Regional (23 Dec 2026): Branch Codes also lists Head Office (code 100), so the page has the same number of
-- branches as Staff Directory: every active branch, Head Office, and every branch that has staff. Head Office has no location and no distance bonus, as before.
-- Only this read function is replaced: no record is changed or deleted. Safe to run more than once.
create or replace function public.branch_locations() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if app.role() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  return (
    with st as (
      select coalesce(m.branch_id, app.resolve_branch(m.branch_text)) as id, substring(btrim(m.branch_text) from '^\d{3}') as code, m.branch_text
        from public.mv_staff m where m.active and m.in_sheet
    )
    select coalesce(jsonb_agg(to_jsonb(z) order by z.code), '[]'::jsonb) from (
      select b.id::text as id, b.code::text as code, b.name::text as name, b.lat, b.lng, true as listed,
             (select count(*) from st where st.id = b.id)::int as staff, b.updated_at
        from public.branches b where (b.active and (b.id = '100' or b.region is distinct from 'Phnom Penh')) or b.id in (select st.id from st)
      union all
      -- a branch written in the staff list that is not a Branch Code yet
      select st.code, st.code, btrim(regexp_replace(max(st.branch_text), '^\s*\d{3}\s*-?\s*', '')), null, null, false, count(*)::int, null
        from st where st.id is null and st.code is not null group by st.code
    ) z);
end $$;

revoke all on function public.branch_locations() from public, anon;
grant execute on function public.branch_locations() to authenticated, service_role;
