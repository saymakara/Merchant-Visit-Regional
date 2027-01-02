-- Regional SQL 21 (2 Jan 2027). Needs SQL 20. Run it before the new Regional portal and Merchant Visit app 4.16.41.
--   A. Merchant Visit app 4.16.41: KYC with a KHQR Installation (own KPI line, can be changed for 8 hours on the same day, on / off switch
--      in Settings) and KHQR Follow-up Call (only Call Result "Success" earns points).
--   B. Distance bonus: a rule is chosen by Item; items that never have a location are not offered.
--   C. Performance Report > Staff Evaluation, as Phnom Penh: 70 KPI + 30 points, the target is the one of each staff member's grade.
--      Regional has no leave records: late days and leave days are ticked by the manager, nothing is taken off by itself.
-- Nothing already saved is changed or deleted. Safe to run more than once. All or nothing.
-- Undo: supabase/undo/20270102_21_app_features_and_evaluation_undo.sql
begin;
do $$ begin
  if to_regclass('app.kpi_rules_before_20') is null or not exists (select 1 from public.kpi_point_rules where code = 'MV_KYC') then
    raise exception 'Please run Regional SQL 20 first. Nothing was changed.'; end if;
end $$;

-- ───── A. KYC and KHQR Follow-up Call
create or replace function app.kyc_save(q public.qr_installations) returns void
language sql security definer set search_path to '' as $f$
  insert into public.mv_visits (record_id, request_id, source, activity, merchant_name, mid, location, khan, remarks, answers,
    staff_id, staff_name, branch_text, branch_id, submitted_at, photo_count, app_version)
  values ('KYC-' || substr(q.record_id, 4), left(q.request_id, 116) || ':kyc', 'khqr', 'KYC', q.merchant_name, q.mid, q.location, q.khan, null,
    jsonb_strip_nulls(jsonb_build_object('Activity Type', 'KYC', 'Merchant Name', q.merchant_name, 'MID or Acc Number', q.mid,
      'Location', q.location, 'Khan', q.khan, 'KHQR Record', q.record_id)),
    q.staff_id, q.staff_name, q.branch_text, q.branch_id, q.submitted_at, 0, q.app_version)
  on conflict do nothing;
$f$;
revoke all on function app.kyc_save(public.qr_installations) from public, anon, authenticated;

create or replace function app.kyc_follow() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  if tg_table_name = 'deleted_phone_records' then
    delete from public.mv_visits v where v.record_id = 'KYC-' || substr(new.record_id, 4) and v.activity = 'KYC';
    if found then delete from app.kpi_summary_cache where k like 'MVS|%' or k like 'MVC|%'; end if;
  else
    update public.mv_visits v set merchant_name = new.merchant_name, mid = new.mid, location = new.location, khan = new.khan, updated_at = now(),
           answers = v.answers || jsonb_strip_nulls(jsonb_build_object('Merchant Name', new.merchant_name, 'MID or Acc Number', new.mid, 'Location', new.location, 'Khan', new.khan))
     where v.record_id = 'KYC-' || substr(new.record_id, 4) and v.activity = 'KYC';
  end if;
  return null;
end $f$;
revoke all on function app.kyc_follow() from public, anon, authenticated;
drop trigger if exists kyc_follow on public.deleted_phone_records;
create trigger kyc_follow after insert on public.deleted_phone_records for each row
  when (new.source = 'KHQR' and new.record_id like 'QR-2%') execute function app.kyc_follow();
drop trigger if exists kyc_follow on public.qr_installations;
create trigger kyc_follow after update of merchant_name, mid, location, khan on public.qr_installations for each row
  when ((old.merchant_name, old.mid, old.location, old.khan) is distinct from (new.merchant_name, new.mid, new.location, new.khan)) execute function app.kyc_follow();
