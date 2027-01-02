-- Undo of SQL 27 (speed). Results do not change.
begin;
set local lock_timeout = '10s';
do $do$
declare d text := replace(pg_get_functiondef('app.kpi_hist_build(integer)'::regprocedure), chr(13), ''); c record;
begin
  for c in select * from (values
    ($a$v_lo date; v_hi date; r record; v_first date; v_empty text[];$a$, $a$v_lo date; v_hi date; r record;$a$),
    ($a$  -- (SQL 27) periods before the very first record are empty: all done in one step, so December is ready within minutes after a points change
  select min(x.d) into v_first from (
    select (min(coalesce(f.recorded_at, f.received_at)) at time zone 'Asia/Phnom_Penh')::date as d from public.field_events f
    union all select (min(q.submitted_at) at time zone 'Asia/Phnom_Penh')::date from app.qr_entries_all q
    union all select (min(c.submitted_at) at time zone 'Asia/Phnom_Penh')::date from public.cc_entries c
    union all select (min(m.submitted_at) at time zone 'Asia/Phnom_Penh')::date from public.mv_visits m) x;
  select coalesce(array_agg(k.p), '{}'::text[]) into v_empty from unnest(v_need) k(p)
   where (case when k.p like 'M:%' then (to_date(substr(k.p, 3) || '-01', 'YYYY-MM-DD') + interval '1 month')::date - 1 else substr(k.p, 3)::date end) < v_first
     and not exists (select 1 from app.kpi_hist_state s where s.p = k.p) and not exists (select 1 from app.kpi_hist_dirty x where x.p = k.p);
  insert into app.kpi_hist_state (p, sig, built_at) select unnest(v_empty), v_sig, now() on conflict do nothing;
  -- the oldest periods still to build, up to p_max_days days of records
$a$, $a$  -- the oldest periods still to build, up to p_max_days days of records
$a$),
    ($a$  if cardinality(v_pick) = 0 then return cardinality(v_empty); end if;$a$, $a$  if cardinality(v_pick) = 0 then return 0; end if;$a$),
    ($a$  return cardinality(v_pick) + cardinality(v_empty);
$a$, $a$  return cardinality(v_pick);
$a$)) t(was, now_) loop
    if (length(d) - length(replace(d, c.was, ''))) / length(c.was) <> 1 then raise exception 'SQL 27: app.kpi_hist_build(integer) is not as expected (%). Nothing was changed.', left(c.was, 60); end if;
    d := replace(d, c.was, c.now_);
  end loop;
  execute d;
end $do$;
do $do$
declare d text := replace(pg_get_functiondef('public.mv_road_sync(jsonb)'::regprocedure), chr(13), ''); c record;
begin
  for c in select * from (values
    ($a$v_jobs jsonb := '[]'::jsonb;
  v_sig text; v_full boolean; v_win interval;   -- (SQL 27)
begin$a$, $a$v_jobs jsonb := '[]'::jsonb;
begin$a$),
    ($a$    -- new places of the last 45 days; a branch that moved is asked again
    -- (SQL 27) every 10 minutes only the last 7 days are read; all 45 days every 6 hours, and at once when a branch location or name changed
    select md5(coalesce((select string_agg(b.id || '|' || coalesce(b.lat::text, '') || '|' || coalesce(b.lng::text, ''), ',' order by b.id) from public.branches b), '') || '#'
            || coalesce((select string_agg(a.alias_norm || '|' || a.branch_id, ',' order by a.alias_norm) from public.branch_aliases a), '')) into v_sig;
    v_full := not exists (select 1 from app.road_scan s where s.id = 1 and s.sig = v_sig and s.full_at > now() - interval '6 hours');
    v_win := case when v_full then interval '45 days' else interval '7 days' end;
$a$, $a$    -- new places of the last 45 days; a branch that moved is asked again
$a$),
    ($a$    if v_full then
      insert into app.road_scan as s (id, sig, full_at) values (1, v_sig, now()) on conflict (id) do update set sig = excluded.sig, full_at = excluded.full_at;
    end if;

    -- up to 5 places of one branch in one request;$a$, $a$    -- up to 5 places of one branch in one request;$a$),
    ($a$m.branch_id is null and m.submitted_at > now() - v_win$a$, $a$m.branch_id is null and m.submitted_at > now() - interval '45 days'$a$),
    ($a$q.branch_id is null and q.submitted_at > now() - v_win$a$, $a$q.branch_id is null and q.submitted_at > now() - interval '45 days'$a$),
    ($a$where q.submitted_at > now() - v_win and$a$, $a$where q.submitted_at > now() - interval '45 days' and$a$),
    ($a$where m.submitted_at > now() - v_win and$a$, $a$where m.submitted_at > now() - interval '45 days' and$a$),
    ($a$coalesce(f.recorded_at, f.received_at) > now() - v_win$a$, $a$coalesce(f.recorded_at, f.received_at) > now() - interval '45 days'$a$)) t(was, now_) loop
    if (length(d) - length(replace(d, c.was, ''))) / length(c.was) <> 1 then raise exception 'SQL 27: public.mv_road_sync(jsonb) is not as expected (%). Nothing was changed.', left(c.was, 60); end if;
    d := replace(d, c.was, c.now_);
  end loop;
  execute d;
end $do$;
do $do$
declare d text := replace(pg_get_functiondef('app.kpi_warm_run()'::regprocedure), chr(13), ''); c record;
begin
  for c in select * from (values
    ($a$  -- (SQL 27) saved KPI pages of earlier days are never read again (every key ends with the day it was made); My KPI's day copies (MV_KPI_PASTM) stay
  delete from app.kpi_summary_cache
   where built_at < now() - interval '3 days' and k not like 'MV_KPI_PASTM|%';
  delete from app.kpi_demand d where d.last_at < now() - interval '2 days';$a$, $a$  delete from app.kpi_demand d where d.last_at < now() - interval '2 days';$a$)) t(was, now_) loop
    if (length(d) - length(replace(d, c.was, ''))) / length(c.was) <> 1 then raise exception 'SQL 27: app.kpi_warm_run() is not as expected (%). Nothing was changed.', left(c.was, 60); end if;
    d := replace(d, c.was, c.now_);
  end loop;
  execute d;
end $do$;
CREATE OR REPLACE FUNCTION public.kpi_get_settings_fast()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'rules', (
      SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      FROM (SELECT * FROM public.kpi_point_rules ORDER BY sort_order, code) r
    ),
    'targets', (
      SELECT coalesce(to_jsonb(s), '{}'::jsonb)
      FROM public.kpi_settings s
      WHERE id = 1
    )
  );
$function$;
drop table if exists app.road_scan;
commit;
