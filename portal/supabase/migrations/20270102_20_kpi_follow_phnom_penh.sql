-- SQL 20 (Regional, 2 Jan 2027): the KPI table of Regional follows Phnom Penh (as SQL 110-117 and 127 of Phnom Penh).
--   1. Item ID per KPI task.   2. Points valid from a date: days before 1 January 2027 keep their old points.   3. Whole Outlet tasks.
--   4. All tasks except Back Office are deleted and replaced by the 66 Phnom Penh tasks with the Phnom Penh points (a copy is kept).
--      Back Office tasks (MV_HO_...) and the Distance bonus setting are not changed.
--   5. KPI grade targets: A 1,900, B 1,520, C and D 1,368 a month; months before January 2027 keep their old targets.
-- No record of any staff member is changed. Run the whole file once in the Regional SQL Editor: if anything is not as expected, it stops
-- and nothing is changed. Undo: 20270102_20_kpi_follow_phnom_penh_undo.sql
begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';
do $chk$
begin
  if to_regprocedure('app.kpi_event_adjust_me(text,date,date)') is null or to_regprocedure('app.kpi_hist_sig()') is null
     or not exists (select 1 from public.kpi_point_rules where code like 'MV\_HO\_REG\_%') then
    raise exception 'SQL 20: this is not the Regional database. Nothing was changed.';
  end if;
  if to_regclass('app.kpi_rules_before_20') is not null then raise exception 'SQL 20 was run before. Nothing was changed.'; end if;
end $chk$;

-- a copy of the KPI table and the targets before this file (used by the undo file)
create table app.kpi_rules_before_20 as select * from public.kpi_point_rules;
create table app.kpi_settings_before_20 as select * from public.kpi_settings;
alter table app.kpi_rules_before_20 enable row level security;
alter table app.kpi_settings_before_20 enable row level security;
revoke all on app.kpi_rules_before_20, app.kpi_settings_before_20 from public, anon, authenticated;

-- 1. Item ID ------------------------------------------------------------------------------------------------------------
alter table public.kpi_point_rules add column if not exists item_id text;
comment on column public.kpi_point_rules.item_id is 'Free Item ID typed by Admin HQ in the KPI Point Matrix; display only';

-- Typing an Item ID must not mark the KPI figures as changed: the trigger now watches every column except item_id.
create or replace trigger kpi_data_changed after insert or delete or update of code, category, sub_category, description, points, points_regional, unit, active, is_system, sort_order, updated_by, updated_at, item_group
  on public.kpi_point_rules for each statement execute function app.kpi_data_changed();

create or replace function public.kpi_item_id_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id text := left(nullif(btrim(regexp_replace(coalesce(p->>'item_id', ''), '\s+', ' ', 'g')), ''), 40);
  v_old text;
  r public.kpi_point_rules;
begin
  if not coalesce(app.is_admin(), false) then
    raise exception 'Only Admin HQ can change KPI point rules.' using errcode = '42501';
  end if;
  select * into r from public.kpi_point_rules where code = p->>'code' for update;
  if not found then raise exception 'This KPI item was not found. Refresh the page.' using errcode = '22023'; end if;
  if r.item_id is distinct from v_id then
    v_old := r.item_id;
    update public.kpi_point_rules set item_id = v_id where code = r.code returning * into r;
    insert into public.audit_logs (title, detail, action, target, branch_id)
    values ('KPI Item ID Updated', r.code || ' (' || r.sub_category || '): ' || coalesce(v_old, 'empty') || ' → ' || coalesce(v_id, 'empty'), 'KPI_ITEM_ID_SAVE', r.code, '100');
  end if;
  return to_jsonb(r);
end $$;
revoke all on function public.kpi_item_id_save(jsonb) from public, anon;
grant execute on function public.kpi_item_id_save(jsonb) to authenticated;

-- 2. Points valid from a date --------------------------------------------------------------------------------------------
alter table public.kpi_point_rules add column if not exists points_history jsonb;
comment on column public.kpi_point_rules.points_history is '(SQL 20) points of earlier days: [{"until": first day of the new points, "points": old points}]';

-- the points of every active task on a day
create or replace function app.kpi_points_map_on(p_regional boolean, p_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(r.code, coalesce(h.p, case when p_regional then coalesce(r.points_regional, r.points) else r.points end)), '{}'::jsonb)
    from public.kpi_point_rules r
    left join lateral (select case when p_regional then coalesce((e->>'points_regional')::numeric, (e->>'points')::numeric) else (e->>'points')::numeric end as p
                         from jsonb_array_elements(r.points_history) e
                        where (e->>'until')::date > p_day order by (e->>'until')::date limit 1) h on true
   where r.active
$$;

-- periods with the same points: from a up to (not including) b; dl = old minus current points of the tasks that changed
create or replace function app.kpi_point_spans() returns table(a date, b date, m jsonb, mr jsonb, dl jsonb)
language sql stable security definer rows 2 set search_path = '' as $$
  with e as (select distinct (x->>'until')::date as d from public.kpi_point_rules r cross join lateral jsonb_array_elements(r.points_history) x
             union select date '-infinity' union select date 'infinity'),
  s as (select e.d as a, lead(e.d) over (order by e.d) as b from e),
  c as materialized (select app.kpi_points_map(true) as m)
  select s.a, s.b, app.kpi_points_map_on(false, s.a), o.m,
         (select coalesce(jsonb_object_agg(k.key, (k.value)::numeric - (c.m->>k.key)::numeric), '{}'::jsonb) from jsonb_each_text(o.m) k where (k.value)::numeric <> (c.m->>k.key)::numeric)
    from s cross join c cross join lateral (select app.kpi_points_map_on(true, s.a) as m) o
   where s.b is not null
$$;

-- "pd" of one list of raw counts, all from days with the same older points
create or replace function app.kpi_row_pd(j jsonb, dl jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k.c, round(k.n * (dl->>k.c)::numeric, 2)), '{}'::jsonb) from (
    select x.c, (j->>x.f)::numeric as n from (values ('pos_install', 'POS_INSTALL'), ('pos_replace', 'POS_REPLACE'), ('pos_battery', 'POS_BATTERY'),
        ('sb_install', 'SB_INSTALL'), ('sb_replace', 'SB_REPLACE'), ('sb_maint', 'SB_MAINT'), ('sb_return', 'SB_RETURN'), ('khqr_install', 'KHQR_INSTALL'),
        ('khqr_replace', 'KHQR_REPLACE'), ('khqr_materials', 'KHQR_MATERIAL'), ('cc_primary', 'CC_PRIMARY'), ('cc_supp', 'CC_SUPP')) x(f, c)
    union all select 'KHQR_PRINT_LAMINATE', coalesce((j->>'khqr_install')::numeric, 0) + coalesce((j->>'khqr_replace')::numeric, 0)
    union all select e.key, e.value::numeric from jsonb_each_text(coalesce(j->'extra', '{}'::jsonb)) e) k
   where k.n <> 0 and dl ? k.c