do $do$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('public.qr_submit(jsonb)'::regprocedure);
  if strpos(d, 'app.kyc_save') = 0 then
    a := '''failed_attempts'', r.failed_attempts, ''duplicate'', false);';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'qr_submit is not as expected: nothing changed.'; end if;
    b := 'return jsonb_build_object(''record_id'', r.record_id, ''id'', r.id, ''status'', r.status, ' || a;
    if strpos(d, b) = 0 then raise exception 'qr_submit is not as expected: nothing changed.'; end if;
    d := replace(d, b, 'if r.id is not null and p->>''kyc'' = ''true'' then perform app.kyc_save(r); end if;   -- (SQL 21)' || chr(10) || '  ' ||
      replace(b, '''duplicate'', false);', '''duplicate'', false, ''kyc'', coalesce(p->>''kyc'' = ''true'', false));'));
    execute d;
  end if;
  d := pg_get_functiondef('app.perf_counts(timestamptz,timestamptz,text[])'::regprocedure);
  if strpos(d, 'mv:KYC') = 0 then
    a := '(case when v.record_id like ''PRF-%'' then ''posTrn'' end),';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'perf_counts is not as expected: nothing changed.'; end if;
    execute replace(d, a, a || chr(10) || '       (case when v.record_id like ''KYC-%'' then ''mv:KYC'' end),   -- (SQL 21) done with a KHQR Installation: its own line, not one more visit');
  end if;
  if app.kpi_mv_code('KYC') <> 'MV_KYC' then raise exception 'Check: the activity KYC does not give the code MV_KYC.'; end if;
end $do$;
do $do$
declare d text; a text;
begin
  d := pg_get_functiondef('app.kpi_visit_code(text,jsonb)'::regprocedure);
  if strpos(d, 'KHQR Follow-up Call') = 0 then
    a := 'else app.kpi_mv_code(p_activity)';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'kpi_visit_code is not as expected: nothing changed.'; end if;
    execute replace(d, a, 'when p_activity = ''KHQR Follow-up Call'' then   -- (SQL 21)' || chr(10) ||
      '      case when p_answers->>''Call Result'' = ''Success'' then ''MV_KHQR_FOLLOW_UP_CALL'' else ''MV_KHQR_CALL_NOT_SUCCESS'' end' || chr(10) || '    ' || a);
  end if;
  d := pg_get_functiondef('app.kpi_ev_raw(timestamptz,timestamptz,jsonb)'::regprocedure);   -- reads the answers only for the activities named here
  if strpos(d, 'KHQR Follow-up Call') = 0 then
    a := '''Standby VIP Merchant'') then vc.code';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'kpi_ev_raw is not as expected: nothing changed.'; end if;
    execute replace(d, a, '''Standby VIP Merchant'', ''KHQR Follow-up Call'') then vc.code');
  end if;
end $do$;
create table if not exists app.task_switches (
  code text primary key, is_on boolean not null default true, updated_by text, updated_at timestamptz);
alter table app.task_switches enable row level security;
revoke all on app.task_switches from public, anon, authenticated;
insert into app.task_switches (code) values ('KYC') on conflict do nothing;

create or replace function public.kyc_switch_get() returns jsonb
language plpgsql stable security definer set search_path to '' as $f$
begin
  if not exists (select 1 from public.staff_profiles p where p.user_id = auth.uid() and p.active and not p.must_change_password and p.role in ('SUPER_ADMIN', 'ADMIN', 'VIEWER')) then raise exception 'You do not have access to this setting.' using errcode = '42501'; end if;
  return (select jsonb_build_object('on', s.is_on, 'updated_by', s.updated_by, 'updated_at', s.updated_at) from app.task_switches s where s.code = 'KYC');
end $f$;

