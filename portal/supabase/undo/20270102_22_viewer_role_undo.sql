-- REGIONAL PORTAL ONLY. Undo of SQL 22 (role "Viewer"). Put the portal page back first.
-- Accounts that were "Branch staff" before SQL 22 get that role back. Stops, changing nothing, while another Viewer account exists:
-- change or delete those accounts in Staff Directory first.
begin;

do $s$ begin
  if exists (select 1 from public.staff_profiles s where s.role = 'VIEWER' and not exists (select 1 from app.viewer_from_branch v where v.user_id = s.user_id)) then raise exception 'Undo SQL 22: a new account has the role Viewer. Nothing was changed.'; end if;
end $s$;

do $f$
declare x record; o record; v_def text; v_n int;
begin
  for x in select * from (values
    ('branch', 'p.active and p.role <> ''VIEWER'' and not p.must_change_password', 'p.active and not p.must_change_password'),
    ('ho_me', 'p.user_id = auth.uid() and p.role <> ''VIEWER'' and p.active', 'p.user_id = auth.uid() and p.active'),
    ('eval_me', 'p.active and p.role <> ''VIEWER'' and not p.must_change_password', 'p.active and not p.must_change_password'),
    ('eval_page', 'x.role in (''SUPER_ADMIN'', ''ADMIN'')', 'x.role in (''SUPER_ADMIN'', ''ADMIN'', ''VIEWER'')'),
    ('branch_confirm_receipt', 'not app.is_admin() and (v_branch is null or r.branch_id is distinct from v_branch)', 'not app.is_admin() and r.branch_id is distinct from v_branch'),
    ('admin_set_user_type', 'cur.role <> ''VIEWER''', 'cur.role <> ''BRANCH'''),
    ('admin_delete_staff', 'cur.role <> ''VIEWER''', 'cur.role <> ''BRANCH'''),
    ('admin_save_staff', '(v_role <> ''VIEWER'' or (cur.user_id is not null and cur.role <> ''VIEWER''))', '(v_role <> ''BRANCH'' or (cur.user_id is not null and cur.role <> ''BRANCH''))'),
    ('admin_save_staff', 'v_role not in (''SUPER_ADMIN'', ''ADMIN'', ''VIEWER'')', 'v_role not in (''SUPER_ADMIN'', ''ADMIN'', ''BRANCH'')'),
    ('admin_save_staff', 'replace(upper(coalesce(p->>''role'', ''VIEWER'')), ''BRANCH'', ''VIEWER'')', 'upper(coalesce(p->>''role'', ''BRANCH''))'),
    ('cc_list', 'where (v_all or e.branch_id::text = v_branch)', 'where (v_admin or e.branch_id::text = v_branch)'),
    ('cc_list', 'if not v_all and v_branch is null', 'if not v_admin and v_branch is null'),
    ('cc_list', '  v_branch text := app.branch(); v_all boolean := app.can_view_all();', '  v_branch text := app.branch();'),
    ('kpi_team_lead_list', 'app.can_view_all()', 'app.is_admin()'),
    ('perf_report', 'app.can_view_all()', 'app.is_admin()'),
    ('perf_page', 'app.can_view_all()', 'app.is_admin()'),
    ('perf_hours', 'app.can_view_all()', 'app.is_admin()'),
    ('qr_summary', 'app.can_view_all()', 'app.is_admin()'),
    ('qr_shared_mids', 'app.can_view_all()', 'app.is_admin()'),
    ('qr_month_history', 'app.can_view_all()', 'app.is_admin()'),
    ('mv_visit_summary', 'app.can_view_all()', 'app.is_admin()'),
    ('get_monthly_install_summary', 'app.can_view_all()', 'app.is_admin()'),
    ('cc_counts', 'app.can_view_all()', 'app.is_admin()'),
    ('pending_field_event_groups', 'app.can_view_all()', 'app.is_admin()')
  ) t(fn, a, b) loop
    v_n := 0;
    for o in select p.oid from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.proname = x.fn loop
      v_n := v_n + 1;
      v_def := pg_get_functiondef(o.oid);
      if position(x.b in v_def) > 0 and position(x.a in v_def) = 0 then continue; end if;   -- already done
      if position(x.a in v_def) = 0 then raise exception 'Undo SQL 22: % is not as expected. Nothing was changed.', x.fn; end if;
      execute replace(v_def, x.a, x.b);
    end loop;
    if v_n = 0 then raise exception 'Undo SQL 22: % not found. Nothing was changed.', x.fn; end if;
  end loop;
end $f$;

do $p$
declare r record; v text; v_n int := 0;
begin
  for r in select tablename, policyname, qual from pg_policies where schemaname = 'public' and cmd = 'SELECT'
             and policyname in ('fe_read', 'devices_read', 'hist_read', 'qr_att_read', 'qr_inst_read', 'qr_sum_read', 'req_read', 'mv_visits_read',
               'material_serials_read', 'material_qty_read', 'material_movements_read', 'device_kits_read', 'material_lost_read', 'material_counts_read',
               'qr_daily_entries_read', 'qr_daily_attempts_read', 'qr_daily_shared_read') loop
    v_n := v_n + 1;
    if r.qual like '%app.is_admin() AS%' then continue; end if;
    v := replace(r.qual, 'app.can_view_all() AS can_view_all', 'app.is_admin() AS is_admin');
    if v = r.qual then raise exception 'Undo SQL 22: the rule % is not as expected. Nothing was changed.', r.policyname; end if;
    execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename, v);
  end loop;
  if v_n <> 17 then raise exception 'Undo SQL 22: % of 17 read rules found. Nothing was changed.', v_n; end if;
end $p$;

alter table public.staff_profiles drop constraint if exists staff_profiles_role_check;
update public.staff_profiles set role = 'BRANCH' where role = 'VIEWER';
alter table public.staff_profiles add constraint staff_profiles_role_check check (role in ('SUPER_ADMIN', 'ADMIN', 'BRANCH'));
drop table app.viewer_from_branch;

drop function if exists app.can_view_all();
notify pgrst, 'reload schema';
commit;
