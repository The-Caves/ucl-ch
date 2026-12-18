-- Milestone 4.4A. Every existing tournament remains private to director
-- registration until a scoped, authorized director explicitly enables player entry.
-- Keep the exact shared director registration state/rating/capacity rules; the
-- new player RPC supplies its own Auth identity and cannot check in or withdraw
-- arbitrary participants. No public roster, payments, or spectator access.
alter table public.tournaments add column player_registration_enabled boolean not null default false;

-- Separate confirmation versions from the operational revision: first entry,
-- check-in, bracket bookkeeping, and changes to another child must not make
-- an otherwise unchanged registration confirmation stale. Keep both explicit
-- allowlists in sync when introducing new player-facing configuration fields.
alter table public.events add column registration_config_revision bigint not null default 0;
alter table public.tournaments add column registration_config_revision bigint not null default 0;

create function app_private.bump_event_registration_config()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  new.registration_config_revision:=old.registration_config_revision;
  if (new.name,new.description,new.venue,new.venue_id,new.venue_address,new.city,new.state,new.postal_code,
      new.event_tier,new.time_zone,new.starts_at,new.ends_at,new.registration_opens_at,new.registration_closes_at,
      new.participant_capacity,new.door_fee_cents,new.status)
    is distinct from
     (old.name,old.description,old.venue,old.venue_id,old.venue_address,old.city,old.state,old.postal_code,
      old.event_tier,old.time_zone,old.starts_at,old.ends_at,old.registration_opens_at,old.registration_closes_at,
      old.participant_capacity,old.door_fee_cents,old.status) then
    new.registration_config_revision:=old.registration_config_revision+1;
  end if;
  return new;
end $$;
revoke all on function app_private.bump_event_registration_config() from public,anon,authenticated;
create trigger event_registration_config_revision before update on public.events
  for each row execute function app_private.bump_event_registration_config();

create function app_private.bump_tournament_registration_config()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  new.registration_config_revision:=old.registration_config_revision;
  if (new.name,new.description,new.format,new.elimination,new.round_limit,new.entry_capacity,
      new.entry_fee_enabled,new.entry_fee_cents,new.csr_min,new.csr_max,new.ppr_min,new.ppr_max,
      new.starts_at,new.ends_at,new.registration_opens_at,new.registration_closes_at,
      new.seeding_method,new.qualification_rounds,new.pairing_method,new.rounders_elimination_team_size,
      new.player_registration_enabled,new.frozen,new.status in ('draft','registration'))
    is distinct from
     (old.name,old.description,old.format,old.elimination,old.round_limit,old.entry_capacity,
      old.entry_fee_enabled,old.entry_fee_cents,old.csr_min,old.csr_max,old.ppr_min,old.ppr_max,
      old.starts_at,old.ends_at,old.registration_opens_at,old.registration_closes_at,
      old.seeding_method,old.qualification_rounds,old.pairing_method,old.rounders_elimination_team_size,
      old.player_registration_enabled,old.frozen,old.status in ('draft','registration')) then
    new.registration_config_revision:=old.registration_config_revision+1;
  end if;
  return new;
end $$;
revoke all on function app_private.bump_tournament_registration_config() from public,anon,authenticated;
create trigger tournament_registration_config_revision before update on public.tournaments
  for each row execute function app_private.bump_tournament_registration_config();

-- Scope the non-authorizing opaque token to both exact rows and versions.
-- No private configuration values or roster data are encoded in the token.
create function app_private.registration_configuration_token(e public.events,t public.tournaments)
returns text language sql stable security invoker set search_path=''
as $$ select encode(sha256(convert_to('ucl-registration-v1:'||e.id||':'||e.registration_config_revision||
  ':'||t.id||':'||t.registration_config_revision,'UTF8')),'hex') $$;
revoke all on function app_private.registration_configuration_token(public.events,public.tournaments) from public,anon,authenticated;

create table app_private.registration_notices (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id),
  actor_id uuid not null references public.profiles(id),
  organization_id uuid not null,
  event_id uuid not null,
  tournament_id uuid not null,
  entry_id uuid not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check(recipient_id<>actor_id),
  foreign key(organization_id,event_id,tournament_id,entry_id)
    references public.tournament_entries(organization_id,event_id,tournament_id,id)
);
alter table app_private.registration_notices enable row level security;
revoke all on app_private.registration_notices from public,anon,authenticated;
create index registration_notices_recipient_idx on app_private.registration_notices(recipient_id,created_at desc,id);
create index registration_notices_actor_idx on app_private.registration_notices(actor_id);
create index registration_notices_entry_idx on app_private.registration_notices(organization_id,event_id,tournament_id,entry_id);

