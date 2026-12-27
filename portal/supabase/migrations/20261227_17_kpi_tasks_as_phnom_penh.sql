-- SQL 17 (Regional, 27 Dec 2026) Settings > KPI: the same POS Terminal and Sound Box tasks as in Phnom Penh (SQL 75, 76, 77 there).
-- 1. Six tasks that no form can earn are removed: Others (POS Support), Others (SB Support), POS AC Adaptor Delivery, POS Stand Holder
--    Setup, Charging Dock Installation, Sound Box AC Adaptor Delivery. Each full rule is kept in app.kpi_rule_dismissed (as the Delete button).
-- 2. New task POS_INTEGRATED "Integrated Installation" with the points of POS New Installation (before: counted in that line).
-- 3. SB_RETURN is renamed "Sound Box Return & Terminate". Points unchanged.
-- 4. The Request Type chosen in the app decides the KPI line of a POS / Sound Box entry (before: mostly the general line).
-- No record is changed. Everything is undone if anybody's points of the last 60 days would change, or a function is not as expected.
-- Can be run again. Undo: insert the rules again from app.kpi_rule_dismissed.rule; run app.kpi_field_code of SQL 12 again; switch POS_INTEGRATED off.

create temp table sql17_before on commit drop as
  select ev.d, ev.staff_id, sum(ev.pos_install * coalesce((select r.points from public.kpi_point_rules r where r.code = 'POS_INSTALL' and r.active), 0)
         + ev.sb_maint * coalesce((select r.points from public.kpi_point_rules r where r.code = 'SB_MAINT' and r.active), 0)
         + coalesce((select r.points from public.kpi_point_rules r where r.code = ev.extra_code and r.active), 0)) as pts
    from app.kpi_ev_raw(now() - interval '60 days', now() - interval '10 minutes',
           (select jsonb_object_agg(r.code, true) from public.kpi_point_rules r where r.active)) ev group by 1, 2;

create or replace function app.kpi_field_code(p_kind text, p_device text, p_rec text, p_payload jsonb, p_remarks text, p_on jsonb)
 returns text
 language sql
 immutable parallel safe
 set search_path to 'public', 'app', 'pg_temp'
