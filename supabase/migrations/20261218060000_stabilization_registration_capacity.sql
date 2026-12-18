-- Elimination entries: 128. Fixed doubles count teams; blind draw and doubles
-- elimination from rounders count up to 256 individual players. A nullable
-- configuration means the hard maximum, never unlimited registration.
alter table public.tournaments add column rounders_elimination_team_size smallint;
alter table public.tournaments add constraint rounders_elimination_team_size_valid
 check(rounders_elimination_team_size is null or
   (format in ('singles_swap','doubles_swap') and rounders_elimination_team_size in (1,2)));

-- Existing unspecific rounders retain their launch selection, subject to the
-- safe default registration limit. Newly configured rounders select a final
-- team size before registration, so that launch options cannot drift.
create function app_private.registration_hard_limit(p_format text,p_team_size smallint)
returns int language sql immutable security invoker set search_path=''
as $$ select case when p_format='blind_draw_doubles'
 or (p_format in ('singles_swap','doubles_swap') and coalesce(p_team_size,case when p_format='doubles_swap' then 2 else 1 end)=2)
 then 256 else 128 end $$;
revoke all on function app_private.registration_hard_limit(text,smallint) from public,anon,authenticated;
-- Minimum configured capacity is the smallest launchable roster, not a
-- minimum number of registrations required to accept the next participant.
create function app_private.registration_minimum(p_format text)
returns int language sql immutable security invoker set search_path=''
as $$ select case p_format when 'blind_draw_doubles' then 3
 when 'singles_swap' then 4 when 'doubles_swap' then 4 else 2 end $$;
revoke all on function app_private.registration_minimum(text) from public,anon,authenticated;
create function app_private.registration_capacity(t public.tournaments)
returns int language sql immutable security invoker set search_path=''
as $$ select least(coalesce(t.entry_capacity,app_private.registration_hard_limit(t.format,t.rounders_elimination_team_size)),
 app_private.registration_hard_limit(t.format,t.rounders_elimination_team_size)) $$;
revoke all on function app_private.registration_capacity(public.tournaments) from public,anon,authenticated;

-- Refuse to alter existing over-capacity records automatically. The staging
-- preflight found none. A failed validation requires a reviewed remediation,
-- not deleting registrations or altering completed tournament history.
alter table public.tournaments add constraint tournament_entry_capacity_launch_limit
 check(entry_capacity is null or entry_capacity<=case
   when format='blind_draw_doubles' or (format in ('singles_swap','doubles_swap')
     and coalesce(rounders_elimination_team_size,case when format='doubles_swap' then 2 else 1 end)=2)
   then 256 else 128 end);

-- Validate existing rows without changing historical settings. If any legacy
-- cap is below the format minimum, halt rollout for explicit remediation.
alter table public.tournaments add constraint tournament_entry_capacity_launch_minimum
 check(entry_capacity is null or entry_capacity>=case
   when format='blind_draw_doubles' then 3
   when format in ('singles_swap','doubles_swap') then 4 else 2 end);