create function app_private.assert_registration_state(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$
begin
  if p_event.status <> 'scheduled' or p_tournament.status not in ('draft','registration')
     or p_tournament.frozen or p_tournament.format not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap') then
    raise exception 'Registration requires an editable scheduled tournament' using errcode='22023';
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
revoke all on function app_private.assert_registration_state(public.events,public.tournaments) from public,anon,authenticated;
create or replace function app_private.assert_private_registration(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$ begin
  perform app_private.lock_competition_grants(p_event.organization_id,p_event.state,p_event.event_tier);
  perform app_private.assert_registration_state(p_event,p_tournament);
end $$;

create function app_private.assert_player_registration_actor()
returns void language plpgsql stable security invoker set search_path=''
as $$ begin
  if not app_private.confirmed_workspace_actor() or app_private.is_platform_admin()
     or not exists(select 1 from auth.users u where u.id=(select auth.uid()) and not u.is_anonymous) then
    raise exception 'A confirmed player account is required' using errcode='42501'; end if;
end $$;
revoke all on function app_private.assert_player_registration_actor() from public,anon,authenticated;

create function app_private.assert_player_registration(e public.events,t public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$ begin
  perform app_private.assert_player_registration_actor();
  if not t.player_registration_enabled then
    raise exception 'Player registration is unavailable' using errcode='42501'; end if;
  perform app_private.assert_registration_state(e,t);
  -- Actual wall clock after the parent/child locks, not transaction start:
  -- a request blocked until after closing cannot enter a closed tournament.
  if coalesce(t.registration_opens_at,e.registration_opens_at)>clock_timestamp()
     or coalesce(t.registration_closes_at,e.registration_closes_at)<clock_timestamp() then
    raise exception 'The registration window is closed' using errcode='22023'; end if;
end $$;
revoke all on function app_private.assert_player_registration(public.events,public.tournaments) from public,anon,authenticated;

create function app_private.pool_registration_core(
  e public.events,t public.tournaments,p_command text,p_player uuid,p_self boolean
) returns jsonb language plpgsql volatile security invoker set search_path=''
as $$
declare p public.profiles; ep public.event_participants;
  prior_status text; next_status text;
begin
  if t.format not in ('blind_draw_doubles','singles_swap','doubles_swap') then
    raise exception 'Individual pool registration requires a draw or swap' using errcode='22023';
  end if;
  if p_self then perform app_private.assert_player_registration(e,t);
  else perform app_private.assert_private_registration(e,t); end if;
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

create function app_private.individual_registration_core(p_event uuid,p_tournament uuid,p_command text,p_player uuid,p_self boolean)
returns jsonb language plpgsql volatile security invoker set search_path=''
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
  if not p_self then perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier); end if;
  select * into t from public.tournaments where id=p_tournament and event_id=e.id
    and organization_id=e.organization_id for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  if p_self then
    if p_command<>'register' or p_player is distinct from (select auth.uid()) then
      raise exception 'Own registration only' using errcode='42501'; end if;
    perform app_private.assert_player_registration(e,t);
  end if;
  if t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then
    return app_private.pool_registration_core(e,t,p_command,p_player,p_self);
  end if;
  if p_self then
    if t.format<>'singles' then raise exception 'Singles registration requires a singles tournament' using errcode='22023'; end if;
  else perform app_private.assert_singles_registration(e,t); end if;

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

create function app_private.team_registration_core(
  p_event uuid,p_tournament uuid,p_command text,p_player_a uuid,p_player_b uuid,p_entry uuid,p_self boolean
) returns jsonb language plpgsql volatile security invoker set search_path=''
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
  if not p_self then perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier); end if;
  select * into t from public.tournaments where id=p_tournament and event_id=e.id
    and organization_id=e.organization_id for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  if p_self then
    if p_command<>'register' or p_player_a is distinct from (select auth.uid()) then
      raise exception 'Own team registration only' using errcode='42501'; end if;
    perform app_private.assert_player_registration(e,t);
    -- Only a discoverable player may be selected through the player-facing path.
    perform 1 from public.profiles pr join auth.users u on u.id=pr.id where pr.id=p_player_b and pr.discoverable
      and u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now())
      and not exists(select 1 from app_private.platform_admins a where a.user_id=pr.id and a.disabled_at is null)
      for share of pr,u;
    if not found then raise exception 'Partner unavailable for registration' using errcode='42501'; end if;
  else perform app_private.assert_private_registration(e,t); end if;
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

