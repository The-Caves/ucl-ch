-- Blind draw and swap intake is a pool of individual registrations, not generated entries.
-- Private staging only: no automatic teams, seeds, results, payment or public registration.
create table app_private.tournament_player_registrations (
  organization_id uuid not null,
  event_id uuid not null,
  tournament_id uuid not null,
  participant_id uuid not null,
  status text not null default 'registered' check (status in ('registered','checked_in','withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id,event_id,tournament_id,participant_id),
  foreign key (organization_id,event_id,tournament_id)
    references public.tournaments(organization_id,event_id,id),
  foreign key (organization_id,event_id,participant_id)
    references public.event_participants(organization_id,event_id,id)
);
alter table app_private.tournament_player_registrations enable row level security;
revoke all on app_private.tournament_player_registrations from public,anon,authenticated;
create index tournament_player_registrations_participant_idx
  on app_private.tournament_player_registrations(organization_id,event_id,participant_id);
-- No direct client grants or policies. Authorized existing RPCs read/write the private pool.

create or replace function app_private.assert_private_registration(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$
begin
  perform app_private.lock_competition_grants(p_event.organization_id,p_event.state,p_event.event_tier);
  if p_event.status <> 'scheduled' or p_tournament.status not in ('draft','registration')
     or p_tournament.frozen or p_tournament.format not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap')
     or p_tournament.csr_min is not null or p_tournament.csr_max is not null
     or p_tournament.ppr_min is not null or p_tournament.ppr_max is not null then
    raise exception 'Registration requires a scheduled, unrestricted tournament' using errcode='22023';
  end if;
  if exists(select 1 from public.matches where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id)
     or exists(select 1 from public.tournament_entries where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id and seed is not null)
     or (p_tournament.format in ('blind_draw_doubles','singles_swap','doubles_swap') and exists(
       select 1 from public.tournament_entries where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id)) then
    raise exception 'Registration is locked once teams, seeds or matches have been generated' using errcode='22023';
  end if;
end $$;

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
    select p.id,p.display_name,p.username,p.city,p.state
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
    order by lower(p.display_name),p.id limit 25
  ) c;
  return result;
end $$;

-- Parent event and tournament are already locked by the existing transaction.
-- This helper is uncallable by client roles and independently verifies the format.
create function app_private.competition_pool_registration_write(
  e public.events,t public.tournaments,p_command text,p_player uuid
) returns jsonb language plpgsql volatile security invoker set search_path=''
as $$
declare p public.profiles; ep public.event_participants;
  prior_status text; next_status text;
begin
  if t.format not in ('blind_draw_doubles','singles_swap','doubles_swap') then
    raise exception 'Individual pool registration requires a draw or swap' using errcode='22023';
  end if;
  perform app_private.assert_private_registration(e,t);
  if p_command='register' then
    select pr.* into p from public.profiles pr join auth.users u on u.id=pr.id
      where pr.id=p_player and u.email_confirmed_at is not null and not u.is_anonymous
        and (u.banned_until is null or u.banned_until<=now())
        and not exists(select 1 from app_private.platform_admins a where a.user_id=pr.id and a.disabled_at is null)
      for share of pr,u;
    if not found then raise exception 'Player unavailable for registration' using errcode='42501'; end if;
    select * into ep from public.event_participants where organization_id=e.organization_id
      and event_id=e.id and profile_id=p.id;
  else
    select * into ep from public.event_participants where organization_id=e.organization_id
      and event_id=e.id and id=p_player;
    if not found then raise exception 'Participant unavailable' using errcode='42501'; end if;
  end if;
  if ep.id is not null then
    select r.status into prior_status from app_private.tournament_player_registrations r
      where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id
        and r.participant_id=ep.id for update;
  end if;
  if p_command='register' then
    if prior_status in ('registered','checked_in') then
      return jsonb_build_object('participant_id',ep.id,'status',prior_status,'changed',false);
    end if;
    if coalesce(t.registration_opens_at,e.registration_opens_at)>now()
       or coalesce(t.registration_closes_at,e.registration_closes_at)<now() then
      raise exception 'The registration window is closed' using errcode='22023';
    end if;
    -- For all draw/swap formats entry_capacity means individual players, never teams.
    if t.entry_capacity is not null and (select count(*) from app_private.tournament_player_registrations
       where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn')>=t.entry_capacity then
      raise exception 'Tournament player capacity reached' using errcode='22023';
    end if;
    if ep.id is null then
      if e.participant_capacity is not null and (select count(*) from public.event_participants
         where organization_id=e.organization_id and event_id=e.id)>=e.participant_capacity then
        raise exception 'Event capacity reached' using errcode='22023';
      end if;
      insert into public.event_participants(organization_id,event_id,profile_id,display_name)
        values(e.organization_id,e.id,p.id,p.display_name) returning * into ep;
    end if;
    next_status:='registered';
  else
    if prior_status is null then raise exception 'Participant is not registered in this tournament' using errcode='42501'; end if;
    if p_command='check_in' and prior_status='withdrawn' then
      raise exception 'Re-register this player before check-in' using errcode='22023';
    end if;
    next_status:=case when p_command='check_in' then 'checked_in' else 'withdrawn' end;
    if prior_status=next_status then
      return jsonb_build_object('participant_id',ep.id,'status',prior_status,'changed',false);
    end if;
  end if;
  insert into app_private.tournament_player_registrations(organization_id,event_id,tournament_id,participant_id,status)
    values(e.organization_id,e.id,t.id,ep.id,next_status)
    on conflict (organization_id,event_id,tournament_id,participant_id) do update
      set status=excluded.status,updated_at=now();
  if t.status='draft' then
    update public.tournaments set status='registration',revision=revision+1 where id=t.id;
  end if;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_pool_registration_'||p_command,e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'participant_id',ep.id,
        'format',t.format,'before_status',prior_status,'after_status',next_status));
  return jsonb_build_object('participant_id',ep.id,'status',next_status,'changed',true);
end $$;
revoke all on function app_private.competition_pool_registration_write(public.events,public.tournaments,text,uuid) from public,anon,authenticated;


create or replace function app_private.competition_registration_write(p_event uuid,p_tournament uuid,p_command text,p_player uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; p public.profiles; ep public.event_participants;
  te public.tournament_entries; prior_status text; next_status text;
begin
  if p_command is null or p_command not in ('register','check_in','withdraw') or p_player is null then
    raise exception 'Invalid registration request' using errcode='22023';
  end if;
  -- Consistent parent-first locks serialize capacity, duplicates and competition setup.
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where id=p_tournament and event_id=e.id
    and organization_id=e.organization_id for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  if t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then
    return app_private.competition_pool_registration_write(e,t,p_command,p_player);
  end if;
  perform app_private.assert_singles_registration(e,t);

  if p_command='register' then
    -- Director authorization and confirmed eligibility, independent of public discoverability.
    select pr.* into p from public.profiles pr join auth.users u on u.id=pr.id
      where pr.id=p_player and u.email_confirmed_at is not null and not u.is_anonymous
        and (u.banned_until is null or u.banned_until<=now())
        and not exists(select 1 from app_private.platform_admins a where a.user_id=pr.id and a.disabled_at is null)
      for share of pr,u;
    if not found then raise exception 'Player unavailable for registration' using errcode='42501'; end if;
    select * into ep from public.event_participants where organization_id=e.organization_id
      and event_id=e.id and profile_id=p.id;
  else
    select * into ep from public.event_participants where organization_id=e.organization_id
      and event_id=e.id and id=p_player;
    if not found then raise exception 'Participant unavailable' using errcode='42501'; end if;
  end if;
  if ep.id is not null then
    select x.* into te from public.entry_members em join public.tournament_entries x
      on x.organization_id=em.organization_id and x.event_id=em.event_id and x.tournament_id=em.tournament_id and x.id=em.entry_id
      where em.organization_id=e.organization_id and em.event_id=e.id and em.tournament_id=t.id
        and em.participant_id=ep.id order by em.active desc,x.created_at desc,x.id limit 1 for update of x;
  end if;
  prior_status:=te.status;
  if p_command='register' then
    if te.status in ('registered','checked_in') then
      return jsonb_build_object('participant_id',ep.id,'entry_id',te.id,'status',te.status,'changed',false);
    end if;
    if coalesce(t.registration_opens_at,e.registration_opens_at)>now()
       or coalesce(t.registration_closes_at,e.registration_closes_at)<now() then
      raise exception 'The registration window is closed' using errcode='22023';
    end if;
    if t.entry_capacity is not null and (select count(*) from public.tournament_entries
       where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn')>=t.entry_capacity then
      raise exception 'Tournament capacity reached' using errcode='22023';
    end if;
    if ep.id is null then
      if e.participant_capacity is not null and (select count(*) from public.event_participants
         where organization_id=e.organization_id and event_id=e.id)>=e.participant_capacity then
        raise exception 'Event capacity reached' using errcode='22023';
      end if;
      insert into public.event_participants(organization_id,event_id,profile_id,display_name)
        values(e.organization_id,e.id,p.id,p.display_name) returning * into ep;
    end if;
    if te.id is null then
      insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name)
        values(e.organization_id,e.id,t.id,ep.display_name) returning * into te;
      insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
        values(e.organization_id,e.id,t.id,te.id,ep.id,1);
    end if;
    next_status:='registered';
  else
    if te.id is null then raise exception 'Participant is not entered in this tournament' using errcode='42501'; end if;
    if p_command='check_in' and te.status='withdrawn' then
      raise exception 'Re-register this player before check-in' using errcode='22023';
    end if;
    next_status:=case when p_command='check_in' then 'checked_in' else 'withdrawn' end;
    if prior_status=next_status then
      return jsonb_build_object('participant_id',ep.id,'entry_id',te.id,'status',te.status,'changed',false);
    end if;
  end if;
  update public.tournament_entries set status=next_status where id=te.id
    and organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  if t.status='draft' then
    update public.tournaments set status='registration',revision=revision+1 where id=t.id;
  end if;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_registration_'||p_command,e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'participant_id',ep.id,
        'entry_id',te.id,'before_status',prior_status,'after_status',next_status));
  return jsonb_build_object('participant_id',ep.id,'entry_id',te.id,'status',next_status,'changed',true);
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
      and event_id=e.id and tournament_id=p_tournament and status<>'withdrawn'));
  if t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then
    result:=result||jsonb_build_object(
      'pool_registration_count',(select count(*) from app_private.tournament_player_registrations r
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status<>'withdrawn'),
      'pool_checked_in_count',(select count(*) from app_private.tournament_player_registrations r
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status='checked_in'));
    if p_roster then
      with matched as (
        select ep.id,ep.display_name,ep.profile_id is not null as has_profile,pr.city,pr.state,r.status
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
          'city',pr.city,'state',pr.state) order by m.slot)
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
        pr.city,pr.state,x.display_name as entry_name,x.status,x.seed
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