create or replace function app_private.competition_pool_registration_write(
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
    if (select count(*) from app_private.tournament_player_registrations
       where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn' )>=app_private.registration_capacity(t) then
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
    perform app_private.record_rating_decision(e,t,ep.id,p.id);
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
    if (select count(*) from public.tournament_entries
       where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn' )>=app_private.registration_capacity(t) then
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
    perform app_private.record_rating_decision(e,t,ep.id,p.id);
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

create or replace function app_private.competition_team_registration_write(
  p_event uuid,p_tournament uuid,p_command text,p_player_a uuid,p_player_b uuid,p_entry uuid
) returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; p public.profiles; ep public.event_participants;
  te public.tournament_entries; prior_status text; next_status text;
  profile_ids uuid[]; participant_ids uuid[]:=array[]::uuid[]; player_names text[]:=array[]::text[];
  active_entries uuid[]; player_id uuid; i integer; missing_count integer:=0;
begin
  if p_command is null or p_command not in ('register','check_in','withdraw')
    or (p_command='register' and (p_player_a is null or p_player_b is null or p_player_a=p_player_b or p_entry is not null))
    or (p_command<>'register' and (p_entry is null or p_player_a is not null or p_player_b is not null)) then
    raise exception 'Choose two distinct players or a valid existing team' using errcode='22023';
  end if;
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where id=p_tournament and event_id=e.id
    and organization_id=e.organization_id for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.assert_private_registration(e,t);
  if t.format<>'fixed_doubles' then raise exception 'Fixed doubles team required' using errcode='22023'; end if;

  if p_command='register' then
    profile_ids:=array[p_player_a,p_player_b];
    foreach player_id in array profile_ids loop
      select pr.* into p from public.profiles pr join auth.users u on u.id=pr.id
        where pr.id=player_id and u.email_confirmed_at is not null and not u.is_anonymous
          and (u.banned_until is null or u.banned_until<=now())
          and not exists(select 1 from app_private.platform_admins a where a.user_id=pr.id and a.disabled_at is null)
        for share of pr,u;
      if not found then raise exception 'One or both players are unavailable for registration' using errcode='42501'; end if;
      select * into ep from public.event_participants where organization_id=e.organization_id
        and event_id=e.id and profile_id=player_id;
      participant_ids:=array_append(participant_ids,ep.id);
      player_names:=array_append(player_names,coalesce(ep.display_name,p.display_name));
      if ep.id is null then missing_count:=missing_count+1; end if;
    end loop;

    select coalesce(array_agg(m.entry_id),array[]::uuid[]) into active_entries
    from public.entry_members m where m.organization_id=e.organization_id and m.event_id=e.id
      and m.tournament_id=t.id and m.participant_id=any(participant_ids) and m.active;
    if cardinality(active_entries)>0 then
      if cardinality(active_entries)=2 and active_entries[1]=active_entries[2] then
        select * into te from public.tournament_entries where organization_id=e.organization_id
          and event_id=e.id and tournament_id=t.id and id=active_entries[1];
        return jsonb_build_object('entry_id',te.id,'status',te.status,'changed',false);
      end if;
      raise exception 'One or both players are already registered on another team' using errcode='22023';
    end if;

    if coalesce(t.registration_opens_at,e.registration_opens_at)>now()
       or coalesce(t.registration_closes_at,e.registration_closes_at)<now() then
      raise exception 'The registration window is closed' using errcode='22023';
    end if;
    if (select count(*) from public.tournament_entries where organization_id=e.organization_id
      and event_id=e.id and tournament_id=t.id and status<>'withdrawn' )>=app_private.registration_capacity(t) then
      raise exception 'Team capacity reached' using errcode='22023';
    end if;
    if e.participant_capacity is not null and (select count(*) from public.event_participants
       where organization_id=e.organization_id and event_id=e.id)+missing_count>e.participant_capacity then
      raise exception 'Event player capacity reached' using errcode='22023';
    end if;
    for i in 1..2 loop
      if participant_ids[i] is null then
        insert into public.event_participants(organization_id,event_id,profile_id,display_name)
          values(e.organization_id,e.id,profile_ids[i],player_names[i]) returning * into ep;
        participant_ids[i]:=ep.id;
      end if;
    end loop;

    for i in 1..2 loop
      perform app_private.record_rating_decision(e,t,participant_ids[i],profile_ids[i]);
    end loop;

    -- Reuse a withdrawn exact pair (even if selection order was reversed). New
    -- pairings get new entry IDs; the old team and memberships remain in history.
    select x.* into te from public.tournament_entries x
    where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.status='withdrawn'
      and (select count(*) from public.entry_members m where m.organization_id=e.organization_id
        and m.event_id=e.id and m.tournament_id=t.id and m.entry_id=x.id and m.participant_id=any(participant_ids))=2
    order by x.created_at desc,x.id limit 1 for update of x;
    prior_status:=te.status;
    if te.id is null then
      insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name)
        values(e.organization_id,e.id,t.id,left(player_names[1],78)||' / '||left(player_names[2],78)) returning * into te;
      insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
        values(e.organization_id,e.id,t.id,te.id,participant_ids[1],1),
              (e.organization_id,e.id,t.id,te.id,participant_ids[2],2);
    end if;
    next_status:='registered';
  else
    select * into te from public.tournament_entries where organization_id=e.organization_id and event_id=e.id
      and tournament_id=t.id and id=p_entry for update;
    if not found then raise exception 'Team unavailable' using errcode='42501'; end if;
    select array_agg(m.participant_id order by m.slot) into participant_ids
      from public.entry_members m where m.organization_id=e.organization_id and m.event_id=e.id
        and m.tournament_id=t.id and m.entry_id=te.id;
    if coalesce(cardinality(participant_ids),0)<>2 then
      raise exception 'Fixed doubles entry must have exactly two members' using errcode='22023';
    end if;
    prior_status:=te.status;
    if p_command='check_in' and te.status='withdrawn' then
      raise exception 'Re-register this team before check-in' using errcode='22023';
    end if;
    next_status:=case when p_command='check_in' then 'checked_in' else 'withdrawn' end;
    if prior_status=next_status then
      return jsonb_build_object('entry_id',te.id,'status',te.status,'changed',false);
    end if;
  end if;
  update public.tournament_entries set status=next_status where organization_id=e.organization_id
    and event_id=e.id and tournament_id=t.id and id=te.id;
  if t.status='draft' then
    update public.tournaments set status='registration',revision=revision+1 where id=t.id;
  end if;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_team_registration_'||p_command,e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'entry_id',te.id,
        'participant_ids',participant_ids,'before_status',prior_status,'after_status',next_status));
  return jsonb_build_object('entry_id',te.id,'status',next_status,'changed',true);
