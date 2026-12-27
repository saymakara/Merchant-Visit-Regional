-- SQL 14 (Regional, 27 Dec 2026): KPI pages, Performance Report and Distance bonus open faster. Same rules, points and figures.
--  1. app.kpi_ev_raw and app.record_distances: the task code of a visit activity is worked out once per activity, not once per
--     record; the distance is calculated in the query itself, not by a function call per record
--  2. Booth Event / Standby VIP points: one calculation (app.kpi_event_adjust_me) that reads each person's days through the indexes
--  3. Performance Report: one pass over the records, more working memory, and the last result at once (perf_page)
--  4. saved KPI copies: the oldest copy is renewed first
--  5. the three record tables are tidied a little and often, instead of rarely and much
-- The file compares the figures before and after its own change, and cancels itself completely if one is different.
-- No record, point rule or access right is changed. Can be run again.
-- Undo: see the end of the file.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '110s';

do $before$
declare v_fc jsonb;
begin
  if to_regprocedure('app.kpi_event_adjust_me(text,date,date)') is not null then return; end if;     -- already done
  if md5(replace(pg_get_functiondef('app.kpi_event_adjust_v2(date,date)'::regprocedure), chr(13), '')) <> 'f1c449981ed605aa0c2556bec59ad016' then
    raise exception 'SQL 14: the booth calculation is not as expected. Nothing was changed.';
  end if;
  select coalesce(jsonb_object_agg(r.code, true), '{}'::jsonb) into v_fc from public.kpi_point_rules r where r.active;
  create temp table sql14_ev  on commit drop as select * from app.kpi_ev_raw(now() - interval '60 days', now() - interval '10 minutes', v_fc);
  create temp table sql14_rd  on commit drop as select * from app.record_distances(now() - interval '60 days', now() - interval '10 minutes');
  create temp table sql14_adj on commit drop as select * from app.kpi_event_adjust_v2('2026-10-01', '2026-12-31');
  create temp table sql14_pc  on commit drop as select * from app.perf_counts(now() - interval '60 days', now() - interval '10 minutes', null);
end $before$;

-- 1. patched in place; stops if a text is not the one this was written for
do $patch$
declare e record; f regprocedure; v_def text; v_last regprocedure;
begin
  for e in select * from (values
      (1, 'app.kpi_ev_raw(timestamptz,timestamptz,jsonb)', $x$        else app.kpi_visit_code(m.activity, m.answers)
$x$, $x$        when m.activity not in ('Booth Event', 'Standby VIP Merchant') then vc.code      -- (SQL 14) only these two read the answers
        else app.kpi_visit_code(m.activity, m.answers)
$x$),
      (2, 'app.kpi_ev_raw(timestamptz,timestamptz,jsonb)', $x$    from public.mv_visits m
$x$, $x$    from public.mv_visits m
    left join (select a.activity, app.kpi_visit_code(a.activity, null) as code      -- (SQL 14) once per activity
                 from (select distinct v.activity from public.mv_visits v
                        where v.submitted_at >= p_from and (p_to is null or v.submitted_at < p_to)) a) vc on vc.activity = m.activity
$x$),
      (3, 'app.record_distances(timestamptz,timestamptz,text[])', $x$    select app.kpi_visit_base(m.activity, m.answers, m.remarks), m.submitted_at$x$,
          $x$    select case when vc.code is null then app.kpi_visit_base(m.activity, m.answers, m.remarks) else vc.code end, m.submitted_at$x$),
      (4, 'app.record_distances(timestamptz,timestamptz,text[])', $x$      from public.mv_visits m
$x$, $x$      from public.mv_visits m left join vc on vc.activity = m.activity
$x$),
      (5, 'app.record_distances(timestamptz,timestamptz,text[])', $x$  ), src as (
$x$, $x$  ), vc as materialized (                            -- (SQL 14) once per activity; the ones that read the answers stay per record
    select a.activity, app.kpi_visit_base(a.activity, null, null) as code
      from (select distinct v.activity from public.mv_visits v where v.submitted_at >= p_from and (p_to is null or v.submitted_at < p_to)) a
     where a.activity !~* 'request|operational|material|battery' and a.activity not in ('Booth Event', 'Standby VIP Merchant')
  ), src as materialized (
$x$),
      (6, 'app.record_distances(timestamptz,timestamptz,text[])', $x$app.km_between(b.lat, b.lng, s.lat, s.lng)$x$,
          $x$round((12742 * asin(least(1, sqrt(power(sin(radians(s.lat - b.lat) / 2), 2)      -- (SQL 14) as app.km_between
           + cos(radians(b.lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - b.lng) / 2), 2)))))::numeric, 2)$x$)
    ) t(o, fn, a, b) order by o
  loop
    f := e.fn::regprocedure;
    if f is distinct from v_last then
      if v_def is not null then execute v_def; end if;
      v_def := replace(pg_get_functiondef(f), chr(13), ''); v_last := f;
      if position('(SQL 14)' in v_def) > 0 then v_def := null; end if;
    end if;
    continue when v_def is null;
    if (length(v_def) - length(replace(v_def, e.a, ''))) / length(e.a) <> 1 then
      raise exception 'SQL 14: % is not as expected (part %). Nothing was changed.', e.fn, e.o;
    end if;
    v_def := replace(v_def, e.a, e.b);
  end loop;
  if v_def is not null then execute v_def; end if;
