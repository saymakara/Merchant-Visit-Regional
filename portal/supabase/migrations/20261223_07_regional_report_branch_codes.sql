-- Merchant Visit Regional (23 Dec 2026): Regional Report (KPI role window) - the branches chosen for a staff member are
-- sent to the Merchant Visit app with their branch code ("407-Prey Veng Provincial Branch"), so a branch written
-- differently in the staff list (407, 436, 612) is still matched. Only this function changes: no table, no record.
create or replace function app.mv_zone_leads()
 returns jsonb
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', t.staff_id,
           'branches', (select coalesce(jsonb_agg(b.id || '-' || regexp_replace(b.name, '^\s*\d{3}\s*[-–]\s*', '') order by b.id), '[]'::jsonb)
                          from public.branches b where b.id = any(t.branch_ids)))
           order by t.staff_id), '[]'::jsonb)
    from public.kpi_team_leads t
   where t.active and cardinality(t.branch_ids) > 0;
$function$;
revoke all on function app.mv_zone_leads() from public, anon, authenticated;