end $$;

create or replace function app_private.competition_write(p_command text,p_event uuid,p_tournament uuid,p_expected_revision bigint,p_fields jsonb)
returns uuid language plpgsql volatile security definer set search_path=''
as $$
declare
  final_team_size smallint;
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
      if format_value in ('singles_swap','doubles_swap') then
        final_team_size:=coalesce(nullif(p_fields->>'rounders_elimination_team_size','')::smallint,
          case when p_command='edit_tournament' and t.format=format_value then t.rounders_elimination_team_size end,
          case when format_value='doubles_swap' then 2 else 1 end);
        if final_team_size not in (1,2) then
          raise exception 'Choose singles or doubles elimination teams' using errcode='22023';
        end if;
      elsif nullif(p_fields->>'rounders_elimination_team_size','') is not null then
        raise exception 'Elimination team selection applies only to rounders' using errcode='22023';
      end if;
      if nullif(p_fields->>'entry_capacity','')::int not between app_private.registration_minimum(format_value)
          and app_private.registration_hard_limit(format_value,final_team_size) then
        raise exception 'Entry capacity must be %–% % for this format',
          app_private.registration_minimum(format_value),app_private.registration_hard_limit(format_value,final_team_size),
          case when format_value='fixed_doubles' then 'teams' else 'players' end using errcode='22023';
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
           seeding_method,qualification_rounds,pairing_method,rounders_elimination_team_size,round_limit,entry_fee_enabled,csr_min,csr_max,ppr_min,ppr_max,starts_at,ends_at,registration_opens_at,registration_closes_at)
        values(p_tournament,org,e.id,name_value,format_value,elimination_value,coalesce(p_fields->>'description',''),
          nullif(p_fields->>'entry_capacity','')::integer,case when entry_fee then coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0) else 0 end,
          coalesce(p_fields->>'seeding_method','random'),nullif(p_fields->>'qualification_rounds','')::integer,
          nullif(p_fields->>'pairing_method',''),final_team_size,nullif(p_fields->>'round_limit','')::integer,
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
          qualification_rounds=nullif(p_fields->>'qualification_rounds','')::integer,pairing_method=nullif(p_fields->>'pairing_method',''),rounders_elimination_team_size=final_team_size,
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

