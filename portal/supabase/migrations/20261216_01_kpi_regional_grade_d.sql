-- =====================================================================================================
-- 20261216_01_kpi_regional_grade_d.sql  (16 Dec 2026)
--
-- Adds Grade D to KPI grades (A, B, C, D) in public.kpi_settings.reg_grades and updates
-- public.kpi_save_regional_grades + public.kpi_set_staff_grades to accept A, B, C, and D.
-- Safe to run more than once (preserves existing A / B / C targets, names, staff grades, and default).
-- =====================================================================================================

-- 1) Ensure Grade D exists inside public.kpi_settings.reg_grades->'grades'
update public.kpi_settings s
   set reg_grades = jsonb_set(
         s.reg_grades,
         '{grades}',
         (s.reg_grades->'grades') || jsonb_build_array(
           jsonb_build_object(
             'id', 'D',
             'name', 'Grade D',
             'staff_daily_target', coalesce(
               (select (g->>'staff_daily_target')::numeric from jsonb_array_elements(s.reg_grades->'grades') g where g->>'id' = 'C' limit 1),
               s.reg_staff_daily_target, s.staff_daily_target, 15
             ),
             'staff_weekly_target', coalesce(
               (select (g->>'staff_weekly_target')::numeric from jsonb_array_elements(s.reg_grades->'grades') g where g->>'id' = 'C' limit 1),
               s.reg_staff_weekly_target, s.staff_weekly_target, 75
             ),
             'staff_monthly_target', coalesce(
               (select (g->>'staff_monthly_target')::numeric from jsonb_array_elements(s.reg_grades->'grades') g where g->>'id' = 'C' limit 1),
               s.reg_staff_monthly_target, s.staff_monthly_target, 270
             ),
             'staff_quarterly_target', coalesce(
               (select (g->>'staff_quarterly_target')::numeric from jsonb_array_elements(s.reg_grades->'grades') g where g->>'id' = 'C' limit 1),
               s.reg_staff_quarterly_target, s.staff_quarterly_target, 810
             )
           )
         ),
         true
       ),
       updated_at = now()
 where s.id = 1
   and s.reg_grades is not null
   and jsonb_typeof(s.reg_grades->'grades') = 'array'
   and not exists (
     select 1 from jsonb_array_elements(s.reg_grades->'grades') g where upper(g->>'id') = 'D'
   );

