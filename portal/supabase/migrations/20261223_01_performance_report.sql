-- Regional portal + Merchant Visit app: Performance Report (23 Dec 2026)
-- The same report as the Phnom Penh portal, adapted to Regional:
--   * every active staff member is listed, also those with no activity (Phnom Penh listed its own region only)
--   * branches are matched by the branch link, so "201-Stung Treng Provincial Branch" and "Stung Treng Provincial Branch"
--     are one branch; staff without a link keep the name as written; "Regional Support" stays apart from Head Office
--   * KHQR details older than the retention period (kept as daily totals in qr_daily_entries) still count
--   * the switch "Branch report" per staff member (Staff Directory -> Merchant Visit Staff), read by the app's check-in
-- Reads only: no existing record is changed or deleted. Safe to run more than once.

begin;

-- 1 -- Branch report switch ------------------------------------------------------------------------------------------
alter table public.mv_staff add column if not exists branch_report boolean not null default false;

-- { staff_id, on } -> { staff_id, branch_report }   (Admin / Super Admin)
create or replace function public.mv_staff_set_branch_report(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id text := btrim(coalesce(p->>'staff_id', ''));
  v_on boolean;
  v_name text; v_branch text;
begin
  if coalesce(app.role(), '') not in ('SUPER_ADMIN', 'ADMIN') then
    raise exception 'Only an Admin can change Branch report.' using errcode = '42501';
  end if;
  if v_id = '' then
    raise exception 'INPUT: staff_id is required.' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'on') is distinct from 'boolean' then
    raise exception 'INPUT: on must be true or false.' using errcode = '22023';
  end if;
  v_on := (p->>'on')::boolean;
  update public.mv_staff set branch_report = v_on, updated_at = now()
   where staff_id = v_id
  returning name, branch_text into v_name, v_branch;
  if v_name is null then
    raise exception 'Staff ID % is not in the Merchant Visit staff list.', v_id using errcode = 'P0002';
  end if;
  insert into public.audit_logs (title, detail, branch_id, action, target, status)
  values ('Branch Report ' || case when v_on then 'On' else 'Off' end,
          v_name || ' (' || v_id || coalesce(', ' || v_branch, '') || ') '
          || case when v_on then 'can now export the whole branch Performance Report' else 'can export their own results only' end
          || ' · by ' || coalesce(app.label(), 'admin'),
          '100', 'MV_STAFF_BRANCH_REPORT', v_id, 'Success');
  return jsonb_build_object('staff_id', v_id, 'branch_report', v_on);
end $$;
revoke all on function public.mv_staff_set_branch_report(jsonb) from public, anon;
grant execute on function public.mv_staff_set_branch_report(jsonb) to authenticated;

-- The list now also returns branch_report (everything else unchanged)
create or replace function public.mv_staff_list()
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $$
begin
  if not exists (select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.active) then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object(
                'staff_id', m.staff_id, 'name', m.name, 'branch_text', m.branch_text, 'branch_id', m.branch_id,
                'supervisor', m.supervisor, 'region', m.region, 'active', m.active, 'manager', m.manager,
                'zone_lead', m.zone_lead, 'in_sheet', m.in_sheet, 'first_seen', m.first_seen, 'updated_at', m.updated_at,
                'telegram', m.telegram_username, 'branch_report', m.branch_report)
                order by m.region, m.branch_text nulls last, m.name), '[]'::jsonb)
                from public.mv_staff m),
    'state', (select jsonb_build_object('requested_at', s.requested_at, 'requested_by', s.requested_by, 'last_sync_at', s.last_sync_at,
                                        'last_count', s.last_count, 'last_regional', s.last_regional, 'last_result', s.last_result,
                                        'last_poll_at', s.last_poll_at, 'last_poll', s.last_poll)
                from app.mv_staff_sync_state s where s.id = 1));
end $$;
revoke all on function public.mv_staff_list() from public, anon;
grant execute on function public.mv_staff_list() to authenticated;

