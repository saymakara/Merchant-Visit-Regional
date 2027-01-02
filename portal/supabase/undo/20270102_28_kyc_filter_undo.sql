-- Undo of Regional SQL 28. Put the portal page back first.
drop function if exists public.has_kyc(public.qr_installations);
notify pgrst, 'reload schema';