end $patch$;

-- 2.
create or replace function app.kpi_event_adjust_me(p_sid text, p_from date, p_to date)
returns table(d date, staff_id text, adj numeric, adj_booth numeric, bo_pos numeric, bo_sb numeric, bo_khqr numeric, bo_cc numeric, bo_mv numeric, st_pos numeric, st_sb numeric, st_khqr numeric, st_cc numeric)
language sql stable security definer set search_path to '' set work_mem to '8MB' as $function$
  /* (SQL 14) the one booth / standby calculation. p_sid = one staff member (My KPI); null = everybody (the portal, through
     app.kpi_event_adjust_v2). Keep its point rules in step with app.kpi_event_points_cat_rm. */
  with cfg as materialized (
    select s.booth_mode, s.standby_mode, s.half_day_weight, coalesce(s.install_per_submission, true) as ips from public.kpi_event_settings s where s.id = 1
    union all
    select 'shared', 'higher', 0.5, true where not exists (select 1 from public.kpi_event_settings s where s.id = 1)
  ), pm as materialized (
    select app.kpi_points_map(false) as m, app.kpi_points_map(true) as mr, app.kpi_regional_set() as regs
  ), all_ev as materialized (
    select v.id, (v.submitted_at at time zone 'Asia/Phnom_Penh')::date as d, trim(v.staff_id) as staff_id,
           case when v.activity = 'Booth Event' then 'B' else 'S' end as typ,
           app.kpi_visit_code(v.activity, v.answers) as code,
           upper(btrim(coalesce(v.answers->>'Booth Tag', ''))) as tag,
           regexp_match(coalesce(v.answers->>'Booth Hours', v.answers->>'VIP Hours', ''), '(\d{1,2})[:.](\d{2})\D+(\d{1,2})[:.](\d{2})') as hm,
           (v.submitted_at at time zone 'Asia/Phnom_Penh') as local_ts
      from public.mv_visits v
     where v.activity in ('Booth Event', 'Standby VIP Merchant') and coalesce(trim(v.staff_id), '') <> ''
       and v.submitted_at >= (p_from::timestamp at time zone 'Asia/Phnom_Penh')
       and v.submitted_at < ((p_to + 1)::timestamp at time zone 'Asia/Phnom_Penh')
  ), need as materialized (                                  -- this staff member's days, and who shares the booth tag that day
    select distinct o.d, o.staff_id from all_ev o where o.staff_id = trim(p_sid)
    union
    select a.d, a.staff_id from all_ev o join all_ev a on a.d = o.d and a.typ = 'B' and a.tag = o.tag
     where o.staff_id = trim(p_sid) and o.typ = 'B' and o.tag <> ''
  ), rec as (                                                -- every entry of those people on those days (the day's rules need them all)
    select a.* from all_ev a
     where p_sid is null or (a.d, a.staff_id) in (select n.d, n.staff_id from need n)
  ), r2 as (
    select r.*, r.code like '%!_HALF!_DAY' escape '!' as half,
           ((case when pm.regs ? r.staff_id then pm.mr else pm.m end)->>r.code)::numeric as dflt,
           case when r.hm is not null and r.hm[1]::int < 24 and r.hm[3]::int <= 24 and r.hm[2]::int < 60 and r.hm[4]::int < 60
                     and (r.hm[3]::int * 60 + r.hm[4]::int) > (r.hm[1]::int * 60 + r.hm[2]::int)
                then r.hm[1]::int * 60 + r.hm[2]::int end as h_from,
           case when r.hm is not null and r.hm[1]::int < 24 and r.hm[3]::int <= 24 and r.hm[2]::int < 60 and r.hm[4]::int < 60
                     and (r.hm[3]::int * 60 + r.hm[4]::int) > (r.hm[1]::int * 60 + r.hm[2]::int)
                then r.hm[3]::int * 60 + r.hm[4]::int end as h_to
      from rec r cross join pm
  ), r3 as (
    select r.*,
           ((r.d::timestamp + make_interval(mins => case when not r.half then 0 when r.h_from is not null then r.h_from
                                                         when r.local_ts::time < time '12:00' then 0 else 720 end))
             at time zone 'Asia/Phnom_Penh') as ws,
           ((r.d::timestamp + make_interval(mins => case when not r.half then 1440 when r.h_to is not null then r.h_to
                                                         when r.local_ts::time < time '12:00' then 720 else 1440 end))
             at time zone 'Asia/Phnom_Penh') as we
      from r2 r cross join cfg s
     where r.dflt is not null
       and ((r.typ = 'B' and s.booth_mode <> 'fixed') or (r.typ = 'S' and s.standby_mode <> 'fixed'))
  ), ke_rec as materialized (
    select distinct on (r.staff_id, r.d, r.typ, r.ws, r.we) r.*
      from r3 r
     where not (r.typ = 'S' and exists (select 1 from r3 b where b.typ = 'B' and b.staff_id = r.staff_id and b.d = r.d))
       and not (r.half and exists (select 1 from r3 f where not f.half and f.typ = r.typ and f.staff_id = r.staff_id and f.d = r.d))
     order by r.staff_id, r.d, r.typ, r.ws, r.we, r.id desc
  ), who as materialized (
    select distinct k.d, k.staff_id, (k.d::timestamp at time zone 'Asia/Phnom_Penh') as t0, ((k.d + 1)::timestamp at time zone 'Asia/Phnom_Penh') as t1,
           case when pm.regs ? k.staff_id then pm.mr else pm.m end as m
      from ke_rec k cross join pm
  ), ev as materialized (
    select w.staff_id, x.ts, x.pts, x.cat
      from who w cross join cfg s
      cross join lateral (
        select coalesce(fe.recorded_at, fe.received_at) as ts,
          (case
             when coalesce(fe.device_type, 'POS Terminal') <> 'Sound Box' and fe.kind = 'INSTALL' then coalesce((w.m->>'POS_INSTALL')::numeric, 0)
             when coalesce(fe.device_type, 'POS Terminal') <> 'Sound Box' and fe.kind = 'REPLACE' then coalesce((w.m->>'POS_REPLACE')::numeric, 0)
             when coalesce(fe.device_type, 'POS Terminal') <> 'Sound Box' and fe.kind = 'BATTERY' then coalesce((w.m->>'POS_BATTERY')::numeric, 0)
             when fe.device_type = 'Sound Box' and fe.kind = 'INSTALL' then coalesce((w.m->>'SB_INSTALL')::numeric, 0)
             when fe.device_type = 'Sound Box' and fe.kind = 'REPLACE' then coalesce((w.m->>'SB_REPLACE')::numeric, 0)
             when fe.device_type = 'Sound Box' and fe.kind = 'SB_MAINT' and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, w.m) = 'SB_MAINT' then coalesce((w.m->>'SB_MAINT')::numeric, 0)
             when fe.device_type = 'Sound Box' and fe.kind = 'SB_RETURN' then coalesce((w.m->>'SB_RETURN')::numeric, 0)
             else 0 end)
          + coalesce((w.m->>(
            case when fe.kind not in ('INSTALL', 'REPLACE', 'BATTERY', 'SB_RETURN')
                  and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, w.m) <> 'SB_MAINT'
                 then app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, w.m) end))::numeric, 0) as pts,
          case when fe.device_type = 'Sound Box' then 'SB' else 'POS' end as cat
          from public.field_events fe
         where fe.staff_id = w.staff_id and fe.status in ('APPROVED', 'PENDING')
           and ((fe.recorded_at >= w.t0 and fe.recorded_at < w.t1) or (fe.recorded_at is null and fe.received_at >= w.t0 and fe.received_at < w.t1))
           -- one submission counts once (as the view app.kpi_field_events: its first unit)
           and not (s.ips and fe.kind in ('INSTALL', 'REPLACE') and exists (
             select 1 from public.field_events o
              where o.source_record_id = fe.source_record_id and o.kind = fe.kind
                and coalesce(o.device_type, 'POS Terminal') = coalesce(fe.device_type, 'POS Terminal')
                and o.status in ('APPROVED', 'PENDING') and (o.unit_no, o.id) < (fe.unit_no, fe.id)))
        union all
        select q.submitted_at,
          (case when q.activity = 'NEW_INSTALLATION' then coalesce((w.m->>'KHQR_INSTALL')::numeric, 0) + coalesce((w.m->>'KHQR_PRINT_LAMINATE')::numeric, 0)
                when q.activity = 'QR_REPLACEMENT' then coalesce((w.m->>'KHQR_REPLACE')::numeric, 0) + coalesce((w.m->>'KHQR_PRINT_LAMINATE')::numeric, 0)
                else 0 end)
          + coalesce(q.qr_count, 0) * coalesce((w.m->>'KHQR_MATERIAL')::numeric, 0)
          + case when (q.activity = 'SUBMITTED' or q.status = 'FAILED_ATTEMPT') then coalesce((w.m->>'KHQR_ONBOARD_FAIL')::numeric, 0) else 0 end, 'KHQR'
          from app.qr_entries_all q
         where q.staff_id = w.staff_id and q.submitted_at >= w.t0 and q.submitted_at < w.t1
        union all
        select c.submitted_at,
          (case when c.review_status in ('CONFIRMED', 'PENDING') and c.request_type <> 'Add Supplementary Only' and c.card_status = 'Onboarded Successfully'
                then coalesce((w.m->>'CC_PRIMARY')::numeric, 0) else 0 end)
          + (case when c.review_status in ('CONFIRMED', 'PENDING') then coalesce(jsonb_array_length(c.supplementary), 0) * coalesce((w.m->>'CC_SUPP')::numeric, 0) else 0 end)
          + (case when (c.card_status = 'Onboarding Failed' or c.review_status = 'NO_REVIEW') then coalesce((w.m->>'CC_ONBOARD_FAIL')::numeric, 0) else 0 end), 'CC'
          from public.cc_entries c
         where c.staff_id = w.staff_id and c.submitted_at >= w.t0 and c.submitted_at < w.t1
           and (c.review_status in ('CONFIRMED', 'PENDING') or c.card_status = 'Onboarding Failed' or c.review_status = 'NO_REVIEW')
        union all
        select v.submitted_at, coalesce((w.m->>k.code)::numeric, 0),
          coalesce((select case r.category when 'POS Terminal' then 'POS' when 'Sound Box' then 'SB' when 'KHQR' then 'KHQR'
                                           when 'Credit Card' then 'CC' end from public.kpi_point_rules r where r.code = k.code), 'MV')
          from public.mv_visits v
          cross join lateral (select app.kpi_mv_rule_code(v.activity, v.answers, v.remarks) as code) k
         where v.staff_id = w.staff_id and v.submitted_at >= w.t0 and v.submitted_at < w.t1
           and v.activity not in ('Booth Event', 'Standby VIP Merchant')
      ) x
     where x.pts <> 0
  ), own as materialized (                                   -- each entry with the points earned inside its hours
    select k.id, k.d, k.staff_id, k.typ, k.tag, k.half, k.ws, k.we, k.dflt, coalesce(sum(e.pts), 0) as own_in,
           coalesce(sum(e.pts) filter (where e.cat = 'POS'), 0) as o_pos, coalesce(sum(e.pts) filter (where e.cat = 'SB'), 0) as o_sb,
           coalesce(sum(e.pts) filter (where e.cat = 'KHQR'), 0) as o_khqr, coalesce(sum(e.pts) filter (where e.cat = 'CC'), 0) as o_cc,
           coalesce(sum(e.pts) filter (where e.cat = 'MV'), 0) as o_mv
      from ke_rec k left join ev e on e.staff_id = k.staff_id and e.ts >= k.ws and e.ts < k.we
     group by k.id, k.d, k.staff_id, k.typ, k.tag, k.half, k.ws, k.we, k.dflt
  ), team as (                                               -- the booth's total and its full / half days, once per booth tag and day
    select o.*,
           sum(o.own_in) filter (where o.typ = 'B') over w as t_own,
           sum(case when o.half then s.half_day_weight else 1 end) filter (where o.typ = 'B') over w as t_days
      from own o cross join cfg s
    window w as (partition by o.d, o.tag)
  ), shared as materialized (
    select k.*,
      case
        when k.typ = 'B' and s.booth_mode = 'shared' and k.tag <> '' and not k.half then k.t_own / nullif(k.t_days, 0)
        when k.typ = 'B' and s.booth_mode = 'shared' and k.tag <> '' and k.half then
          (select coalesce(sum((select coalesce(sum(e.pts), 0) from ev e where e.staff_id = k2.staff_id
                                 and e.ts >= greatest(k.ws, k2.ws) and e.ts < least(k.we, k2.we))), 0) / nullif(count(*), 0)
             from ke_rec k2
            where k2.typ = 'B' and k2.d = k.d and k2.tag = k.tag and k2.ws < k.we and k2.we > k.ws)
        else null
      end as share
      from team k cross join cfg s
     where p_sid is null or k.staff_id = trim(p_sid)
  ), fin as (
    select k.d, k.staff_id, k.typ, k.dflt, k.own_in, k.o_pos, k.o_sb, k.o_khqr, k.o_cc, k.o_mv,
           greatest(k.dflt, coalesce(k.share, k.own_in)) as total
      from shared k
  )
  select f.d, f.staff_id,
         round(sum(f.total - f.dflt - f.own_in), 2) as adj,
         round(coalesce(sum(f.total - f.dflt - f.own_in) filter (where f.typ = 'B'), 0), 2) as adj_booth,
         round(coalesce(sum(f.o_pos) filter (where f.typ = 'B'), 0), 2) as bo_pos,
         round(coalesce(sum(f.o_sb) filter (where f.typ = 'B'), 0), 2) as bo_sb,
         round(coalesce(sum(f.o_khqr) filter (where f.typ = 'B'), 0), 2) as bo_khqr,
         round(coalesce(sum(f.o_cc) filter (where f.typ = 'B'), 0), 2) as bo_cc,
         round(coalesce(sum(f.o_mv) filter (where f.typ = 'B'), 0), 2) as bo_mv,
         round(coalesce(sum(f.o_pos) filter (where f.typ = 'S'), 0), 2) as st_pos,
         round(coalesce(sum(f.o_sb) filter (where f.typ = 'S'), 0), 2) as st_sb,
         round(coalesce(sum(f.o_khqr) filter (where f.typ = 'S'), 0), 2) as st_khqr,
         round(coalesce(sum(f.o_cc) filter (where f.typ = 'S'), 0), 2) as st_cc
    from fin f
   group by f.d, f.staff_id
  having round(sum(f.total - f.dflt - f.own_in), 2) <> 0
      or round(coalesce(sum(f.total - f.dflt - f.own_in) filter (where f.typ = 'B'), 0), 2) <> 0
      or round(coalesce(sum(f.own_in) filter (where f.typ = 'B'), 0), 2) <> 0
      or round(coalesce(sum(f.own_in) filter (where f.typ = 'S'), 0), 2) <> 0;
