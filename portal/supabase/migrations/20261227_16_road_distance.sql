-- SQL 16 (Regional, 27 Dec 2026): "Distance from branch" and the KPI distance bonus follow the road.
-- The Merchant Visit Regional app (4.16.37) asks Google for the road distance in the background and keeps it here, one answer per
-- branch and place (about 100 m), so the same place is never asked twice. Until the answer is known the straight line is used, as before.
--   1. table app.road_km (private)             2. public.mv_road_sync: the app saves answers and gets the next places (service key only)
--   3. the KPI bonus (app.record_distances), the "20 km or more" filter (public.branch_km) and the lists (public.branch_road_km) use it
-- No record is changed. A distance never becomes shorter than the straight line, so no point is lost. Can be run again.
-- Undo: run "update app.road_km set state = 'OFF';" (every distance is the straight line again), then remove the timer version of the app.

create table if not exists app.road_km (
  branch_id text not null, a bigint not null, o bigint not null,          -- place: latitude / longitude x 1000, rounded down
  lat double precision not null, lng double precision not null,           -- the first merchant there: this point is asked
  blat double precision not null, blng double precision not null,         -- the branch location the answer is for
  line_km numeric not null, km numeric, state text not null default 'WAIT' check (state in ('WAIT', 'OK', 'NONE', 'OFF')),
  tries smallint not null default 0, first_day date not null, created_at timestamptz not null default now(), asked_at timestamptz, done_at timestamptz,
  primary key (branch_id, a, o));
create index if not exists road_km_wait_idx on app.road_km (branch_id, first_day) where state = 'WAIT';
alter table app.road_km enable row level security;
revoke all on app.road_km from public, anon, authenticated;