-- Director wrappers keep their original API, grant check, and audit behavior.
revoke all on function app_private.pool_registration_core(public.events,public.tournaments,text,uuid,boolean) from public,anon,authenticated;
revoke all on function app_private.individual_registration_core(uuid,uuid,text,uuid,boolean) from public,anon,authenticated;
revoke all on function app_private.team_registration_core(uuid,uuid,text,uuid,uuid,uuid,boolean) from public,anon,authenticated;

create or replace function app_private.competition_pool_registration_write(e public.events,t public.tournaments,p_command text,p_player uuid)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.pool_registration_core(e,t,p_command,p_player,false) $$;
create or replace function app_private.competition_registration_write(p_event uuid,p_tournament uuid,p_command text,p_player uuid)
returns jsonb language sql volatile security definer set search_path=''
as $$ select app_private.individual_registration_core(p_event,p_tournament,p_command,p_player,false) $$;
create or replace function app_private.competition_team_registration_write(p_event uuid,p_tournament uuid,p_command text,p_player_a uuid,p_player_b uuid,p_entry uuid)
returns jsonb language sql volatile security definer set search_path=''
as $$ select app_private.team_registration_core(p_event,p_tournament,p_command,p_player_a,p_player_b,p_entry,false) $$;

-- Only the authorized manager can make an individual tournament discoverable
-- for registration. Opt-in is explicit and revision-protected, and does not
-- publish any operational records or grant venue/membership access.
create function app_private.set_player_registration(p_event uuid,p_tournament uuid,p_revision bigint,p_enabled boolean)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments;
begin
  if p_revision is null or p_enabled is null then raise exception 'Registration setting and revision required' using errcode='22023'; end if;
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where id=p_tournament and event_id=e.id and organization_id=e.organization_id for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  if t.revision<>p_revision then raise exception 'Tournament revision changed' using errcode='40001'; end if;
  if p_enabled then perform app_private.assert_registration_state(e,t); end if;
  if t.player_registration_enabled<>p_enabled then
    update public.tournaments set player_registration_enabled=p_enabled,revision=revision+1 where id=t.id returning * into t;
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
      values((select auth.uid()),'competition_player_registration_setting',e.organization_id,
        jsonb_build_object('event_id',e.id,'tournament_id',t.id,'enabled',p_enabled));
  end if;
  return jsonb_build_object('tournament_id',t.id,'player_registration_enabled',t.player_registration_enabled,'revision',t.revision);
end $$;
revoke all on function app_private.set_player_registration(uuid,uuid,bigint,boolean) from public,anon,authenticated;
grant execute on function app_private.set_player_registration(uuid,uuid,bigint,boolean) to authenticated;
create function public.set_player_registration(p_event uuid,p_tournament uuid,p_revision bigint,p_enabled boolean)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.set_player_registration(p_event,p_tournament,p_revision,p_enabled) $$;
revoke all on function public.set_player_registration(uuid,uuid,bigint,boolean) from public,anon,authenticated;
grant execute on function public.set_player_registration(uuid,uuid,bigint,boolean) to authenticated;

