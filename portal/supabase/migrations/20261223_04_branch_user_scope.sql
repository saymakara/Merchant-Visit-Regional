-- Regional portal: a Branch account sees its own branch only (23 Dec 2026)
--   * KPI figures, the Merchant Visit staff list, the management list and Branch Codes were readable for all of Regional by
--     any signed-in account. For a Branch account they now hold only the staff of its own branch (one by one) and itself.
--   * Admin and Super Admin: exactly the same answers as before. The shared KPI copies are not changed: the answer is
--     narrowed only when it leaves the database.
--   * Records (KHQR, POS / Sound Box, visits, credit cards, stock, audit) were already limited to the own branch.
-- Run after 20261223_01, _02 and _03. No data is changed or deleted. Safe to run more than once.

begin;

-- the branch a staff member belongs to: the staff list first, otherwise the branch of the record
create or replace function app.staff_home() returns table(staff_id text, branch_id text)
language sql stable security definer set search_path to '' as $$
  select upper(btrim(m.staff_id)), coalesce(m.branch_id, app.resolve_branch(m.branch_text))::text from public.mv_staff m
$$;

-- one KPI list (plain or packed { k: keys, n: names, r: rows }) with only the rows of the given branch or the given staff ID
create or replace function app.kpi_own_rows(a jsonb, p_branch text, p_emp text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_s int; v_b int; v_rows jsonb;
begin
  if jsonb_typeof(a) = 'array' then
    select coalesce(jsonb_agg(t.e order by t.n), '[]'::jsonb) into v_rows
      from jsonb_array_elements(a) with ordinality t(e, n)
      left join app.staff_home() h on h.staff_id = upper(btrim(t.e->>'staff_id'))
     where coalesce(h.branch_id, t.e->>'branch_id') = p_branch or upper(btrim(t.e->>'staff_id')) = p_emp;
    return v_rows;
  end if;
  if jsonb_typeof(a) is distinct from 'object' or jsonb_typeof(a->'r') is distinct from 'array' then return '[]'::jsonb; end if;
  select max(o - 1) filter (where k = 'staff_id'), max(o - 1) filter (where k = 'branch_id') into v_s, v_b
    from jsonb_array_elements_text(a->'k') with ordinality u(k, o);
  if v_s is null or v_b is null then return app.kpi_pack('[]'::jsonb); end if;
  -- the kept rows are packed again, so the names of other branches are not sent either
  select coalesce(jsonb_agg((
           select jsonb_object_agg(u.k, case when u.k in ('staff_name', 'branch_name') and jsonb_typeof(t.e->(u.o - 1)::int) = 'number'
                                             then a->'n'->((t.e->>(u.o - 1)::int)::int) else t.e->(u.o - 1)::int end)
             from jsonb_array_elements_text(a->'k') with ordinality u(k, o)) order by t.n), '[]'::jsonb) into v_rows
    from jsonb_array_elements(a->'r') with ordinality t(e, n)
    left join app.staff_home() h on h.staff_id = upper(btrim(t.e->>v_s))
   where coalesce(h.branch_id, t.e->>v_b) = p_branch or upper(btrim(t.e->>v_s)) = p_emp;
  return app.kpi_pack(v_rows);
end $$;

-- a KPI answer for the signed-in user: unchanged for Admins and for the server itself, the own branch for everyone else
create or replace function app.kpi_scope(x jsonb) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_branch text; v_emp text; f text; v jsonb := x;
begin
  if x is null or auth.uid() is null or app.is_admin() then return x; end if;
  select p.branch_id::text, upper(btrim(p.emp_id)) into v_branch, v_emp from public.staff_profiles p where p.user_id = auth.uid();
  foreach f in array array['staff', 'daily_staff', 'monthly_staff'] loop
    if v ? f then v := jsonb_set(v, array[f], app.kpi_own_rows(v->f, v_branch, v_emp)); end if;
  end loop;
  -- totals of all branches: left out (the page adds up its own staff)
  foreach f in array array['daily', 'weekly', 'monthly', 'quarterly', 'daily_branch'] loop
    if v ? f then v := jsonb_set(v, array[f], case when jsonb_typeof(v->f) = 'object' then app.kpi_pack('[]'::jsonb) else '[]'::jsonb end); end if;
  end loop;
  return v;
end $$;

create or replace function app.is_own_staff(p_staff_id text, p_home text) returns boolean
language sql stable security definer set search_path to '' as $$
  select app.is_admin() or exists (select 1 from public.staff_profiles p where p.user_id = auth.uid() and p.active
                                     and (p.branch_id::text = p_home or upper(btrim(p.emp_id)) = upper(btrim(p_staff_id))))
$$;

do $patch$
declare v text; f text := ''; r record;                                 -- every change of one function, then that function once
begin
  for r in select * from (values
    ('public.kpi_dashboard_summary_lite(timestamptz,timestamptz)', E'return app.kpi_lite_for(', E'return app.kpi_scope(app.kpi_lite_for(', 1),
    ('public.kpi_dashboard_summary_lite(timestamptz,timestamptz)', E'else null end\n  );\nend', E'else null end\n  ));   -- (23 Dec 2026) own branch\nend', 2),
    ('public.kpi_dashboard_summary(timestamptz,timestamptz)', E'return public.kpi_dashboard_summary(', E'return app.kpi_scope(public.kpi_dashboard_summary(', 1),
    ('public.kpi_dashboard_summary(timestamptz,timestamptz)', E'else null end\n  );\nend', E'else null end\n  ));   -- (23 Dec 2026) own branch\nend', 2),
    ('public.kpi_dashboard_staff_slice(timestamptz,timestamptz)', E'''staff'', v_cached->''staff''\n    );', E'''staff'', app.kpi_scope(jsonb_build_object(''staff'', v_cached->''staff''))->''staff''   -- (23 Dec 2026) own branch\n    );', 1),
    ('public.kpi_dashboard_staff_slice(timestamptz,timestamptz)', E'  return v_out;\n', E'  return app.kpi_scope(v_out);\n', 2),
    ('public.kpi_refresh_now(timestamptz,timestamptz,integer)', E'  return v_res || jsonb_build_object(''_built_ms_ago''', E'  return app.kpi_scope(v_res) || jsonb_build_object(''_built_ms_ago''', 1),
    ('public.kpi_management_list()', E'from public.kpi_management_staff m)', E'from public.kpi_management_staff m\n                    left join app.staff_home() h on h.staff_id = upper(btrim(m.staff_id))\n                   where app.is_own_staff(m.staff_id, h.branch_id))', 1),
    ('public.mv_staff_list()', E'from public.mv_staff m),', E'from public.mv_staff m\n               where v_admin or app.is_own_staff(m.staff_id, coalesce(m.branch_id, app.resolve_branch(m.branch_text))::text)),', 1),
    ('public.mv_staff_list()', E'AS $function$\nbegin\n', E'AS $function$\ndeclare v_admin boolean := app.is_admin();\nbegin\n', 2),
    ('public.branch_locations()', E'from public.mv_staff m where m.active\n', E'from public.mv_staff m where m.active and (v_admin or app.is_own_staff(m.staff_id, coalesce(m.branch_id, app.resolve_branch(m.branch_text))::text))\n', 1),
    ('public.branch_locations()', E'b.region is distinct from ''Phnom Penh''\n', E'b.region is distinct from ''Phnom Penh'' and (v_admin or b.id = app.branch())\n', 2),
    ('public.branch_locations()', E'AS $function$\nbegin\n', E'AS $function$\ndeclare v_admin boolean := app.is_admin();\nbegin\n', 3)
  ) t(fn, old, new, step) order by fn, step loop
    if r.fn <> f then
      if v is not null then execute v; end if;
      f := r.fn; v := replace(pg_get_functiondef(r.fn::regprocedure), E'\r', '');
    end if;
    if position(r.new in v) > 0 then continue; end if;                 -- already done
    if length(v) - length(replace(v, r.old, '')) <> length(r.old) then
      raise exception 'STOPPED: % is not the expected version (nothing changed)', r.fn; end if;
    v := replace(v, r.old, r.new);
  end loop;
  execute v;
end $patch$;

-- used inside the database only: the portal calls the functions with p_from / p_to
revoke execute on function public.kpi_dashboard_summary(date, date) from public, anon, authenticated;
revoke all on function app.staff_home() from public, anon, authenticated;
revoke all on function app.kpi_own_rows(jsonb, text, text) from public, anon, authenticated;
revoke all on function app.kpi_scope(jsonb) from public, anon, authenticated;
revoke all on function app.is_own_staff(text, text) from public, anon, authenticated;

commit;
