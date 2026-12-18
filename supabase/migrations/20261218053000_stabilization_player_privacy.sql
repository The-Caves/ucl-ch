-- Separate public directory from account profiles. Existing IDs, self-update
-- grants and audit records are unchanged.
revoke select on public.profiles from public, anon;
drop policy "public_profiles_discoverable" on public.profiles;
alter policy "authenticated_profiles_visible" on public.profiles
  using (id = (select auth.uid()) or (select app_private.is_platform_admin()));

-- Deliberately public, bounded literal name/state search. The explicit result
-- columns are safe for both anonymous spectators and authenticated players.
-- Retain explicit discoverability preferences; don't publish hidden identities.
create function app_private.public_player_directory(p_search text)
returns table(id uuid, display_name text, state text)
language sql stable security definer set search_path=''
as $$
  select p.id,p.display_name,p.state
  from public.profiles p
  join auth.users u on u.id=p.id
  where p.discoverable and u.email_confirmed_at is not null and not u.is_anonymous
    and (u.banned_until is null or u.banned_until<=now())
    and not exists(select 1 from app_private.platform_admins a where a.user_id=p.id and a.disabled_at is null)
    and (strpos(lower(p.display_name),lower(left(btrim(coalesce(p_search,'')),80)))>0
      or strpos(lower(coalesce(p.state,'')),lower(left(btrim(coalesce(p_search,'')),80)))>0)
  order by lower(p.display_name),p.id limit 25
$$;
revoke all on function app_private.public_player_directory(text) from public,anon,authenticated;
grant execute on function app_private.public_player_directory(text) to anon,authenticated;
create function public.public_player_directory(p_search text default '')
returns table(id uuid, display_name text, state text)
language sql stable security invoker set search_path=''
as $$ select * from app_private.public_player_directory(p_search) $$;
revoke all on function public.public_player_directory(text) from public,anon,authenticated;
grant execute on function public.public_player_directory(text) to anon,authenticated;

-- Scope city fields within separately authorized director reads. Event control
-- and director-directory permissions are still checked by the calling RPC.
create function app_private.can_read_player_city(p_user uuid,p_state text,p_organization uuid default null)
returns boolean language sql stable security definer set search_path=''
as $$
  select coalesce((select auth.uid())=p_user,false)
    or (app_private.confirmed_workspace_actor() and (
      app_private.is_platform_admin() or (
        exists(select 1 from app_private.director_appointments d
          where d.user_id=(select auth.uid()) and d.revoked_at is null
            and (d.role='national' or d.state_code=upper(btrim(p_state))))
        and (p_organization is null or exists(select 1 from public.organization_memberships m
          where m.organization_id=p_organization and m.user_id=(select auth.uid())
            and m.status='active' and m.role in ('owner','director')))
      )
    ))
$$;
revoke all on function app_private.can_read_player_city(uuid,text,uuid) from public,anon,authenticated;

