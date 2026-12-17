-- Bounded, role-scoped operations read model. No new client write privileges.
create function app_private.can_view_director(p_user uuid,p_role text,p_state text)
returns boolean language sql stable security definer set search_path=''
as $$
  select app_private.confirmed_workspace_actor() and (
    p_user=(select auth.uid()) or p_role='national' or exists (
      select 1 from app_private.director_appointments d
      where d.user_id=(select auth.uid()) and d.revoked_at is null
        and (d.role='national' or
          (d.state_code=p_state and (d.role='state' or p_role='state')))
    )
  ) and exists(select 1 from app_private.director_appointments
      where user_id=(select auth.uid()) and revoked_at is null)
$$;
revoke all on function app_private.can_view_director(uuid,text,text) from public,anon,authenticated;

create function app_private.director_operations(p_section text,p_status text,p_search text,p_sort text,p_offset integer,p_director uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  actor uuid := (select auth.uid());
  search text := lower(left(coalesce(p_search,''),80));
  off integer := least(100000,greatest(0,coalesce(p_offset,0)));
  result jsonb;
  subject uuid;
  identity_row jsonb;
begin
  if not app_private.confirmed_workspace_actor() or not exists (
     select 1 from app_private.director_appointments where user_id=actor and revoked_at is null
  ) or app_private.is_platform_admin() then
    raise exception 'Director access required' using errcode='42501';
  end if;
  if p_section not in ('overview','approvals','directory','competition','profile') then
    raise exception 'Invalid section' using errcode='22023';
  end if;
  if p_section='profile' then
    select d.user_id,jsonb_build_object('id',d.id,'display_name',p.display_name,'city',p.city,'state',p.state,
      'role',d.role,'state_code',d.state_code,'granted_at',d.granted_at)
    into subject,identity_row
    from app_private.director_appointments d join public.profiles p on p.id=d.user_id
    join auth.users u on u.id=d.user_id
    where d.id=p_director and d.revoked_at is null and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=now())
      and app_private.can_view_director(d.user_id,d.role,d.state_code);
    if subject is null then raise exception 'Director profile unavailable' using errcode='42501'; end if;
  end if;
  with visible_directors as (
    select d.id,d.role,d.state_code,p.display_name,p.city,p.state,d.granted_at
    from app_private.director_appointments d join public.profiles p on p.id=d.user_id
    join auth.users u on u.id=d.user_id
    where d.revoked_at is null and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=now())
      and app_private.can_view_director(d.user_id,d.role,d.state_code)
  ), visible_approvals as (
    select a.id,a.requested_role,a.state_code,a.status,a.created_at,a.reviewed_at,
      p.display_name as applicant_name, reviewer.display_name as reviewer_name
    from public.director_applications a join public.profiles p on p.id=a.applicant_user_id
    left join public.profiles reviewer on reviewer.id=a.reviewed_by
    where a.applicant_user_id<>actor and app_private.can_review_director_request(a.requested_role,a.state_code)
  ), visible_events as (
    select e.id,e.name,e.venue,e.city,e.state,e.starts_at,e.status,o.name as organization,
      exists(select 1 from public.organization_memberships m where m.organization_id=e.organization_id
        and m.user_id=actor and m.status='active' and m.role in ('owner','director')) as managed
    from public.events e join public.organizations o on o.id=e.organization_id
    where exists(select 1 from app_private.director_appointments d where d.user_id=actor and d.revoked_at is null
      and (d.role='national' or (d.state_code=e.state and (d.role='state' or exists(
        select 1 from public.organization_memberships m where m.organization_id=e.organization_id
         and m.user_id=actor and m.status='active' and m.role in ('owner','director'))))))
    and (subject is null or exists(select 1 from app_private.authorization_audit audit
      where audit.actor_user_id=subject and audit.action='league_event_draft_created'
        and audit.organization_id=e.organization_id and audit.details->>'event_id'=e.id::text))
  ), director_page as (
    select * from visible_directors where (p_section='overview' or p_status='all' or role=p_status)
      and (p_section<>'directory' or strpos(lower(concat_ws(' ',display_name,city,state_code,state)),search)>0)
    order by case role when 'national' then 0 when 'state' then 1 else 2 end,display_name,id
    limit 25 offset case when p_section='directory' then off else 0 end
  ), approval_page as (
    select * from visible_approvals where (case when p_section='overview' then status='pending'
      else p_status='all' or status=p_status end)
      and (p_section<>'approvals' or strpos(lower(concat_ws(' ',applicant_name,state_code,requested_role,reviewer_name)),search)>0)
    order by case when p_sort='oldest' then created_at end asc,
      case when p_sort='reviewed' then reviewed_at end desc nulls last,created_at desc,id
    limit 25 offset case when p_section='approvals' then off else 0 end
  ), event_page as (
    select * from visible_events where (p_section='overview' or p_status='all' or status=p_status)
      and (p_section not in ('competition','profile') or strpos(lower(concat_ws(' ',name,venue,city,state,organization)),search)>0)
    order by case status when 'live' then 0 when 'scheduled' then 1 else 2 end, starts_at desc,id
    limit 25 offset case when p_section in ('competition','profile') then off else 0 end
  )
  select jsonb_build_object(
    'counts',jsonb_build_object(
      'directors',(select count(*) from visible_directors),
      'pending',(select count(*) from visible_approvals where status='pending'),
      'approved',(select count(*) from visible_approvals where status='approved'),
      'rejected',(select count(*) from visible_approvals where status='rejected'),
      'events',(select count(*) from visible_events),
      'live',(select count(*) from visible_events where status='live'),
      'drafts',(select count(*) from visible_events where status='draft')),
    'profile',identity_row,
    'directors',coalesce((select jsonb_agg(to_jsonb(d)) from director_page d),'[]'::jsonb),
    'applications',coalesce((select jsonb_agg(to_jsonb(a)) from approval_page a),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object(
      'tournament_count',(select count(*) from public.tournaments t where t.event_id=e.id),
      'participant_count',(select count(*) from public.event_participants p where p.event_id=e.id),
      'participants',case when p_section='profile' then coalesce((select jsonb_agg(to_jsonb(p)) from (select display_name from public.event_participants where event_id=e.id order by display_name,id limit 10) p),'[]'::jsonb) else '[]'::jsonb end,
      'tournaments',coalesce((select jsonb_agg(to_jsonb(t)) from (
        select name,format,status from public.tournaments where event_id=e.id order by created_at,id limit 10
      ) t),'[]'::jsonb)
    )) from event_page e),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function app_private.director_operations(text,text,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function app_private.director_operations(text,text,text,text,integer,uuid) to authenticated;
create function public.director_operations(p_section text,p_status text,p_search text,p_sort text,p_offset integer,p_director uuid)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.director_operations(p_section,p_status,p_search,p_sort,p_offset,p_director) $$;
revoke all on function public.director_operations(text,text,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.director_operations(text,text,text,text,integer,uuid) to authenticated;

-- Read the immutable review record only if the original application is within scope.
create or replace function app_private.get_director_application_detail(p_application_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object(
    'id',a.id,'applicant_name',coalesce(nullif(concat_ws(' ',p.first_name,p.last_name),''),p.display_name),
    'applicant_city',p.city,'applicant_state',p.state,'requested_role',a.requested_role,
    'state_code',a.state_code,'statement',a.statement,'status',a.status,
    'business_name',a.business_name,'venue_address',a.venue_address,'venue_city',a.venue_city,
    'venue_postal_code',a.venue_postal_code,'created_at',a.created_at,
    'audit',coalesce((select jsonb_agg(jsonb_build_object('decision',r.decision,'note',r.note,
      'recorded_at',r.recorded_at,'reviewer_name',reviewer.display_name) order by r.recorded_at,r.id)
      from app_private.director_review_audit r left join public.profiles reviewer on reviewer.id=r.reviewed_by
      where r.application_id=a.id),'[]'::jsonb))
  from public.director_applications a join public.profiles p on p.id=a.applicant_user_id
  where a.id=p_application_id and a.applicant_user_id<>(select auth.uid())
    and app_private.can_review_director_request(a.requested_role,a.state_code)
$$;

-- Players see only their own registration records, not the private roster or unpublished events.
create function app_private.player_competition_summary()
returns jsonb language sql stable security definer set search_path=''
as $$
  select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select e.name as event_name,e.starts_at,e.city,e.state,t.name as tournament_name,t.status,
      te.status as registration_status
    from public.event_participants ep
    join public.entry_members em on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id
    join public.tournament_entries te on te.organization_id=em.organization_id and te.event_id=em.event_id and te.tournament_id=em.tournament_id and te.id=em.entry_id
    join public.tournaments t on t.organization_id=te.organization_id and t.event_id=te.event_id and t.id=te.tournament_id
    join public.events e on e.organization_id=t.organization_id and e.id=t.event_id
    where app_private.confirmed_workspace_actor() and not app_private.is_platform_admin()
      and ep.profile_id=(select auth.uid()) and e.status<>'draft' and t.status<>'draft'
    order by e.starts_at desc,t.id limit 25
  ) r
$$;
revoke all on function app_private.player_competition_summary() from public,anon,authenticated;
grant execute on function app_private.player_competition_summary() to authenticated;
create function public.player_competition_summary()
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.player_competition_summary() $$;
revoke all on function public.player_competition_summary() from public,anon,authenticated;
grant execute on function public.player_competition_summary() to authenticated;
create index events_state_status_start_idx on public.events(state,status,starts_at);
create index tournaments_event_idx on public.tournaments(event_id);
create index event_participants_event_idx on public.event_participants(event_id);
create index authorization_audit_event_creator_idx on app_private.authorization_audit(actor_user_id,organization_id,(details->>'event_id'))
  where action='league_event_draft_created';