create or replace function public.kyc_switch_set(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare me public.staff_profiles;
begin
  select * into me from public.staff_profiles where user_id = auth.uid() and active and not must_change_password;
  if not found or me.role <> 'SUPER_ADMIN' then raise exception 'Only a Super Admin can turn KYC on or off.' using errcode = '42501'; end if;
  if jsonb_typeof(p->'on') is distinct from 'boolean' then raise exception 'INPUT: Please choose on or off.'; end if;
  update app.task_switches set is_on = (p->>'on')::boolean, updated_by = me.name, updated_at = now()
   where code = 'KYC' and is_on is distinct from (p->>'on')::boolean;
  return public.kyc_switch_get();
end $f$;
revoke all on function public.kyc_switch_get() from public, anon, authenticated;
revoke all on function public.kyc_switch_set(jsonb) from public, anon, authenticated;
grant execute on function public.kyc_switch_get(), public.kyc_switch_set(jsonb) to authenticated;
-- the app asks every 5 minutes: the answer now also says whether KYC is on
do $do$
declare d text := pg_get_functiondef('public.mv_staff_poll(jsonb)'::regprocedure); a text := '''zl_hash'', v_hash, ''br_hash'', v_br_hash);';
begin
  if strpos(d, 'app.task_switches') = 0 then
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'mv_staff_poll is not as expected: nothing changed.'; end if;
    execute replace(d, a, '''zl_hash'', v_hash, ''br_hash'', v_br_hash,' || chr(10) || '    ''kyc'', coalesce((select t.is_on from app.task_switches t where t.code = ''KYC''), true));   -- (SQL 21)');
  end if;
end $do$;
create or replace function public.qr_kyc_set(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' set lock_timeout to '10s' as $f$
declare
  q     public.qr_installations;
  v_rec text := btrim(coalesce(p->>'record_id', ''));
  v_sid text := btrim(coalesce(p->>'staff_id', ''));
  v_on  boolean;
  v_had boolean;
begin
  if v_rec = '' or v_sid = '' or jsonb_typeof(p->'kyc') is distinct from 'boolean' then
    raise exception 'INPUT: record_id, staff_id and kyc are required.' using errcode = '22023';
  end if;
  v_on := (p->>'kyc')::boolean;
  select * into q from public.qr_installations x where x.record_id = v_rec for update;
  if not found or q.request_id like '%:khqr' then return jsonb_build_object('error', 'NOT_FOUND'); end if;
  if q.staff_id is distinct from v_sid then return jsonb_build_object('error', 'OTHER_STAFF'); end if;
  if now() > least(q.submitted_at + interval '8 hours',
                   ((q.submitted_at at time zone 'Asia/Phnom_Penh')::date + 1)::timestamp at time zone 'Asia/Phnom_Penh') + interval '3 minutes' then
    return jsonb_build_object('error', 'EXPIRED');
  end if;
  v_had := exists (select 1 from public.mv_visits v where v.record_id = 'KYC-' || substr(q.record_id, 4) and v.activity = 'KYC');
  if v_on and not v_had then
    if not coalesce((select s.is_on from app.task_switches s where s.code = 'KYC'), true) then return jsonb_build_object('error', 'OFF'); end if;
    perform app.kyc_save(q);
  elsif v_had and not v_on then
    delete from public.mv_visits v where v.record_id = 'KYC-' || substr(q.record_id, 4) and v.activity = 'KYC';
  end if;
  if v_on <> v_had then
    delete from app.kpi_summary_cache where k like 'MVS|%' or k like 'MVC|%';
    insert into public.audit_logs (title, detail, branch_id, action, target, actor_name, status)
    values ('KYC changed (Merchant Visit app)', 'KHQR ' || q.record_id || ': KYC ' || case when v_on then 'added' else 'removed' end,
            q.branch_id, 'KYC_EDIT', q.record_id, coalesce(q.staff_name, '') || ' (' || v_sid || ') via Merchant Visit', 'Success');
  end if;
  return jsonb_build_object('record_id', q.record_id, 'kyc', v_on, 'changed', v_on <> v_had, 'activity', q.activity,
    'merchant_name', q.merchant_name, 'mid', q.mid, 'qr_count', q.qr_count, 'location', q.location, 'khan', q.khan,
    'latitude', q.latitude, 'longitude', q.longitude, 'tag', null, 'photo_count', q.photo_count, 'link', q.telegram_link);
end $f$;
revoke all on function public.qr_kyc_set(jsonb) from public, anon, authenticated;
grant execute on function public.qr_kyc_set(jsonb) to service_role;

do $do$
declare d text := pg_get_functiondef('public.qr_staff_stats(jsonb)'::regprocedure); a text; b text;
begin
  if strpos(d, '''kyc''') = 0 then
    a := '''activity'', r.activity)'; b := 'from (select record_id, submitted_at, merchant_name, activity from public.qr_installations';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 or (length(d) - length(replace(d, b, ''))) / length(b) <> 1 then
      raise exception 'qr_staff_stats is not as expected: nothing changed.';
    end if;
    d := replace(d, a, '''activity'', r.activity, ''kyc'', case when r.request_id like ''%:khqr'' then null when exists (select 1 from public.mv_visits v where v.record_id = ''KYC-'' || substr(r.record_id, 4)) then 1 else 0 end)');
    execute replace(d, b, 'from (select record_id, request_id, submitted_at, merchant_name, activity from public.qr_installations');
  end if;