-- The app's 5-minute poll: also br_hash, and branch_reports (Staff IDs switched on) only when the list changed
create or replace function public.mv_staff_poll(p jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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
end $function$;
revoke all on function public.mv_staff_poll(jsonb) from public, anon, authenticated;
grant execute on function public.mv_staff_poll(jsonb) to service_role;

-- 2 -- Indexes for the period reads (small, built once) ---------------------------------------------------------------
create index if not exists field_events_perf_time_idx  on public.field_events (recorded_at);
create index if not exists field_events_perf_staff_idx on public.field_events (staff_id, recorded_at);
create index if not exists cc_entries_perf_staff_idx   on public.cc_entries (staff_id, submitted_at);

-- 3 -- Helpers ------------------------------------------------------------------------------------------------------
create or replace function app.perf_day(t text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare m text[];
begin
  m := regexp_match(coalesce(t, ''), '^\s*(\d{4})-(\d{2})-(\d{2})');
  if m is not null then return make_date(m[1]::int, m[2]::int, m[3]::int); end if;
  m := regexp_match(coalesce(t, ''), '^\s*(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})');
  if m is not null then
    return make_date(m[3]::int, (array_position(array['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'], lower(m[2]))), m[1]::int);
  end if;
  return null;
exception when others then return null;
end $$;
revoke all on function app.perf_day(text) from public, anon, authenticated;

-- The branch shown in the report: the name in the branch list (by the link), otherwise the text as written.
-- Head Office (100) is also the link of "Regional Support": those staff keep their own text.
create or replace function app.perf_branch(p_id text, p_text text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(b.name), '') from public.branches b where b.id = p_id and b.id <> '100'),
    nullif(regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g'), ''));
$$;
revoke all on function app.perf_branch(text, text) from public, anon, authenticated;

create or replace function app.perf_zone_lead(p_staff text, p_branch_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select t.staff_name from public.kpi_team_leads t where t.active and p_staff = any (t.member_ids) order by t.staff_id limit 1),
    (select t.staff_name from public.kpi_team_leads t where t.active and p_branch_id is not null and p_branch_id = any (t.branch_ids) order by t.staff_id limit 1));
$$;
revoke all on function app.perf_zone_lead(text, text) from public, anon, authenticated;

-- 4 -- The counts per staff member, day and kind -----------------------------------------------------------------------
create or replace function app.perf_counts(p_from timestamp with time zone, p_to timestamp with time zone, p_ids text[] default null::text[])
 returns table(staff_id text, staff_name text, branch_text text, day date, k text, n bigint)
 language sql
 stable security definer
 set search_path to ''
as $function$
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
$function$;
revoke all on function app.perf_counts(timestamptz, timestamptz, text[]) from public, anon, authenticated;

-- 5 -- The report ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.perf_booths_(p_from date, p_to date, p_branch text, p_sup text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with b as (
    select v.staff_id, max(v.staff_name) staff_name,
           lower(regexp_replace(btrim(coalesce(v.answers->>'Booth Tag', '')), '\s+', ' ', 'g')) tagk,
           min(btrim(v.answers->>'Booth Tag')) tag, min(btrim(v.answers->>'Booth Name')) bname,
           max(btrim(case when v.answers->>'Booth Owner' = 'Others' then coalesce(nullif(v.answers->>'Booth Owner Other', ''), 'Others') else v.answers->>'Booth Owner' end)) owner,
           coalesce(app.perf_day(v.answers->>'Booth Date'), (v.submitted_at at time zone 'Asia/Phnom_Penh')::date) bday,
           min(coalesce(h.f, 0)) hf, max(coalesce(h.t, 1439)) ht, max(v.answers->>'Booth Hours') hours
      from public.mv_visits v
      left join lateral (
        select least(1439, m[1]::int * 60 + m[2]::int) f, least(1439, m[3]::int * 60 + m[4]::int) t
          from regexp_match(coalesce(v.answers->>'Booth Hours', ''), '(\d{1,2})\s*[:.h]\s*(\d{2})\s*(?:–|—|-|to)\s*(\d{1,2})\s*[:.h]\s*(\d{2})', 'i') m
         where m is not null and least(1439, m[3]::int * 60 + m[4]::int) > least(1439, m[1]::int * 60 + m[2]::int)) h on true
     where v.activity = 'Booth Event'
       and v.submitted_at >= ((p_from - 31)::timestamp at time zone 'Asia/Phnom_Penh')
       and v.submitted_at <  ((p_to + 32)::timestamp at time zone 'Asia/Phnom_Penh')
     group by v.staff_id, 3, 7
  ),
  bb as (
    select b.*, app.perf_branch(m.branch_id, m.branch_text) sbranch, m.supervisor, m.name sname from b left join public.mv_staff m on m.staff_id = b.staff_id
     where b.bday between p_from and p_to and b.tagk <> ''
  ),
  keep as (                                          -- booths with at least one member in the scope
    select distinct tagk, bday from bb
     where (p_branch is null or lower(coalesce(bb.sbranch, '')) = lower(p_branch))
       and (p_sup is null or lower(coalesce(bb.supervisor, '')) = lower(p_sup))
  ),
  mem as (select bb.* from bb join keep using (tagk, bday)),
  qr as (
    select mem.tagk, mem.bday, mem.staff_id, x.activity
      from mem join public.qr_installations x
        on x.staff_id = mem.staff_id
       and x.submitted_at >= (mem.bday::timestamp at time zone 'Asia/Phnom_Penh')
       and x.submitted_at <  ((mem.bday + 1)::timestamp at time zone 'Asia/Phnom_Penh')
     where (extract(hour from x.submitted_at at time zone 'Asia/Phnom_Penh') * 60 + extract(minute from x.submitted_at at time zone 'Asia/Phnom_Penh')) between mem.hf and mem.ht
  ),
  vis as (
    select mem.tagk, mem.bday, mem.staff_id, x.activity
      from mem join public.mv_visits x
        on x.staff_id = mem.staff_id and x.record_id like 'REG-%'
       and coalesce(x.activity, '') not in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card')
       and x.submitted_at >= (mem.bday::timestamp at time zone 'Asia/Phnom_Penh')
       and x.submitted_at <  ((mem.bday + 1)::timestamp at time zone 'Asia/Phnom_Penh')
     where (extract(hour from x.submitted_at at time zone 'Asia/Phnom_Penh') * 60 + extract(minute from x.submitted_at at time zone 'Asia/Phnom_Penh')) between mem.hf and mem.ht
        or lower(regexp_replace(btrim(coalesce(x.answers->>'Tag', '')), '\s+', ' ', 'g')) = mem.tagk
  ),
  qa as materialized (                                            -- (SQL 19) counted once, not 7 lookups per member
    select qr.tagk, qr.bday, qr.staff_id,
           count(*) filter (where qr.activity <> 'QR_REPLACEMENT') qr_new,
           count(*) filter (where qr.activity = 'QR_REPLACEMENT') qr_rep
      from qr group by 1, 2, 3
  ),
  va as materialized (
    select vis.tagk, vis.bday, vis.staff_id, count(*) visits,
           count(*) filter (where vis.activity = 'QR Merchant Onboarding') onb,
           count(*) filter (where vis.activity = 'Account Opening') acc,
           count(*) filter (where vis.activity = 'Review Giant QR') giant,
           count(*) filter (where vis.activity = 'KHQR Issue') qr_fix
      from vis group by 1, 2, 3
  ),
  per as (
    select mem.tagk, mem.bday, mem.staff_id, coalesce(nullif(mem.sname, ''), mem.staff_name) staff_name, coalesce(mem.sbranch, '—') branch, mem.hours,
           coalesce(qa.qr_new, 0) qr_new, coalesce(qa.qr_rep, 0) qr_rep,
           coalesce(va.visits, 0) visits, coalesce(va.onb, 0) onb, coalesce(va.acc, 0) acc, coalesce(va.giant, 0) giant, coalesce(va.qr_fix, 0) qr_fix
      from mem
      left join qa on qa.tagk = mem.tagk and qa.bday = mem.bday and qa.staff_id = mem.staff_id
      left join va on va.tagk = mem.tagk and va.bday = mem.bday and va.staff_id = mem.staff_id
  )
  select coalesce(jsonb_agg(x.j order by x.bday desc, x.tag), '[]'::jsonb)
    from (
      select k.bday, min(per_tag.tag) tag, jsonb_build_object(
               'tag', min(per_tag.tag), 'name', coalesce(min(per_tag.bname), min(per_tag.tag)), 'owner', coalesce(max(per_tag.owner), '—'), 'day', k.bday,
               'staff', count(*),
               'qr_new', sum(p.qr_new), 'qr_rep', sum(p.qr_rep), 'visits', sum(p.visits), 'onb', sum(p.onb), 'acc', sum(p.acc),
               'giant', sum(p.giant), 'qr_fix', sum(p.qr_fix),
               'members', jsonb_agg(jsonb_build_object('id', p.staff_id, 'name', p.staff_name, 'branch', p.branch, 'hours', p.hours,
                            'qr_new', p.qr_new, 'qr_rep', p.qr_rep, 'visits', p.visits, 'onb', p.onb, 'acc', p.acc, 'giant', p.giant, 'qr_fix', p.qr_fix)
                            order by (p.qr_new + p.qr_rep + p.visits) desc, p.staff_name)) j
        from keep k
        join per p on p.tagk = k.tagk and p.bday = k.bday
        join mem per_tag on per_tag.tagk = p.tagk and per_tag.bday = p.bday and per_tag.staff_id = p.staff_id
       group by k.tagk, k.bday
    ) x;
$function$;
revoke all on function public.perf_booths_(date, date, text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.perf_report(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
AS $function$
declare
  v_from date := nullif(p->>'from', '')::date;
  v_to   date := nullif(p->>'to', '')::date;
  v_pf   date := nullif(p->>'pfrom', '')::date;
  v_pt   date := nullif(p->>'pto', '')::date;
  v_br   text := nullif(btrim(coalesce(p->>'branch', '')), '');
  v_sup  text := nullif(btrim(coalesce(p->>'supervisor', '')), '');
  v_tl   text := nullif(btrim(coalesce(p->>'zone_lead', '')), '');   -- (SQL 26) Team-Lead
  v_st   text := nullif(btrim(coalesce(p->>'staff', '')), '');       -- (SQL 26) one staff ID
  v_lo   timestamptz; v_hi timestamptz;
  v_out  jsonb;
begin
  if not app.is_admin() then
    raise exception 'Only an Admin can open the Performance Report.' using errcode = '42501';
  end if;
  if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 400 then
    raise exception 'INPUT: choose a period of up to 400 days.' using errcode = '22023';
  end if;
  if v_pf is null or v_pt is null or v_pt < v_pf or v_pt - v_pf > 400 then
    v_pt := v_from - 1; v_pf := v_pt - (v_to - v_from);
  end if;
  v_lo := (least(v_from, v_pf)::timestamp) at time zone 'Asia/Phnom_Penh';
  v_hi := ((greatest(v_to, v_pt) + 1)::timestamp) at time zone 'Asia/Phnom_Penh';

  with raw as (
    select * from app.perf_counts(v_lo, v_hi, null)
  ),
  who0 as (
    select r.staff_id,
           coalesce(nullif(m.name, ''), max(r.staff_name)) as name,
           coalesce(app.perf_branch(m.branch_id, m.branch_text), app.perf_branch(app.resolve_branch(max(r.branch_text)), max(r.branch_text)), '—') as branch,
           m.branch_id, m.supervisor, coalesce(m.active, false) as active, m.staff_id is not null as known
      from (select distinct staff_id, staff_name, branch_text from raw) r
      left join public.mv_staff m on m.staff_id = r.staff_id
     group by r.staff_id, m.staff_id, m.name, m.branch_text, m.branch_id, m.supervisor, m.active
    union
    select m.staff_id, m.name, coalesce(app.perf_branch(m.branch_id, m.branch_text), '—'), m.branch_id, m.supervisor, true, true
      from public.mv_staff m
     where m.active and m.in_sheet
       and not exists (select 1 from raw where raw.staff_id = m.staff_id)
  ),
  who as materialized (                              -- (SQL 26) the Team-Lead worked out once per person
    select w.*, app.perf_zone_lead(w.staff_id, w.branch_id) as zone_lead from who0 w
  ),
  sel as materialized (
    select w.* from who w
     where (v_br is null or lower(w.branch) = lower(v_br))
       and (v_sup is null or lower(coalesce(w.supervisor, '')) = lower(v_sup))
       and (v_tl is null or lower(coalesce(w.zone_lead, '')) = lower(v_tl))
       and (v_st is null or w.staff_id = v_st)
  ),
  cur as (
    select r.staff_id, r.k, sum(r.n) n from raw r join sel on sel.staff_id = r.staff_id
     where r.day between v_from and v_to group by r.staff_id, r.k
  ),
  prv as (
    select r.staff_id, r.k, sum(r.n) n from raw r join sel on sel.staff_id = r.staff_id
     where r.day between v_pf and v_pt group by r.staff_id, r.k
  ),
  curj as (select c.staff_id, jsonb_object_agg(c.k, c.n) j from cur c group by c.staff_id),
  prvj as (select c.staff_id, jsonb_object_agg(c.k, c.n) j from prv c group by c.staff_id)
  select jsonb_build_object(
    'period', jsonb_build_object('from', v_from, 'to', v_to, 'pfrom', v_pf, 'pto', v_pt),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', s.staff_id, 'name', s.name, 'branch', s.branch, 'supervisor', s.supervisor, 'active', s.active,
                'zone_lead', s.zone_lead,
                'cur', coalesce(cj.j, '{}'::jsonb),
                'prev', coalesce(pj.j, '{}'::jsonb))
                order by s.branch, s.name), '[]'::jsonb)
                from sel s left join curj cj on cj.staff_id = s.staff_id left join prvj pj on pj.staff_id = s.staff_id),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', d.day, 'k', d.k, 'n', d.n) order by d.day, d.k), '[]'::jsonb)
                from (select r.day, r.k, sum(r.n) n from raw r join sel on sel.staff_id = r.staff_id
                       where r.day between v_from and v_to and r.k not like 'mv:%' group by r.day, r.k) d),
    'pdaily', (select coalesce(jsonb_agg(jsonb_build_object('d', d.day, 'k', d.k, 'n', d.n) order by d.day, d.k), '[]'::jsonb)
                from (select r.day, r.k, sum(r.n) n from raw r join sel on sel.staff_id = r.staff_id
                       where r.day between v_pf and v_pt and r.k not like 'mv:%' group by r.day, r.k) d),
    'branches', (select coalesce(jsonb_agg(distinct w.branch), '[]'::jsonb) from who w),
    'supervisors', (select coalesce(jsonb_agg(distinct w.supervisor), '[]'::jsonb) from who w where coalesce(w.supervisor, '') <> ''),
    'zone_leads', (select coalesce(jsonb_agg(distinct t.staff_name), '[]'::jsonb) from public.kpi_team_leads t
                    where t.active and coalesce(t.staff_name, '') <> ''),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', w.staff_id, 'name', w.name, 'branch', w.branch, 'zone_lead', w.zone_lead, 'supervisor', w.supervisor)
                 order by w.name), '[]'::jsonb) from who w),
    'booths', (select coalesce(jsonb_agg(b.j order by b.o), '[]'::jsonb)
                 from jsonb_array_elements(public.perf_booths_(v_from, v_to, v_br, v_sup)) with ordinality b(j, o)
                where (v_tl is null and v_st is null)
                   or exists (select 1 from jsonb_array_elements(b.j->'members') x join sel on sel.staff_id = x->>'id')))
    into v_out;
  return v_out;