$function$;

create or replace function app.kpi_event_adjust_v2(p_from date, p_to date)
returns table(d date, staff_id text, adj numeric, adj_booth numeric, bo_pos numeric, bo_sb numeric, bo_khqr numeric, bo_cc numeric, bo_mv numeric, st_pos numeric, st_sb numeric, st_khqr numeric, st_cc numeric)
language sql security definer set search_path to '' as $function$
  -- (SQL 14) the calculation lives in one place: app.kpi_event_adjust_me (null = every staff member)
  select x.d, x.staff_id, x.adj, x.adj_booth, x.bo_pos, x.bo_sb, x.bo_khqr, x.bo_cc, x.bo_mv, x.st_pos, x.st_sb, x.st_khqr, x.st_cc
    from app.kpi_event_adjust_me(null, p_from, p_to) x;
$function$;
revoke all on function app.kpi_event_adjust_me(text, date, date) from public, anon, authenticated;
revoke all on function app.kpi_event_adjust_v2(date, date) from public, anon, authenticated;

-- 3.
alter function app.perf_counts(timestamptz, timestamptz, text[]) set enable_incremental_sort to off;
alter function app.perf_counts(timestamptz, timestamptz, text[]) set enable_indexscan to off;      -- whole pages, each read once
alter function app.perf_counts(timestamptz, timestamptz, text[]) set enable_sort to off;
alter function app.perf_counts(timestamptz, timestamptz, text[]) set work_mem to '16MB';
alter function public.perf_report(jsonb) set work_mem to '16MB';
alter function public.perf_hours(jsonb) set work_mem to '16MB';

