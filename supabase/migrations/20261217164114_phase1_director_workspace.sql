-- Scoped, bounded director directory and review details. Never return auth emails or secrets.
create function app_private.confirmed_workspace_actor()
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and coalesce((select auth.jwt()) ->> 'is_anonymous','false') <> 'true'
    and exists (select 1 from auth.users u where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now()))
$$;
revoke all on function app_private.confirmed_workspace_actor() from public, anon, authenticated;

-- Keep existing approval routing, but require an active confirmed reviewer for reads and writes.
create or replace function app_private.can_review_director_request(p_role text,p_state text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app_private.confirmed_workspace_actor() and (
    app_private.is_platform_admin()
    or exists (select 1 from app_private.director_appointments d
       where d.user_id=(select auth.uid()) and d.revoked_at is null
         and ((p_role='local' and d.role='state' and d.state_code=p_state)
           or (p_role='state' and d.role='national')))
  )
$$;

create function app_private.get_director_application_detail(p_application_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id',a.id,'applicant_name',coalesce(nullif(concat_ws(' ',p.first_name,p.last_name),''),p.display_name),
    'applicant_city',p.city,'applicant_state',p.state,'requested_role',a.requested_role,
    'state_code',a.state_code,'statement',a.statement,'status',a.status,
    'business_name',a.business_name,'venue_address',a.venue_address,'venue_city',a.venue_city,
    'venue_postal_code',a.venue_postal_code,'created_at',a.created_at)
  from public.director_applications a join public.profiles p on p.id=a.applicant_user_id
  where a.id=p_application_id and a.applicant_user_id <> (select auth.uid())
    and app_private.can_review_director_request(a.requested_role,a.state_code)
$$;
revoke all on function app_private.get_director_application_detail(uuid) from public, anon, authenticated;
grant execute on function app_private.get_director_application_detail(uuid) to authenticated;
create function public.get_director_application_detail(p_application_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select app_private.get_director_application_detail(p_application_id) $$;
revoke all on function public.get_director_application_detail(uuid) from public, anon, authenticated;
grant execute on function public.get_director_application_detail(uuid) to authenticated;

create function app_private.get_director_workspace()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := (select auth.uid());
  admin boolean := app_private.is_platform_admin();
begin
  if not app_private.confirmed_workspace_actor() or
     not (admin or exists(select 1 from app_private.director_appointments
                            where user_id=actor and revoked_at is null)) then
    raise exception 'Director access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'directors', coalesce((select jsonb_agg(to_jsonb(r)) from (
      select d.role,d.state_code,p.display_name,p.city,p.state
      from app_private.director_appointments d
      join public.profiles p on p.id=d.user_id
      join auth.users u on u.id=d.user_id
      where d.revoked_at is null and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until<=now())
        and (admin or d.user_id=actor or d.role='national' or exists (
          select 1 from app_private.director_appointments mine
          where mine.user_id=actor and mine.revoked_at is null
           and (mine.role='national' or
             (mine.state_code=d.state_code and (mine.role='state' or d.role='state')))))
      order by case d.role when 'national' then 0 when 'state' then 1 else 2 end,
        d.state_code,p.display_name,d.id limit 100
    ) r),'[]'::jsonb),
    'applications', coalesce((select jsonb_agg(to_jsonb(r)) from (
      select a.id,coalesce(nullif(concat_ws(' ',p.first_name,p.last_name),''),p.display_name) as applicant_name
      from public.director_applications a join public.profiles p on p.id=a.applicant_user_id
      where a.status='pending' and a.applicant_user_id<>actor
        and app_private.can_review_director_request(a.requested_role,a.state_code)
      order by a.created_at desc,a.id limit 100
    ) r),'[]'::jsonb)
  );
end
$$;
revoke all on function app_private.get_director_workspace() from public, anon, authenticated;
grant execute on function app_private.get_director_workspace() to authenticated;
create function public.get_director_workspace()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select app_private.get_director_workspace() $$;
revoke all on function public.get_director_workspace() from public, anon, authenticated;
grant execute on function public.get_director_workspace() to authenticated;

-- Admin identities must not opt into the public player directory. Approved directors
-- continue to use the same profile for playing, without duplicating identities.
alter policy "users_update_only_own_profile" on public.profiles
  with check (id = (select auth.uid()) and (not discoverable or not (select app_private.is_platform_admin())));
