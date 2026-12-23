-- Merchant Visit Regional 4.16.22 (23 Dec 2026): two new visit activities, as in the Phnom Penh app.
--   "Add Dual CCY"      -> KPI rule MV_ADD_DUAL_CCY, same points as QR Refreshment
--   "QR API Inspection" -> KPI rule MV_QR_API_INSPECTION, same points as POS Terminal Inspection. A check done together
--                          with a POS Terminal / SB Inspection is saved by the app as its own visit, so it counts too.
-- Points can be changed in KPI settings. A rule that already exists is kept. Nothing is deleted or changed.
-- Safe to run more than once.
insert into public.kpi_point_rules (code, category, sub_category, description, points, points_regional, unit, active, is_system, sort_order, updated_by, updated_at)
select n.code, 'Merchant Visit', n.sub, n.descr, coalesce(q.points, n.pts), q.points_regional, coalesce(q.unit, 'per visit'), coalesce(q.active, true), true, n.ord, 'MV 4.16.22', now()
  from (values
    ('MV_ADD_DUAL_CCY', 'Add Dual CCY', 'Merchant Visit app: visits with the activity "Add Dual CCY"', 'MV_QR_REFRESHMENT', 0::numeric, 152),
    ('MV_QR_API_INSPECTION', 'QR API Inspection', 'Merchant Visit app: visits with the activity "QR API Inspection" (also when done with a POS Terminal / SB Inspection)', 'POS_OP_INSPECT', 2::numeric, 153)
  ) n(code, sub, descr, src, pts, ord)
  left join public.kpi_point_rules q on q.code = n.src
on conflict (code) do nothing;

do $$ begin
  if app.kpi_mv_code('Add Dual CCY') <> 'MV_ADD_DUAL_CCY' or app.kpi_mv_code('QR API Inspection') <> 'MV_QR_API_INSPECTION' then
    raise exception 'Check: a new activity does not give its KPI code.';
  end if;
end $$;