create or replace function app_private.competition_write(p_command text,p_event uuid,p_tournament uuid,p_expected_revision bigint,p_fields jsonb)
returns uuid language plpgsql volatile security definer set search_path=''
as $$
declare
  e public.events; t public.tournaments; v public.venues;
  selected_venue uuid; door_fee integer; entry_fee boolean;
  org uuid; jurisdiction text; tier text; zone text;
  before_row jsonb; after_row jsonb; reason text;
  start_time timestamptz; end_time timestamptz; opens_time timestamptz; closes_time timestamptz;
  name_value text; format_value text; elimination_value text;
begin
  if not app_private.confirmed_workspace_actor() or app_private.is_platform_admin() then
    raise exception 'A confirmed director account is required' using errcode='42501';
  end if;
  if p_command is null or p_command not in ('create_event','edit_event','schedule_event','cancel_event',
      'create_tournament','edit_tournament','cancel_tournament')
      or (p_command in ('create_event','edit_event','schedule_event','cancel_event') and p_tournament is not null)
      or p_event is null or p_fields is null or jsonb_typeof(p_fields)<>'object' or octet_length(p_fields::text)>16000 then
    raise exception 'Invalid competition request' using errcode='22023';
  end if;
  if p_command='create_event' then
    org := (p_fields->>'organization_id')::uuid;
    jurisdiction := p_fields->>'state';
    tier := p_fields->>'event_tier';
    if jurisdiction is null or jurisdiction not in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY') then
      raise exception 'Select a valid state' using errcode='22023';
    end if;
    perform app_private.lock_competition_grants(org,jurisdiction,tier);
    if p_expected_revision is not null then raise exception 'Invalid create revision' using errcode='22023'; end if;
  else
    select * into e from public.events where id=p_event for update;
    if not found then raise exception 'Event unavailable' using errcode='42501'; end if;
    org := e.organization_id; jurisdiction := e.state; tier := e.event_tier;
    perform app_private.lock_competition_grants(org,jurisdiction,tier);
    if p_command='edit_event' then
      tier:=p_fields->>'event_tier';
      perform app_private.lock_competition_grants(org,jurisdiction,tier);
    end if;
    if p_command in ('edit_event','schedule_event','cancel_event') and e.revision is distinct from p_expected_revision then
      raise exception 'Event changed. Refresh before saving.' using errcode='40001';
    end if;
  end if;

  if p_command in ('create_event','edit_event') then
    if p_command='edit_event' and (e.status not in ('draft','scheduled')
      or exists(select 1 from public.tournament_entries where event_id=e.id)
      or exists(select 1 from app_private.tournament_player_registrations where organization_id=e.organization_id and event_id=e.id)
      or exists(select 1 from public.matches where event_id=e.id)) then
      raise exception 'Only draft or scheduled events can be edited' using errcode='22023';
    end if;
    -- New UI sends venue_id even for a manually entered venue. Legacy callers
    -- may omit it; their incomplete historical locations are not promoted.
    if p_fields ? 'venue_id' then
      selected_venue:=nullif(p_fields->>'venue_id','')::uuid;
      if selected_venue is not null then
        select * into v from public.venues where id=selected_venue
          and organization_id=org and state=jurisdiction;
        if not found then raise exception 'Venue does not belong to this organization and state' using errcode='42501'; end if;
        p_fields:=p_fields||jsonb_build_object('venue',v.name,'venue_address',v.street_address,
          'city',v.city,'postal_code',v.postal_code,'time_zone',v.time_zone);
      else
        if char_length(trim(coalesce(p_fields->>'venue_address',''))) not between 3 and 200
          or trim(coalesce(p_fields->>'postal_code','')) !~ '^[0-9]{5}(-[0-9]{4})?$' then
          raise exception 'Enter a complete street address and valid US ZIP code' using errcode='22023';
        end if;
        if coalesce((p_fields->>'save_venue')::boolean,false) then
          insert into public.venues(organization_id,name,street_address,city,state,postal_code,time_zone)
            values(org,trim(p_fields->>'venue'),trim(p_fields->>'venue_address'),trim(p_fields->>'city'),
              jurisdiction,trim(p_fields->>'postal_code'),p_fields->>'time_zone')
          on conflict (organization_id,name,street_address,city,state,postal_code,time_zone)
            do update set name=excluded.name returning id into selected_venue;
        end if;
      end if;
    elsif p_command='edit_event' then
      selected_venue:=e.venue_id;
      if selected_venue is not null and (p_fields->>'venue',p_fields->>'venue_address',p_fields->>'city',p_fields->>'postal_code',p_fields->>'time_zone')
        is distinct from (e.venue,e.venue_address,e.city,e.postal_code,e.time_zone) then
        selected_venue:=null;
      end if;
    end if;
    door_fee:=case when p_fields ? 'door_fee_cents' then nullif(p_fields->>'door_fee_cents','')::integer else e.door_fee_cents end;
    zone:=p_fields->>'time_zone';
    if zone is null or zone not in ('UTC','America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','America/Adak','Pacific/Honolulu','America/Indiana/Indianapolis') then
      raise exception 'Select a supported venue time zone' using errcode='22023';
    end if;
    if tier is null or tier not in ('local','regional','state','open','national') then
      raise exception 'Select an event level' using errcode='22023';
    end if;
    name_value:=trim(p_fields->>'name');
    if char_length(coalesce(name_value,'')) not between 2 and 120
      or char_length(trim(coalesce(p_fields->>'venue',''))) not between 1 and 160
      or char_length(trim(coalesce(p_fields->>'city',''))) not between 1 and 100 then
      raise exception 'Event name, venue and city are required' using errcode='22023';
    end if;
    -- Venue wall-clock dates are converted centrally, not in the director's device zone.
    start_time:=(p_fields->>'starts_local')::timestamp at time zone zone;
    end_time:=nullif(p_fields->>'ends_local','')::timestamp at time zone zone;
    opens_time:=nullif(p_fields->>'registration_opens_local','')::timestamp at time zone zone;
    closes_time:=nullif(p_fields->>'registration_closes_local','')::timestamp at time zone zone;
    if start_time is null or not isfinite(start_time)
       or (start_time at time zone zone)<>(p_fields->>'starts_local')::timestamp
       or (end_time is not null and (end_time at time zone zone)<>(p_fields->>'ends_local')::timestamp)
       or (opens_time is not null and (opens_time at time zone zone)<>(p_fields->>'registration_opens_local')::timestamp)
       or (closes_time is not null and (closes_time at time zone zone)<>(p_fields->>'registration_closes_local')::timestamp) then
      raise exception 'Choose valid venue-local dates (including daylight saving time)' using errcode='22023';
    end if;
    if p_command='create_event' then
      insert into public.events(id,organization_id,name,venue,city,state,starts_at,event_tier,description,venue_address,postal_code,time_zone,
        ends_at,registration_opens_at,registration_closes_at,participant_capacity,venue_id,door_fee_cents)
      values(p_event,org,name_value,trim(p_fields->>'venue'),trim(p_fields->>'city'),jurisdiction,start_time,tier,
        coalesce(p_fields->>'description',''),coalesce(p_fields->>'venue_address',''),coalesce(p_fields->>'postal_code',''),zone,
        end_time,opens_time,closes_time,nullif(p_fields->>'participant_capacity','')::integer,selected_venue,door_fee)
      returning * into e;
    else
      before_row:=to_jsonb(e);
      update public.events set name=name_value,venue=trim(p_fields->>'venue'),city=trim(p_fields->>'city'),
        starts_at=start_time,event_tier=tier,description=coalesce(p_fields->>'description',''),
        venue_address=coalesce(p_fields->>'venue_address',''),postal_code=coalesce(p_fields->>'postal_code',''),time_zone=zone,
        ends_at=end_time,registration_opens_at=opens_time,registration_closes_at=closes_time,
        venue_id=selected_venue,door_fee_cents=door_fee,participant_capacity=nullif(p_fields->>'participant_capacity','')::integer,revision=revision+1
      where id=p_event returning * into e;
    end if;
    if exists(select 1 from public.tournaments x where x.event_id=e.id and x.status<>'cancelled'
      and (x.starts_at<e.starts_at or x.ends_at<=coalesce(x.starts_at,e.starts_at)
        or (e.ends_at is not null and (x.starts_at>e.ends_at or x.ends_at>e.ends_at))
        or x.registration_opens_at>coalesce(x.starts_at,e.starts_at)
        or x.registration_closes_at>coalesce(x.starts_at,e.starts_at))) then
      raise exception 'Event dates conflict with a tournament schedule' using errcode='22023';
    end if;
    after_row:=to_jsonb(e);
  elsif p_command='schedule_event' then
    if e.status<>'draft' or not exists(select 1 from public.tournaments where event_id=e.id and status='draft') then
      raise exception 'A draft event requires at least one draft tournament before scheduling' using errcode='22023';
    end if;
    before_row:=to_jsonb(e);
    update public.events set status='scheduled',revision=revision+1 where id=p_event returning * into e;
    after_row:=to_jsonb(e);
  elsif p_command='cancel_event' then
    reason:=trim(coalesce(p_fields->>'reason',''));
    if e.status not in ('draft','scheduled') or char_length(reason) not between 3 and 1000
      or exists(select 1 from public.tournaments where event_id=e.id and status not in ('draft','cancelled'))
      or exists(select 1 from public.tournament_entries where event_id=e.id)
      or exists(select 1 from app_private.tournament_player_registrations where organization_id=e.organization_id and event_id=e.id)
      or exists(select 1 from public.matches where event_id=e.id) then
      raise exception 'Cancellation requires a reason and an unstarted event without registrations' using errcode='22023';
    end if;
    -- Each child transition has its own audit before cancellation.
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
      select (select auth.uid()),'competition_cancel_tournament',org,jsonb_build_object('event_id',e.id,
        'tournament_id',x.id,'reason',reason,'before',to_jsonb(x),'after',to_jsonb(x)||jsonb_build_object('status','cancelled','revision',x.revision+1))
        from public.tournaments x where event_id=e.id and status='draft';
    update public.tournaments set status='cancelled',revision=revision+1 where event_id=e.id and status='draft';
    before_row:=to_jsonb(e);
    update public.events set status='cancelled',revision=revision+1 where id=p_event returning * into e;
    after_row:=to_jsonb(e);
  else
    if e.status not in ('draft','scheduled') or p_tournament is null then
      raise exception 'Event must be draft or scheduled to configure tournaments' using errcode='22023';
    end if;
    if p_command<>'create_tournament' then
      select * into t from public.tournaments where id=p_tournament and event_id=e.id for update;
      if not found then raise exception 'Tournament unavailable' using errcode='42501'; end if;
      if t.status<>'draft' or t.revision is distinct from p_expected_revision then
        raise exception 'Tournament is no longer editable or changed. Refresh first.' using errcode='40001';
      end if;
      if exists(select 1 from public.tournament_entries where tournament_id=t.id and event_id=e.id)
        or exists(select 1 from app_private.tournament_player_registrations where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id)
        or exists(select 1 from public.matches where tournament_id=t.id and event_id=e.id) then
        raise exception 'Tournament already has registrations or matches' using errcode='22023';
      end if;
      before_row:=to_jsonb(t);
    elsif p_expected_revision is not null then raise exception 'Invalid create revision' using errcode='22023';
    end if;
    if p_command='cancel_tournament' then
      reason:=trim(coalesce(p_fields->>'reason',''));
      if char_length(reason) not between 3 and 1000 then raise exception 'Cancellation reason required' using errcode='22023'; end if;
      update public.tournaments set status='cancelled',revision=revision+1 where id=p_tournament returning * into t;
    else
      name_value:=trim(p_fields->>'name'); format_value:=p_fields->>'format'; elimination_value:=p_fields->>'elimination';
      if format_value is null or format_value not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap')
        or elimination_value is null or elimination_value not in ('single','double')
        or char_length(coalesce(name_value,'')) not between 2 and 120 then
        raise exception 'Choose a valid tournament name, format and bracket' using errcode='22023';
      end if;
      if format_value in ('singles_swap','doubles_swap') and
        (nullif(p_fields->>'qualification_rounds','') is null or nullif(p_fields->>'pairing_method','') is null) then
        raise exception 'Swap formats require qualification rounds and pairing method' using errcode='22023';
      end if;
      entry_fee:=coalesce((p_fields->>'entry_fee_enabled')::boolean,
        coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0)>0);
      zone:=e.time_zone;
      start_time:=nullif(p_fields->>'starts_local','')::timestamp at time zone zone;
      end_time:=nullif(p_fields->>'ends_local','')::timestamp at time zone zone;
      opens_time:=nullif(p_fields->>'registration_opens_local','')::timestamp at time zone zone;
      closes_time:=nullif(p_fields->>'registration_closes_local','')::timestamp at time zone zone;
      if (start_time is not null and start_time<e.starts_at)
         or (e.ends_at is not null and (start_time>e.ends_at or end_time>e.ends_at))
         or (end_time is not null and end_time<=coalesce(start_time,e.starts_at))
         or opens_time>coalesce(start_time,e.starts_at)
         or closes_time>coalesce(start_time,e.starts_at)
         or opens_time>closes_time
         or (start_time is not null and (start_time at time zone zone)<>(p_fields->>'starts_local')::timestamp)
         or (end_time is not null and (end_time at time zone zone)<>(p_fields->>'ends_local')::timestamp)
         or (opens_time is not null and (opens_time at time zone zone)<>(p_fields->>'registration_opens_local')::timestamp)
         or (closes_time is not null and (closes_time at time zone zone)<>(p_fields->>'registration_closes_local')::timestamp) then
        raise exception 'Tournament dates must fit the event schedule and registration must close before start' using errcode='22023';
      end if;
      if p_command='create_tournament' then
        insert into public.tournaments(id,organization_id,event_id,name,format,elimination,description,entry_capacity,entry_fee_cents,
           seeding_method,qualification_rounds,pairing_method,round_limit,entry_fee_enabled,csr_min,csr_max,ppr_min,ppr_max,starts_at,ends_at,registration_opens_at,registration_closes_at)
        values(p_tournament,org,e.id,name_value,format_value,elimination_value,coalesce(p_fields->>'description',''),
          nullif(p_fields->>'entry_capacity','')::integer,case when entry_fee then coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0) else 0 end,
          coalesce(p_fields->>'seeding_method','random'),nullif(p_fields->>'qualification_rounds','')::integer,
          nullif(p_fields->>'pairing_method',''),nullif(p_fields->>'round_limit','')::integer,
          entry_fee,nullif(p_fields->>'csr_min','')::integer,nullif(p_fields->>'csr_max','')::integer,
          nullif(p_fields->>'ppr_min','')::numeric,nullif(p_fields->>'ppr_max','')::numeric,
          start_time,end_time,opens_time,closes_time) returning * into t;
      else
        update public.tournaments set name=name_value,format=format_value,elimination=elimination_value,
          description=coalesce(p_fields->>'description',''),entry_capacity=nullif(p_fields->>'entry_capacity','')::integer,
          entry_fee_cents=case when entry_fee then coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0) else 0 end,
          entry_fee_enabled=entry_fee,csr_min=nullif(p_fields->>'csr_min','')::integer,csr_max=nullif(p_fields->>'csr_max','')::integer,
          ppr_min=nullif(p_fields->>'ppr_min','')::numeric,ppr_max=nullif(p_fields->>'ppr_max','')::numeric,
          starts_at=start_time,ends_at=end_time,registration_opens_at=opens_time,registration_closes_at=closes_time,
          seeding_method=coalesce(p_fields->>'seeding_method','random'),
          qualification_rounds=nullif(p_fields->>'qualification_rounds','')::integer,pairing_method=nullif(p_fields->>'pairing_method',''),
          round_limit=nullif(p_fields->>'round_limit','')::integer,revision=revision+1
        where id=p_tournament returning * into t;
      end if;
    end if;
    after_row:=to_jsonb(t);
  end if;

  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_'||p_command,org,jsonb_build_object('event_id',p_event,'tournament_id',p_tournament,
      'reason',reason,'before',before_row,'after',after_row));
  -- Keep director ownership attribution compatible with the existing oversight query.
  if p_command='create_event' then
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
      values((select auth.uid()),'league_event_draft_created',org,jsonb_build_object('event_id',p_event,'state_code',jurisdiction));
  end if;
  return coalesce(p_tournament,p_event);
end $$;