-- Keep existing lookup, roster and eligibility behavior, masking only location
-- details outside the caller's jurisdiction.
create or replace function app_private.competition_registration_candidates(p_event uuid,p_tournament uuid,p_search text)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; term text; pattern text; result jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  select * into t from public.tournaments where id=p_tournament and event_id=e.id
    and organization_id=e.organization_id;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.assert_private_registration(e,t);
  term:=lower(btrim(coalesce(p_search,'')));
  if char_length(term)<2 or char_length(term)>80 then return '[]'::jsonb; end if;
  -- Treat the query literally, not as a LIKE wildcard. Name/last-name/username prefix only.
  pattern:=replace(replace(replace(term,chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%';
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into result
  from (
    select p.id,p.display_name,p.username,case when app_private.can_read_player_city(p.id,p.state,e.organization_id) then p.city end as city,p.state
    from public.profiles p join auth.users u on u.id=p.id
    where u.email_confirmed_at is not null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=now())
      and not exists(select 1 from app_private.platform_admins a where a.user_id=p.id and a.disabled_at is null)
      and (lower(p.display_name) like pattern or lower(p.last_name) like pattern or p.username like pattern)
      and not exists (
        select 1 from public.event_participants ep join public.entry_members em
          on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id
        join public.tournament_entries te on te.organization_id=em.organization_id and te.event_id=em.event_id
          and te.tournament_id=em.tournament_id and te.id=em.entry_id
        where ep.organization_id=e.organization_id and ep.event_id=e.id and ep.profile_id=p.id
          and em.tournament_id=t.id and em.active and te.status<>'withdrawn'
      )
      and not exists (
        select 1 from public.event_participants ep
        join app_private.tournament_player_registrations r
          on r.organization_id=ep.organization_id and r.event_id=ep.event_id and r.participant_id=ep.id
        where ep.organization_id=e.organization_id and ep.event_id=e.id and ep.profile_id=p.id
          and r.tournament_id=t.id and r.status<>'withdrawn'
      )
      and (not app_private.rating_restricted(t) or app_private.eligible_rating_snapshot(t,p.id) is not null)
    order by lower(p.display_name),p.id limit 25
  ) c;
  return result;
end $$;

create or replace function app_private.competition_record(p_event uuid,p_tournament uuid,p_roster boolean,p_participant uuid,p_offset integer,p_search text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events; t public.tournaments; result jsonb; term text:=lower(left(coalesce(p_search,''),80));
  page_offset integer:=least(100000,greatest(0,coalesce(p_offset,0))); page_rows jsonb:='[]'::jsonb; total integer:=0;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Event unavailable' using errcode='42501';
  end if;
  if p_tournament is not null then
    select * into t from public.tournaments where id=p_tournament and event_id=e.id and organization_id=e.organization_id;
    if not found then raise exception 'Tournament unavailable' using errcode='42501'; end if;
  end if;
  if p_participant is not null and not p_roster then raise exception 'Invalid route' using errcode='22023'; end if;

  result:=jsonb_build_object('event',to_jsonb(e),'tournament',case when p_tournament is not null then to_jsonb(t) end,
    'board_count',(select count(*) from public.event_boards where organization_id=e.organization_id and event_id=e.id),
    'entry_count',(select count(*) from public.tournament_entries where organization_id=e.organization_id
      and event_id=e.id and tournament_id=p_tournament and rounder_round=0 and status<>'withdrawn'));
  if p_tournament is not null and not p_roster then
    result:=result||jsonb_build_object('rounders_started',exists(select 1 from app_private.tournament_rounders g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id),'bracket_generated',exists(select 1 from app_private.tournament_brackets g
      where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id));
    result:=result||jsonb_build_object('seed_plan',(
      select jsonb_build_object('id',p.id,'method',p.seeding_method,'entries',p.seed_entries,'locked',p.locked_at is not null)
      from app_private.tournament_seed_plans p
      where p.organization_id=e.organization_id and p.event_id=e.id and p.tournament_id=t.id
      order by p.revision desc limit 1
    ));
  end if;
  if t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then
    result:=result||jsonb_build_object(
      'pool_registration_count',(select count(*) from app_private.tournament_player_registrations r
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status<>'withdrawn'),
      'pool_checked_in_count',(select count(*) from app_private.tournament_player_registrations r
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status='checked_in'));
    if p_roster then
      with matched as (
        select ep.id,ep.display_name,ep.profile_id is not null as has_profile,case when app_private.can_read_player_city(pr.id,pr.state,e.organization_id) then pr.city end as city,pr.state,r.status
        from app_private.tournament_player_registrations r
        join public.event_participants ep on ep.organization_id=r.organization_id and ep.event_id=r.event_id and ep.id=r.participant_id
        left join public.profiles pr on pr.id=ep.profile_id
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id
          and (p_participant is null or ep.id=p_participant)
          and strpos(lower(ep.display_name),term)>0
      )
      select (select count(*) from matched),coalesce(jsonb_agg(to_jsonb(r) order by
        case when r.status='withdrawn' then 1 else 0 end,lower(r.display_name),r.id),'[]'::jsonb)
      into total,page_rows from (
        select * from matched order by case when status='withdrawn' then 1 else 0 end,lower(display_name),id
        limit 25 offset page_offset
      ) r;
    end if;
    return result||jsonb_build_object('roster_count',total,'roster',page_rows);
  end if;
  if p_roster and p_participant is null and t.format='fixed_doubles' then
    with matched as (
      select x.id,x.display_name,x.status,x.seed
      from public.tournament_entries x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
        and (strpos(lower(x.display_name),term)>0 or exists(
          select 1 from public.entry_members m join public.event_participants ep
            on ep.organization_id=m.organization_id and ep.event_id=m.event_id and ep.id=m.participant_id
          where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.entry_id=x.id
            and strpos(lower(ep.display_name),term)>0
        ))
    ), paged as (
      select * from matched order by case when status='withdrawn' then 1 else 0 end,lower(display_name),id
      limit 25 offset page_offset
    ), teams as (
      select p.*,coalesce((
        select jsonb_agg(jsonb_build_object('id',ep.id,'display_name',ep.display_name,'has_profile',ep.profile_id is not null,
          'city',case when app_private.can_read_player_city(pr.id,pr.state,e.organization_id) then pr.city end,'state',pr.state) order by m.slot)
        from public.entry_members m join public.event_participants ep
          on ep.organization_id=m.organization_id and ep.event_id=m.event_id and ep.id=m.participant_id
        left join public.profiles pr on pr.id=ep.profile_id
        where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.entry_id=p.id
      ),'[]'::jsonb) members from paged p
    )
    select (select count(*) from matched),coalesce(jsonb_agg(to_jsonb(teams) order by
      case when teams.status='withdrawn' then 1 else 0 end,lower(teams.display_name),teams.id),'[]'::jsonb)
      into total,page_rows from teams;
    return result||jsonb_build_object('team_roster_count',total,'team_roster',page_rows,'roster_count',0,'roster','[]'::jsonb);
  end if;
  if p_roster then
    with roster as (
      select distinct on (ep.id) ep.id,ep.display_name,ep.profile_id is not null as has_profile,
        case when app_private.can_read_player_city(pr.id,pr.state,e.organization_id) then pr.city end as city,pr.state,x.display_name as entry_name,x.status,x.seed
      from public.event_participants ep left join public.profiles pr on pr.id=ep.profile_id
      left join public.entry_members m on m.organization_id=ep.organization_id and m.event_id=ep.event_id
        and m.participant_id=ep.id and m.tournament_id=p_tournament
      left join public.tournament_entries x on x.organization_id=m.organization_id and x.event_id=m.event_id
        and x.tournament_id=m.tournament_id and x.id=m.entry_id
      where ep.organization_id=e.organization_id and ep.event_id=e.id and (p_tournament is null or x.id is not null)
        and (p_participant is null or ep.id=p_participant)
      order by ep.id,m.active desc nulls last,x.created_at desc nulls last,x.id
    ), matched as (
      select * from roster where strpos(lower(concat_ws(' ',display_name,entry_name)),term)>0
    )
    select (select count(*) from matched),coalesce(jsonb_agg(to_jsonb(r) order by r.display_name,r.id),'[]'::jsonb)
      into total,page_rows from (
        select * from matched order by display_name,id limit 25 offset page_offset
      ) r;
  end if;
  return result||jsonb_build_object('roster_count',total,'roster',page_rows);
end $$;

create or replace function app_private.get_director_workspace()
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
      select d.role,d.state_code,p.display_name,case when app_private.can_read_player_city(p.id,p.state) then p.city end as city,p.state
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

create or replace function app_private.director_operations(p_section text,p_status text,p_search text,p_sort text,p_offset integer,p_director uuid)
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
    select d.user_id,jsonb_build_object('id',d.id,'display_name',p.display_name,'city',case when app_private.can_read_player_city(p.id,p.state) then p.city end,'state',p.state,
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
    select d.id,d.role,d.state_code,p.display_name,case when app_private.can_read_player_city(p.id,p.state) then p.city end as city,p.state,d.granted_at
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
    select e.id,e.name,e.venue,e.city,e.state,e.starts_at,e.time_zone,e.event_tier,e.status,o.name as organization,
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
    select * from visible_events where (p_section='overview' or p_status='all' or (p_status='managed' and managed) or status=p_status)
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
      'drafts',(select count(*) from visible_events where status='draft'),
      'managed',(select count(*) from visible_events where managed),
      'scheduled',(select count(*) from visible_events where status='scheduled'),
      'completed',(select count(*) from visible_events where status='completed')),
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

-- Review jurisdiction authorizes the application, not necessarily the applicant profile city.
-- Preserve the existing review/audit scope; independently mask the profile location.
create or replace function app_private.get_director_application_detail(p_application_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object(
    'id',a.id,'applicant_name',coalesce(nullif(concat_ws(' ',p.first_name,p.last_name),''),p.display_name),
    'applicant_city',case when app_private.can_read_player_city(p.id,p.state) then p.city end,'applicant_state',p.state,'requested_role',a.requested_role,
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
