-- Phase 1: bounded and explicitly authorized staging admin overview.
create function app_private.get_platform_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or not app_private.is_platform_admin()
     or ((select auth.jwt()) ->> 'is_anonymous') = 'true'
     or not exists (select 1 from auth.users
                    where id = (select auth.uid()) and email_confirmed_at is not null)
  then
    raise exception 'Platform administrator access required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'counts', jsonb_build_object(
      'accounts', (select count(*) from auth.users),
      'confirmed', (select count(*) from auth.users where email_confirmed_at is not null),
      'pending', (select count(*) from public.director_applications where status = 'pending'),
      'directors', (select count(*) from app_private.director_appointments where revoked_at is null),
      'organizations', (select count(*) from public.organizations),
      'events', (select count(*) from public.events),
      'tournaments', (select count(*) from public.tournaments),
      'matches', (select count(*) from public.matches)
    ),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p)) from (
      select p.id, p.display_name, p.city, p.state, p.account_kind, p.discoverable,
             u.email_confirmed_at is not null as confirmed,
             exists(select 1 from app_private.platform_admins a
                    where a.user_id = p.id and a.disabled_at is null) as admin
      from public.profiles p join auth.users u on u.id = p.id
      order by p.created_at desc, p.id limit 25
    ) p), '[]'::jsonb),
    'directors', coalesce((select jsonb_agg(to_jsonb(d)) from (
      select p.display_name, d.role, d.state_code, d.granted_at
      from app_private.director_appointments d join public.profiles p on p.id = d.user_id
      where d.revoked_at is null order by d.granted_at desc, d.id limit 25
    ) d), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e)) from (
      select e.name, e.city, e.state, e.status, e.starts_at, o.name as organization,
        (select count(*) from public.tournaments t
          where t.organization_id = e.organization_id and t.event_id = e.id) as tournament_count
      from public.events e join public.organizations o on o.id = e.organization_id
      order by e.created_at desc, e.id limit 25
    ) e), '[]'::jsonb)
  );
end;
$$;
revoke all on function app_private.get_platform_admin_overview() from public, anon, authenticated;
grant execute on function app_private.get_platform_admin_overview() to authenticated;
create function public.get_platform_admin_overview()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select app_private.get_platform_admin_overview() $$;
revoke all on function public.get_platform_admin_overview() from public, anon, authenticated;
grant execute on function public.get_platform_admin_overview() to authenticated;

-- Evaluate session identity/claims once per statement rather than per favorite.
alter policy preview_favorites_read_own on public.preview_favorites
  using ((select auth.uid()) = user_id and ((select auth.jwt()) ->> 'is_anonymous') is distinct from 'true');
alter policy preview_favorites_add_own on public.preview_favorites
  with check ((select auth.uid()) = user_id and ((select auth.jwt()) ->> 'is_anonymous') is distinct from 'true');
alter policy preview_favorites_remove_own on public.preview_favorites
  using ((select auth.uid()) = user_id and ((select auth.jwt()) ->> 'is_anonymous') is distinct from 'true');