as $function$
  /* (SQL 17, as SQL 77 of Phnom Penh) The KPI task of one POS / Sound Box record. p_on = the tasks that are switched on (null = all).
     The Request Type chosen in the app decides. Its own task switched off: the general Operational Support task.
     Records from before the app sent the Request Type: the old rule on the remarks. */
  select case
    when p_kind = 'INSTALL' and coalesce(p_device, 'POS Terminal') <> 'Sound Box'
     and coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') = 'Integrated Installation'
     and (p_on is null or p_on ? 'POS_INTEGRATED') then 'POS_INTEGRATED'
    when p_kind in ('INSTALL', 'REPLACE', 'BATTERY') then p_kind
    when p_kind = 'POS_OFFLINE' then 'MV_POS_OFFLINE_COUNT'
    when p_kind = 'POS_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "POS Configuration"}]'::jsonb
     and (p_on is null or p_on ? 'POS_OP_CONFIG') then 'POS_OP_CONFIG'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "SB Configuration"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_CONFIG') then 'SB_OP_CONFIG'
    when p_kind = 'SB_MAINT' and (p_rec ilike 'SBM-%' or (p_payload -> 'entry') ? 'checks')
     and (p_on is null or p_on ? 'SB_MAINTENANCE') then 'SB_MAINTENANCE'
    when p_kind in ('POS_MAINT', 'MAINT') and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Request Paper Roll"}]'::jsonb
     and (p_on is null or p_on ? 'POS_OP_PAPER') then 'POS_OP_PAPER'
    when p_kind in ('POS_MAINT', 'MAINT') and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "POS Terminal Inspection"}]'::jsonb
     and (p_on is null or p_on ? 'POS_OP_INSPECT') then 'POS_OP_INSPECT'
    when p_kind in ('POS_MAINT', 'MAINT') and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Request Add Material"}]'::jsonb
     and (p_on is null or p_on ? 'POS_OP_ADD_MAT') then 'POS_OP_ADD_MAT'
    when p_kind in ('POS_MAINT', 'MAINT') and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Request Return Materials"}]'::jsonb
     and (p_on is null or p_on ? 'POS_OP_RET_MAT') then 'POS_OP_RET_MAT'
    when p_kind in ('POS_MAINT', 'MAINT') and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Refreshment Training"}]'::jsonb
     and (p_on is null or p_on ? 'POS_OP_TRAIN') then 'POS_OP_TRAIN'
    when p_kind in ('POS_MAINT', 'MAINT') and p_payload->'entry'->'details' @> '[{"k": "Request Type"}]'::jsonb then 'POS_MAINT'
    when p_kind in ('POS_MAINT', 'MAINT') or (coalesce(p_device, '') = 'POS Terminal' and p_kind ilike '%maint%') then
      case
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type', p_remarks) ilike '%inspect%' then 'POS_OP_INSPECT'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type', p_remarks) ilike '%train%' then 'POS_OP_TRAIN'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type', p_remarks) ilike '%paper%' then 'POS_OP_PAPER'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type', p_remarks) ilike '%add%mat%' then 'POS_OP_ADD_MAT'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type', p_remarks) ilike '%return%mat%' then 'POS_OP_RET_MAT'
        else 'POS_MAINT'
      end
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "SB Inspection"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_INSPECT') then 'SB_OP_INSPECT'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "SB Refresh Training"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_TRAIN') then 'SB_OP_TRAIN'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Battery Replacement"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_BATTERY') then 'SB_OP_BATTERY'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Add Material"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_ADD_MAT') then 'SB_OP_ADD_MAT'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Replace Material"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_REP_MAT') then 'SB_OP_REP_MAT'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type", "v": "Returns Material"}]'::jsonb
     and (p_on is null or p_on ? 'SB_OP_RET_MAT') then 'SB_OP_RET_MAT'
    when p_kind = 'SB_MAINT' and p_payload->'entry'->'details' @> '[{"k": "Request Type"}]'::jsonb then 'SB_MAINT'
    when p_kind = 'SB_MAINT' or (p_device = 'Sound Box' and p_kind ilike '%maint%') then
      case
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') is null then 'SB_MAINT'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') ilike '%inspect%' then 'SB_OP_INSPECT'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') ilike '%train%' then 'SB_OP_TRAIN'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') ilike '%battery%' then 'SB_OP_BATTERY'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') ilike '%add%mat%' then 'SB_OP_ADD_MAT'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') ilike '%replace%mat%' then 'SB_OP_REP_MAT'
        when coalesce(p_payload->>'request_type', p_payload->'entry'->>'request_type', p_payload->'unit'->>'request_type') ilike '%return%mat%' then 'SB_OP_RET_MAT'
        else 'SB_MAINT'
      end
    else p_kind
  end
$function$;

insert into public.kpi_point_rules (code, category, sub_category, description, points, points_regional, unit, active, is_system, sort_order, updated_by, updated_at)
select 'POS_INTEGRATED', r.category, 'Integrated Installation', 'Merchant Visit app: POS installation integrated with the merchant''s system (per submission / outlet)',
       r.points, r.points_regional, r.unit, r.active, r.is_system, r.sort_order + 1, 'SQL 17', now()
  from public.kpi_point_rules r where r.code = 'POS_INSTALL'
on conflict (code) do nothing;

update public.kpi_point_rules set sub_category = 'Sound Box Return & Terminate', updated_by = 'SQL 17', updated_at = now(),
       description = 'Merchant Visit app: Sound Box Return & Terminate (Sound Box taken back from the merchant)'
 where code = 'SB_RETURN' and sub_category <> 'Sound Box Return & Terminate';

do $sql17$
declare
  e record; v_def text; v_gone text; v_n int;
  v_codes text[] := array['POS_OP_OTHERS', 'SB_OP_OTHERS', 'POS_ADAPTOR', 'POS_STAND', 'POS_DOCK', 'SB_ADAPTOR'];
