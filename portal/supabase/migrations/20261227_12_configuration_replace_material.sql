-- Regional portal: POS Configuration, SB Configuration and Replace Material on their own KPI lines (27 Dec 2026)
--   For Merchant Visit Regional 4.16.33, as in Phnom Penh.
--   1. New rules: POS_OP_CONFIG and SB_OP_CONFIG with 0 points (the points are set in the portal: KPI settings) and
--      SB_OP_REP_MAT "Replace Material" with the points of Add Material.
--   2. app.kpi_field_code: these three request types give their rule while it is switched on. Every other entry scores as before.
-- No record and no other rule is changed. Stops with an error if the live function is not as expected. Safe to run more than once.
-- Undo: delete the three rules; the entries then count as POS / Sound Box Operational Support.
do $sql12$
declare
  v_def text := replace(pg_get_functiondef('app.kpi_field_code(text,text,text,jsonb,text,jsonb)'::regprocedure), E'\r', '');
  v_anchor text := '    when p_kind = ''SB_MAINT'' and (p_rec ilike ''SBM-%''';
begin
  if position('POS_OP_CONFIG' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'STOPPED: app.kpi_field_code is not the expected version (nothing changed)';
    end if;
    execute replace(v_def, v_anchor,
         E'    when p_kind = ''POS_MAINT'' and p_payload->''entry''->''details'' @> ''[{"k": "Request Type", "v": "POS Configuration"}]''::jsonb   -- (27 Dec 2026)\n'
      || E'     and (p_on is null or p_on ? ''POS_OP_CONFIG'') then ''POS_OP_CONFIG''\n'
      || E'    when p_kind = ''SB_MAINT'' and p_payload->''entry''->''details'' @> ''[{"k": "Request Type", "v": "SB Configuration"}]''::jsonb\n'
      || E'     and (p_on is null or p_on ? ''SB_OP_CONFIG'') then ''SB_OP_CONFIG''\n'
      || E'    when p_kind = ''SB_MAINT'' and p_payload->''entry''->''details'' @> ''[{"k": "Request Type", "v": "Replace Material"}]''::jsonb\n'
      || E'     and (p_on is null or p_on ? ''SB_OP_REP_MAT'') then ''SB_OP_REP_MAT''\n' || v_anchor);
  end if;

  insert into public.kpi_point_rules (code, category, sub_category, description, points, points_regional, unit, active, is_system, sort_order, updated_by, updated_at)
  values ('POS_OP_CONFIG', 'POS Terminal', 'POS Configuration', 'Merchant Visit app: POS Request > POS Configuration', 0, 0, 'per visit', true, true, 38, 'MV 4.16.33', now()),
         ('SB_OP_CONFIG', 'Sound Box', 'SB Configuration', 'Merchant Visit app: Sound Box Request > SB Configuration', 0, 0, 'per visit', true, true, 66, 'MV 4.16.33', now())
  on conflict (code) do nothing;
  insert into public.kpi_point_rules (code, category, sub_category, description, points, points_regional, unit, active, is_system, sort_order, updated_by, updated_at)
  select 'SB_OP_REP_MAT', r.category, 'Replace Material', 'Sound Box Operational Support: Replace Sound Box material (AC Adaptor, SIM Card)',
         r.points, r.points_regional, r.unit, r.active, r.is_system, r.sort_order, 'MV 4.16.33', now()
    from public.kpi_point_rules r where r.code = 'SB_OP_ADD_MAT'
  on conflict (code) do nothing;
  if to_regprocedure('app.kpi_cache_reset()') is not null then perform app.kpi_cache_reset(); end if;
end $sql12$;
