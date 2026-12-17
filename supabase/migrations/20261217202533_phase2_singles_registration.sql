-- Private, director-mediated registration for unrestricted singles only.
-- No self-registration, fees, official ratings, pairing, bracket or public publishing.
-- Prefix indexes support bounded opted-in player lookup without exposing contact details.
create index profiles_registration_name_idx on public.profiles (lower(display_name) text_pattern_ops)
  where discoverable;
create index profiles_registration_last_name_idx on public.profiles (lower(last_name) text_pattern_ops)
  where discoverable;

-- Shared gate for both lookup and mutations. Event/tournament scope is verified
-- by callers; director authority uses the same locked grants as competition writes.
create function app_private.assert_singles_registration(p_event public.events,p_tournament public.tournaments)
returns void language plpgsql volatile security invoker set search_path=''
as $$
begin
  perform app_private.lock_competition_grants(p_event.organization_id,p_event.state,p_event.event_tier);
  if p_event.status <> 'scheduled' or p_tournament.status not in ('draft','registration')
     or p_tournament.frozen or p_tournament.format <> 'singles'
     or p_tournament.csr_min is not null or p_tournament.csr_max is not null
     or p_tournament.ppr_min is not null or p_tournament.ppr_max is not null then
    raise exception 'Registration is available for scheduled, unrestricted singles tournaments only' using errcode='22023';
  end if;
  if exists(select 1 from public.matches where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id)
     or exists(select 1 from public.tournament_entries where organization_id=p_event.organization_id
       and event_id=p_event.id and tournament_id=p_tournament.id and seed is not null) then
    raise exception 'Registration is locked once seeds or matches exist' using errcode='22023';
  end if;
end $$;
revoke all on function app_private.assert_singles_registration(public.events,public.tournaments) from public,anon,authenticated;

create function app_private.competition_registration_candidates(p_event uuid,p_tournament uuid,p_search text)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; term text; pattern text; result jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  select * into t from public.tournaments where id=p_tournament and event_id=e.id
    and organization_id=e.organization_id;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.assert_singles_registration(e,t);
  term:=lower(btrim(coalesce(p_search,'')));
  if char_length(term)<2 or char_length(term)>80 then return '[]'::jsonb; end if;
  -- Treat the query literally, not as a LIKE wildcard. Name/last-name/username prefix only.
  pattern:=replace(replace(replace(term,chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%';
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into result
  from (
    select p.id,p.display_name,p.username,p.city,p.state
    from public.profiles p join auth.users u on u.id=p.id
    where p.discoverable and u.email_confirmed_at is not null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=now())
      and not exists(select 1 from app_private.platform_admins a where a.user_id=p.id and a.disabled_at is null)
      and (lower(p.display_name) like pattern or lower(p.last_name) like pattern or p.username like pattern)
      and not exists (
        select 1 from public.event_participants ep join public.entry_members em
          on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id
        join public.tournament_entries te on te.organization_id=em.organization_id and te.event_id=em.event_id
          and te.tournament_id=em.tournament_id and te.id=em.entry_id
        where ep.organization_id=e.organization_id and ep.event_id=e.id and ep.profile_id=p.id
          and em.tournament_id=t.id and te.status<>'withdrawn'
      )
    order by lower(p.display_name),p.id limit 25
  ) c;
  return result;
end $$;
revoke all on function app_private.competition_registration_candidates(uuid,uuid,text) from public,anon,authenticated;
grant execute on function app_private.competition_registration_candidates(uuid,uuid,text) to authenticated;
create function public.competition_registration_candidates(p_event uuid,p_tournament uuid,p_search text)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.competition_registration_candidates(p_event,p_tournament,p_search) $$;
revoke all on function public.competition_registration_candidates(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.competition_registration_candidates(uuid,uuid,text) to authenticated;

create function app_private.competition_registration_write(p_event uuid,p_tournament uuid,p_command text,p_player uuid)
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
    -- Match only an opted-in, confirmed identity. UUID alone cannot reveal or register a private profile.
    select pr.* into p from public.profiles pr join auth.users u on u.id=pr.id
      where pr.id=p_player and pr.discoverable and u.email_confirmed_at is not null and not u.is_anonymous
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
        and em.participant_id=ep.id for update of x;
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
revoke all on function app_private.competition_registration_write(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_registration_write(uuid,uuid,text,uuid) to authenticated;
create function public.competition_registration_write(p_event uuid,p_tournament uuid,p_command text,p_player uuid)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.competition_registration_write(p_event,p_tournament,p_command,p_player) $$;
revoke all on function public.competition_registration_write(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.competition_registration_write(uuid,uuid,text,uuid) to authenticated;