create function app_private.player_register(p_event uuid,p_tournament uuid,p_configuration_token text,p_partner uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; actor uuid:=(select auth.uid()); result jsonb;
begin
  perform app_private.assert_player_registration_actor();
  -- Same parent-first lock order used by director and setup commands.
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Player registration is unavailable' using errcode='42501'; end if;
  select * into t from public.tournaments where id=p_tournament and event_id=e.id and organization_id=e.organization_id for update;
  if not found or not t.player_registration_enabled then raise exception 'Player registration is unavailable' using errcode='42501'; end if;
  perform app_private.assert_player_registration(e,t);
  -- Compare only after acquiring the existing parent-first transaction locks.
  -- Reject before touching participants, entries, rating decisions or notices.
  if p_configuration_token is distinct from app_private.registration_configuration_token(e,t) then
    raise exception 'Registration details changed. Refresh and review the tournament details before confirming again.'
      using errcode='40001';
  end if;
  if t.format='fixed_doubles' then
    if p_partner is null or p_partner=actor then raise exception 'Choose a distinct doubles partner' using errcode='22023'; end if;
    result:=app_private.team_registration_core(e.id,t.id,'register',actor,p_partner,null,true);
    if (result->>'changed')::boolean then
      insert into app_private.registration_notices(recipient_id,actor_id,organization_id,event_id,tournament_id,entry_id)
        values(p_partner,actor,e.organization_id,e.id,t.id,(result->>'entry_id')::uuid);
    end if;
  else
    if p_partner is not null then raise exception 'This format registers individual players' using errcode='22023'; end if;
    result:=app_private.individual_registration_core(e.id,t.id,'register',actor,true);
  end if;
  return result;
end $$;
revoke all on function app_private.player_register(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function app_private.player_register(uuid,uuid,text,uuid) to authenticated;
create function public.player_register(p_event uuid,p_tournament uuid,p_configuration_token text,p_partner uuid default null)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.player_register(p_event,p_tournament,p_configuration_token,p_partner) $$;
revoke all on function public.player_register(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.player_register(uuid,uuid,text,uuid) to authenticated;

-- Opt-in registration discovery only, not a public event or roster endpoint.
-- Deliberately omit participant names, profiles, private metadata and venue IDs.
create function app_private.player_registration_options(p_search text,p_offset int)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare term text:=lower(left(btrim(coalesce(p_search,'')),80));
begin
  perform app_private.assert_player_registration_actor();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at,x.tournament_id) from (
    select e.id as event_id,t.id as tournament_id,e.name as event_name,t.name as tournament_name,
      e.state,e.city as event_city,coalesce(t.starts_at,e.starts_at) as starts_at,e.time_zone,t.format,t.elimination,
      coalesce(t.ends_at,e.ends_at) as ends_at,
      coalesce(t.registration_opens_at,e.registration_opens_at) as opens_at,
      coalesce(t.registration_closes_at,e.registration_closes_at) as closes_at,
      t.entry_fee_enabled,t.entry_fee_cents,e.door_fee_cents,t.csr_min,t.csr_max,t.ppr_min,t.ppr_max,
      t.round_limit,t.qualification_rounds,t.pairing_method,t.rounders_elimination_team_size,t.seeding_method,
      app_private.registration_capacity(t) as entry_capacity,e.participant_capacity,
      app_private.registration_configuration_token(e,t) as configuration_token,
      case when t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then
        (select count(*) from app_private.tournament_player_registrations r where r.tournament_id=t.id and r.status<>'withdrawn')
      else (select count(*) from public.tournament_entries te where te.tournament_id=t.id and te.status<>'withdrawn') end as registered_count,
      exists(select 1 from public.event_participants ep where ep.event_id=e.id and ep.profile_id=(select auth.uid()) and (
        exists(select 1 from app_private.tournament_player_registrations r where r.tournament_id=t.id and r.participant_id=ep.id and r.status<>'withdrawn')
        or exists(select 1 from public.entry_members m join public.tournament_entries te on te.id=m.entry_id and te.tournament_id=m.tournament_id
          where m.tournament_id=t.id and m.participant_id=ep.id and m.active and te.status<>'withdrawn')
      )) as already_registered
    from public.tournaments t join public.events e on e.id=t.event_id and e.organization_id=t.organization_id
    where t.player_registration_enabled and e.status='scheduled' and t.status in ('draft','registration') and not t.frozen
      and (coalesce(t.registration_opens_at,e.registration_opens_at) is null or coalesce(t.registration_opens_at,e.registration_opens_at)<=statement_timestamp())
      and (coalesce(t.registration_closes_at,e.registration_closes_at) is null or coalesce(t.registration_closes_at,e.registration_closes_at)>=statement_timestamp())
      and not exists(select 1 from public.matches m where m.tournament_id=t.id)
      and not exists(select 1 from public.tournament_entries te where te.tournament_id=t.id and (te.seed is not null or t.format in ('blind_draw_doubles','singles_swap','doubles_swap')))
      and (strpos(lower(e.name),term)>0 or strpos(lower(t.name),term)>0 or strpos(lower(coalesce(e.state,'')),term)>0)
    order by coalesce(t.starts_at,e.starts_at),t.id limit 25 offset least(100000,greatest(0,coalesce(p_offset,0)))
  ) x),'[]'::jsonb);
end $$;
revoke all on function app_private.player_registration_options(text,int) from public,anon,authenticated;
grant execute on function app_private.player_registration_options(text,int) to authenticated;
create function public.player_registration_options(p_search text default '',p_offset int default 0)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.player_registration_options(p_search,p_offset) $$;
revoke all on function public.player_registration_options(text,int) from public,anon,authenticated;
grant execute on function public.player_registration_options(text,int) to authenticated;

