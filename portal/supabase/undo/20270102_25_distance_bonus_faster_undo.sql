-- Undo of Regional SQL 25: the page then uses kpi_distance_get again (slower, same figures).
drop function if exists public.kpi_distance_rules_get();
drop function if exists public.kpi_distance_counts(jsonb);
notify pgrst, 'reload schema';
