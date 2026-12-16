-- Applied by Supabase on 2026-12-16 to UCL staging only.
-- Retain the automatic RLS event trigger without allowing client roles
-- to call its privileged SECURITY DEFINER function directly.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
