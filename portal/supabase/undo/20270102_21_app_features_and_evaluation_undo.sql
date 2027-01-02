-- Undo of Regional SQL 21. First go back to the earlier Regional portal page and Merchant Visit app 4.16.38.
--   The functions are put back as they were; KYC entries, the KYC switch and everything saved in Staff Evaluation stay in their tables.
begin;
drop trigger if exists kyc_follow on public.deleted_phone_records;
drop trigger if exists kyc_follow on public.qr_installations;
CREATE OR REPLACE FUNCTION public.qr_submit(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '15s'
 SET lock_timeout TO '10s'
AS $function$
declare
  r           public.qr_installations;
  v_failed    int;
  v_logged    int;
  v_id        bigint;
  v_at        timestamptz;
  v_att       jsonb;
  v_scans     jsonb;
  v_branch_id varchar;
  v_day       date;
  v_seq       bigint;
  v_prefix    text;
  v_rec       text;
begin
  if coalesce(p->>'request_id', '') = '' or coalesce(p->>'session_id', '') = '' or coalesce(p->>'staff_id', '') = '' then
    raise exception 'request_id, session_id and staff_id are required' using errcode = '22023';
  end if;

  select * into r from public.qr_installations where request_id = p->>'request_id';
  if found then
    return jsonb_build_object('record_id', r.record_id, 'id', r.id, 'status', r.status, 'failed_attempts', r.failed_attempts, 'duplicate', true);
  end if;

  if exists (select 1 from public.deleted_phone_records d where d.request_id = left(p->>'request_id', 120)) then
    return jsonb_build_object('record_id', null, 'id', null, 'status', null, 'failed_attempts', null, 'duplicate', false);
  end if;

  select count(*) into v_logged from public.qr_attempts where session_id = p->>'session_id' and kind = 'SUBMIT_BLOCKED';
  v_failed := greatest(coalesce((p->>'failed_attempts')::int, 0), v_logged);
  v_att := case when jsonb_typeof(p->'attempts') = 'array' then p->'attempts' else '[]'::jsonb end;
  if jsonb_array_length(v_att) < v_logged then
    select coalesce(jsonb_agg(jsonb_build_object('at', coalesce(a.client_at, a.received_at), 'expected_mid', a.expected_mid,
             'got_mid', a.got_mid, 'got_name', a.got_name) order by a.received_at), '[]'::jsonb)
      into v_att from public.qr_attempts a where a.session_id = p->>'session_id' and a.kind = 'SUBMIT_BLOCKED';
  end if;

  v_branch_id := app.resolve_branch(p->>'branch');
  v_scans     := app.qr_scans_compact(p->'qr_scans');
  v_id        := nextval('public.qr_installations_id_seq'::regclass);
  v_at        := case when (p->>'captured_at') ~ '^\d{4}-\d{2}-\d{2}T' then (p->>'captured_at')::timestamptz end;
  v_day       := (coalesce(v_at, now()) at time zone 'Asia/Phnom_Penh')::date;
  v_prefix    := 'QR-' || to_char(v_day, 'YYYYMMDD') || '-';

  loop
    v_seq := app.qr_next_seq(v_day);
    v_rec := v_prefix || lpad(v_seq::text, greatest(6, length(v_seq::text)), '0');
    exit when not exists (select 1 from public.qr_installations q where q.record_id = v_rec)
          and not exists (select 1 from public.deleted_phone_records d where d.record_id = v_rec);
  end loop;

  insert into public.qr_installations (id, record_id, request_id, session_id, activity, staff_id, staff_name, branch_text, branch_id,
    merchant_name, merchant_name_kh, mid, qr_expected, qr_count, qr_scans, failed_attempts, attempts,
    location, khan, latitude, longitude, gps_accuracy, remark, photo_count, app_version, captured_at)
  overriding system value
  values (v_id, v_rec,
    left(p->>'request_id', 120), left(p->>'session_id', 80), p->>'activity', left(p->>'staff_id', 40),
    left(p->>'staff_name', 120), left(p->>'branch', 120), v_branch_id,
    left(p->>'merchant_name', 160), nullif(left(p->>'merchant_name_kh', 160), ''), p->>'mid',
    (p->>'qr_expected')::int, (p->>'qr_count')::int, v_scans, least(v_failed, 999),
    v_att,
    nullif(left(p->>'location', 80), ''), nullif(left(p->>'khan', 80), ''),
    (p->>'latitude')::double precision, (p->>'longitude')::double precision, (p->>'gps_accuracy')::real,
    nullif(left(p->>'remark', 1000), ''), coalesce((p->>'photo_count')::int, 0), left(p->>'app_version', 40), v_at)
  returning * into r;

  return jsonb_build_object('record_id', r.record_id, 'id', r.id, 'status', r.status, 'failed_attempts', r.failed_attempts, 'duplicate', false);
end $function$
;
CREATE OR REPLACE FUNCTION public.qr_staff_stats(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with b as (
    select (date_trunc('day', now() at time zone 'Asia/Phnom_Penh')) at time zone 'Asia/Phnom_Penh' as day0,
           (date_trunc('month', now() at time zone 'Asia/Phnom_Penh')) at time zone 'Asia/Phnom_Penh' as mon0
  ), m as (
    select q.activity, q.submitted_at >= b.day0 as today
      from public.qr_installations q, b
     where q.staff_id = p->>'staff_id' and q.submitted_at >= b.mon0
  )
  select jsonb_build_object(
    'today_new', (select count(*) from m where today and activity = 'NEW_INSTALLATION'),
    'today_rep', (select count(*) from m where today and activity = 'QR_REPLACEMENT'),
    'month_new', (select count(*) from m where activity = 'NEW_INSTALLATION'),
    'month_rep', (select count(*) from m where activity = 'QR_REPLACEMENT'),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('record_id', r.record_id, 'submitted_at', r.submitted_at,
                 'merchant_name', r.merchant_name, 'activity', r.activity) order by r.submitted_at desc), '[]'::jsonb)
                 from (select record_id, submitted_at, merchant_name, activity from public.qr_installations
                        where staff_id = p->>'staff_id' order by submitted_at desc limit 5) r));
