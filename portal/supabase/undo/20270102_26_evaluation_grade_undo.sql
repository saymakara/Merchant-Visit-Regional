-- Undo of Regional SQL 26: eval_page without the grade (the kept grades stay in app.eval_months, unused).
begin;
set local lock_timeout = '10s';
do $do$
declare d text := pg_get_functiondef('public.eval_page(jsonb)'::regprocedure); c record;
begin
  for c in select * from (values
    ($a$v_pts jsonb; v_tgt jsonb; v_grd jsonb; v_base numeric;$a$, $a$v_pts jsonb; v_tgt jsonb; v_base numeric;$a$),
    ($a$  if v_m < v_now and had.targets is not null then v_tgt := v_tgt || had.targets; end if;
  select coalesce(jsonb_object_agg(e.staff_id, app.kpi_grade_of(s.reg_grades, e.staff_id)), '{}') into v_grd
    from app.eval_staff() e cross join public.kpi_settings s where s.id = 1 and jsonb_typeof(s.reg_grades->'grades') = 'array';
  if v_m < v_now and had.grades is not null then v_grd := v_grd || had.grades; end if;$a$, $a$  if v_m < v_now and had.targets is not null then v_tgt := v_tgt || had.targets; end if;$a$),
    ($a$insert into app.eval_months as x (month, targets, points, grades) values (v_m, v_tgt, v_pts, v_grd)$a$, $a$insert into app.eval_months as x (month, targets, points) values (v_m, v_tgt, v_pts)$a$),
    ($a$do update set targets = excluded.targets, points = excluded.points, grades = excluded.grades, built_at$a$, $a$do update set targets = excluded.targets, points = excluded.points, built_at$a$),
    ($a$'target', (v_tgt->>m.staff_id)::numeric, 'grade', v_grd->>m.staff_id,$a$, $a$'target', (v_tgt->>m.staff_id)::numeric,$a$)) t(was, now_) loop
    if (length(d) - length(replace(d, c.was, ''))) / length(c.was) <> 1 then raise exception 'Undo SQL 26: eval_page is not as expected. Nothing was changed.'; end if;
    d := replace(d, c.was, c.now_);
  end loop;
  execute d;
end $do$;
commit;