create or replace function app_private.competition_seed_write(p_event uuid,p_tournament uuid,p_command text,p_plan uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; plan app_private.tournament_seed_plans;
  roster jsonb; entries jsonb; row jsonb; member jsonb; entry_id uuid; slot_number int;
  n int; max_people int; plan_id uuid;
begin
  if p_command is null or p_command not in ('prepare','lock') or (p_command='prepare' and p_plan is not null)
     or (p_command='lock' and p_plan is null) then
    raise exception 'Invalid seed command' using errcode='22023';
  end if;
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  select * into plan from app_private.tournament_seed_plans
    where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id order by revision desc limit 1 for update;
  if p_command='lock' and plan.id=p_plan and plan.locked_at is not null then
    return jsonb_build_object('id',plan.id,'status','locked','changed',false);
  end if;
  if t.format not in ('singles','fixed_doubles','blind_draw_doubles') or t.seeding_method not in ('random','csr','ppr','manual') then
    raise exception 'This preparation supports random, CSR, PPR or manual seeds for singles, fixed doubles and blind draw only' using errcode='22023';
  end if;
  perform app_private.assert_private_registration(e,t);
  if t.status<>'registration' then raise exception 'Register and check in competitors first' using errcode='22023'; end if;

  -- Prelaunch bounds are intentional for staging. No fabricated ghost player or scores.
  max_people:=app_private.registration_capacity(t);
  if t.format='blind_draw_doubles' then
    select count(*) into n from app_private.tournament_player_registrations
    where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn';
    if n<app_private.registration_minimum(t.format) or n>max_people then raise exception 'Blind draw requires %–% active players',app_private.registration_minimum(t.format),max_people using errcode='22023'; end if;
  else
    select count(*) into n from public.tournament_entries where organization_id=e.organization_id and event_id=e.id
      and tournament_id=t.id and status<>'withdrawn';
    if n<app_private.registration_minimum(t.format) or n>max_people then raise exception 'Seeding requires %–% active %',app_private.registration_minimum(t.format),max_people,case when t.format='fixed_doubles' then 'teams' else 'players' end using errcode='22023'; end if;
  end if;
  roster:=app_private.seed_source_roster(e,t);
  if jsonb_array_length(roster)<>n or exists(select 1 from jsonb_array_elements(roster) r where r->>'status'<>'checked_in') then
    raise exception 'Check in or withdraw every active competitor before seed preparation' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(roster) r
     where jsonb_array_length(r->'members')<>case when t.format='fixed_doubles' then 2 else 1 end
        or coalesce((r->>'eligible')::boolean,false)=false
        or (t.seeding_method in ('csr','ppr') and (r->>'metric') is null)) then
    raise exception 'A roster member is missing or does not have the required verified rating or eligibility decision' using errcode='22023';
  end if;

  if p_command='prepare' then
    -- Preparing again yields a new auditable draft. The former plan cannot be locked.
    if t.format='blind_draw_doubles' then
      with shuffled as (
        select r,row_number() over(order by random(),r->'members'->>0) as position
          from jsonb_array_elements(roster) r
      ), paired as (
        select (position-1)/2 as pair_id,
          string_agg(left(r->>'display_name',78),' / ' order by position) as display_name,
          jsonb_agg(r->'members'->0 order by position) as members,
          avg((r->>'metric')::numeric) as metric
        from shuffled group by (position-1)/2
      ), seeded as (
        select *,row_number() over(order by case when t.seeding_method in ('csr','ppr') then metric end desc nulls last,case when t.seeding_method='manual' then display_name end,case when t.seeding_method<>'manual' then random() end,pair_id) as seed
        from paired
      )
      select jsonb_agg(jsonb_build_object('entry_id',null,'members',members,
        'display_name',display_name,'solo',jsonb_array_length(members)=1,'seed',seed) order by seed) into entries from seeded;
    else
      with seeded as (
        select r,row_number() over(order by case when t.seeding_method in ('csr','ppr') then (r->>'metric')::numeric end desc nulls last,case when t.seeding_method='manual' then r->>'display_name' end,case when t.seeding_method<>'manual' then random() end,r->>'entry_id') seed
          from jsonb_array_elements(roster) r
      )
      select jsonb_agg(jsonb_build_object('entry_id',r->'entry_id','members',r->'members',
        'display_name',r->'display_name','solo',false,'seed',seed) order by seed) into entries from seeded;
    end if;
    insert into app_private.tournament_seed_plans(organization_id,event_id,tournament_id,tournament_revision,seeding_method,
      source_roster,seed_entries,prepared_by)
    values(e.organization_id,e.id,t.id,t.revision,t.seeding_method,roster,entries,(select auth.uid())) returning id into plan_id;
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_seeds_prepared',e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'plan_id',plan_id,'method',t.seeding_method,'entry_count',jsonb_array_length(entries)));
    return jsonb_build_object('id',plan_id,'status','prepared','changed',true);
  end if;

  if plan.id is distinct from p_plan or plan.locked_at is not null or plan.tournament_revision<>t.revision
     or plan.seeding_method<>t.seeding_method or plan.source_roster is distinct from roster then
    raise exception 'Seed preview is stale. Prepare a new plan after roster or rating changes.' using errcode='40001';
  end if;
  for row in select value from jsonb_array_elements(plan.seed_entries) loop
    if t.format='blind_draw_doubles' then
      insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status,seed)
        values(e.organization_id,e.id,t.id,row->>'display_name','checked_in',(row->>'seed')::int) returning id into entry_id;
      slot_number:=0;
      for member in select value from jsonb_array_elements(row->'members') loop
        slot_number:=slot_number+1;
        insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
          values(e.organization_id,e.id,t.id,entry_id,(member#>>'{}')::uuid,slot_number);
      end loop;
    else
      update public.tournament_entries set seed=(row->>'seed')::int where organization_id=e.organization_id
        and event_id=e.id and tournament_id=t.id and id=(row->>'entry_id')::uuid and status='checked_in';
      if not found then raise exception 'Seed entry changed' using errcode='40001'; end if;
    end if;
  end loop;
  update app_private.tournament_seed_plans set locked_at=now(),locked_by=(select auth.uid()) where id=plan.id;
  update public.tournaments set status='ready',revision=revision+1 where id=t.id;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_seeds_locked',e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'plan_id',plan.id,'method',t.seeding_method,
      'entry_count',jsonb_array_length(plan.seed_entries)));
  return jsonb_build_object('id',plan.id,'status','locked','changed',true);