$function$
;
CREATE OR REPLACE FUNCTION public.mv_staff_poll(p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s app.mv_staff_sync_state; v_zl jsonb; v_hash text; v_br jsonb; v_br_hash text; v_out jsonb;
begin
  update app.mv_staff_sync_state
     set last_poll_at = now(),
         last_poll = jsonb_build_object(
           'version', left(coalesce(p->>'version', ''), 40),
           'staff', case when coalesce(p->>'staff', '') ~ '^\d{1,6}$' then (p->>'staff')::int end,
           'error', left(coalesce(p->>'error', ''), 300))
   where id = 1
   returning * into s;
  v_zl := app.mv_zone_leads();
  v_hash := md5(v_zl::text);
  v_br := (select coalesce(jsonb_agg(m.staff_id order by m.staff_id), '[]'::jsonb)
             from public.mv_staff m where m.branch_report and m.active and m.in_sheet);
  v_br_hash := md5(v_br::text);
  v_out := jsonb_build_object(
    'wanted', s.requested_at is not null and (s.last_sync_at is null or s.requested_at > s.last_sync_at),
    'last_hash', s.last_hash, 'last_sync_at', s.last_sync_at,
    'edits', (select count(*) from public.phone_record_edits e where e.sheet_status = 'PENDING')::int,
    'zl_hash', v_hash, 'br_hash', v_br_hash);
  if coalesce(p->>'zl_hash', '') <> v_hash then
    v_out := v_out || jsonb_build_object('zone_leads', v_zl);       -- only when they changed (the app keeps them)
  end if;
  if coalesce(p->>'br_hash', '') <> v_br_hash then
    v_out := v_out || jsonb_build_object('branch_reports', v_br);   -- only when the list changed (the app keeps it)
  end if;
  return v_out;
end $function$
;
CREATE OR REPLACE FUNCTION app.perf_counts(p_from timestamp with time zone, p_to timestamp with time zone, p_ids text[] DEFAULT NULL::text[])
 RETURNS TABLE(staff_id text, staff_name text, branch_text text, day date, k text, n bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET enable_incremental_sort TO 'off'
 SET enable_indexscan TO 'off'
 SET enable_sort TO 'off'
 SET work_mem TO '16MB'
AS $function$
  with f as (
    select e.staff_id, max(e.staff_name) as staff_name, max(e.branch_text) as branch_text,
           (e.recorded_at at time zone 'Asia/Phnom_Penh')::date as d,
           case upper(split_part(coalesce(e.source_record_id, ''), '-', 1))
             when 'POS' then case when e.kind = 'REPLACE' then 'posRep' else 'posNew' end
             when 'SB'  then case when e.kind = 'REPLACE' then 'sbRep' else 'sbNew' end
             when 'BAT' then 'posBat'
             when 'PAM' then case when e.kind = 'REPLACE' then null else 'posFix' end   -- (the faulty device's swap line)
             when 'PIM' then 'posMnt'
             when 'PRT' then 'posRet'
             when 'POC' then 'posOff'
             when 'SBO' then case when e.kind = 'REPLACE' then null else 'sbFix' end
             when 'SBM' then 'sbMnt'
             when 'SRT' then 'sbRet'
           end as k,
           count(*) as n
      from public.field_events e
     where e.recorded_at >= p_from and e.recorded_at < p_to
       and e.status not in ('SUPERSEDED', 'CANCELLED')
       and (p_ids is null or e.staff_id = any (p_ids))
     group by 1, 4, 5
  ),
  v as (
    select x.staff_id, x.staff_name, x.branch_text, (x.submitted_at at time zone 'Asia/Phnom_Penh')::date as d, x.record_id, x.activity
      from public.mv_visits x
     where x.submitted_at >= p_from and x.submitted_at < p_to
       and (p_ids is null or x.staff_id = any (p_ids))
  ),
  vk as (
    select v.staff_id, max(v.staff_name) as staff_name, max(v.branch_text) as branch_text, v.d, k.k, count(*) as n
      from v
     cross join lateral (values
       (case when v.record_id like 'REG-%' and coalesce(v.activity, '') not in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card') then 'visits' end),
       (case when v.record_id like 'REG-%' then case v.activity when 'Review Giant QR' then 'giant' when 'KHQR Issue' then 'qrFix'
                                                                 when 'QR Merchant Onboarding' then 'onb' when 'Account Opening' then 'acc' end end),
       (case when v.record_id like 'PRF-%' then 'posTrn' end),
       (case v.activity when 'Booth Event' then 'booth' when 'Standby VIP Merchant' then 'vip' when 'Delivery Merchant Credit Card' then 'ccDel' end),
       -- (SQL 26) the other Merchant Visit activities, one key each
       (case when v.record_id like 'REG-%' and coalesce(v.activity, '') not in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card',
                                                                                'Review Giant QR', 'KHQR Issue', 'QR Merchant Onboarding', 'Account Opening')
             then 'mv:' || coalesce(nullif(btrim(v.activity), ''), 'Other') end)
     ) k(k)
     where k.k is not null
     group by 1, 4, 5
  ),
  q as (
    select x.staff_id, max(x.staff_name) as staff_name, max(x.branch_text) as branch_text,
           (x.submitted_at at time zone 'Asia/Phnom_Penh')::date as d,
           case x.activity when 'QR_REPLACEMENT' then 'qrRep' else 'qrNew' end as k,
           count(*) as n
      from public.qr_installations x
     where x.submitted_at >= p_from and x.submitted_at < p_to
       and (p_ids is null or x.staff_id = any (p_ids))
     group by 1, 4, 5
  ),
  qa as (                                            -- (Regional) KHQR details already removed by the retention: their daily totals
    select x.staff_id, max(x.staff_name) as staff_name, max(x.branch_text) as branch_text, x.day as d,
           case x.activity when 'QR_REPLACEMENT' then 'qrRep' else 'qrNew' end as k,
           sum(x.entries)::bigint as n
      from public.qr_daily_entries x
     where x.day >= (p_from at time zone 'Asia/Phnom_Penh')::date and x.day < (p_to at time zone 'Asia/Phnom_Penh')::date
       and (p_ids is null or x.staff_id = any (p_ids))
     group by 1, 4, 5
  ),
  c as (
    select x.staff_id, max(x.staff_name) as staff_name, max(x.branch_text) as branch_text,
           (x.submitted_at at time zone 'Asia/Phnom_Penh')::date as d, k.k, count(*) as n
      from public.cc_entries x
     cross join lateral (values ('ccChk'), (case when x.card_status = 'Onboarded Successfully' then 'ccOnb' end)) k(k)
     where x.submitted_at >= p_from and x.submitted_at < p_to
       and (p_ids is null or x.staff_id = any (p_ids)) and k.k is not null
     group by 1, 4, 5
  ),
  a as (
    select f.staff_id, f.staff_name, f.branch_text, f.d, f.k, f.n from f where f.k is not null
    union all select * from vk
    union all select * from q
    union all select * from qa
    union all select * from c
  )
  select a.staff_id, max(a.staff_name), max(a.branch_text), a.d, a.k, sum(a.n)::bigint
    from a
   where coalesce(a.staff_id, '') <> ''
   group by a.staff_id, a.d, a.k;
$function$
;
CREATE OR REPLACE FUNCTION app.kpi_visit_code(p_activity text, p_answers jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case
    when p_activity = 'Booth Event' then
      case when lower(btrim(coalesce(p_answers->>'Booth Duration', ''))) like 'half%' then 'MV_BOOTH_EVENT_HALF_DAY' else 'MV_BOOTH_EVENT_FULL_DAY' end
    when p_activity = 'Standby VIP Merchant' then
      case when lower(btrim(coalesce(p_answers->>'Standby Type', ''))) like 'half%' then 'MV_STANDBY_VIP_HALF_DAY' else 'MV_STANDBY_VIP_FULL_DAY' end
    else app.kpi_mv_code(p_activity)
  end;
$function$
;
CREATE OR REPLACE FUNCTION app.kpi_ev_raw(p_from timestamp with time zone, p_to timestamp with time zone, p_fc_on jsonb)
 RETURNS TABLE(d date, staff_id text, staff_name text, branch_id text, branch_text text, pos_install integer, pos_replace integer, pos_battery integer, sb_install integer, sb_replace integer, sb_maint integer, sb_return integer, khqr_install integer, khqr_replace integer, khqr_materials integer, cc_primary integer, cc_supp integer, extra_code text, is_base boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET max_parallel_workers_per_gather TO '0'
AS $function$
#variable_conflict use_column
begin
  return query
  select x.d::date, x.staff_id::text, x.staff_name::text, x.branch_id::text, x.branch_text::text,
         x.pos_install::integer, x.pos_replace::integer, x.pos_battery::integer, x.sb_install::integer, x.sb_replace::integer, x.sb_maint::integer, x.sb_return::integer, x.khqr_install::integer, x.khqr_replace::integer, x.khqr_materials::integer, x.cc_primary::integer, x.cc_supp::integer, x.extra_code::text, x.is_base::boolean
    from (
    select
      (coalesce(fe.recorded_at, fe.received_at) at time zone 'Asia/Phnom_Penh')::date as d,
      coalesce(nullif(trim(fe.staff_id), ''), 'UNKNOWN') as staff_id,
      nullif(trim(fe.staff_name), '') as staff_name,
      coalesce(fe.branch_id, case when fe.branch_id is null and nullif(trim(fe.branch_text), '') is not null then app.resolve_branch(fe.branch_text) end, 'UNASSIGNED') as branch_id,
      nullif(trim(fe.branch_text), '') as branch_text,
      (case when coalesce(fe.device_type, 'POS Terminal') <> 'Sound Box' and fe.kind = 'INSTALL' and fe.status in ('APPROVED', 'PENDING') and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on) <> 'POS_INTEGRATED' then 1 else 0 end) as pos_install,   -- (SQL 17)
      (case when coalesce(fe.device_type, 'POS Terminal') <> 'Sound Box' and fe.kind = 'REPLACE' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as pos_replace,
      (case when coalesce(fe.device_type, 'POS Terminal') <> 'Sound Box' and fe.kind = 'BATTERY' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as pos_battery,
      (case when fe.device_type = 'Sound Box' and fe.kind = 'INSTALL' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as sb_install,
      (case when fe.device_type = 'Sound Box' and fe.kind = 'REPLACE' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as sb_replace,
      (case when fe.device_type = 'Sound Box' and fe.kind = 'SB_MAINT' and fe.status in ('APPROVED', 'PENDING') and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on) = 'SB_MAINT' then 1 else 0 end) as sb_maint,
      (case when fe.device_type = 'Sound Box' and fe.kind = 'SB_RETURN' and fe.status in ('APPROVED', 'PENDING') then 1 else 0 end) as sb_return,
      0 as khqr_install, 0 as khqr_replace, 0 as khqr_materials,
      0 as cc_primary, 0 as cc_supp,
      case
        when (fe.kind not in ('INSTALL', 'REPLACE', 'BATTERY', 'SB_RETURN') or (fe.kind = 'INSTALL' and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on) = 'POS_INTEGRATED')) and fe.status in ('APPROVED', 'PENDING')
         and app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on) <> 'SB_MAINT'   -- (28 Nov 2026) app.kpi_field_code
        then app.kpi_field_code(fe.kind, fe.device_type, fe.source_record_id, fe.payload, fe.remarks, p_fc_on)
        else null
      end as extra_code,
      true as is_base
    from app.kpi_field_events fe
    where coalesce(fe.recorded_at, fe.received_at) >= p_from and (p_to is null or coalesce(fe.recorded_at, fe.received_at) < p_to)

    union all

    select
      (q.submitted_at at time zone 'Asia/Phnom_Penh')::date,
      coalesce(nullif(trim(q.staff_id), ''), 'UNKNOWN'),
      nullif(trim(q.staff_name), ''),
      coalesce(q.branch_id, case when q.branch_id is null and nullif(trim(q.branch_text), '') is not null then app.resolve_branch(q.branch_text) end, 'UNASSIGNED'),
      nullif(trim(q.branch_text), ''),
      0, 0, 0, 0, 0, 0, 0,
      (case when q.activity = 'NEW_INSTALLATION' then 1 else 0 end),
      (case when q.activity = 'QR_REPLACEMENT' then 1 else 0 end),
      coalesce(q.qr_count, 0)::int,
      0, 0,
      case when (q.activity = 'SUBMITTED' or q.status = 'FAILED_ATTEMPT') then 'KHQR_ONBOARD_FAIL' else null end,
      true
    from app.qr_entries_all q
    where q.submitted_at >= p_from and (p_to is null or q.submitted_at < p_to)

    union all

    select
      (c.submitted_at at time zone 'Asia/Phnom_Penh')::date,
      coalesce(nullif(trim(c.staff_id), ''), 'UNKNOWN'),
      nullif(trim(c.staff_name), ''),
      coalesce(c.branch_id, case when c.branch_id is null and nullif(trim(c.branch_text), '') is not null then app.resolve_branch(c.branch_text) end, 'UNASSIGNED'),
      nullif(trim(c.branch_text), ''),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      (case when c.review_status in ('CONFIRMED', 'PENDING') and c.request_type <> 'Add Supplementary Only' and c.card_status = 'Onboarded Successfully' then 1 else 0 end),
      (case when c.review_status in ('CONFIRMED', 'PENDING') then coalesce(jsonb_array_length(c.supplementary), 0)::int else 0 end),
      case when (c.card_status = 'Onboarding Failed' or c.review_status = 'NO_REVIEW') then 'CC_ONBOARD_FAIL' else null end,
      (c.review_status in ('CONFIRMED', 'PENDING'))
    from public.cc_entries c
    where (c.review_status in ('CONFIRMED', 'PENDING') or c.card_status = 'Onboarding Failed' or c.review_status = 'NO_REVIEW')
      and c.submitted_at >= p_from and (p_to is null or c.submitted_at < p_to)

    union all

    select
      (m.submitted_at at time zone 'Asia/Phnom_Penh')::date,
      coalesce(nullif(trim(m.staff_id), ''), 'UNKNOWN'),
      nullif(trim(m.staff_name), ''),
      coalesce(m.branch_id, case when m.branch_id is null and nullif(trim(m.branch_text), '') is not null then app.resolve_branch(m.branch_text) end, 'UNASSIGNED'),
      nullif(trim(m.branch_text), ''),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      case
        when m.activity ilike '%POS Operational Support%' or m.activity ilike '%POS Request%' then
          case
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%inspect%' then 'POS_OP_INSPECT'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%train%' then 'POS_OP_TRAIN'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%paper%' then 'POS_OP_PAPER'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%add%mat%' then 'POS_OP_ADD_MAT'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%return%mat%' then 'POS_OP_RET_MAT'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%other%' then 'POS_OP_OTHERS'
            else 'POS_MAINT'
          end
        when m.activity ilike '%SB Operational Support%' or m.activity ilike '%Sound Box Operational%' or m.activity ilike '%Sound Box Request%' then
          case
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%inspect%' then 'SB_OP_INSPECT'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%train%' then 'SB_OP_TRAIN'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%battery%' then 'SB_OP_BATTERY'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%add%mat%' then 'SB_OP_ADD_MAT'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%return%mat%' then 'SB_OP_RET_MAT'
            when coalesce(m.answers->>'Request Type', m.answers->>'request_type', m.remarks) ilike '%other%' then 'SB_OP_OTHERS'
            else 'SB_MAINT'
          end
        when m.activity = 'POS Terminal Inspection' then 'POS_OP_INSPECT'
        when m.activity in ('POS Refreshment Training', 'Refreshment Training') then 'POS_OP_TRAIN'
        when m.activity = 'Request Paper Roll' then 'POS_OP_PAPER'
        when m.activity = 'Request Add Material' then 'POS_OP_ADD_MAT'
        when m.activity = 'Request Return Materials' then 'POS_OP_RET_MAT'
        when m.activity = 'SB Inspection' then 'SB_OP_INSPECT'
        when m.activity = 'SB Refresh Training' then 'SB_OP_TRAIN'
        when m.activity = 'Battery Replacement' and (m.answers->>'Sound Box Request' is not null or m.activity ilike '%SB%') then 'SB_OP_BATTERY'
        when m.activity = 'Add Material' and (m.answers->>'Sound Box Request' is not null or m.activity ilike '%SB%') then 'SB_OP_ADD_MAT'
        when m.activity = 'Returns Material' and (m.answers->>'Sound Box Request' is not null or m.activity ilike '%SB%') then 'SB_OP_RET_MAT'
        when m.activity in ('Declined – Cash Only (No QR)', 'Declined - Cash Only (No QR)') then 'MV_DECLINED_CASH_ONLY_NO_QR'
        when m.activity not in ('Booth Event', 'Standby VIP Merchant') then vc.code      -- (SQL 14) only these two read the answers
        else app.kpi_visit_code(m.activity, m.answers)
      end,
      false
    from public.mv_visits m
    left join (select a.activity, app.kpi_visit_code(a.activity, null) as code      -- (SQL 14) once per activity
                 from (select distinct v.activity from public.mv_visits v
                        where v.submitted_at >= p_from and (p_to is null or v.submitted_at < p_to)) a) vc on vc.activity = m.activity
    where m.submitted_at >= p_from and (p_to is null or m.submitted_at < p_to)

    union all

    select x.d, x.staff_id, x.staff_name, x.branch_id, x.branch_text,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, x.code, false
    from app.kpi_distance_rows(p_from, p_to) x   -- (23 Dec 2026) distance bonus
    ) x(d, staff_id, staff_name, branch_id, branch_text, pos_install, pos_replace, pos_battery, sb_install, sb_replace, sb_maint, sb_return, khqr_install, khqr_replace, khqr_materials, cc_primary, cc_supp, extra_code, is_base);
end
$function$
;
CREATE OR REPLACE FUNCTION app.kpi_distance_can(p_code text, p_category text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select p_category in ('POS Terminal', 'Sound Box', 'KHQR', 'Merchant Visit', 'Credit Card')
     and p_code !~ '(_FAR_BONUS$|^MV_HO_|^CC_|^MV_BOOTH_EVENT_|^MV_STANDBY_VIP_|_FAIL$|^KHQR_PRINT_LAMINATE$)'
$function$
;
CREATE OR REPLACE FUNCTION public.kpi_distance_save(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me public.staff_profiles; v_start date; e jsonb; v_code text; v_km numeric; v_pts numeric; v_on boolean; v_n int := 0; b public.kpi_point_rules; v_del text := '';
begin
  select * into me from public.staff_profiles where user_id = auth.uid() and active and not must_change_password;
  if not found or me.role <> 'SUPER_ADMIN' then raise exception 'Only a Super Admin can change these KPI settings.' using errcode = '42501'; end if;
  if jsonb_typeof(p->'rules') is distinct from 'array' then raise exception 'No rules were sent.' using errcode = '22023'; end if;
  -- rules the Super Admin deleted: only the bonus rule goes, never a record or the normal points
  if jsonb_typeof(p->'deleted') = 'array' then
    for v_code in select value from jsonb_array_elements_text(p->'deleted') loop
      delete from public.kpi_distance_rules where code = v_code;
      if found then
        delete from public.kpi_point_rules where code = v_code returning * into b;
        v_del := v_del || ' · deleted: ' || b.sub_category; v_n := v_n + 1;
      end if;
    end loop;
  end if;
  if jsonb_array_length(p->'rules') > 0 then
    if coalesce(p->>'start_on', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose the first day of the bonus.' using errcode = '22023'; end if;
    v_start := (p->>'start_on')::date;
  end if;
  for e in select value from jsonb_array_elements(p->'rules') loop
    v_code := nullif(e->>'code', ''); v_on := coalesce((e->>'active')::boolean, false);
    if coalesce(e->>'min_km', '') !~ '^\d{1,3}(\.\d{1,2})?$' or coalesce(e->>'points', '') !~ '^\d{1,3}(\.\d{1,2})?$' then
      raise exception 'Enter the distance and the points as numbers (up to 2 decimals).' using errcode = '22023'; end if;
    v_km := (e->>'min_km')::numeric; v_pts := (e->>'points')::numeric;
    if v_km <= 0 or v_km > 500 then raise exception 'The distance must be from 0.01 to 500 km.' using errcode = '22023'; end if;
    if v_pts <= 0 or v_pts > 100 then raise exception 'The bonus points must be from 0.01 to 100.' using errcode = '22023'; end if;
    if v_code is null then
      select * into b from public.kpi_point_rules where code = e->>'base_code' and active;
      if not found or not app.kpi_distance_can(b.code, b.category) then raise exception 'Choose a sub-category for the new rule.' using errcode = '22023'; end if;
      if exists (select 1 from public.kpi_distance_rules where base_code = b.code) then raise exception '% already has a distance rule.', b.sub_category using errcode = '22023'; end if;
      v_code := case b.code when 'KHQR_INSTALL' then 'KHQR' when 'POS_INSTALL' then 'POS' when 'SB_INSTALL' then 'SB' else left(b.code, 24) end || '_FAR_BONUS';
      if exists (select 1 from public.kpi_point_rules where code = v_code) then v_code := left(b.code, 24) || '_' || upper(substr(md5(b.code), 1, 4)) || '_FAR_BONUS'; end if;
      insert into public.kpi_point_rules (code, category, sub_category, description, points, unit, active, is_system, sort_order, updated_by)
      values (v_code, b.category, case v_code when 'KHQR_FAR_BONUS' then 'KHQR Distance Bonus' when 'POS_FAR_BONUS' then 'POS Distance Bonus' when 'SB_FAR_BONUS' then 'Sound Box Distance Bonus'
                                  else left(b.sub_category, 100) || ' - Distance Bonus' end,
              left(b.sub_category, 200) || ' far from the branch (distance set in Distance bonus)', v_pts, b.unit, v_on, true,
              case v_code when 'KHQR_FAR_BONUS' then 160 when 'POS_FAR_BONUS' then 161 when 'SB_FAR_BONUS' then 162
                else (select coalesce(max(r.sort_order), 162) + 1 from public.kpi_point_rules r join public.kpi_distance_rules k on k.code = r.code where r.sort_order >= 162) end, me.name);
      insert into public.kpi_distance_rules (code, base_code) values (v_code, b.code);
    end if;
    update public.kpi_distance_rules set min_km = v_km, start_on = v_start, updated_by = me.name, updated_at = now() where code = v_code;
    if not found then raise exception 'Unknown distance rule.' using errcode = '22023'; end if;
    update public.kpi_point_rules set points = v_pts, points_regional = null, active = v_on, updated_by = me.name, updated_at = now() where code = v_code;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'No rules were sent.' using errcode = '22023'; end if;
  perform app.kpi_cache_reset();
  insert into public.audit_logs (title, detail, branch_id, action, target, actor_id, actor_emp, actor_name, role, status)
  values ('KPI Distance Bonus', coalesce((select string_agg(r.sub_category || ': ' || case when r.active then k.min_km || ' km or more, +' || r.points || ' pts' else 'off' end, ' · ' order by r.sort_order)
            from public.kpi_distance_rules k join public.kpi_point_rules r on r.code = k.code), 'no rules') || coalesce(' · from ' || v_start, '') || v_del,
         '100', 'KPI_DISTANCE_SAVE', 'kpi_distance_rules', me.user_id, me.emp_id, me.name, me.role, 'Success');
  return public.kpi_distance_get();
end $function$
;
drop function if exists public.qr_kyc_set(jsonb), public.kyc_switch_set(jsonb), public.kyc_switch_get(), app.kyc_follow(), app.kyc_save(public.qr_installations),
  public.eval_ticks_save(jsonb), public.eval_minus_save(jsonb), public.eval_page(jsonb), app.eval_points(date, date), app.eval_staff(), app.eval_me(), app.eval_items();
commit;
