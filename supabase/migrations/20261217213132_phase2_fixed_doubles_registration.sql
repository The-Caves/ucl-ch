-- Private fixed doubles registration; preserve historical team membership on withdrawal.
-- One active entry per participant per tournament; withdrawn team history is retained.
-- Authorized competition lookup uses only display identity, never public visibility or contact data.
alter table public.entry_members add column active boolean not null default true;
update public.entry_members m set active=false
from public.tournament_entries t where t.organization_id=m.organization_id and t.event_id=m.event_id
  and t.tournament_id=m.tournament_id and t.id=m.entry_id and t.status='withdrawn';
create unique index entry_members_one_active_entry_idx
  on public.entry_members(organization_id,event_id,tournament_id,participant_id) where active;
alter table public.entry_members drop constraint entry_members_organization_id_event_id_tournament_id_partic_key;

-- The active marker is a DB-maintained projection of the entry status, not client-controlled.
create function app_private.sync_entry_member_active()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  select t.status<>'withdrawn' into new.active from public.tournament_entries t
  where t.organization_id=new.organization_id and t.event_id=new.event_id
    and t.tournament_id=new.tournament_id and t.id=new.entry_id for share;
  if not found then raise exception 'Entry unavailable' using errcode='23503'; end if;
  return new;
end $$;
revoke all on function app_private.sync_entry_member_active() from public,anon,authenticated;
create trigger sync_entry_member_active before insert or update on public.entry_members
  for each row execute function app_private.sync_entry_member_active();

create function app_private.sync_entry_status_members()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  update public.entry_members set active=(new.status<>'withdrawn')
  where organization_id=new.organization_id and event_id=new.event_id and tournament_id=new.tournament_id
    and entry_id=new.id and active is distinct from (new.status<>'withdrawn');
  return new;
end $$;
revoke all on function app_private.sync_entry_status_members() from public,anon,authenticated;
create trigger sync_entry_status_members after update of status on public.tournament_entries
  for each row when (old.status is distinct from new.status) execute function app_private.sync_entry_status_members();

create index profiles_director_registration_name_idx on public.profiles(lower(display_name) text_pattern_ops);
create index profiles_director_registration_last_name_idx on public.profiles(lower(last_name) text_pattern_ops);
create index profiles_director_registration_username_idx on public.profiles(username text_pattern_ops) where username is not null;

create function app_private.assert_private_registration(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$
begin
  perform app_private.lock_competition_grants(p_event.organization_id,p_event.state,p_event.event_tier);
  if p_event.status <> 'scheduled' or p_tournament.status not in ('draft','registration')
     or p_tournament.frozen or p_tournament.format not in ('singles','fixed_doubles')
     or p_tournament.csr_min is not null or p_tournament.csr_max is not null
     or p_tournament.ppr_min is not null or p_tournament.ppr_max is not null then
    raise exception 'Registration is available for scheduled, unrestricted singles or fixed doubles tournaments only' using errcode='22023';
  end if;
  if exists(select 1 from public.matches where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id)
     or exists(select 1 from public.tournament_entries where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id and seed is not null) then
    raise exception 'Registration is locked once seeds or matches exist' using errcode='22023';
  end if;
end $$;
revoke all on function app_private.assert_private_registration(public.events,public.tournaments) from public,anon,authenticated;

create or replace function app_private.assert_singles_registration(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$
begin
  perform app_private.assert_private_registration(p_event,p_tournament);
  if p_tournament.format<>'singles' then
    raise exception 'Singles registration requires a singles tournament' using errcode='22023';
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
    order by lower(p.display_name),p.id limit 25
  ) c;
  return result;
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

-- Two confirmed profiles enter atomically. No invitation or payment is implied.
-- Commands are event-scoped, use parent-first locks, and are safe to retry.
create function app_private.competition_team_registration_write(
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
revoke all on function app_private.competition_team_registration_write(uuid,uuid,text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_team_registration_write(uuid,uuid,text,uuid,uuid,uuid) to authenticated;
create function public.competition_team_registration_write(p_event uuid,p_tournament uuid,p_command text,p_player_a uuid,p_player_b uuid,p_entry uuid)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.competition_team_registration_write(p_event,p_tournament,p_command,p_player_a,p_player_b,p_entry) $$;
revoke all on function public.competition_team_registration_write(uuid,uuid,text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_team_registration_write(uuid,uuid,text,uuid,uuid,uuid) to authenticated;

-- Return teams rather than a page of individual players that can split a pair.
-- Participant detail routes still return one individual, preferring the active team.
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
