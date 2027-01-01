-- Undo of SQL 20 (Regional): the KPI table and targets as they were before it. Run only if you want the old points back (January too).
-- The functions stay: without "points_history" they work exactly as before. The Whole Outlet rule is switched off.
begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';
do $chk$ begin
  if to_regclass('app.kpi_rules_before_20') is null then raise exception 'SQL 20 was not run. Nothing was changed.'; end if;
end $chk$;
drop trigger if exists kpi_outlet_ins on public.field_events;
drop trigger if exists kpi_outlet_upd on public.field_events;
drop trigger if exists kpi_outlet_del on public.field_events;
delete from app.kpi_outlet_marks;
delete from public.kpi_point_rules where code not like 'MV\_HO\_%' and code not like '%\_FAR\_BONUS';
insert into public.kpi_point_rules (code, category, sub_category, description, points, unit, active, is_system, sort_order, updated_by, updated_at, points_regional, item_group)
  select code, category, sub_category, description, points, unit, active, is_system, sort_order, updated_by, updated_at, points_regional, item_group
    from app.kpi_rules_before_20 where code not like 'MV\_HO\_%' and code not like '%\_FAR\_BONUS';
delete from app.kpi_rule_dismissed where deleted_by = 'SQL 20';
do $set$
declare c text;
begin
  select string_agg(format('%1$I = b.%1$I', a.attname), ', ') into c from pg_attribute a
   where a.attrelid = 'app.kpi_settings_before_20'::regclass and a.attnum > 0 and not a.attisdropped and a.attname like '%target%' or (a.attrelid = 'app.kpi_settings_before_20'::regclass and a.attname = 'reg_grades');
  execute 'update public.kpi_settings s set ' || c || ', targets_history = null from app.kpi_settings_before_20 b where b.id = s.id';
end $set$;
drop table app.kpi_rules_before_20, app.kpi_settings_before_20;
select app.kpi_cache_reset();
update app.page_copy set built_at = 'epoch';
commit;