-- 2. p.results: [{b, a, o, m}] (m = metres by road, null = Google has no road); p.max = how many requests to hand out (0 = none)
create or replace function public.mv_road_sync(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '20s' as $$
declare
  v_today date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_max int := least(greatest(coalesce((p->>'max')::int, 0), 0), 40);
  v_saved int := 0; v_lo date; v_jobs jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p->'results') = 'array' and jsonb_array_length(p->'results') > 0 then
    with x as (
      select distinct on (e->>'b', (e->>'a')::bigint, (e->>'o')::bigint) e->>'b' as b, (e->>'a')::bigint as a, (e->>'o')::bigint as o, (e->>'m')::numeric as m
        from jsonb_array_elements(p->'results') e
    ), u as (
      update app.road_km r
         set tries = r.tries + 1, done_at = now(),
             state = case when x.m >= 0 and x.m / 1000 <= r.line_km * 8 + 30 then 'OK' when r.tries >= 1 then 'NONE' else 'WAIT' end,
             km = case when x.m >= 0 and x.m / 1000 <= r.line_km * 8 + 30 then greatest(round(x.m / 1000, 2), r.line_km) end
        from x where r.branch_id = x.b and r.a = x.a and r.o = x.o and r.state = 'WAIT'
      returning r.first_day, r.line_km, r.km, r.state
    )
    select count(*), min(greatest(u.first_day, k.start_on)) filter (where k.start_on is not null) into v_saved, v_lo
      from u left join lateral (select min(q.start_on) as start_on from public.kpi_distance_rules q join public.kpi_point_rules t on t.code = q.code and t.active
                                 where u.state = 'OK' and u.line_km < q.min_km and u.km >= q.min_km) k on true;
    -- only when the road takes a place over the distance of an active rule: the points of those days are counted again
    if v_lo is not null and v_lo <= v_today then
      perform nextval('app.kpi_data_seq');
      insert into app.kpi_hist_dirty (p) select 'D:' || g::date::text from generate_series(v_lo, v_today, interval '1 day') g on conflict do nothing;
      if v_lo < v_today then perform app.kpi_cache_reset(); end if;
    end if;
  end if;

  if v_max > 0 then
    -- new places of the last 45 days; a branch that moved is asked again
    insert into app.road_km as r (branch_id, a, o, lat, lng, blat, blng, line_km, first_day)
    select distinct on (b.id, floor(s.lat * 1000), floor(s.lng * 1000)) b.id, floor(s.lat * 1000)::bigint, floor(s.lng * 1000)::bigint, s.lat, s.lng, b.lat, b.lng,
           app.km_between(b.lat, b.lng, s.lat, s.lng), (s.ts at time zone 'Asia/Phnom_Penh')::date
      from (
        select q.branch_id::text as bid, q.branch_text::text as bt, q.latitude as lat, q.longitude as lng, q.submitted_at as ts from public.qr_installations q
         where q.submitted_at > now() - interval '45 days' and q.latitude between 9 and 15 and q.longitude between 102 and 108
        union all
        select m.branch_id, m.branch_text, m.latitude, m.longitude, m.submitted_at from public.mv_visits m
         where m.submitted_at > now() - interval '45 days' and m.latitude between 9 and 15 and m.longitude between 102 and 108
        union all
        select f.branch_id, f.branch_text, f.latitude, f.longitude, coalesce(f.recorded_at, f.received_at) from public.field_events f
         where coalesce(f.recorded_at, f.received_at) > now() - interval '45 days' and f.latitude between 9 and 15 and f.longitude between 102 and 108
      ) s
      left join (select t.bt, app.resolve_branch(t.bt) as id
                   from (select q.branch_text::text as bt from public.qr_installations q where q.branch_id is null and q.submitted_at > now() - interval '45 days'
                         union select m.branch_text from public.mv_visits m where m.branch_id is null and m.submitted_at > now() - interval '45 days'
                         union select f.branch_text from public.field_events f where f.branch_id is null) t) n on s.bid is null and n.bt = s.bt
      join public.branches b on b.id = coalesce(s.bid, n.id) and b.lat is not null and b.lng is not null
     where app.km_between(b.lat, b.lng, s.lat, s.lng) <= 250
     order by b.id, floor(s.lat * 1000), floor(s.lng * 1000), s.ts
    on conflict (branch_id, a, o) do update
      set blat = excluded.blat, blng = excluded.blng, line_km = app.km_between(excluded.blat, excluded.blng, r.lat, r.lng),
          km = null, state = 'WAIT', tries = 0, asked_at = null, created_at = now()
      where (r.blat, r.blng) is distinct from (excluded.blat, excluded.blng) and r.state <> 'OFF';

    -- up to 5 places of one branch in one request; a smaller group waits at most 45 minutes for others. New ones and far ones first.
    with w as (
      select r.*, (row_number() over (partition by r.branch_id order by r.first_day >= v_today - 1 desc, r.line_km >= 8 desc, r.first_day desc, r.a, r.o) - 1) / 5 as g
        from app.road_km r where r.state = 'WAIT' and (r.asked_at is null or r.asked_at < now() - interval '30 minutes')
    ), j as (
      select w.branch_id, w.g, w.blat, w.blng, max(w.first_day) < v_today - 1 as old, bool_or(w.line_km >= 8) as far
        from w group by 1, 2, 3, 4
      having count(*) >= 5 or min(w.created_at) < now() - interval '45 minutes'
       order by 5, 6 desc, max(w.first_day) desc, w.branch_id, w.g limit v_max
    ), m as (
      update app.road_km r set asked_at = now() from w join j on j.branch_id = w.branch_id and j.g = w.g and j.blat = w.blat and j.blng = w.blng
       where r.branch_id = w.branch_id and r.a = w.a and r.o = w.o
      returning r.branch_id, w.g, j.old, j.far, r.blat, r.blng, r.a, r.o, r.lat, r.lng
    )
    select coalesce(jsonb_agg(x.job order by x.old, x.far desc), '[]'::jsonb) into v_jobs from (
      select m.old, m.far, jsonb_build_object('b', m.branch_id, 'lat', m.blat, 'lng', m.blng, 'old', m.old,
               'pts', jsonb_agg(jsonb_build_object('a', m.a, 'o', m.o, 'lat', m.lat, 'lng', m.lng) order by m.a, m.o)) as job
        from m group by m.branch_id, m.g, m.old, m.far, m.blat, m.blng) x;
  end if;
  return jsonb_build_object('saved', v_saved, 'jobs', v_jobs, 'waiting', (select count(*) from app.road_km r where r.state = 'WAIT'));
end $$;
revoke all on function public.mv_road_sync(jsonb) from public, anon, authenticated;
grant execute on function public.mv_road_sync(jsonb) to service_role;