begin
  for e in select * from (values
      (1, 'app.kpi_ev_raw(timestamptz,timestamptz,jsonb)'::regprocedure,
       $x$<> 'Sound Box' and fe.kind = 'INSTALL' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as pos_install,$x$,
       $x$<> 'Sound Box' and fe.kind = 'INSTALL' and fe.status in ('APPROVED', 'PENDING') and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on) <> 'POS_INTEGRATED' then 1 else 0 end) as pos_install,   -- (SQL 17)$x$),
      (2, 'app.kpi_ev_raw(timestamptz,timestamptz,jsonb)'::regprocedure,
       $x$when fe.kind not in ('INSTALL', 'REPLACE', 'BATTERY', 'SB_RETURN') and fe.status in ('APPROVED', 'PENDING')$x$,
       $x$when (fe.kind not in ('INSTALL', 'REPLACE', 'BATTERY', 'SB_RETURN') or (fe.kind = 'INSTALL' and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on) = 'POS_INTEGRATED')) and fe.status in ('APPROVED', 'PENDING')$x$),
      (3, 'app.kpi_dashboard_staff_only(date,date)'::regprocedure,
       $x$<> 'Sound Box' and fe.kind = 'INSTALL' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as pos_install,$x$,
       $x$<> 'Sound Box' and fe.kind = 'INSTALL' and fe.status in ('APPROVED', 'PENDING') and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, v_fc_on) <> 'POS_INTEGRATED' then 1 else 0 end) as pos_install,   -- (SQL 17)$x$),
      (4, 'app.kpi_dashboard_staff_only(date,date)'::regprocedure,
       $x$when fe.kind not in ('INSTALL', 'REPLACE', 'BATTERY', 'SB_RETURN') and fe.status in ('APPROVED', 'PENDING')$x$,
       $x$when (fe.kind not in ('INSTALL', 'REPLACE', 'BATTERY', 'SB_RETURN') or (fe.kind = 'INSTALL' and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, v_fc_on) = 'POS_INTEGRATED')) and fe.status in ('APPROVED', 'PENDING')$x$),
      (5, 'app.kpi_event_adjust_me(text,date,date)'::regprocedure,
       $x$coalesce((w.m->>'POS_INSTALL')::numeric, 0)$x$,
       $x$coalesce((w.m->>case when app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, w.m) = 'POS_INTEGRATED' then 'POS_INTEGRATED' else 'POS_INSTALL' end)::numeric, 0)$x$),
      (6, 'app.kpi_event_points_cat_rm(timestamptz,timestamptz,text[],jsonb,jsonb,jsonb)'::regprocedure,
       $x$coalesce((mm.m->>'POS_INSTALL')::numeric, 0)$x$,
       $x$coalesce((mm.m->>case when app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, mm.m) = 'POS_INTEGRATED' then 'POS_INTEGRATED' else 'POS_INSTALL' end)::numeric, 0)$x$)) t(o, f, a, b) order by o
  loop
    v_def := replace(pg_get_functiondef(e.f), chr(13), '');
    if position(e.b in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, e.a, ''))) / length(e.a) <> 1 then
      raise exception 'SQL 17: % is not as expected (part %). Nothing was changed.', e.f, e.o;
    end if;
    execute replace(v_def, e.a, e.b);
  end loop;

  insert into app.kpi_rule_dismissed (code, sub_category, category, deleted_at, deleted_by, rule)
  select r.code, r.sub_category, r.category, now(), 'SQL 17', to_jsonb(r) from public.kpi_point_rules r where r.code = any(v_codes)
  on conflict (code) do update set sub_category = excluded.sub_category, category = excluded.category,
                                   deleted_at = excluded.deleted_at, deleted_by = excluded.deleted_by, rule = excluded.rule;
  with d as (delete from public.kpi_point_rules r where r.code = any(v_codes) returning r.sub_category)
  select string_agg(d.sub_category, ', ' order by d.sub_category) into v_gone from d;
  if v_gone is not null then
    insert into public.audit_logs (title, detail, branch_id, action, target, status)
    values ('KPI Rules Deleted', v_gone || '; added Integrated Installation; renamed Sound Box Return & Terminate (SQL 17)', '100', 'KPI_RULE_DELETE', 'kpi_point_rules', 'Success');
  end if;

  select count(*) into v_n from sql17_before b full join (
  select ev.d, ev.staff_id, sum(ev.pos_install * coalesce((select r.points from public.kpi_point_rules r where r.code = 'POS_INSTALL' and r.active), 0)
         + ev.sb_maint * coalesce((select r.points from public.kpi_point_rules r where r.code = 'SB_MAINT' and r.active), 0)
         + coalesce((select r.points from public.kpi_point_rules r where r.code = ev.extra_code and r.active), 0)) as pts
    from app.kpi_ev_raw(now() - interval '60 days', now() - interval '10 minutes',
           (select jsonb_object_agg(r.code, true) from public.kpi_point_rules r where r.active)) ev group by 1, 2) n on n.d = b.d and n.staff_id = b.staff_id where coalesce(n.pts, 0) <> coalesce(b.pts, 0);
  if v_n > 0 then raise exception 'SQL 17: the points of % staff days would change. Nothing was changed.', v_n; end if;
  if to_regclass('app.kpi_summary_cache') is not null then perform app.kpi_cache_reset(); end if;
end $sql17$;