end $function$;
revoke all on function public.perf_report(jsonb) from public, anon;
grant execute on function public.perf_report(jsonb) to authenticated;

-- 6 -- Peak Hour ----------------------------------------------------------------------------------------------------
create or replace function public.perf_hours(p jsonb)
returns jsonb language plpgsql stable security definer set search_path to '' set statement_timeout to '20s' as $$
declare
  v_from date := nullif(p->>'from', '')::date;   v_to date := nullif(p->>'to', '')::date;
  v_pf   date := nullif(p->>'pfrom', '')::date;  v_pt date := nullif(p->>'pto', '')::date;
  v_ids  text[];
  a1 timestamptz; a2 timestamptz; b1 timestamptz; b2 timestamptz;
begin
  if not coalesce(app.is_admin(), false) then
    raise exception 'Only an Admin can open the Performance Report.' using errcode = '42501';
  end if;
  if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 400
     or v_pf is null or v_pt is null or v_pt < v_pf or v_pt - v_pf > 400 then
    raise exception 'INPUT: choose a period of up to 400 days.' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'staff_ids') = 'array' then
    v_ids := array(select jsonb_array_elements_text(p->'staff_ids'));
  end if;
  a1 := v_from::timestamp at time zone 'Asia/Phnom_Penh';  a2 := (v_to + 1)::timestamp at time zone 'Asia/Phnom_Penh';
  b1 := v_pf::timestamp at time zone 'Asia/Phnom_Penh';    b2 := (v_pt + 1)::timestamp at time zone 'Asia/Phnom_Penh';
  return (
    with x as (
      select e.staff_id, e.recorded_at t, 1 n from public.field_events e
       where ((e.recorded_at >= a1 and e.recorded_at < a2) or (e.recorded_at >= b1 and e.recorded_at < b2))
         and e.status not in ('SUPERSEDED', 'CANCELLED')
         and case when upper(split_part(coalesce(e.source_record_id, ''), '-', 1)) in ('PAM', 'SBO') then e.kind is distinct from 'REPLACE'
                  else upper(split_part(coalesce(e.source_record_id, ''), '-', 1)) in ('POS', 'SB', 'BAT', 'PIM', 'PRT', 'POC', 'SBM', 'SRT') end
      union all
      select v.staff_id, v.submitted_at,
             (v.record_id like 'REG-%' and coalesce(v.activity, '') not in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card'))::int
             + (v.record_id like 'PRF-%')::int
             + (coalesce(v.activity, '') in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card'))::int
        from public.mv_visits v
       where (v.submitted_at >= a1 and v.submitted_at < a2) or (v.submitted_at >= b1 and v.submitted_at < b2)
      union all
      select q.staff_id, q.submitted_at, 1 from public.qr_installations q
       where (q.submitted_at >= a1 and q.submitted_at < a2) or (q.submitted_at >= b1 and q.submitted_at < b2)
      union all
      select c.staff_id, c.submitted_at, 1 from public.cc_entries c
       where (c.submitted_at >= a1 and c.submitted_at < a2) or (c.submitted_at >= b1 and c.submitted_at < b2)
    ),
    g as (
      select extract(hour from x.t at time zone 'Asia/Phnom_Penh')::int h,
             sum(x.n) filter (where x.t >= a1 and x.t < a2) c, sum(x.n) filter (where x.t >= b1 and x.t < b2) q
        from x where coalesce(x.staff_id, '') <> '' and (v_ids is null or x.staff_id = any (v_ids))
       group by 1
    )
    select jsonb_build_object(
      'cur',  coalesce(jsonb_agg(jsonb_build_object('h', g.h, 'n', g.c) order by g.h) filter (where g.c > 0), '[]'::jsonb),
      'prev', coalesce(jsonb_agg(jsonb_build_object('h', g.h, 'n', g.q) order by g.h) filter (where g.q > 0), '[]'::jsonb),
      -- (Regional) KHQR entries kept as daily totals only: no hour any more
      'no_hour', (select coalesce(sum(e.entries), 0) from public.qr_daily_entries e
                   where (e.day between v_from and v_to or e.day between v_pf and v_pt) and (v_ids is null or e.staff_id = any (v_ids))))
      from g);
end $$;
revoke all on function public.perf_hours(jsonb) from public, anon;
grant execute on function public.perf_hours(jsonb) to authenticated, service_role;

-- 7 -- The app's report rows: { staff_ids: [..] (1-60), from, to }. Server key only ------------------------------------
create or replace function public.perf_rows(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '20s'
as $$
declare
  v_ids  text[];
  v_from timestamptz := nullif(p->>'from', '')::timestamptz;
  v_to   timestamptz := coalesce(nullif(p->>'to', '')::timestamptz, now() + interval '1 day');
begin
  select array_agg(distinct btrim(x)) into v_ids
    from jsonb_array_elements_text(case when jsonb_typeof(p->'staff_ids') = 'array' then p->'staff_ids' else '[]'::jsonb end) x
   where btrim(x) <> '';
  if v_ids is null or cardinality(v_ids) > 60 then
    raise exception 'INPUT: staff_ids (1 to 60) are required.' using errcode = '22023';
  end if;
  if v_from is null or v_to - v_from > interval '400 days' then
    raise exception 'INPUT: from is required (up to 400 days).' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'fe', (select coalesce(jsonb_agg(jsonb_build_object(
              'record_id', e.source_record_id, 'unit_no', e.unit_no, 'kind', e.kind, 'device_type', e.device_type,
              'serial', e.serial, 'old_serial', e.old_serial, 'old_battery', e.old_battery, 'new_battery', e.new_battery,
              'mid', e.mid, 'tid', e.tid, 'terminal_name', e.terminal_name, 'outlet_name', e.outlet_name,
              'branch', e.branch_text, 'staff_id', e.staff_id, 'staff_name', e.staff_name, 'at', e.recorded_at,
              'status', e.status, 'remarks', e.remarks, 'summary', e.payload->>'summary',
              'request_type', e.payload->>'request_type', 'location', e.payload->>'location', 'khan', e.payload->>'khan',
              'details', e.payload->'details')
              order by e.recorded_at, e.source_record_id, e.unit_no), '[]'::jsonb)
             from public.field_events e
            where e.staff_id = any (v_ids) and e.recorded_at >= v_from and e.recorded_at < v_to
              and e.status not in ('SUPERSEDED', 'CANCELLED')),
    'cc', (select coalesce(jsonb_agg(jsonb_build_object(
              'record_id', c.record_id, 'at', c.submitted_at, 'staff_id', c.staff_id, 'staff_name', c.staff_name, 'branch', c.branch_text,
              'request_type', c.request_type, 'card_status', c.card_status, 'fail_reason', c.fail_reason, 'full_name', c.full_name,
              'mid_or_acc', c.mid_or_acc, 'limit_usd', c.limit_usd, 'supplementary', jsonb_array_length(c.supplementary),
              'review_status', c.review_status, 'remarks', c.remarks)
              order by c.submitted_at, c.record_id), '[]'::jsonb)
             from public.cc_entries c
            where c.staff_id = any (v_ids) and c.submitted_at >= v_from and c.submitted_at < v_to),
    'ev', (select coalesce(jsonb_agg(jsonb_build_object(
              'record_id', v.record_id, 'at', v.submitted_at, 'staff_id', v.staff_id, 'staff_name', v.staff_name, 'branch', v.branch_text,
              'activity', v.activity, 'merchant_name', v.merchant_name, 'mid', v.mid, 'location', v.location, 'khan', v.khan,
              'remarks', v.remarks, 'answers', v.answers)
              order by v.submitted_at, v.record_id), '[]'::jsonb)
             from public.mv_visits v
            where v.staff_id = any (v_ids) and v.submitted_at >= v_from and v.submitted_at < v_to
              and (v.activity in ('Booth Event', 'Standby VIP Merchant', 'Delivery Merchant Credit Card') or v.record_id like 'PRF-%')));
end $$;
revoke all on function public.perf_rows(jsonb) from public, anon, authenticated;
grant execute on function public.perf_rows(jsonb) to service_role;

-- 8 -- Merchant Visit app: the records of SEVERAL staff members in one call -------------------------------------------
-- The two reads the app already uses (export, My Records) also take staff_ids (up to 200). Without staff_ids the answer is
-- exactly as before. An empty staff_ids list returns nothing (never everybody).
create or replace function public.mv_visit_rows(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with ex as (
    select array(select jsonb_array_elements_text(case when jsonb_typeof(p->'exclude') = 'array' then p->'exclude' else '[]'::jsonb end)) a,
           case when jsonb_typeof(p->'staff_ids') = 'array'
             then array(select btrim(s) from jsonb_array_elements_text(p->'staff_ids') s limit 200) end ids
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'record_id', v.record_id, 'submitted_at', v.submitted_at, 'staff_id', v.staff_id, 'staff_name', v.staff_name,
           'branch', v.branch_text, 'answers', v.answers, 'photo_link', v.photo_link, 'photo_count', v.photo_count) order by v.submitted_at, v.id), '[]'::jsonb)
    from (select x.* from public.mv_visits x, ex
           where x.record_id like 'REG-%' and coalesce(x.activity, '') <> all (ex.a)
             and x.submitted_at >= coalesce(nullif(p->>'from', '')::timestamptz, '-infinity')
             and x.submitted_at <  coalesce(nullif(p->>'to', '')::timestamptz, 'infinity')
             and (coalesce(p->>'staff_id', '') = '' or x.staff_id = btrim(p->>'staff_id'))
             and (ex.ids is null or x.staff_id = any (ex.ids))
           order by x.submitted_at, x.id
           offset greatest(coalesce(nullif(p->>'offset', '')::int, 0), 0)
           limit least(greatest(coalesce(nullif(p->>'limit', '')::int, 5000), 1), 5000)) v;
$function$;
revoke all on function public.mv_visit_rows(jsonb) from public, anon, authenticated;
grant execute on function public.mv_visit_rows(jsonb) to service_role;

create or replace function public.qr_export(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare v_lim integer := greatest(1, least(coalesce((p->>'limit')::int, 5000), 5000)); v_off integer := greatest(0, coalesce((p->>'offset')::int, 0));
        v_br text[]; v_ids text[]; v_out jsonb;
begin
  if jsonb_typeof(p->'branches') = 'array' then
    select array_agg(lower(btrim(x))) into v_br from jsonb_array_elements_text(p->'branches') x;
  end if;
  if jsonb_typeof(p->'staff_ids') = 'array' then
    v_ids := array(select btrim(x) from jsonb_array_elements_text(p->'staff_ids') x limit 200);
  end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.submitted_at, t.id), '[]'::jsonb) into v_out from (
    select q.id, q.record_id, q.submitted_at, q.captured_at, q.activity, q.merchant_name, q.merchant_name_kh, q.mid, q.qr_count,
           q.location, q.khan, q.latitude, q.longitude, q.remark, q.photo_count, q.telegram_link, q.staff_id, q.staff_name, q.branch_text
      from public.qr_installations q
     where (p->>'from' is null or q.submitted_at >= (p->>'from')::timestamptz)
       and (p->>'to' is null or q.submitted_at < (p->>'to')::timestamptz)
       and (coalesce(p->>'staff_id', '') = '' or q.staff_id = p->>'staff_id')
       and (v_ids is null or q.staff_id = any (v_ids))
       and (v_br is null or lower(btrim(coalesce(q.branch_text, ''))) = any (v_br))
     order by q.submitted_at, q.id
     offset v_off limit v_lim) t;
  return v_out;
end $function$;
revoke all on function public.qr_export(jsonb) from public, anon, authenticated;
grant execute on function public.qr_export(jsonb) to service_role;

-- Booth Event Results in the app: the Booth Event entries since "from" (at most the last 62 days)
create or replace function public.mv_booth_rows(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('record_id', x.record_id, 'submitted_at', x.submitted_at, 'staff_id', x.staff_id,
           'staff_name', x.staff_name, 'branch', x.branch_text, 'location', x.location, 'khan', x.khan, 'answers', x.answers)
           order by x.submitted_at, x.id), '[]'::jsonb)
    from public.mv_visits x
   where x.activity = 'Booth Event'
     and x.submitted_at >= greatest(coalesce(nullif(p->>'from', '')::timestamptz, now() - interval '45 days'), now() - interval '62 days');
$function$;
revoke all on function public.mv_booth_rows(jsonb) from public, anon, authenticated;
grant execute on function public.mv_booth_rows(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