-- 3a. the KPI bonus and Settings > Distance bonus: patched in place; stops if the text is not the one this was written for
do $patch$
declare f regprocedure := 'app.record_distances(timestamptz,timestamptz,text[])'; v text := replace(pg_get_functiondef(f), chr(13), ''); e record;
begin
  if position('(SQL 16)' in v) > 0 then return; end if;
  for e in select * from (values
      (1, $x$         case when s.lat between 9 and 15 and s.lng between 102 and 108 then round(($x$,
          $x$         greatest(rd.km, case when s.lat between 9 and 15 and s.lng between 102 and 108 then round(($x$),
      (2, $x$::numeric, 2) end
    from src s$x$, $x$::numeric, 2) end)      -- (SQL 16) by road when known, else the straight line
    from src s$x$),
      (3, $x$    left join public.branches b on b.id = r.id
$x$, $x$    left join public.branches b on b.id = r.id
    left join app.road_km rd on rd.branch_id = r.id and rd.a = floor(s.lat * 1000)::bigint and rd.o = floor(s.lng * 1000)::bigint
                            and rd.state = 'OK' and rd.blat = b.lat and rd.blng = b.lng
$x$)) t(n, a, b) order by n
  loop
    if (length(v) - length(replace(v, e.a, ''))) / length(e.a) <> 1 then raise exception 'SQL 16: app.record_distances is not as expected (part %). Nothing was changed.', e.n; end if;
    v := replace(v, e.a, e.b);
  end loop;
  execute v;
end $patch$;

-- 3b. the filter "20 km or more" of the lists
create or replace function app.branch_km_at(p_branch text, p_lat double precision, p_lng double precision)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare v_lat double precision; v_lng double precision; v_road numeric;
begin
  if p_lat is null or p_lng is null or p_lat not between 9 and 15 or p_lng not between 102 and 108 then return null; end if;
  select b.lat, b.lng into v_lat, v_lng from public.branches b where b.id = p_branch;
  if v_lat is null then return null; end if;
  select r.km into v_road from app.road_km r
   where r.branch_id = p_branch and r.a = floor(p_lat * 1000)::bigint and r.o = floor(p_lng * 1000)::bigint and r.state = 'OK' and r.blat = v_lat and r.blng = v_lng;
  return greatest(v_road, app.km_between(v_lat, v_lng, p_lat, p_lng));
end $$;
revoke all on function app.branch_km_at(text, double precision, double precision) from public, anon, authenticated;

create or replace function public.branch_km(r public.qr_installations) returns numeric language plpgsql stable security definer set search_path = '' as $$
begin return app.branch_km_at(coalesce(nullif(r.branch_id, ''), substring(btrim(r.branch_text) from '^\d{3}')), r.latitude, r.longitude); end $$;
create or replace function public.branch_km(r public.mv_visits) returns numeric language plpgsql stable security definer set search_path = '' as $$
begin return app.branch_km_at(coalesce(nullif(r.branch_id, ''), substring(btrim(r.branch_text) from '^\d{3}')), r.latitude, r.longitude); end $$;
create or replace function public.branch_km(r public.field_events) returns numeric language plpgsql stable security definer set search_path = '' as $$
begin return app.branch_km_at(coalesce(nullif(r.branch_id, ''), substring(btrim(r.branch_text) from '^\d{3}')), r.latitude, r.longitude); end $$;

revoke all on function public.branch_km(public.qr_installations) from public, anon;
grant execute on function public.branch_km(public.qr_installations) to authenticated, service_role;
revoke all on function public.branch_km(public.mv_visits) from public, anon;
grant execute on function public.branch_km(public.mv_visits) to authenticated, service_role;
revoke all on function public.branch_km(public.field_events) from public, anon;
grant execute on function public.branch_km(public.field_events) to authenticated, service_role;

-- 3c. the column "Distance from branch": the road distances of the places on the page, in the order asked ({b, a, o}); null = not known yet
create or replace function public.branch_road_km(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if app.role() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 1000 then raise exception 'Up to 1,000 places.' using errcode = '22023'; end if;
  return (select coalesce(jsonb_agg(r.km order by e.i), '[]'::jsonb)
            from jsonb_array_elements(p) with ordinality e(x, i)
            left join public.branches b on b.id = e.x->>'b'
            left join app.road_km r on r.branch_id = b.id and r.a = (e.x->>'a')::bigint and r.o = (e.x->>'o')::bigint and r.state = 'OK' and r.blat = b.lat and r.blng = b.lng);
end $$;
revoke all on function public.branch_road_km(jsonb) from public, anon;
grant execute on function public.branch_road_km(jsonb) to authenticated;
notify pgrst, 'reload schema';