end $$;

create or replace function app_private.competition_rounders_start(p_event uuid,p_tournament uuid,p_ranking text,p_team_size int,p_pairing text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments; existing app_private.tournament_rounders; roster uuid[]; active_ids uuid[]; ring uuid[];
 n int; group_size int; remainder_n int; count_active int; r int;i int;j int;k int; shift int; a uuid;b uuid;
 teams uuid[]; seq int:=0; rounds int; player uuid;idx int;
begin
 if p_ranking not in('ppr','record') or p_ranking is null or p_team_size not in(1,2) or p_team_size is null
 or p_pairing not in('random','top_bottom','top_middle','top_bottom_random','top_top') or p_pairing is null
 then raise exception 'Invalid rounders configuration' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into existing from app_private.tournament_rounders g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id;
 if found then
  if (existing.ranking,existing.elimination_team_size,existing.pairing_method) is distinct from (p_ranking,p_team_size::smallint,p_pairing) then
   raise exception 'Rounder configuration is already locked' using errcode='22023';end if;
  return jsonb_build_object('changed',false,'status','started');
 end if;
 if t.format not in('singles_swap','doubles_swap') or t.status<>'registration' or t.qualification_rounds is null then
  raise exception 'Check in the swap roster and configure rounders first' using errcode='22023';end if;
 if t.rounders_elimination_team_size is not null and t.rounders_elimination_team_size<>p_team_size then
  raise exception 'Elimination team size is fixed by tournament setup' using errcode='22023';end if;
 perform app_private.assert_private_registration(e,t);
 if t.format='doubles_swap' and p_ranking='ppr' and t.round_limit=1 then raise exception 'PPR-ranked doubles rounders need at least two rounds per game so both partners can throw' using errcode='22023';end if;
 if exists(select 1 from app_private.tournament_player_registrations where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='registered') then
  raise exception 'Check in or withdraw every active player' using errcode='22023';end if;
 select array_agg(participant_id order by random()) into roster from app_private.tournament_player_registrations
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='checked_in';
 n:=coalesce(cardinality(roster),0); rounds:=t.qualification_rounds;
 group_size:=case when t.format='singles_swap' then 2 else 4 end;
 remainder_n:=n%group_size; count_active:=n-remainder_n;
 if n<app_private.registration_minimum(t.format) or n>least(128*p_team_size,app_private.registration_capacity(t)) then
  raise exception 'Rounders require %–% checked-in players',app_private.registration_minimum(t.format),least(128*p_team_size,app_private.registration_capacity(t)) using errcode='22023';end if;
 if count_active*rounds<n then
  raise exception 'Configure enough rounders for every player to play' using errcode='22023';end if;
 insert into app_private.tournament_rounders(organization_id,event_id,tournament_id,ranking,elimination_team_size,pairing_method,player_count,round_count,created_by)
 values(e.organization_id,e.id,t.id,p_ranking,p_team_size,p_pairing,n,rounds,(select auth.uid()));
 for r in 1..rounds loop
  -- Rotating consecutive sit-outs guarantees the difference in games played is at most one.
  shift:=((r-1)*remainder_n)%n;
  active_ids:=array[]::uuid[];
  for i in 0..n-1 loop
   player:=roster[(shift+i)%n+1];
   if i<remainder_n then
    insert into app_private.rounder_sitouts values(e.organization_id,e.id,t.id,r,player);
   else active_ids:=array_append(active_ids,player);end if;
  end loop;
  -- Circle rotation changes opponents/partners; with no sit-outs each pair is unique
  -- until the round-robin cycle is exhausted. Doubles opponents are randomly paired.
  ring:=active_ids[2:count_active];k:=(r-1)%(count_active-1);
  if k>0 then ring:=ring[count_active-k:count_active-1]||ring[1:count_active-1-k];end if;
  active_ids:=array[active_ids[1]]||ring;teams:=array[]::uuid[];
  if group_size=2 then
   for i in 1..count_active/2 loop
    a:=app_private.create_stage_entry(e,t,array[active_ids[i]],r,null);
    b:=app_private.create_stage_entry(e,t,array[active_ids[count_active+1-i]],r,null);seq:=seq+1;
    insert into public.matches(organization_id,event_id,tournament_id,match_number,status,a_entry_id,b_entry_id,rounder_round)
    values(e.organization_id,e.id,t.id,seq,case when r=1 then 'ready' else 'pending' end,a,b,r);
   end loop;
  else
   for i in 1..count_active/2 loop
    a:=app_private.create_stage_entry(e,t,array[active_ids[i],active_ids[count_active+1-i]],r,null);
    teams:=array_append(teams,a);
   end loop;
   select array_agg(x order by random()) into teams from unnest(teams) x;
   for i in 1..cardinality(teams)/2 loop
    seq:=seq+1;
    insert into public.matches(organization_id,event_id,tournament_id,match_number,status,a_entry_id,b_entry_id,rounder_round)
    values(e.organization_id,e.id,t.id,seq,case when r=1 then 'ready' else 'pending' end,teams[2*i-1],teams[2*i],r);
   end loop;
  end if;
 end loop;
 update public.tournaments set status='ready',seeding_method='qualification',pairing_method=p_pairing,revision=revision+1 where id=t.id;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_rounders_started',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,
 'rank_by',p_ranking,'team_size',p_team_size,'pairing',p_pairing,'players',n,'matches',seq));
 return jsonb_build_object('changed',true,'status','started','match_count',seq);
end $$;
