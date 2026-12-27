-- SQL 13 (Regional, 27 Dec 2026) KPI Point Matrix: Category, Sub-Category and Items. The Sub-Category of an item can be edited.
-- New column kpi_point_rules.item_group (empty = the portal's standard sub-category for the task), saved by kpi_save_rule.
-- Older portal pages do not send it: the saved value is then kept. Display only: no points, tasks or records change.
-- kpi_save_rule is patched in place; everything stops with an error if its text is not as expected. Can be run again.
-- Undo: update public.kpi_point_rules set item_group = null;

alter table public.kpi_point_rules add column if not exists item_group text;
comment on column public.kpi_point_rules.item_group is 'Sub-Category shown in the KPI Point Matrix; null = the standard one for the task code';

do $sql13$
declare
  e record;
  v_def text := replace(pg_get_functiondef('public.kpi_save_rule(jsonb)'::regprocedure), chr(13), '');
begin
  if position('(SQL 13)' in v_def) > 0 then return; end if;
  for e in select * from (values
      (1, $x$  r      public.kpi_point_rules;$x$,
          $x$  v_grp  text := left(nullif(btrim(regexp_replace(coalesce(p->>'item_group', ''), '\s+', ' ', 'g')), ''), 60);   -- (SQL 13)
  r      public.kpi_point_rules;$x$),
      (2, $x$is_system, sort_order, updated_by, updated_at)$x$, $x$is_system, sort_order, updated_by, updated_at, item_group)$x$),
      (3, $x$v_act, false, v_sort, v_by, now())$x$, $x$v_act, false, v_sort, v_by, now(), v_grp)$x$),
      (4, $x$    sub_category    = excluded.sub_category,$x$,
          $x$    sub_category    = excluded.sub_category,
    item_group      = case when p ? 'item_group' then v_grp else public.kpi_point_rules.item_group end,$x$)
    ) t(o, a, b) order by o
  loop
    if (length(v_def) - length(replace(v_def, e.a, ''))) / length(e.a) <> 1 then
      raise exception 'SQL 13: kpi_save_rule is not as expected (part %). Nothing was changed.', e.o;
    end if;
    v_def := replace(v_def, e.a, e.b);
  end loop;
  execute v_def;
  if to_regclass('app.kpi_summary_cache') is not null then perform app.kpi_cache_reset(); end if;
end $sql13$;
notify pgrst, 'reload schema';
