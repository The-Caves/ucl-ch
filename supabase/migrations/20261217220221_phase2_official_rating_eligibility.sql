-- Official rating facts are private server-produced competition records.
-- No browser API can create, update or delete them, and no initial scores are fabricated.
create table app_private.player_rating_snapshots (
  id uuid primary key default gen_random_uuid(),
  revision bigint generated always as identity unique,
  profile_id uuid not null references public.profiles(id),
  discipline text not null check (discipline in ('singles','doubles')),
  completed_games integer not null check (completed_games>=0),
  recorded_rounds integer not null check (recorded_rounds>=0),
  csr integer check (csr>=0),
  ppr numeric(6,4) check (ppr between 0 and 12),
  source_version text not null check (char_length(btrim(source_version)) between 1 and 160),
  algorithm_version text not null check (char_length(btrim(algorithm_version)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique(profile_id,discipline,source_version)
);
alter table app_private.player_rating_snapshots enable row level security;
revoke all on app_private.player_rating_snapshots from public,anon,authenticated;
create index player_rating_snapshots_current_idx on app_private.player_rating_snapshots(profile_id,discipline,revision desc);
comment on table app_private.player_rating_snapshots is 'Append-only facts from a trusted official-results projection or approved import. No demo ratings. A new version supersedes the prior fact; null metrics mean unavailable.';

create table app_private.registration_rating_decisions (
  id bigint generated always as identity primary key,
  organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,participant_id uuid not null,
  rating_snapshot_id uuid not null references app_private.player_rating_snapshots(id),
  actor_user_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  foreign key (organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
  foreign key (organization_id,event_id,participant_id) references public.event_participants(organization_id,event_id,id)
);
alter table app_private.registration_rating_decisions enable row level security;
revoke all on app_private.registration_rating_decisions from public,anon,authenticated;
create index registration_rating_decisions_tournament_idx on app_private.registration_rating_decisions(organization_id,event_id,tournament_id,participant_id,id desc);
create index registration_rating_decisions_participant_idx on app_private.registration_rating_decisions(organization_id,event_id,participant_id);
create index registration_rating_decisions_snapshot_idx on app_private.registration_rating_decisions(rating_snapshot_id);
create index registration_rating_decisions_actor_idx on app_private.registration_rating_decisions(actor_user_id);

create function app_private.rating_discipline(p_format text)
returns text language sql immutable security invoker set search_path=''
as $$ select case when p_format in ('singles','singles_swap') then 'singles'
  when p_format in ('fixed_doubles','blind_draw_doubles','doubles_swap') then 'doubles' end $$;
revoke all on function app_private.rating_discipline(text) from public,anon,authenticated;

create function app_private.rating_restricted(t public.tournaments)
returns boolean language sql immutable security invoker set search_path=''
as $$ select t.csr_min is not null or t.csr_max is not null or t.ppr_min is not null or t.ppr_max is not null $$;
revoke all on function app_private.rating_restricted(public.tournaments) from public,anon,authenticated;

create function app_private.current_player_rating(p_profile uuid,p_format text)
returns app_private.player_rating_snapshots language sql stable security invoker set search_path=''
as $$ select s from app_private.player_rating_snapshots s
  where s.profile_id=p_profile and s.discipline=app_private.rating_discipline(p_format)
  order by s.revision desc limit 1 $$;
revoke all on function app_private.current_player_rating(uuid,text) from public,anon,authenticated;

-- Default staging policy: both doubles partners qualify individually; minimum ten official
-- completed games in the appropriate discipline. A PPR limit also requires recorded rounds.
-- An unknown or provisional rating never qualifies as zero or 1500 by default.
create function app_private.eligible_rating_snapshot(t public.tournaments,p_profile uuid)
returns uuid language plpgsql stable security invoker set search_path=''
as $$
declare r app_private.player_rating_snapshots;
begin
  if not app_private.rating_restricted(t) then return null; end if;
  r:=app_private.current_player_rating(p_profile,t.format);
  if r.id is null or r.completed_games<10 then return null; end if;
  if (t.csr_min is not null or t.csr_max is not null) and
     (r.csr is null or (t.csr_min is not null and r.csr<t.csr_min) or (t.csr_max is not null and r.csr>t.csr_max)) then return null; end if;
  if (t.ppr_min is not null or t.ppr_max is not null) and
     (r.ppr is null or r.recorded_rounds=0 or (t.ppr_min is not null and r.ppr<t.ppr_min) or (t.ppr_max is not null and r.ppr>t.ppr_max)) then return null; end if;
  return r.id;
end $$;
revoke all on function app_private.eligible_rating_snapshot(public.tournaments,uuid) from public,anon,authenticated;

create function app_private.record_rating_decision(e public.events,t public.tournaments,p_participant uuid,p_profile uuid)
returns void language plpgsql volatile security invoker set search_path=''
as $$
declare snapshot_id uuid;
begin
  if not app_private.rating_restricted(t) then return; end if;
  snapshot_id:=app_private.eligible_rating_snapshot(t,p_profile);
  if snapshot_id is null then
    raise exception 'Player does not meet the official rating requirements or is unrated' using errcode='22023';
  end if;
  insert into app_private.registration_rating_decisions(organization_id,event_id,tournament_id,participant_id,rating_snapshot_id,actor_user_id)
    values(e.organization_id,e.id,t.id,p_participant,snapshot_id,(select auth.uid()));
end $$;
revoke all on function app_private.record_rating_decision(public.events,public.tournaments,uuid,uuid) from public,anon,authenticated;

create or replace function app_private.assert_private_registration(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$
begin
  perform app_private.lock_competition_grants(p_event.organization_id,p_event.state,p_event.event_tier);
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
      and (not app_private.rating_restricted(t) or app_private.eligible_rating_snapshot(t,p.id) is not null)
    order by lower(p.display_name),p.id limit 25
  ) c;
  return result;
end $$;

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
    if t.entry_capacity is not null and (select count(*) from public.tournament_entries where organization_id=e.organization_id
      and event_id=e.id and tournament_id=t.id and status<>'withdrawn')>=t.entry_capacity then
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