end $do$;

-- ───── B. Distance bonus by Item
do $do$
declare d text; a text;
begin
  d := pg_get_functiondef('app.kpi_distance_can(text,text)'::regprocedure);
  if strpos(d, 'MV_KYC') = 0 then
    a := '^KHQR_PRINT_LAMINATE$)';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'kpi_distance_can is not as expected: nothing changed.'; end if;
    execute replace(d, a, '^KHQR_PRINT_LAMINATE$|^MV_KYC$|^MV_KHQR_FOLLOW_UP_CALL$|^MV_KHQR_CALL_NOT_SUCCESS$)');
  end if;
  d := pg_get_functiondef('public.kpi_distance_save(jsonb)'::regprocedure);
  if strpos(d, 'Choose a sub-category for the new rule.') > 0 then
    execute replace(d, 'Choose a sub-category for the new rule.', 'Choose an item for the new rule.');
  end if;
end $do$;

-- ───── C. Staff Evaluation
create table if not exists app.eval_minus (
  id bigint generated always as identity primary key,
  staff_id text not null, item text not null, day date not null, pts numeric(4,1) not null check (pts > 0 and pts <= 10), reason text not null,
  by_uid uuid not null, by_name text not null, at timestamptz not null default now(),
  ended_by text, ended_at timestamptz);
create index if not exists eval_minus_day on app.eval_minus (day);
alter table app.eval_minus enable row level security;
revoke all on app.eval_minus from public, anon, authenticated;

-- the KPI points of a finished month, read again once a day; the targets stay those of that month
create table if not exists app.eval_months (month date primary key, targets jsonb not null, points jsonb not null, built_at timestamptz not null default now());
alter table app.eval_months enable row level security;
revoke all on app.eval_months from public, anon, authenticated;
create or replace function app.eval_items()
returns table (seq int, code text, part int, text text, weight numeric)
language sql immutable security definer set search_path to '' as $f$
  values (1, 'KPI', 1, 'Overall KPI achievement, including merchant enablement, operational support, productivity, and timely completion of assigned tasks.', 70::numeric),
    (2, 'COMPLAINT', 2, 'No complaints from merchants, customers, branches, or relevant teams.', 2),
    (3, 'COMPLIMENT', 2, 'Positive compliments and recognition from merchants and branches.', 4),
    (4, 'REPORTS', 2, 'Timely submission of operational reports to line management.', 1),
    (5, 'SUPPORT', 2, 'Professional merchant support, task prioritization, and time management.', 2),
    (6, 'TEAMWORK', 2, 'Effective communication and collaboration with internal and external stakeholders.', 1),
    (7, 'NO_MISTAKE', 3, 'No operational mistakes.', 5),
    (8, 'COMPLIANCE', 3, 'Timely completion of compliance-related tasks.', 5),
    (9, 'MISTAKE', 3, '*Operational mistake without financial loss.', -5),
    (10, 'MISTAKE_LOSS', 3, '**Operational mistake resulting in financial loss.', -10),
    (11, 'LEAVE', 4, 'Compliance with staff leave policy.', 4),
    (12, 'HOURS', 4, 'Compliance with working hours and punctuality (no late arrivals)', 2),
    (13, 'UNIFORM', 4, 'Compliance with staff uniform policy.', 2),
    (14, 'BEHAVIOR', 4, 'Professional behavior and workstation environment.', 2)