$$;

-- adds "pd" to the staff list of a period; a period with older and newer points: the older days are counted on their own
create or replace function app.kpi_staff_pd(p_staff jsonb, p_since date, p_until date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s record; v_a date; v_b date; v_sub jsonb; v_pd jsonb := '{}'::jsonb; v_to date := coalesce(p_until, (now() at time zone 'Asia/Phnom_Penh')::date);
begin
  for s in select * from app.kpi_point_spans() x where x.dl <> '{}'::jsonb and x.a <= v_to and x.b > coalesce(p_since, date '-infinity') loop
    v_a := case when s.a = '-infinity' then p_since else greatest(s.a, p_since) end;
    v_b := least(s.b - 1, v_to);
    if v_a is not distinct from p_since and v_b = v_to then
      return (select coalesce(jsonb_agg(case when q.pd = '{}'::jsonb then t.e else t.e || jsonb_build_object('pd', q.pd) end order by t.o), '[]'::jsonb)
                from jsonb_array_elements(p_staff) with ordinality t(e, o) cross join lateral (select app.kpi_row_pd(t.e, s.dl) as pd) q);
    end if;
    v_sub := app.kpi_dashboard_staff_only(v_a, v_b);
    select coalesce(jsonb_object_agg(z.sid, z.pd), '{}'::jsonb) into v_pd from (
      select y.sid, jsonb_object_agg(y.k, y.v) as pd from (
        select w.sid, w.k, sum(w.v) as v from (
          select t.e->>'staff_id' as sid, d.key as k, d.value::numeric as v from jsonb_array_elements(v_sub) t(e) cross join lateral jsonb_each_text(coalesce(t.e->'pd', '{}'::jsonb)) d
          union all select o.key, d.key, d.value::numeric from jsonb_each(v_pd) o cross join lateral jsonb_each_text(o.value) d) w group by 1, 2) y group by 1) z;
  end loop;
  if v_pd = '{}'::jsonb then return p_staff; end if;
  return (select coalesce(jsonb_agg(case when v_pd ? (t.e->>'staff_id') then t.e || jsonb_build_object('pd', v_pd->(t.e->>'staff_id')) else t.e end order by t.o), '[]'::jsonb)
            from jsonb_array_elements(p_staff) with ordinality t(e, o));
end $$;

-- My KPI / Team KPI of the app: older days use their own rules. A KHQR entry of those days = its points with Print & Laminate.
create or replace function app.kpi_me_rules(p_rules jsonb, p_from date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select p_rules || coalesce((
    select jsonb_agg(r.e || jsonb_build_object('code', (r.e->>'code') || '~' || to_char(s.b, 'YYYYMMDD'), 'points',
             (s.mr->>(r.e->>'code'))::numeric + case when r.e->>'code' in ('KHQR_INSTALL', 'KHQR_REPLACE') then coalesce((s.mr->>'KHQR_PRINT_LAMINATE')::numeric, 0) else 0 end))
      from app.kpi_point_spans() s cross join lateral jsonb_array_elements(p_rules) r(e)
     where s.dl <> '{}'::jsonb and s.b > p_from and s.mr ? (r.e->>'code') and r.e->>'code' <> 'KHQR_PRINT_LAMINATE'
       and (s.dl ? (r.e->>'code') or (r.e->>'code' in ('KHQR_INSTALL', 'KHQR_REPLACE') and s.dl ?| array['KHQR_INSTALL', 'KHQR_REPLACE', 'KHQR_PRINT_LAMINATE']))), '[]'::jsonb)
$$;

create or replace function app.kpi_me_days(p_days jsonb, p_from date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as materialized (select x.a, x.b, '~' || to_char(x.b, 'YYYYMMDD') as u,
                                 x.dl || case when x.dl ?| array['KHQR_INSTALL', 'KHQR_REPLACE', 'KHQR_PRINT_LAMINATE'] then '{"KHQR_INSTALL": 0, "KHQR_REPLACE": 0}'::jsonb else '{}'::jsonb end as dl
                            from app.kpi_point_spans() x where x.dl <> '{}'::jsonb and x.b > p_from)
  select case when not exists (select 1 from s) then p_days else (
    select coalesce(jsonb_agg(case when s.u is null or t.e->'row' = '{}'::jsonb then t.e else jsonb_build_object('day', t.e->'day', 'row',
             (t.e->'row') || coalesce(b.zero, '{}'::jsonb) || jsonb_build_object('extra', coalesce(x.extra, '{}'::jsonb) || coalesce(b.moved, '{}'::jsonb))) end order by t.o), '[]'::jsonb)
      from jsonb_array_elements(p_days) with ordinality t(e, o)
      left join s on (t.e->>'day')::date >= s.a and (t.e->>'day')::date < s.b
      left join lateral (select jsonb_object_agg(f.f, 0) as zero, jsonb_object_agg(f.c || s.u, t.e->'row'->f.f) as moved
          from (values ('pos_install', 'POS_INSTALL'), ('pos_replace', 'POS_REPLACE'), ('pos_battery', 'POS_BATTERY'), ('sb_install', 'SB_INSTALL'), ('sb_replace', 'SB_REPLACE'),
                       ('sb_maint', 'SB_MAINT'), ('sb_return', 'SB_RETURN'), ('khqr_install', 'KHQR_INSTALL'), ('khqr_replace', 'KHQR_REPLACE'), ('cc_primary', 'CC_PRIMARY'), ('cc_supp', 'CC_SUPP')) f(f, c)
         where s.dl ? f.c and coalesce((t.e->'row'->>f.f)::int, 0) <> 0) b on true
      left join lateral (select jsonb_object_agg(k.key || case when s.dl ? k.key then s.u else '' end, k.value) as extra from jsonb_each(coalesce(t.e->'row'->'extra', '{}'::jsonb)) k) x on true) end
$$;

revoke all on function app.kpi_points_map_on(boolean, date) from public, anon, authenticated;
revoke all on function app.kpi_point_spans() from public, anon, authenticated;
revoke all on function app.kpi_row_pd(jsonb, jsonb) from public, anon, authenticated;
revoke all on function app.kpi_staff_pd(jsonb, date, date) from public, anon, authenticated;
revoke all on function app.kpi_me_rules(jsonb, date) from public, anon, authenticated;
revoke all on function app.kpi_me_days(jsonb, date) from public, anon, authenticated;


-- 3. Whole Outlet ---------------------------------------------------------------------------------------------------------
create table if not exists app.kpi_outlet_marks (
  event_id bigint primary key,
  mark text not null check (mark in ('ALL', 'SAME'))      -- ALL: counts as the whole outlet; SAME: already counted by another record
);
alter table app.kpi_outlet_marks enable row level security;
revoke all on app.kpi_outlet_marks from public, anon, authenticated;

create or replace function app.kpi_outlet_recount(p_staff text, p_day date) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  if p_staff is null or p_day is null or p_day < date '2027-01-01' then return; end if;
  with recursive k as materialized (
    select fe.id, fe.source_record_id rec, coalesce(fe.recorded_at, fe.received_at) ts, nullif(fe.mid, '') mid, nullif(btrim(fe.serial), '') ser,
           fe.latitude la, fe.longitude lo, nullif(left(lower(regexp_replace(coalesce(fe.terminal_name, ''), '[[:space:][:punct:]]', '', 'g')), 8), '') nm,
           app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, null) code
      from public.field_events fe
     where fe.staff_id = p_staff and fe.kind in ('POS_MAINT', 'MAINT', 'SB_MAINT', 'POS_INACTIVE') and fe.status in ('APPROVED', 'PENDING')
       and coalesce(fe.recorded_at, fe.received_at) >= (p_day::timestamp at time zone 'Asia/Phnom_Penh')
       and coalesce(fe.recorded_at, fe.received_at) < ((p_day + 1)::timestamp at time zone 'Asia/Phnom_Penh')
  ), c as materialized (select * from k where code in ('POS_OP_INSPECT', 'SB_OP_INSPECT', 'SB_MAINTENANCE', 'POS_INACTIVE')
  ), e as materialized (
    select a.id a, b.id b
      from c a join c b on a.code = b.code and a.id <> b.id
      cross join lateral (select 111320 * sqrt(power(a.la - b.la, 2) + power((a.lo - b.lo) * 0.98, 2)) m) d
     where a.rec = b.rec or a.mid = b.mid
        or (left(a.mid, 13) = left(b.mid, 13) and coalesce(d.m, 0) <= 300)
        or (a.nm = b.nm and d.m <= 50)
  ), r as (select id, id root from c union select r.id, e.b from r join e on e.a = r.root
  ), g as (select id, min(root) root from r group by id
  ), n as (select g.root, count(distinct c.mid) > 1 or count(distinct c.ser) > 1 many, (array_agg(c.id order by c.ts, c.id))[1] first_id
             from g join c using (id) group by g.root
  ), w as materialized (
    select g.id, case when g.id <> n.first_id then 'SAME' when n.many then 'ALL' end mark from g join n using (root)
  ), x as (
    delete from app.kpi_outlet_marks m using public.field_events fe
     where fe.id = m.event_id and fe.staff_id = p_staff
       and coalesce(fe.recorded_at, fe.received_at) >= (p_day::timestamp at time zone 'Asia/Phnom_Penh')
       and coalesce(fe.recorded_at, fe.received_at) < ((p_day + 1)::timestamp at time zone 'Asia/Phnom_Penh')
       and not exists (select 1 from w where w.id = m.event_id and w.mark is not null)
  )
  insert into app.kpi_outlet_marks as m (event_id, mark) select w.id, w.mark from w where w.mark is not null
  on conflict (event_id) do update set mark = excluded.mark where m.mark <> excluded.mark;
end $f$;

create or replace function app.kpi_outlet_changed() returns trigger
language plpgsql security definer set search_path = '' as $f$
declare d0 date; d1 date;
begin
  begin      -- a submit must never fail because of the KPI count
    if tg_op <> 'INSERT' then d0 := (coalesce(old.recorded_at, old.received_at) at time zone 'Asia/Phnom_Penh')::date; end if;
    if tg_op <> 'DELETE' then d1 := (coalesce(new.recorded_at, new.received_at) at time zone 'Asia/Phnom_Penh')::date; end if;
    if tg_op = 'DELETE' then delete from app.kpi_outlet_marks where event_id = old.id; end if;
    if tg_op = 'UPDATE' and (old.staff_id, d0) is distinct from (new.staff_id, d1) then delete from app.kpi_outlet_marks where event_id = old.id; end if;
    if tg_op <> 'DELETE' then perform app.kpi_outlet_recount(new.staff_id, d1); end if;
    if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (old.staff_id, d0) is distinct from (new.staff_id, d1)) then perform app.kpi_outlet_recount(old.staff_id, d0); end if;
  exception when others then raise warning 'kpi_outlet: %', sqlerrm;
  end;
  return null;
end $f$;
revoke all on function app.kpi_outlet_recount(text, date) from public, anon, authenticated;
revoke all on function app.kpi_outlet_changed() from public, anon, authenticated;

drop trigger if exists kpi_outlet_ins on public.field_events;
create trigger kpi_outlet_ins after insert on public.field_events for each row
  when (new.kind in ('POS_MAINT', 'MAINT', 'SB_MAINT', 'POS_INACTIVE')) execute function app.kpi_outlet_changed();
drop trigger if exists kpi_outlet_upd on public.field_events;
create trigger kpi_outlet_upd after update on public.field_events for each row
  when ((new.kind in ('POS_MAINT', 'MAINT', 'SB_MAINT', 'POS_INACTIVE') or old.kind in ('POS_MAINT', 'MAINT', 'SB_MAINT', 'POS_INACTIVE'))
    and (old.kind, old.device_type, old.status, old.staff_id, old.recorded_at, old.mid, old.serial, old.terminal_name, old.latitude, old.longitude, old.source_record_id, old.payload, old.remarks)
        is distinct from (new.kind, new.device_type, new.status, new.staff_id, new.recorded_at, new.mid, new.serial, new.terminal_name, new.latitude, new.longitude, new.source_record_id, new.payload, new.remarks))
  execute function app.kpi_outlet_changed();
drop trigger if exists kpi_outlet_del on public.field_events;
create trigger kpi_outlet_del after delete on public.field_events for each row
  when (old.kind in ('POS_MAINT', 'MAINT', 'SB_MAINT', 'POS_INACTIVE')) execute function app.kpi_outlet_changed();

-- the functions that count points: each text must be there exactly as often as expected, or nothing is changed
create or replace function pg_temp.swap(f text, d text, a text, b text, n int default 1) returns text language plpgsql as $f$
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> n then raise exception 'SQL 20: % is not as expected (%). Nothing was changed.', f, left(a, 70); end if;
  return replace(d, a, b);
end $f$;
do $do$
declare d text; f text;
begin
  if position('kpi_point_spans' in pg_get_functiondef('app.kpi_event_adjust_me(text,date,date)'::regprocedure)) > 0 then return; end if;   -- already done (run again after an undo)
  f := 'app.kpi_event_adjust_me(text,date,date)'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  d := pg_temp.swap(f, d, 'select app.kpi_points_map(false) as m, app.kpi_points_map(true) as mr, app.kpi_regional_set() as regs',
                          'select s.a, s.b, s.m, s.mr, app.kpi_regional_set() as regs from app.kpi_point_spans() s   -- (SQL 20) the points of that day');
  d := pg_temp.swap(f, d, 'from rec r cross join pm', 'from rec r join pm on r.d >= pm.a and r.d < pm.b');
  d := pg_temp.swap(f, d, 'from ke_rec k cross join pm', 'from ke_rec k join pm on k.d >= pm.a and k.d < pm.b');
  d := pg_temp.swap(f, d, 'fe.payload', 'fe.pl', 4);
  d := regexp_replace(d, 'from public\.field_events fe(\s+where fe\.staff_id = w\.staff_id and fe\.status in)',
                         E'from (select f.*, km.mark, case when km.mark = ''ALL'' then f.payload || ''{"kpi_outlet": 1}''::jsonb else f.payload end as pl\n                  from public.field_events f left join app.kpi_outlet_marks km on km.event_id = f.id) fe   -- (SQL 20) whole outlet\\1');
  d := pg_temp.swap(f, d, 'where fe.staff_id = w.staff_id and fe.status in', 'where fe.mark is distinct from ''SAME'' and fe.staff_id = w.staff_id and fe.status in');
  if position('kpi_outlet_marks km' in d) = 0 then raise exception 'SQL 20: % was not changed. Nothing was changed.', f; end if;
  execute d;

  f := 'app.kpi_event_points_cat(timestamptz,timestamptz,text[])'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  d := regexp_replace(d, 'from app\.kpi_event_points_cat_rm\(p_from, p_to, .*app\.kpi_regional_set\(\)\) e',
    $x$from app.kpi_point_spans() s   -- (SQL 20) the points of that day
    cross join lateral app.kpi_event_points_cat_rm(greatest(p_from, s.a::timestamp at time zone 'Asia/Phnom_Penh'), least(p_to, s.b::timestamp at time zone 'Asia/Phnom_Penh'),
                                                   coalesce(p_staff, '{}'::text[]), s.m, s.mr, app.kpi_regional_set()) e$x$);
  if position('kpi_point_spans' in d) = 0 then raise exception 'SQL 20: % was not changed. Nothing was changed.', f; end if;
  execute d;

  f := 'app.kpi_dashboard_staff_only(date,date)'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  execute pg_temp.swap(f, d, E'\n  return v_staff;', E'\n  return app.kpi_staff_pd(v_staff, p_since, p_until);   -- (SQL 20) the points of older days');

  f := 'public.mv_kpi_me(jsonb)'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  d := pg_temp.swap(f, d, '''rules'', (select coalesce(jsonb_agg(jsonb_build_object(', '''rules'', app.kpi_me_rules((select coalesce(jsonb_agg(jsonb_build_object(');
  d := pg_temp.swap(f, d, 'from jsonb_array_elements(coalesce(v_month->''rules'', ''[]''::jsonb)) r),', 'from jsonb_array_elements(coalesce(v_month->''rules'', ''[]''::jsonb)) r), v_today - 6),   -- (SQL 20) older days: their own points');
  execute pg_temp.swap(f, d, '''days'', v_days)', '''days'', app.kpi_me_days(v_days, v_today - 6))');

  f := 'app.kpi_hist_sig()'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  execute pg_temp.swap(f, d, 'coalesce(r.points_regional::text, ''''), '','' order by r.code)', 'coalesce(r.points_regional::text, '''') || ''|'' || coalesce(r.points_history::text, ''''), '','' order by r.code)');

  f := 'app.kpi_dashboard_summary_compute(date,date)'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  d := pg_temp.swap(f, d, 'cross join (select app.kpi_points_map(false) as m0, app.kpi_points_map(true) as m1, app.kpi_regional_set() as regs offset 0) rpm cross join lateral',
                          'join (select s.a, s.b, s.m as m0, s.mr as m1, app.kpi_regional_set() as regs from spans s offset 0) rpm on ev.d >= rpm.a and ev.d < rpm.b cross join lateral');
  d := pg_temp.swap(f, d, '  ev_5m as materialized (', $x$  spans as materialized (select * from app.kpi_point_spans()),
  -- (SQL 20) the points of older days: the difference to the current points, per day, staff member and KPI task
  pd_ev as materialized (
    select ev.d, ev.staff_id, k.c, sum(k.n * (s.dl->>k.c)::numeric) as v
      from spans s join ev on ev.d >= s.a and ev.d < s.b
      cross join lateral (values ('POS_INSTALL', ev.pos_install), ('POS_REPLACE', ev.pos_replace), ('POS_BATTERY', ev.pos_battery), ('SB_INSTALL', ev.sb_install), ('SB_REPLACE', ev.sb_replace),
        ('SB_MAINT', ev.sb_maint), ('SB_RETURN', ev.sb_return), ('KHQR_INSTALL', ev.khqr_install), ('KHQR_REPLACE', ev.khqr_replace), ('KHQR_MATERIAL', ev.khqr_materials),
        ('KHQR_PRINT_LAMINATE', ev.khqr_install + ev.khqr_replace), ('CC_PRIMARY', ev.cc_primary), ('CC_SUPP', ev.cc_supp), (ev.act_code, ev.extra_cnt)) k(c, n)
     where s.dl <> '{}'::jsonb and k.n <> 0 and s.dl ? k.c
     group by 1, 2, 3
  ),
  pd_daily as (select p, jsonb_build_object('pd', jsonb_object_agg(c, v)) as pd from (select d::text as p, c, sum(v) as v from pd_ev where d >= v_today - 89 group by 1, 2) q group by 1),
  pd_weekly as (select p, jsonb_build_object('pd', jsonb_object_agg(c, v)) as pd from (select date_trunc('week', d::timestamp)::date::text as p, c, sum(v) as v from pd_ev group by 1, 2) q group by 1),
  pd_monthly as (select p, jsonb_build_object('pd', jsonb_object_agg(c, v)) as pd from (select to_char(d, 'YYYY-MM') as p, c, sum(v) as v from pd_ev group by 1, 2) q group by 1),
  pd_quarterly as (select p, jsonb_build_object('pd', jsonb_object_agg(c, v)) as pd from (select to_char(date_trunc('quarter', d::timestamp)::date, 'YYYY-"Q"Q') as p, c, sum(v) as v from pd_ev group by 1, 2) q group by 1),
  pd_ms as (select m, staff_id, jsonb_build_object('pd', jsonb_object_agg(c, v)) as pd from (select to_char(d, 'YYYY-MM') as m, staff_id, c, sum(v) as v from pd_ev where d >= v_from5m group by 1, 2, 3) q group by 1, 2),
  ev_5m as materialized ($x$);
  d := pg_temp.swap(f, d, '(to_jsonb(a) || jsonb_build_object(''extra''', '(to_jsonb(a) || coalesce(px.pd, ''{}''::jsonb) || jsonb_build_object(''extra''', 5);
  d := pg_temp.swap(f, d, 'left join aj_daily aj on aj.p = a.period', 'left join aj_daily aj on aj.p = a.period left join pd_daily px on px.p = a.period');
  d := pg_temp.swap(f, d, 'left join aj_weekly aj on aj.p = a.period', 'left join aj_weekly aj on aj.p = a.period left join pd_weekly px on px.p = a.period');
  d := pg_temp.swap(f, d, 'left join aj_monthly aj on aj.p = a.period', 'left join aj_monthly aj on aj.p = a.period left join pd_monthly px on px.p = a.period');
  d := pg_temp.swap(f, d, 'left join aj_quarterly aj on aj.p = a.period', 'left join aj_quarterly aj on aj.p = a.period left join pd_quarterly px on px.p = a.period');
  execute pg_temp.swap(f, d, 'left join aj_ms aj on aj.m = a.month and aj.staff_id = a.staff_id', 'left join aj_ms aj on aj.m = a.month and aj.staff_id = a.staff_id left join pd_ms px on px.m = a.month and px.staff_id = a.staff_id');

  f := 'app.kpi_field_code(text,text,text,jsonb,text,jsonb)'; d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
  d := regexp_replace(d, '\n  select case\n', $x$
  select case
    when p_payload ? 'kpi_outlet' and (p_on is null or p_on ? (app.kpi_field_code(p_kind, p_device, p_rec, p_payload - 'kpi_outlet', p_remarks, p_on) || '_ALL'))   -- (SQL 20) whole outlet
      then app.kpi_field_code(p_kind, p_device, p_rec, p_payload - 'kpi_outlet', p_remarks, p_on) || '_ALL'
$x$);
  if position('kpi_outlet' in d) = 0 then raise exception 'SQL 20: % was not changed. Nothing was changed.', f; end if;
  execute d;

  f := 'app.kpi_field_events'; d := rtrim(pg_get_viewdef(f::regclass, true), '; ');
  d := regexp_replace(d, '\mCASE\M', E'CASE\n            WHEN (( SELECT km.mark FROM app.kpi_outlet_marks km WHERE km.event_id = fe.id)) = ''SAME''::text AND (status = ANY (ARRAY[''APPROVED''::text, ''PENDING''::text])) THEN ''SAME_OUTLET''::text');
  d := pg_temp.swap(f, d, E'\n    payload,', E'\n    CASE WHEN (( SELECT km.mark FROM app.kpi_outlet_marks km WHERE km.event_id = fe.id)) = ''ALL''::text THEN payload || ''{"kpi_outlet": 1}''::jsonb ELSE payload END AS payload,');
  execute 'create or replace view app.kpi_field_events as ' || d;
end $do$;

-- 4. The KPI table --------------------------------------------------------------------------------------------------------
create temp table pp_rules on commit drop as
  select * from (values
    ('POS_INSTALL', 'POS Terminal', 'POS New Installation', 'Installation & Training', 20, 'per submission', 10, true, 'Set up POS Installation and training and provide POS terminal usage Instructions for registered merchants.'),
    ('POS_INTEGRATED', 'POS Terminal', 'Integrated Installation', 'Installation & Training', 25, 'per submission', 11, true, 'Set up POS Installation and training and link EDC POS with the merchant''s point of sale system.'),
    ('POS_REPLACE', 'POS Terminal', 'POS Replacement', 'Replacement & Training', 20, 'per submission', 20, true, 'Re-set up POS Installation and provide refreshment training to the merchant.'),
    ('KHQR_PRINT_LAMINATE', 'KHQR', 'KHQR Print & Laminate', 'QR Printing/Laminate', 2, 'per submission', 23, true, 'Printed the QR /Used laminator to laminate QR, puch the hole material and tap on material'),
    ('POS_BATTERY', 'POS Terminal', 'POS Battery Replacement', 'Maintenance & Support', 8, 'per battery', 30, true, 'Process replacement POS Terminal Battery for merchant.'),
    ('POS_MAINT', 'POS Terminal', 'POS Operational Support', 'Maintenance & Support', 8, 'per visit', 32, true, 'Onsite support merchant to solve POS Terminal operational issues and guide on correct usage.'),
    ('POS_OP_INSPECT', 'POS Terminal', 'POS Terminal Inspection', 'Maintenance & Support', 8, 'per terminal', 33, true, 'Onsite fix issue, provide paper, update version, connectivity checks and performance testing. (count by terminal)'),
    ('POS_OP_INSPECT_ALL', 'POS Terminal', 'POS Terminal Inspection - Whole Outlet', 'Maintenance & Support', 10, 'per outlet', 33, true, 'Onsite fix issue, provide paper, update version, connectivity checks and performance testing. (count by outlet)'),
    ('POS_OP_TRAIN', 'POS Terminal', 'POS Refreshment Training', 'Installation & Training', 20, 'per submission', 34, true, 'Provide refreshment training about POS Terminal products and knowledge to merchants.'),
    ('POS_OP_PAPER', 'POS Terminal', 'Request Paper Roll', 'Maintenance & Support', 8, 'per visit', 35, true, 'Deliver POS paper roll to merchant upon request.'),
    ('POS_OP_ADD_MAT', 'POS Terminal', 'Request Add Material', 'Maintenance & Support', 8, 'per visit', 36, true, 'Process: replace new POS terminal materials included testing, quick guide and set up for merchants.'),
    ('POS_OP_RET_MAT', 'POS Terminal', 'Request Return Materials', 'Maintenance & Support', 8, 'per visit', 37, true, 'Process return POS Terminal materials from merchant.'),
    ('POS_OP_CONFIG', 'POS Terminal', 'POS Configuration', 'Configuration & Set Up', 4, 'per terminal', 38, true, 'Process POS configuration, push app and complete set up before installing for merchant.'),
    ('POS_INACTIVE', 'POS Terminal', 'POS In-Active Maintenance', 'Maintenance & Support', 8, 'per terminal', 39, true, 'On-site POS In-active Maintenance Project. (count by terminal)'),
    ('POS_INACTIVE_ALL', 'POS Terminal', 'POS In-Active Maintenance - Whole Outlet', 'Maintenance & Support', 10, 'per outlet', 39, true, 'On-site POS In-active Maintenance Project. (count by outlet)'),
    ('POS_RETURN', 'POS Terminal', 'POS Return & Terminate', 'Return & Termination', 10, 'per terminal', 40, true, 'Process POS terminal return or terminate from merchant.'),
    ('SB_INSTALL', 'Sound Box', 'Sound Box New Installation', 'Installation & Training', 20, 'per submission', 40, true, 'Set up SB Installation and training and provide SB terminal usage Instructions for registered merchants.'),
    ('MV_POS_OFFLINE_COUNT', 'POS Terminal', 'POS Offline Count', 'Maintenance & Support', 5, 'per terminal', 44, false, 'Onsite/remote fix POS Terminal flagged as offline more than 60 minutes in POS Mobile URL.'),
    ('SB_REPLACE', 'Sound Box', 'Sound Box Replacement', 'Replacement & Training', 20, 'per submission', 50, true, 'Re-set up Sound Box Installation and provide refreshment training to the merchant.'),
    ('SB_MAINT', 'Sound Box', 'Sound Box Operational Support', 'Maintenance & Support', 8, 'per visit', 60, true, 'Onsite support merchant to solve Sound Box operational issues and guide on correct usage.'),
    ('SB_OP_INSPECT', 'Sound Box', 'SB Inspection', 'Maintenance & Support', 8, 'per unit', 61, true, 'Onsite fix issue, provide paper, update version, connectivity checks and performance testing. (count by terminal)'),
    ('SB_OP_INSPECT_ALL', 'Sound Box', 'SB Inspection - Whole Outlet', 'Maintenance & Support', 10, 'per outlet', 61, true, 'Onsite fix issue, provide paper, update version, connectivity checks and performance testing. (count by outlet)'),
    ('SB_OP_TRAIN', 'Sound Box', 'SB Refresh Training', 'Refresh Training', 20, 'per submission', 62, true, 'Provide refreshment training about Sound Box products and knowledge to merchants.'),
    ('SB_OP_BATTERY', 'Sound Box', 'Battery Replacement', 'Maintenance & Support', 8, 'per battery', 63, true, 'Process replacement Sound Box Battery for merchant.'),
    ('SB_OP_ADD_MAT', 'Sound Box', 'Add Material', 'Maintenance & Support', 8, 'per visit', 64, true, 'Process add Sound Box material for merchant.'),
    ('SB_OP_REP_MAT', 'Sound Box', 'Replace Material', 'Maintenance & Support', 8, 'per visit', 64, true, 'Process replace Sound Box material for merchant.'),
    ('SB_OP_RET_MAT', 'Sound Box', 'Returns Material', 'Maintenance & Support', 8, 'per visit', 65, true, 'Process return Sound Box material for merchant.'),
    ('SB_OP_CONFIG', 'Sound Box', 'SB Configuration', 'Configuration & Set Up', 4, 'per unit', 66, true, 'Process Sound Box configuration, push app and complete set up before installing for merchant.'),
    ('SB_RETURN', 'Sound Box', 'Sound Box Return & Terminate', 'Return & Termination', 8, 'per unit', 70, true, 'Process SB terminal return or terminate from merchant.'),
    ('KHQR_INSTALL', 'KHQR', 'KHQR New Installation', 'Installation & Training', 4, 'per merchant', 80, true, 'Process Install KHQR Materials for merchant including test transaction, quick guide, sign acknowledgement checklist, tap acceptance logo and update status in MMP.'),
    ('KHQR_REPLACE', 'KHQR', 'KHQR Replacement', 'Replacement & Training', 4, 'per merchant', 90, true, 'Process Replace KHQR Materials for merchant including test transaction, quick guide, sign acknowledgement checklist, tap acceptance logo and update status in MMP.'),
    ('CC_PRIMARY', 'Credit Card', 'Primary Credit Card Onboarded', 'Onboarding', 50, 'per submission', 110, true, 'Completed convince and process signed all related docs with merchant to apply Credit Card.'),
    ('CC_SUPP', 'Credit Card', 'Supplementary Card Onboarded', 'Onboarding', 10, 'per submission', 120, true, 'Process Add Supplement Card For Merchant.'),
    ('CC_ONBOARD_FAIL', 'Credit Card', 'Credit Card Onboarding Failed', 'Onboarding', 10, 'per application', 125, true, 'Appointed with merchant to introduce merchant to apply credit card, but merchant not interest in any reasons. (Reference: Take photo)'),
    ('MV_ACCOUNT_OPENING', 'Merchant Visit', 'Account Opening', 'Onboarding', 10, 'per visit', 131, true, 'Onboard/process open Instant account for customer/merchant.'),
    ('MV_QR_MERCHANT_ONBOARDING', 'Merchant Visit', 'QR Merchant Onboarding', 'Onboarding', 10, 'per visit', 132, true, 'Guide merchant to download Merchant and register & request KHQR Materials via merchant app.'),
    ('MV_REFERRAL_LOAN', 'Merchant Visit', 'Referral Loan', 'Loan Referral', 10, 'per submission', 132, false, 'On-site check with merchant with loan referral to branch.'),
    ('MV_DECLINED_CASH_ONLY_NO_QR', 'Merchant Visit', 'Declined – Cash Only (No QR)', 'Merchant Visit', 2, 'per visit', 133, true, 'Visit merchant to introduce KHQR, but merchant declined and accepts cash only (no QR).'),
    ('MV_KHQR_ISSUE', 'Merchant Visit', 'KHQR Issue', 'Merchant Visit', 2, 'per visit', 134, true, 'Onsite check and fix KHQR issue for merchant.'),
    ('MV_MOBILE_PHONE_SUPPORT', 'Merchant Visit', 'Mobile Phone Support', 'Merchant Visit', 2, 'per visit', 135, true, 'Support merchant with mobile phone issues related to using Mobile Phone.'),
    ('MV_OTHER_BANK_S_PROMO', 'Merchant Visit', 'Other Bank''s Promo', 'Merchant Visit', 2, 'per visit', 136, true, 'Visit merchant to check and report other banks'' promotions at the merchant''s location.'),
    ('MV_KHQR_IN_GOOD_CONDITION', 'Merchant Visit', 'KHQR in Good Condition', 'Merchant Visit', 2, 'per visit', 137, true, 'Visit merchant to check KHQR materials and confirm they are in good condition and working properly.'),
    ('MV_KEY_MERCHANT_VISIT', 'Merchant Visit', 'Key Merchant Visit', 'Merchant Visit', 10, 'per visit', 138, true, 'Make strong relationship with merchant and ensure merchant use our bank product'),
    ('MV_DELIVERY_MERCHANT_CREDIT_CARD', 'Credit Card', 'Delivery Merchant Credit Card', 'Delivery', 5, 'per delivery', 139, true, e'1- Merchant support staff go to collect VB credit card from Customer Service Department.\n2- Prepare delivery VB credit card to address Merchant\n3- Let merchant activate VB Credit cared\n4- Bring back card acceptance form to Customer Service Department.'),
    ('MV_PAYSOUND_ALERT_TELEGRAM', 'Merchant Visit', 'PaySound / Alert Telegram', 'Merchant Visit', 2, 'per visit', 139, true, 'Support merchant to set up or fix PaySound / Telegram payment alert.'),
    ('MV_ON_SITE_ATM_LOCATION', 'Merchant Visit', 'On-site ATM Location', 'ATM Support', 5, 'per visit', 140, true, 'Onsite visit to check and support ATM location.'),
    ('MV_BRING_DOCUMENT_TO_MERCHANT', 'Merchant Visit', 'Bring Document to Merchant', 'Delivery', 5, 'per visit', 141, true, 'Deliver bank documents to merchant.'),
    ('MV_MARKET_COVERAGE', 'Merchant Visit', 'Market Coverage', 'Merchant Visit', 2, 'per visit', 142, true, 'Visit merchants in the assigned area to expand and maintain market coverage.'),
    ('MV_REVIEW_GIANT_QR', 'Merchant Visit', 'Review Giant QR', 'Merchant Visit', 4, 'per visit', 143, true, 'Onsite review giant QR condition and placement at the merchant''s location.'),
    ('MV_GASOLINE_KHQR_LOGO', 'Merchant Visit', 'Gasoline KHQR Logo', 'Merchant Visit', 4, 'per visit', 144, true, 'Onsite check KHQR logo at gasoline station merchant.'),
    ('MV_PAYWAY_INSPECTION', 'Merchant Visit', 'Payway Inspection', 'Inspection', 10, 'per visit', 145, true, 'Onsite inspect PayWay service at merchant, including checking that payment works properly.'),
    ('MV_QR_REFRESHMENT', 'Merchant Visit', 'QR Refreshment', 'Merchant Visit', 2, 'per visit', 147, true, 'On-site spot check KHQR at merchant''s premise.'),
    ('MV_BOOTH_EVENT_FULL_DAY', 'Merchant Visit', 'Booth Event - Full Day', 'Booth Event', 120, 'per booth', 148, true, 'Staff Standby Booth Event For a Full Day. (The staff will take the actual KPI Point Incase the Actual KPI Over the Default)'),
    ('MV_BOOTH_EVENT_HALF_DAY', 'Merchant Visit', 'Booth Event - Half Day', 'Booth Event', 60, 'per booth', 149, true, 'Staff Standby Booth Event For a Half Day. (The staff will take the actual KPI Point Incase the Actual KPI Over the Default)'),
    ('MV_STANDBY_VIP_FULL_DAY', 'Merchant Visit', 'Standby VIP - Full Day', 'Standby VIP', 120, 'per standby', 150, true, 'Staff standby to provide general support for merchant (POS/SB/KHQR) for a full day.'),
    ('MV_STANDBY_VIP_HALF_DAY', 'Merchant Visit', 'Standby VIP - Half Day', 'Standby VIP', 60, 'per standby', 151, true, 'Staff standby to provide general support for merchant (POS/SB/KHQR) for a half day.'),
    ('MV_ADD_DUAL_CCY', 'Merchant Visit', 'Add Dual CCY', 'Configuration & Set Up', 4, 'per visit', 152, true, 'Introduce merchant to add dual currency and re-active Merchant App or Merchant Lite.'),
    ('MV_QR_API_INSPECTION', 'Merchant Visit', 'QR API Inspection', 'Inspection', 8, 'per visit', 153, true, 'Onsite inspect QR API at merchant, including checking that QR payment works properly.'),
    ('MV_GIANT_QR_INSTALLATION', 'Merchant Visit', 'Giant QR Installation', 'Installation & Training', 5, 'per visit', 154, true, 'Deliver and install the giant QR code at the merchant''s location.'),
    ('MV_KYC', 'Merchant Visit', 'KYC', 'Merchant Visit', 4, 'per KYC', 155, true, 'Process KYC for merchant during KHQR installation.'),
    ('MV_KHQR_FOLLOW_UP_CALL', 'KHQR', 'KHQR Follow-up Call', 'Remote Call', 2, 'per call', 156, true, 'Call merchant to follow up on KHQR usage and support needs. (Count when call or recall is answered)'),
    ('MV_KHQR_CALL_NOT_SUCCESS', 'KHQR', 'KHQR Follow-up Call - Not Success', 'Remote Call', 0, 'per call', 157, true, 'Call merchant to follow up on KHQR, but merchant did not answer. (Call is counted, but no KPI points)'),
    ('MV_RETURN_TERMINATE_QR', 'Merchant Visit', 'Return & Terminate QR', 'Return & Termination', 4, 'per visit', 171, false, 'Process terminate KHQR with merchant included issuing checklist and destoy materials.'),
    ('SB_MAINTENANCE', 'Sound Box', 'Sound Box Maintenance', 'Maintenance & Support', 8, 'per unit', 181, false, 'On-site Sound Box In-active Maintenance Project. (count by terminal)'),
    ('SB_MAINTENANCE_ALL', 'Sound Box', 'Sound Box Maintenance - Whole Outlet', 'Maintenance & Support', 10, 'per outlet', 181, false, 'On-site Sound Box In-active Maintenance Project. (count by outlet)'),
    ('TL_BRANCHES', 'Other', 'Zone-Lead Monitoring', 'Zone Monitoring', 5, 'per branch', 200, true, e'1. Monitor and track team members KPIs and reports.\n2. Monitor subordinates to ensure all POS/SB tasks, new QR requests, in-active maintenance, and daily updates are completed in a timely manner.\n3. General support team about POS/QR operation.')
  ) t(code, category, sub_category, item_group, points, unit, sort_order, is_system, description);

-- tasks that are not in the Phnom Penh list: deleted, with a copy in the list of removed tasks
insert into app.kpi_rule_dismissed (code, sub_category, category, deleted_by, rule)
  select r.code, r.sub_category, r.category, 'SQL 20', to_jsonb(r) from public.kpi_point_rules r
   where r.code not like 'MV\_HO\_%' and r.code not like '%\_FAR\_BONUS' and not exists (select 1 from pp_rules p where p.code = r.code)
  on conflict (code) do nothing;
delete from public.kpi_point_rules r
 where r.code not like 'MV\_HO\_%' and r.code not like '%\_FAR\_BONUS';
insert into public.kpi_point_rules (code, category, sub_category, item_group, points, points_regional, unit, active, is_system, sort_order, description, points_history, updated_by, updated_at)
  select p.code, p.category, p.sub_category, p.item_group, p.points, p.points, p.unit, true, p.is_system, p.sort_order, p.description,
         jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('until', '2027-01-01',   -- the points of the days before 1 January 2027
           'points', case when b.active then b.points else 0 end, 'points_regional', case when b.active then coalesce(b.points_regional, b.points) end))), 'SQL 20', now()
    from pp_rules p left join app.kpi_rules_before_20 b on b.code = p.code;
insert into public.audit_logs (title, detail, branch_id, action, target, status)
  select 'KPI Rule Updated', r.code || ' (' || r.sub_category || ') → ' || r.points || ' pts from 1 January 2027', '100', 'KPI_RULE_SAVE', r.code, 'Success'
    from public.kpi_point_rules r join pp_rules p on p.code = r.code;

-- 5. KPI grade targets -----------------------------------------------------------------------------------------------------
alter table public.kpi_settings add column if not exists targets_history jsonb;
comment on column public.kpi_settings.targets_history is '(SQL 20) targets of earlier months: [{"until": first day of the new targets, "targets": the old targets}]';
do $tgt$
declare s public.kpi_settings; g jsonb; v jsonb := '[]'::jsonb; n record;
begin
  select * into s from public.kpi_settings where id = 1 for update;
  if s.reg_grades is null or jsonb_typeof(s.reg_grades->'grades') <> 'array' or jsonb_array_length(s.reg_grades->'grades') <> 4 then
    raise exception 'SQL 20: the KPI grades are not as expected. Nothing was changed.';
  end if;
  for g in select * from jsonb_array_elements(s.reg_grades->'grades') loop
    select * into n from (values ('A', 100, 500, 1900, 5700), ('B', 80, 400, 1520, 4560), ('C', 72, 360, 1368, 4104), ('D', 72, 360, 1368, 4104)) x(id, d, w, m, q) where x.id = g->>'id';
    if n.id is null then raise exception 'SQL 20: the KPI grades are not as expected. Nothing was changed.'; end if;
    v := v || jsonb_build_array(g || jsonb_build_object('staff_daily_target', n.d, 'staff_weekly_target', n.w, 'staff_monthly_target', n.m, 'staff_quarterly_target', n.q));
  end loop;
  select * into n from jsonb_to_record((select e from jsonb_array_elements(v) e where e->>'id' = coalesce(s.reg_grades->>'default', 'A')))
    x(staff_daily_target numeric, staff_weekly_target numeric, staff_monthly_target numeric, staff_quarterly_target numeric);
  update public.kpi_settings set
    targets_history = jsonb_build_array(jsonb_build_object('until', '2027-01-01', 'targets', to_jsonb(s) - 'updated_by' - 'updated_at' - 'id' - 'targets_history')),
    reg_grades = s.reg_grades || jsonb_build_object('grades', v),
    staff_daily_target = n.staff_daily_target, staff_weekly_target = n.staff_weekly_target, staff_monthly_target = n.staff_monthly_target, staff_quarterly_target = n.staff_quarterly_target,
    reg_staff_daily_target = n.staff_daily_target, reg_staff_weekly_target = n.staff_weekly_target, reg_staff_monthly_target = n.staff_monthly_target, reg_staff_quarterly_target = n.staff_quarterly_target,
    branch_daily_target = n.staff_daily_target * 5, branch_weekly_target = n.staff_weekly_target * 5, branch_monthly_target = n.staff_monthly_target * 5, branch_quarterly_target = n.staff_quarterly_target * 5,
    reg_branch_daily_target = n.staff_daily_target * 5, reg_branch_weekly_target = n.staff_weekly_target * 5, reg_branch_monthly_target = n.staff_monthly_target * 5, reg_branch_quarterly_target = n.staff_quarterly_target * 5,
    updated_by = 'SQL 20', updated_at = now()
   where id = 1;
  insert into public.audit_logs (title, detail, action, target, branch_id)
    values ('KPI Regional Grades Updated', 'From January 2027: A 1,900 · B 1,520 · C 1,368 · D 1,368 points a month', 'KPI_REGIONAL_GRADES_SAVE', 'KPI_SETTINGS', '100');
end $tgt$;

-- whole outlet: the records of January so far; then every KPI figure is worked out again
select app.kpi_outlet_recount(x.staff_id, x.d) from (select distinct staff_id, (coalesce(recorded_at, received_at) at time zone 'Asia/Phnom_Penh')::date d from public.field_events
  where coalesce(recorded_at, received_at) >= timestamptz '2027-01-01 00:00+07' and kind in ('POS_MAINT', 'MAINT', 'SB_MAINT', 'POS_INACTIVE')) x;
select app.kpi_cache_reset();
update app.page_copy set built_at = 'epoch';

do $end$
declare a int; b int;
begin
  select count(*) filter (where r.code not like 'MV\_HO\_%' and r.code not like '%\_FAR\_BONUS'), count(*) filter (where r.code like 'MV\_HO\_%') into a, b from public.kpi_point_rules r;
  if a <> 66 or b <> (select count(*) from app.kpi_rules_before_20 o where o.code like 'MV\_HO\_%')
     or exists (select 1 from app.kpi_rules_before_20 o join public.kpi_point_rules r using (code) where (o.code like 'MV\_HO\_%' or o.code like '%\_FAR\_BONUS')
                 and (to_jsonb(r) - 'item_id' - 'points_history') is distinct from (to_jsonb(o) - 'item_id' - 'points_history')) then
    raise exception 'SQL 20: the final check failed. Nothing was changed.';
  end if;
end $end$;
commit;

-- the result
select (select count(*) from public.kpi_point_rules where code not like 'MV\_HO\_%' and code not like '%\_FAR\_BONUS') as phnom_penh_tasks,
       (select count(*) from public.kpi_point_rules where code like 'MV\_HO\_%') as regional_back_office_tasks,
       (select coalesce(string_agg(d.rule->>'sub_category', ', '), 'none') from app.kpi_rule_dismissed d where d.deleted_by = 'SQL 20') as other_tasks_removed;