-- the last result of each view (a copy only: it can be emptied at any time)
create unlogged table if not exists app.page_copy (k text primary key, built_at timestamptz not null, result jsonb not null);
alter table app.page_copy enable row level security;
revoke all on app.page_copy from public, anon, authenticated;

create or replace function app.page_copy_save(p_key text, p_at timestamptz, p_result jsonb) returns void
 language sql security definer set search_path to ''
as $$
  delete from app.page_copy c where c.built_at < now() - interval '4 days';      -- 4 days: over a weekend
  insert into app.page_copy as c (k, built_at, result) values (p_key, p_at, p_result)
  on conflict (k) do update set built_at = excluded.built_at, result = excluded.result where excluded.built_at > c.built_at;
$$;
revoke all on function app.page_copy_save(text, timestamptz, jsonb) from public, anon, authenticated;

-- p = the perf_report filters + "quick": true (the last copy, if there is one) + "prev": the same view on earlier days, newest first.
-- Answer: { age: seconds, r: the report }
create or replace function public.perf_page(p jsonb) returns jsonb
 language plpgsql security definer set search_path to '' set statement_timeout to '30s'
as $function$
declare a jsonb := p - 'quick' - 'prev'; v_key text := 'PERF|' || md5((p - 'quick' - 'prev')::text); v_at timestamptz := clock_timestamp(); v_r jsonb;
begin
  if not coalesce(app.is_admin(), false) then
    raise exception 'Only an Admin can open the Performance Report.' using errcode = '42501';
  end if;
  if coalesce((p->>'quick')::boolean, false) then
    select jsonb_build_object('age', greatest(0, round(extract(epoch from v_at - c.built_at))), 'r', c.result) into v_r
      from (select v_key k, 0::bigint o
            union all
            select 'PERF|' || md5(x.j::text), x.o
              from jsonb_array_elements(case when jsonb_typeof(p->'prev') = 'array' then p->'prev' else '[]'::jsonb end) with ordinality x(j, o)
             where x.o <= 3) w
      join app.page_copy c on c.k = w.k
     order by w.o limit 1;
    if v_r is not null then return v_r; end if;
  end if;
  v_r := public.perf_report(a);
  perform app.page_copy_save(v_key, v_at, v_r);
  return jsonb_build_object('age', 0, 'r', v_r);
