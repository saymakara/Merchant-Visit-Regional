-- REGIONAL PORTAL ONLY. SQL 28 (2 Jan 2027): "KYC Merchant" filter on Merchant App Records > KHQR.
--   public.has_kyc: true when KYC was done with that KHQR entry. Read only; follows the reader's own access rules.
-- Nothing saved is changed. Safe to run more than once. Undo: supabase/undo/20270102_28_kyc_filter_undo.sql
begin;
create or replace function public.has_kyc(r public.qr_installations) returns boolean
language sql stable set search_path to '' as $f$
  select exists (select 1 from public.mv_visits v where v.record_id = 'KYC-' || substr(r.record_id, 4) and v.activity = 'KYC')
$f$;
revoke all on function public.has_kyc(public.qr_installations) from public, anon;
grant execute on function public.has_kyc(public.qr_installations) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;