$f$;
-- who may evaluate: Admin, Super Admin and Management Level
create or replace function app.eval_me() returns public.staff_profiles
language sql stable security definer set search_path to '' as $f$
  select p from public.staff_profiles p
   where p.user_id = auth.uid() and p.active and not p.must_change_password
     and (p.role in ('SUPER_ADMIN', 'ADMIN')
          or exists (select 1 from public.kpi_management_staff m where m.level = 'MANAGEMENT' and trim(m.staff_id) = trim(p.emp_id)));
$f$;

-- who is evaluated: everyone with a KPI target (not Management)
create or replace function app.eval_staff() returns table (staff_id text)
language sql stable security definer set search_path to '' as $f$
  select m.staff_id from public.mv_staff m left join public.kpi_management_staff k on k.staff_id = m.staff_id
   where m.active and m.in_sheet and m.region = 'Regional' and coalesce(k.level, '') <> 'MANAGEMENT'
$f$;

-- { staff id: KPI points } of some days, as the KPI Performance page counts them
create or replace function app.eval_points(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v jsonb; v_key text := 'EVAL|' || p_from || '|' || p_to || '|' || (now() at time zone 'Asia/Phnom_Penh')::date;
begin
  select c.result into v from app.kpi_summary_cache c where c.k = v_key and c.built_at > now() - interval '3 minutes';
  if v is not null then return v; end if;
  with r as materialized (select app.kpi_points_map(false) as m, app.kpi_points_map(true) as mr),
  x as (select e as j, case when app.kpi_staff_regional(e->>'staff_id') then r.mr else r.m end as m
          from r, jsonb_array_elements(app.kpi_dashboard_staff_only(p_from, p_to)) e)
  select coalesce(jsonb_object_agg(trim(x.j->>'staff_id'),
           round(coalesce(b.pts, 0) + coalesce(t.pts, 0) + coalesce((select sum(d.value::numeric) from jsonb_each_text(x.j->'pd') d), 0)
             + coalesce((x.j->>'adj_pts')::numeric, 0)
             + coalesce((x.j->>'khqr_materials')::numeric * (x.m->>'KHQR_MATERIAL')::numeric, 0)
             + coalesce(((x.j->>'khqr_install')::numeric + (x.j->>'khqr_replace')::numeric) * (x.m->>'KHQR_PRINT_LAMINATE')::numeric, 0), 2)), '{}'::jsonb) into v
    from x
    cross join lateral (select sum((x.j->>k.f)::numeric * coalesce((x.m->>k.c)::numeric, 0)) as pts
      from (values ('pos_install', 'POS_INSTALL'), ('pos_replace', 'POS_REPLACE'), ('pos_battery', 'POS_BATTERY'),
                   ('sb_install', 'SB_INSTALL'), ('sb_replace', 'SB_REPLACE'), ('sb_maint', 'SB_MAINT'), ('sb_return', 'SB_RETURN'),
                   ('khqr_install', 'KHQR_INSTALL'), ('khqr_replace', 'KHQR_REPLACE'), ('cc_primary', 'CC_PRIMARY'), ('cc_supp', 'CC_SUPP')) k(f, c)) b
    left join lateral (select sum(e.value::numeric * coalesce((x.m->>e.key)::numeric, 0)) as pts from jsonb_each_text(x.j->'extra') e) t on true;
  insert into app.kpi_summary_cache as c (k, ver, built_at, result) values (v_key, 0, now(), v)
  on conflict (k) do update set built_at = excluded.built_at, result = excluded.result;
  return v;
end $f$;

-- p: { month: 'YYYY-MM' } -> the staff of that month with their KPI points and target, and what was taken off or added (also removed ones)
create or replace function public.eval_page(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare me public.staff_profiles := app.eval_me(); v_now date := date_trunc('month', now() at time zone 'Asia/Phnom_Penh')::date;
        v_m date; v_end date; v_pts jsonb; v_tgt jsonb; v_base numeric; had app.eval_months;
begin
  if me.user_id is null and not exists (select 1 from public.staff_profiles x where x.user_id = auth.uid() and x.active and not x.must_change_password and x.role in ('SUPER_ADMIN', 'ADMIN', 'VIEWER')) then
    raise exception 'You do not have access to this page.' using errcode = '42501'; end if;
  if coalesce(p->>'month', '') !~ '^20\d\d-(0[1-9]|1[0-2])$' then raise exception 'INPUT: Please choose a month.'; end if;
  v_m := ((p->>'month') || '-01')::date; v_end := (v_m + interval '1 month - 1 day')::date;
  if v_m < date '2027-01-01' or v_m > v_now then raise exception 'INPUT: The evaluation starts in January 2027.'; end if;
  select * into had from app.eval_months x where x.month = v_m;
  select coalesce(nullif(coalesce(s.reg_staff_monthly_target, s.staff_monthly_target), 0), 1900) into v_base from public.kpi_settings s where s.id = 1;
  -- the target of the grade of each staff member; a finished month keeps the targets it had
  select coalesce(jsonb_object_agg(e.staff_id, coalesce(nullif((app.kpi_targets_staff(to_jsonb(s), e.staff_id)->>'staff_monthly_target')::numeric, 0), v_base)), '{}') into v_tgt
    from app.eval_staff() e cross join public.kpi_settings s where s.id = 1;
  if v_m < v_now and had.targets is not null then v_tgt := v_tgt || had.targets; end if;
  if v_m < (v_now - interval '1 month')::date and had.built_at > now() - interval '1 day' then v_pts := had.points;
  else
    v_pts := app.eval_points(v_m, v_end);
    insert into app.eval_months as x (month, targets, points) values (v_m, v_tgt, v_pts)
    on conflict (month) do update set targets = excluded.targets, points = excluded.points, built_at = now();
  end if;
  return jsonb_build_object('can', me.user_id is not null, 'me', trim(me.emp_id), 'month', to_char(v_m, 'YYYY-MM'), 'target', v_base,
    'now', to_char(v_now, 'YYYY-MM'), 'open', v_m >= (v_now - interval '1 month')::date,
    'items', (select jsonb_agg(jsonb_build_object('code', i.code, 'part', i.part, 'text', i.text, 'weight', i.weight, 'add', i.code = 'COMPLIMENT') order by i.seq) from app.eval_items() i),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', m.staff_id, 'name', m.name, 'branch', coalesce(app.perf_branch(m.branch_id, m.branch_text), case when m.branch_id = '100' then 'Head Office' end, '—'), 'branch_code', m.branch_id,
                 'zone_lead', nullif(btrim(m.supervisor), ''),   -- shown as Supervisor
                  'target', (v_tgt->>m.staff_id)::numeric, 'pts', coalesce((v_pts->>trim(m.staff_id))::numeric, 0)) order by m.name), '[]')
                from app.eval_staff() r join public.mv_staff m on m.staff_id = r.staff_id
               where (m.first_seen at time zone 'Asia/Phnom_Penh')::date <= v_end),
    'minus', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'staff_id', x.staff_id, 'item', x.item, 'day', x.day, 'pts', x.pts, 'reason', x.reason,
                 'by', x.by_name, 'at', x.at, 'ended_by', x.ended_by, 'ended_at', x.ended_at) order by x.day, x.id), '[]')
                from app.eval_minus x where x.day between v_m and v_end),
    'leave', '[]'::jsonb);