-- 2) Allow saving grades A, B, C, and D
create or replace function public.kpi_save_regional_grades(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r public.kpi_settings;
  v_grades jsonb := '[]'::jsonb;
  v_staff jsonb;
  v_default text := upper(btrim(coalesce(p->>'default', 'A')));
  v_id text; v_g jsonb; v_name text; v_num numeric; v_col text;
  v_old jsonb;
  v_t jsonb;
begin
  if coalesce(app.role(), '') <> 'SUPER_ADMIN' then
    raise exception 'Only a Super Admin can change the KPI grades.' using errcode = '42501';
  end if;
  if jsonb_typeof(p->'grades') <> 'array' then
    raise exception 'INPUT: grades is required.' using errcode = '22023';
  end if;
  select s.reg_grades into v_old from public.kpi_settings s where s.id = 1;

  foreach v_id in array array['A', 'B', 'C', 'D'] loop
    select g into v_g from jsonb_array_elements(p->'grades') g where upper(btrim(g->>'id')) = v_id limit 1;
    if v_g is null then
      select g into v_g from jsonb_array_elements(coalesce(v_old->'grades', '[]'::jsonb)) g where upper(g->>'id') = v_id limit 1;
    end if;
    if v_g is null then
      -- fallback if caller saved before D existed
      select g into v_g from jsonb_array_elements(coalesce(v_old->'grades', '[]'::jsonb)) g where upper(g->>'id') = 'C' limit 1;
      v_g := coalesce(v_g, '{}'::jsonb) || jsonb_build_object('id', v_id, 'name', 'Grade ' || v_id);
    end if;
    v_name := left(regexp_replace(btrim(coalesce(v_g->>'name', '')), '\s+', ' ', 'g'), 40);
    if v_name = '' then v_name := 'Grade ' || v_id; end if;
    v_t := jsonb_build_object('id', v_id, 'name', v_name);
    foreach v_col in array array['staff_daily_target', 'staff_weekly_target', 'staff_monthly_target', 'staff_quarterly_target'] loop
      begin
        v_num := nullif(btrim(coalesce(v_g->>v_col, '')), '')::numeric;
      exception when others then
        raise exception 'INPUT: % of % is not a number.', v_col, v_name using errcode = '22023';
      end;
      if v_num is null then
        raise exception 'INPUT: % of % is required.', v_col, v_name using errcode = '22023';
      end if;
      if v_num < 0 or v_num > 100000 then
        raise exception 'INPUT: % of % must be between 0 and 100000.', v_col, v_name using errcode = '22023';
      end if;
      v_t := v_t || jsonb_build_object(v_col, v_num);
    end loop;
    v_grades := v_grades || jsonb_build_array(v_t);
  end loop;

  if (select count(distinct lower(g->>'name')) from jsonb_array_elements(v_grades) g) < 4 then
    raise exception 'INPUT: each grade needs its own name.' using errcode = '22023';
  end if;
  if v_default not in ('A', 'B', 'C', 'D') then v_default := 'A'; end if;

  v_staff := case when jsonb_typeof(v_old->'staff') = 'object' then v_old->'staff' else '{}'::jsonb end;

  select g into v_g from jsonb_array_elements(v_grades) g where g->>'id' = v_default;
  update public.kpi_settings set
    reg_grades = jsonb_build_object('grades', v_grades, 'staff', v_staff, 'default', v_default),
    reg_staff_daily_target     = (v_g->>'staff_daily_target')::numeric,
    reg_staff_weekly_target    = (v_g->>'staff_weekly_target')::numeric,
    reg_staff_monthly_target   = (v_g->>'staff_monthly_target')::numeric,
    reg_staff_quarterly_target = (v_g->>'staff_quarterly_target')::numeric,
    updated_by = app.label(),
    updated_at = now()
  where id = 1
  returning * into r;

  insert into public.audit_logs (title, detail, action, target, branch_id)
  values ('KPI Regional Grades Updated',
          (select string_agg(g->>'name' || ': ' || (g->>'staff_daily_target') || ' pts/day · ' || (g->>'staff_monthly_target') || ' pts/mo'
                             || ' (' || (select count(*) from jsonb_each_text(v_staff) b where b.value = g->>'id') || ' staff)', ' | ')
             from jsonb_array_elements(v_grades) g)
          || ' · Default: ' || (select g->>'name' from jsonb_array_elements(v_grades) g where g->>'id' = v_default),
          'KPI_REGIONAL_GRADES_SAVE', 'KPI_SETTINGS', '100');

  if to_regclass('app.kpi_summary_cache') is not null then
    update app.kpi_summary_cache c
       set built_at = now() - interval '15 minutes', ver = 0
     where c.built_at > now() - interval '15 minutes'
       and c.k not like 'QR_%' and c.k not like 'QRMH|%' and c.k not like 'MVS|%'
       and c.k not like 'MVC|%' and c.k not like 'MIS|%' and c.k not like 'QDC|%'
       and c.k not like 'MV_KPI_PAST|%';
  end if;
  return to_jsonb(r);
end $$;

revoke all on function public.kpi_save_regional_grades(jsonb) from public, anon;
grant execute on function public.kpi_save_regional_grades(jsonb) to authenticated, service_role;

-- 3) Allow assigning staff to grade A, B, C, or D
create or replace function public.kpi_set_staff_grades(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r public.kpi_settings;
  v_grade text := nullif(upper(btrim(coalesce(p->>'grade', ''))), '');
  v_ids text[];
  v_known text[];
  v_g jsonb;
  v_staff jsonb;
  v_name text;
begin
  if coalesce(app.role(), '') <> 'SUPER_ADMIN' then
    raise exception 'Only a Super Admin can set a KPI grade.' using errcode = '42501';
  end if;
  if v_grade is not null and v_grade not in ('A', 'B', 'C', 'D') then
    raise exception 'INPUT: grade must be A, B, C or D.' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'staff_ids') <> 'array' then
    raise exception 'INPUT: staff_ids is required.' using errcode = '22023';
  end if;
  select array_agg(distinct lower(btrim(x))) into v_ids
    from jsonb_array_elements_text(p->'staff_ids') x
   where btrim(x) <> '' and length(btrim(x)) <= 40;
  if coalesce(cardinality(v_ids), 0) = 0 then
    raise exception 'INPUT: choose at least one staff member.' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 500 then
    raise exception 'INPUT: at most 500 staff at a time.' using errcode = '22023';
  end if;
  select array_agg(i) into v_known from unnest(v_ids) i
   where exists (select 1 from public.mv_staff m where lower(btrim(m.staff_id)) = i)
      or exists (select 1 from public.staff_profiles sp where lower(btrim(sp.emp_id)) = i);
  if coalesce(cardinality(v_known), 0) < cardinality(v_ids) then
    raise exception 'INPUT: unknown staff ID: %.',
      (select string_agg(i, ', ') from unnest(v_ids) i where not (i = any(coalesce(v_known, '{}'::text[])))) using errcode = '22023';
  end if;

  select s.reg_grades into v_g from public.kpi_settings s where s.id = 1 for update;
  if v_g is null or jsonb_typeof(v_g->'grades') <> 'array' then
    raise exception 'INPUT: the KPI grades are not set up yet.' using errcode = '22023';
  end if;
  v_staff := case when jsonb_typeof(v_g->'staff') = 'object' then v_g->'staff' else '{}'::jsonb end;
  if v_grade is null then
    v_staff := v_staff - v_ids;
  else
    v_staff := v_staff || (select jsonb_object_agg(i, v_grade) from unnest(v_ids) i);
  end if;

  update public.kpi_settings set
    reg_grades = jsonb_set(v_g - 'branches', '{staff}', v_staff, true),
    updated_by = app.label(),
    updated_at = now()
  where id = 1
  returning * into r;

  select g->>'name' into v_name from jsonb_array_elements(v_g->'grades') g where g->>'id' = v_grade;
  insert into public.audit_logs (title, detail, action, target, branch_id)
  values ('KPI Staff Grade Set',
          coalesce(v_name || ' (' || v_grade || ')', 'Default grade') || ': ' || array_to_string(v_ids, ', '),
          'KPI_STAFF_GRADE_SET', 'KPI_SETTINGS', '100');

  if to_regclass('app.kpi_summary_cache') is not null then
    update app.kpi_summary_cache c
       set built_at = now() - interval '15 minutes', ver = 0
     where c.built_at > now() - interval '15 minutes'
       and c.k not like 'QR_%' and c.k not like 'QRMH|%' and c.k not like 'MVS|%'
       and c.k not like 'MVC|%' and c.k not like 'MIS|%' and c.k not like 'QDC|%'
       and c.k not like 'MV_KPI_PAST|%';
  end if;
  return to_jsonb(r);
end $$;

revoke all on function public.kpi_set_staff_grades(jsonb) from public, anon;
grant execute on function public.kpi_set_staff_grades(jsonb) to authenticated, service_role;

-- Soft-expire KPI cache so the portal immediately reads Grade D
do $$
begin
  if to_regclass('app.kpi_summary_cache') is not null then
    update app.kpi_summary_cache c
       set built_at = now() - interval '15 minutes', ver = 0
     where c.built_at > now() - interval '15 minutes'
       and c.k not like 'QR_%' and c.k not like 'QRMH|%' and c.k not like 'MVS|%'
       and c.k not like 'MVC|%' and c.k not like 'MIS|%' and c.k not like 'QDC|%'
       and c.k not like 'MV_KPI_PAST|%';
  end if;
end $$;

notify pgrst, 'reload schema';