-- Registration notices are visible only to the intended recipient.
create function app_private.my_registration_notices(p_offset int)
returns jsonb language plpgsql stable security definer set search_path=''
as $$ begin
  perform app_private.assert_player_registration_actor();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) from (
    select n.id,n.created_at,n.read_at,p.display_name as actor_name,e.name as event_name,t.name as tournament_name,
      n.event_id,n.tournament_id
    from app_private.registration_notices n
    join public.profiles p on p.id=n.actor_id
    join public.events e on e.id=n.event_id and e.organization_id=n.organization_id
    join public.tournaments t on t.id=n.tournament_id and t.event_id=e.id and t.organization_id=e.organization_id
    where n.recipient_id=(select auth.uid()) order by n.created_at desc,n.id limit 25
    offset least(100000,greatest(0,coalesce(p_offset,0)))
  ) x),'[]'::jsonb);
end $$;
revoke all on function app_private.my_registration_notices(int) from public,anon,authenticated;
grant execute on function app_private.my_registration_notices(int) to authenticated;
create function public.my_registration_notices(p_offset int default 0)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.my_registration_notices(p_offset) $$;
revoke all on function public.my_registration_notices(int) from public,anon,authenticated;
grant execute on function public.my_registration_notices(int) to authenticated;

create function app_private.read_registration_notice(p_notice uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$ declare n app_private.registration_notices;
begin
  perform app_private.assert_player_registration_actor();
  update app_private.registration_notices set read_at=coalesce(read_at,now())
    where id=p_notice and recipient_id=(select auth.uid()) returning * into n;
  if not found then raise exception 'Notice unavailable' using errcode='42501'; end if;
  return jsonb_build_object('id',n.id,'read_at',n.read_at);
end $$;
revoke all on function app_private.read_registration_notice(uuid) from public,anon,authenticated;
grant execute on function app_private.read_registration_notice(uuid) to authenticated;
create function public.read_registration_notice(p_notice uuid)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.read_registration_notice(p_notice) $$;
revoke all on function public.read_registration_notice(uuid) from public,anon,authenticated;
grant execute on function public.read_registration_notice(uuid) to authenticated;

-- Own current or previous registrations. This read stays available after the
-- registration window closes and never exposes the entire tournament roster.
create function app_private.my_player_registrations(p_offset int)
returns jsonb language plpgsql stable security definer set search_path=''
as $$ begin
  perform app_private.assert_player_registration_actor();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at desc,x.tournament_id) from (
    select e.id as event_id,t.id as tournament_id,e.name as event_name,t.name as tournament_name,
      t.format,coalesce(t.starts_at,e.starts_at) as starts_at,e.time_zone,t.status as tournament_status,
      case when t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then r.status else te.status end as registration_status,
      case when t.format='fixed_doubles' and te.id is not null then
        (select ep2.display_name from public.entry_members m2 join public.event_participants ep2
          on ep2.id=m2.participant_id and ep2.event_id=m2.event_id and ep2.organization_id=m2.organization_id
          where m2.entry_id=te.id and m2.tournament_id=t.id and m2.participant_id<>ep.id limit 1) end as partner_name
    from public.event_participants ep
    join public.events e on e.id=ep.event_id and e.organization_id=ep.organization_id
    join public.tournaments t on t.event_id=e.id and t.organization_id=e.organization_id
    left join app_private.tournament_player_registrations r on r.tournament_id=t.id and r.participant_id=ep.id
      and t.format in ('blind_draw_doubles','singles_swap','doubles_swap')
    left join lateral (
      select x.id,x.status from public.entry_members m join public.tournament_entries x
        on x.id=m.entry_id and x.tournament_id=m.tournament_id and x.event_id=m.event_id and x.organization_id=m.organization_id
      where m.tournament_id=t.id and m.participant_id=ep.id and x.rounder_round=0
        and t.format in ('singles','fixed_doubles')
      order by m.active desc,x.created_at desc,x.id limit 1
    ) te on true
    where ep.profile_id=(select auth.uid()) and (r.participant_id is not null or te.id is not null)
    order by coalesce(t.starts_at,e.starts_at) desc,t.id limit 25 offset least(100000,greatest(0,coalesce(p_offset,0)))
  ) x),'[]'::jsonb);
end $$;
revoke all on function app_private.my_player_registrations(int) from public,anon,authenticated;
grant execute on function app_private.my_player_registrations(int) to authenticated;
create function public.my_player_registrations(p_offset int default 0)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.my_player_registrations(p_offset) $$;
revoke all on function public.my_player_registrations(int) from public,anon,authenticated;
grant execute on function public.my_player_registrations(int) to authenticated;