end $function$;

revoke all on function public.perf_page(jsonb) from public, anon;
grant execute on function public.perf_page(jsonb) to authenticated, service_role;

-- 4.
do $warm$
declare
  v_def text := replace(pg_get_functiondef('app.kpi_warm_run()'::regprocedure), chr(13), '');
  v_old text := 'order by min(x.pri), max(x.last_at) desc';
  v_new text := 'order by (select c.built_at from app.kpi_summary_cache c   -- (SQL 14) the oldest copy first'
    || E'\n               where c.k = coalesce(x.since::text, ''-'') || ''|'' || coalesce(x.until::text, ''-'') || ''|'' || v_today::text) nulls first,'
    || E'\n             min(x.pri), max(x.last_at) desc';
begin
  if position('(SQL 14)' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'SQL 14: app.kpi_warm_run is not as expected. Nothing was changed.';
  end if;
  execute replace(v_def, v_old, v_new);
end $warm$;

-- 5.
alter table public.field_events set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_threshold = 100,
  autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_vacuum_insert_threshold = 200);
alter table public.mv_visits set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_threshold = 100,
  autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_vacuum_insert_threshold = 200);
alter table public.qr_installations set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_threshold = 100,
  autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_vacuum_insert_threshold = 500);

-- self-check: every figure must be exactly what it was, or the whole file is cancelled
do $after$
declare v_fc jsonb; n bigint;
begin
  if to_regclass('pg_temp.sql14_ev') is null then return; end if;
  select coalesce(jsonb_object_agg(r.code, true), '{}'::jsonb) into v_fc from public.kpi_point_rules r where r.active;
  create temp table sql14_ev2  on commit drop as select * from app.kpi_ev_raw(now() - interval '60 days', now() - interval '10 minutes', v_fc);
  create temp table sql14_rd2  on commit drop as select * from app.record_distances(now() - interval '60 days', now() - interval '10 minutes');
  create temp table sql14_adj2 on commit drop as select * from app.kpi_event_adjust_v2('2026-10-01', '2026-12-31');
  create temp table sql14_pc2  on commit drop as select * from app.perf_counts(now() - interval '60 days', now() - interval '10 minutes', null);
  select (select count(*) from ((table pg_temp.sql14_ev except all table pg_temp.sql14_ev2) union all (table pg_temp.sql14_ev2 except all table pg_temp.sql14_ev)) z)
       + (select count(*) from ((table pg_temp.sql14_rd except all table pg_temp.sql14_rd2) union all (table pg_temp.sql14_rd2 except all table pg_temp.sql14_rd)) z)
       + (select count(*) from ((table pg_temp.sql14_adj except all table pg_temp.sql14_adj2) union all (table pg_temp.sql14_adj2 except all table pg_temp.sql14_adj)) z)
       + (select count(*) from ((table pg_temp.sql14_pc except all table pg_temp.sql14_pc2) union all (table pg_temp.sql14_pc2 except all table pg_temp.sql14_pc)) z) into n;
  if n > 0 then raise exception 'SQL 14: % figures differ. Nothing was changed.', n; end if;
end $after$;
commit;
notify pgrst, 'reload schema';

-- Undo: 1, 2 and 4: run the definitions of 11 and earlier again (kpi_ev_raw, record_distances, kpi_event_adjust_v2, kpi_warm_run).
--       3: alter function app.perf_counts(timestamptz, timestamptz, text[]) reset enable_incremental_sort;  (also enable_indexscan, enable_sort, work_mem);
--          the portal uses perf_report by itself when perf_page is missing.
--       5: alter table ... reset (autovacuum_vacuum_scale_factor, autovacuum_vacuum_threshold,
--          autovacuum_vacuum_insert_scale_factor, autovacuum_vacuum_insert_threshold);