end $f$;
CREATE OR REPLACE FUNCTION public.eval_minus_save(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me public.staff_profiles := app.eval_me(); had app.eval_minus; i record; v_sid text; v_day date; v_pts numeric; v_used numeric;
        v_why text := btrim(regexp_replace(coalesce(p->>'reason', ''), '\s+', ' ', 'g')); v_rm boolean := coalesce(p->>'remove', '') = 'true';
        v_today date := (now() at time zone 'Asia/Phnom_Penh')::date; v_open date;
begin
  if me.user_id is null then raise exception 'Only an Admin or Management Level can take points off.' using errcode = '42501'; end if;
  v_open := greatest(date '2027-01-01', (date_trunc('month', v_today) - interval '1 month')::date);
  if p->>'id' is not null then
    select * into had from app.eval_minus x where x.id = (p->>'id')::bigint for update;
    if had.id is null or had.ended_at is not null then raise exception 'INPUT: This deduction was already changed. Please refresh the page.'; end if;
    if had.day < v_open then raise exception 'INPUT: Only deductions of this month and last month can be changed.'; end if;
  end if;
  v_sid := coalesce(had.staff_id, nullif(btrim(p->>'staff_id'), ''));
  if v_rm and had.id is null then raise exception 'INPUT: Please choose a deduction.'; end if;
  if v_sid = trim(coalesce(me.emp_id, '')) then raise exception 'INPUT: You cannot change your own score.'; end if;
  if not v_rm then
    if had.id is null and not exists (select 1 from app.eval_staff() r where r.staff_id = v_sid) then raise exception 'INPUT: This staff member was not found. Please refresh the page.'; end if;
    select * into i from app.eval_items() e where e.code = coalesce(had.item, p->>'item');
    if i.code is null or i.part = 1 or i.code = 'NO_MISTAKE' then raise exception 'INPUT: Please choose an item.'; end if;
    -- a portal page opened before SQL 121 still offers Minus here: it must not become extra points
    if i.code = 'COMPLIMENT' and p->>'add' is distinct from 'true' then raise exception 'INPUT: Compliments now start at 0 and points are added. Please refresh the page.'; end if;
    if coalesce(p->>'day', '') !~ '^\d{4}-\d\d-\d\d$' then raise exception 'INPUT: Please choose the date.'; end if;
    v_day := (p->>'day')::date;
    if v_day < v_open or v_day > v_today then raise exception 'INPUT: Please choose a date of this month or last month.'; end if;
    if length(v_why) not between 5 and 300 then raise exception 'INPUT: Please write the reason (5 to 300 characters).'; end if;
    perform pg_advisory_xact_lock(hashtext('eval|' || v_sid || '|' || to_char(v_day, 'YYYY-MM')));
    if i.weight < 0 then v_pts := -i.weight;                        -- a mistake: always the points of the sheet
    else
      if jsonb_typeof(p->'pts') is distinct from 'number' then raise exception 'INPUT: Please enter the points.'; end if;
      v_pts := (p->>'pts')::numeric;
      select coalesce(sum(x.pts), 0) into v_used from app.eval_minus x
       where x.staff_id = v_sid and x.item = i.code and x.ended_at is null and x.id is distinct from had.id
         and x.day >= date_trunc('month', v_day)::date and x.day < (date_trunc('month', v_day) + interval '1 month')::date;
      if v_used >= i.weight and i.code = 'COMPLIMENT' then raise exception 'INPUT: This item already has the full % points for this month.', trim_scale(i.weight); end if;
      if v_used >= i.weight then raise exception 'INPUT: This item is already at 0 for this month.'; end if;
      if v_pts < 0.5 or v_pts > i.weight - v_used or v_pts * 2 <> trunc(v_pts * 2) then
        raise exception 'INPUT: Please enter 0.5 to % points, in steps of 0.5.', trim_scale(i.weight - v_used); end if;
    end if;
    if had.id is not null and had.day = v_day and had.pts = v_pts and had.reason = v_why then return jsonb_build_object('ok', true); end if;
  end if;
  update app.eval_minus x set ended_by = me.name, ended_at = now() where x.id = had.id;
  if not v_rm then
    insert into app.eval_minus (staff_id, item, day, pts, reason, by_uid, by_name) values (v_sid, i.code, v_day, v_pts, v_why, me.user_id, me.name);
  end if;
  return jsonb_build_object('ok', true);
end $function$;
CREATE OR REPLACE FUNCTION public.eval_ticks_save(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me public.staff_profiles := app.eval_me(); v_today date := (now() at time zone 'Asia/Phnom_Penh')::date; v_m date; v_end date; v_day date;
        v_why text := btrim(regexp_replace(coalesce(p->>'remark', ''), '\s+', ' ', 'g')); v_id text; v_bad text; c record; v_used numeric; v_n int := 0; k int;
begin
  if me.user_id is null then raise exception 'Only an Admin or Management Level can evaluate.' using errcode = '42501'; end if;
  if coalesce(p->>'month', '') !~ '^20\d\d-(0[1-9]|1[0-2])$' then raise exception 'INPUT: Please choose a month.'; end if;
  v_m := ((p->>'month') || '-01')::date; v_end := (v_m + interval '1 month')::date; v_day := least(v_today, v_end - 1);
  if v_m < greatest(date '2027-01-01', (date_trunc('month', v_today) - interval '1 month')::date) or v_m > v_today then
    raise exception 'INPUT: Only this month and last month can be evaluated.'; end if;
  if length(v_why) > 300 then raise exception 'INPUT: The remark can have up to 300 characters.'; end if;
  if v_why = '' then v_why := 'Monthly evaluation'; end if;
  if jsonb_typeof(p->'changes') is distinct from 'array' or jsonb_array_length(p->'changes') not between 1 and 3000 then raise exception 'INPUT: Nothing to save.'; end if;
  if exists (select 1 from jsonb_array_elements(p->'changes') e where jsonb_typeof(e->'on') is distinct from 'boolean'
      or not exists (select 1 from app.eval_items() i where i.code = e->>'item' and i.part > 1 and i.code <> 'NO_MISTAKE')) then raise exception 'INPUT: Please choose an item.'; end if;
  if exists (select 1 from jsonb_array_elements(p->'changes') e group by e->>'staff_id', e->>'item' having count(*) > 1) then raise exception 'INPUT: An item is listed twice. Please refresh the page.'; end if;
  if exists (select 1 from jsonb_array_elements(p->'changes') e where e->>'staff_id' = trim(coalesce(me.emp_id, ''))) then raise exception 'INPUT: You cannot change your own score.'; end if;
  select string_agg(distinct coalesce(e->>'staff_id', '?'), ', ') into v_bad from jsonb_array_elements(p->'changes') e
   where not exists (select 1 from app.eval_staff() r where r.staff_id = e->>'staff_id');
  if v_bad is not null then raise exception 'INPUT: Staff not found: %. Please refresh the page.', left(v_bad, 100); end if;
  -- the lock of eval_minus_save, always in the same order
  for v_id in select distinct e->>'staff_id' from jsonb_array_elements(p->'changes') e order by 1 loop
    perform pg_advisory_xact_lock(hashtext('eval|' || v_id || '|' || to_char(v_m, 'YYYY-MM')));
  end loop;
  for c in select e->>'staff_id' as sid, i.code, i.weight, (e->>'on')::boolean = (i.code = 'COMPLIMENT' or i.weight < 0) as take
             from jsonb_array_elements(p->'changes') e join app.eval_items() i on i.code = e->>'item' order by 1, i.seq loop
    if not c.take then
      update app.eval_minus x set ended_by = me.name, ended_at = now()
       where x.staff_id = c.sid and x.item = c.code and x.ended_at is null and x.day >= v_m and x.day < v_end;
    else
      select coalesce(sum(x.pts), 0) into v_used from app.eval_minus x
       where x.staff_id = c.sid and x.item = c.code and x.ended_at is null and x.day >= v_m and x.day < v_end;
      insert into app.eval_minus (staff_id, item, day, pts, reason, by_uid, by_name)
      select c.sid, c.code, v_day, abs(c.weight) - v_used, v_why, me.user_id, me.name where v_used < abs(c.weight);
    end if;
    get diagnostics k = row_count;
    if k > 0 then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'saved', v_n);
end $function$;
revoke all on function app.eval_items() from public, anon, authenticated;
revoke all on function app.eval_me() from public, anon, authenticated;
revoke all on function app.eval_staff() from public, anon, authenticated;
revoke all on function app.eval_points(date, date) from public, anon, authenticated;
revoke all on function public.eval_page(jsonb) from public, anon, authenticated;
revoke all on function public.eval_minus_save(jsonb) from public, anon, authenticated;
revoke all on function public.eval_ticks_save(jsonb) from public, anon, authenticated;
grant execute on function public.eval_page(jsonb) to authenticated;
grant execute on function public.eval_minus_save(jsonb) to authenticated;
grant execute on function public.eval_ticks_save(jsonb) to authenticated;
commit;
