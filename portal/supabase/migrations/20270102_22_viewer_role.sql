-- REGIONAL PORTAL ONLY. SQL 22 (2 Jan 2027): portal role "Viewer" replaces "Branch staff", as Phnom Penh. Run after SQL 20 and SQL 21.
-- A Viewer sees the records of every branch and can change nothing.
--   * Every "Branch staff" account becomes a Viewer; which ones is kept in app.viewer_from_branch for the undo.
--   * app.can_view_all(): Super Admin, Admin or Viewer. Used only where records are READ.
--   * app.is_admin() is unchanged and still guards every change, so a Viewer is refused by all of them.
--   * app.branch() is empty for a Viewer, so the few changes allowed to a user of the branch are refused too.
--   * Credit card account numbers stay masked. Portal settings, accounts, the audit log and Staff Evaluation stay closed.
-- No visit, stock or KPI record is changed. Stops with an error, changing nothing, if something is not as expected. Can be run again.
begin;

do $s$ begin
  if to_regprocedure('public.eval_page(jsonb)') is null then raise exception 'SQL 22: please run Regional SQL 20 and SQL 21 first. Nothing was changed.'; end if;
end $s$;

create or replace function app.can_view_all() returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select coalesce((select p.role in ('SUPER_ADMIN', 'ADMIN', 'VIEWER') from public.staff_profiles p
                   where p.user_id = auth.uid() and p.active and not p.must_change_password), false)
$f$;
revoke all on function app.can_view_all() from public, anon;
grant execute on function app.can_view_all() to authenticated, service_role;

-- the accounts
create table if not exists app.viewer_from_branch (user_id uuid primary key, changed_at timestamptz not null default now());
alter table app.viewer_from_branch enable row level security;
revoke all on table app.viewer_from_branch from public, anon, authenticated;
insert into app.viewer_from_branch (user_id) select user_id from public.staff_profiles where role = 'BRANCH' on conflict do nothing;
alter table public.staff_profiles drop constraint if exists staff_profiles_role_check;
update public.staff_profiles set role = 'VIEWER' where role = 'BRANCH';
alter table public.staff_profiles add constraint staff_profiles_role_check check (role in ('SUPER_ADMIN', 'ADMIN', 'VIEWER'));

-- 1) the read rules of the tables
do $p$
declare r record; v text; v_n int := 0;
begin
  for r in select tablename, policyname, qual from pg_policies where schemaname = 'public' and cmd = 'SELECT'
             and policyname in ('fe_read', 'devices_read', 'hist_read', 'qr_att_read', 'qr_inst_read', 'qr_sum_read', 'req_read', 'mv_visits_read',
               'material_serials_read', 'material_qty_read', 'material_movements_read', 'device_kits_read', 'material_lost_read', 'material_counts_read',
               'qr_daily_entries_read', 'qr_daily_attempts_read', 'qr_daily_shared_read') loop
    v_n := v_n + 1;
    if r.qual like '%app.can_view_all() AS%' then continue; end if;
    v := replace(r.qual, 'app.is_admin() AS is_admin', 'app.can_view_all() AS can_view_all');
    if v = r.qual then raise exception 'SQL 22: the rule % is not as expected. Nothing was changed.', r.policyname; end if;
    execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename, v);
  end loop;
  if v_n <> 17 then raise exception 'SQL 22: % of 17 read rules found. Nothing was changed.', v_n; end if;
end $p$;

-- 2) the functions
do $f$
declare x record; o record; v_def text; v_n int;
begin
  for x in select * from (values
    ('pending_field_event_groups', 'app.is_admin()', 'app.can_view_all()'),
    ('cc_counts', 'app.is_admin()', 'app.can_view_all()'),
    ('get_monthly_install_summary', 'app.is_admin()', 'app.can_view_all()'),
    ('mv_visit_summary', 'app.is_admin()', 'app.can_view_all()'),
    ('qr_month_history', 'app.is_admin()', 'app.can_view_all()'),
    ('qr_shared_mids', 'app.is_admin()', 'app.can_view_all()'),
    ('qr_summary', 'app.is_admin()', 'app.can_view_all()'),
    ('perf_hours', 'app.is_admin()', 'app.can_view_all()'),
    ('perf_page', 'app.is_admin()', 'app.can_view_all()'),
    ('perf_report', 'app.is_admin()', 'app.can_view_all()'),
    ('kpi_team_lead_list', 'app.is_admin()', 'app.can_view_all()'),
    ('cc_list', '  v_branch text := app.branch();', '  v_branch text := app.branch(); v_all boolean := app.can_view_all();'),
    ('cc_list', 'if not v_admin and v_branch is null', 'if not v_all and v_branch is null'),
    ('cc_list', 'where (v_admin or e.branch_id::text = v_branch)', 'where (v_all or e.branch_id::text = v_branch)'),
    ('admin_save_staff', 'upper(coalesce(p->>''role'', ''BRANCH''))', 'replace(upper(coalesce(p->>''role'', ''VIEWER'')), ''BRANCH'', ''VIEWER'')'),
    ('admin_save_staff', 'v_role not in (''SUPER_ADMIN'', ''ADMIN'', ''BRANCH'')', 'v_role not in (''SUPER_ADMIN'', ''ADMIN'', ''VIEWER'')'),
    ('admin_save_staff', '(v_role <> ''BRANCH'' or (cur.user_id is not null and cur.role <> ''BRANCH''))', '(v_role <> ''VIEWER'' or (cur.user_id is not null and cur.role <> ''VIEWER''))'),
    ('admin_delete_staff', 'cur.role <> ''BRANCH''', 'cur.role <> ''VIEWER'''),
    ('admin_set_user_type', 'cur.role <> ''BRANCH''', 'cur.role <> ''VIEWER'''),
    ('branch_confirm_receipt', 'not app.is_admin() and r.branch_id is distinct from v_branch', 'not app.is_admin() and (v_branch is null or r.branch_id is distinct from v_branch)'),
    ('eval_page', 'x.role in (''SUPER_ADMIN'', ''ADMIN'', ''VIEWER'')', 'x.role in (''SUPER_ADMIN'', ''ADMIN'')'),
    ('eval_me', 'p.active and not p.must_change_password', 'p.active and p.role <> ''VIEWER'' and not p.must_change_password'),
    ('ho_me', 'p.user_id = auth.uid() and p.active', 'p.user_id = auth.uid() and p.role <> ''VIEWER'' and p.active'),
    ('branch', 'p.active and not p.must_change_password', 'p.active and p.role <> ''VIEWER'' and not p.must_change_password')
  ) t(fn, a, b) loop
    v_n := 0;
    for o in select p.oid from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.proname = x.fn loop
      v_n := v_n + 1;
      v_def := pg_get_functiondef(o.oid);
      if position(x.b in v_def) > 0 then continue; end if;   -- already done
      if position(x.a in v_def) = 0 then raise exception 'SQL 22: % is not as expected. Nothing was changed.', x.fn; end if;
      execute replace(v_def, x.a, x.b);
    end loop;
    if v_n = 0 then raise exception 'SQL 22: % not found. Nothing was changed.', x.fn; end if;
  end loop;
end $f$;

notify pgrst, 'reload schema';
commit;

-- what you should see: no BRANCH any more
select role, active, count(*) as accounts from public.staff_profiles group by 1, 2 order by 1, 2;
