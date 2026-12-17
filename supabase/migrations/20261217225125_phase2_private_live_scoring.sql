-- Secure private venue scoring, single-use pairing and device telemetry.
create table app_private.board_sessions (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,event_id uuid not null,board_id uuid not null,
 pairing_digest bytea not null unique, pairing_expires_at timestamptz not null,
 session_digest bytea unique, claimed_at timestamptz, expires_at timestamptz, revoked_at timestamptz,
 issued_by uuid not null references public.profiles(id),issued_at timestamptz not null default now(),
 last_seen_at timestamptz,battery_percent smallint check(battery_percent between 0 and 100),charging boolean,battery_supported boolean,
 foreign key(organization_id,event_id,board_id) references public.event_boards(organization_id,event_id,id),
 check((session_digest is null)=(claimed_at is null) and (claimed_at is null)=(expires_at is null)),
 check(battery_supported is true or (battery_percent is null and charging is null))
);
create unique index one_current_board_session on app_private.board_sessions(organization_id,event_id,board_id) where revoked_at is null;
alter table app_private.board_sessions enable row level security;
revoke all on app_private.board_sessions from public,anon,authenticated;
alter table public.match_rounds alter column recorded_by drop not null,
 add column recorded_by_board_session uuid references app_private.board_sessions(id),
 add constraint match_rounds_exactly_one_actor check((recorded_by is null)<>(recorded_by_board_session is null));
create index match_rounds_board_session_idx on public.match_rounds(recorded_by_board_session) where recorded_by_board_session is not null;

-- Opaque, high-entropy keys are never persisted cleartext, put in audit records or returned in reads.
create function app_private.board_token_digest(token uuid)
returns bytea language sql immutable strict security invoker set search_path='' as $$ select sha256(uuid_send(token)) $$;
revoke all on function app_private.board_token_digest(uuid) from public,anon,authenticated;

create function app_private.live_match_snapshot(m public.matches)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',m.id,'tournament_id',m.tournament_id,'tournament_name',t.name,'match_number',m.match_number,
 'rounder_round',m.rounder_round,'side',m.bracket_side,'bracket_round',m.bracket_round,'version',m.version,'status',m.status,
 'frozen',m.frozen or t.frozen,'next_round',m.next_round,'round_limit',t.round_limit,'score_a',m.a_score,'score_b',m.b_score,
 'a',a.display_name,'b',b.display_name,
 'a_members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id=m.a_entry_id),'[]'),
 'b_members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id=m.b_entry_id),'[]'),
 'rounds',coalesce((select jsonb_agg(to_jsonb(r) order by r.round_number) from (
 select round_number,a_in,a_on,b_in,b_on,a_points,b_points,a_thrower_id,b_thrower_id
 from public.match_rounds x where x.organization_id=m.organization_id and x.event_id=m.event_id and x.tournament_id=m.tournament_id and x.match_id=m.id
 order by round_number desc limit 12)r),'[]'))
 from public.tournaments t
 left join public.tournament_entries a on a.id=m.a_entry_id left join public.tournament_entries b on b.id=m.b_entry_id
 where t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id
$$;
revoke all on function app_private.live_match_snapshot(public.matches) from public,anon,authenticated;

-- Manager operations share the event lock with registration, seed creation and scoring.
create function app_private.competition_board_command(p_event uuid,p_command text,p_board uuid,p_match uuid,p_version bigint,p_label text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;b public.event_boards;m public.matches;t public.tournaments; n int; token uuid; result jsonb; old_status text;
begin
 if p_command is null or p_command not in('add','assign','release','pair','revoke','freeze','unfreeze') then raise exception 'Invalid board command' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.status not in('scheduled','live') then raise exception 'Schedule this event first' using errcode='22023';end if;
 if p_command='add' then
  select coalesce(max(board_number),0)+1 into n from public.event_boards where organization_id=e.organization_id and event_id=e.id;
  if n>128 then raise exception 'Staging board limit is 128 per event' using errcode='22023';end if;
  insert into public.event_boards(organization_id,event_id,board_number,label)
  values(e.organization_id,e.id,n,coalesce(nullif(trim(p_label),''),'Board '||n)) returning * into b;
  result:=jsonb_build_object('id',b.id,'changed',true);
 else
  select * into b from public.event_boards where organization_id=e.organization_id and event_id=e.id and id=p_board for update;
  if not found or not b.enabled then raise exception 'Board unavailable' using errcode='42501';end if;
  if p_command in('pair','revoke') then
   update app_private.board_sessions set revoked_at=now() where organization_id=e.organization_id and event_id=e.id and board_id=b.id and revoked_at is null;
   if p_command='pair' then
    token:=gen_random_uuid();
    insert into app_private.board_sessions(organization_id,event_id,board_id,pairing_digest,pairing_expires_at,issued_by)
    values(e.organization_id,e.id,b.id,app_private.board_token_digest(token),now()+interval '10 minutes',(select auth.uid()));
    result:=jsonb_build_object('id',b.id,'pairing_code',token,'expires_minutes',10,'changed',true);
   else result:=jsonb_build_object('id',b.id,'changed',true);end if;
  else
   select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
   if not found then raise exception 'Match unavailable' using errcode='42501';end if;
   select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
   if m.version is distinct from p_version then raise exception 'Match changed; refresh before updating' using errcode='40001';end if;
   old_status:=m.status;
   if p_command='assign' then
    if m.status<>'ready' or m.frozen or t.frozen or t.status not in('ready','live') or exists(select 1 from public.matches where event_id=e.id and board_id=b.id) then
     raise exception 'Match/board is not ready or is frozen' using errcode='22023';end if;
    if m.rounder_round>0 and exists(select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
     and x.rounder_round between 1 and m.rounder_round-1 and x.status not in('final','void')) then
     raise exception 'Finish the earlier rounder wave' using errcode='22023';end if;
    if m.bracket_side='W' and m.bracket_round>=3 and t.elimination='double' and exists(
     select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
     and x.bracket_side='L' and x.bracket_round<=2*m.bracket_round-4 and x.status not in('final','void')) then
     raise exception 'Lower bracket must catch up before this upper round' using errcode='22023';end if;
    if exists(select 1 from public.entry_members candidate join public.entry_members occupied
     on occupied.organization_id=candidate.organization_id and occupied.event_id=candidate.event_id and occupied.participant_id=candidate.participant_id
     join public.matches running on running.organization_id=occupied.organization_id and running.event_id=occupied.event_id and running.tournament_id=occupied.tournament_id
       and occupied.entry_id in(running.a_entry_id,running.b_entry_id)
     where candidate.organization_id=e.organization_id and candidate.event_id=e.id and candidate.tournament_id=t.id
       and candidate.entry_id in(m.a_entry_id,m.b_entry_id) and running.status='live') then
     raise exception 'A competitor is already playing another match' using errcode='22023';end if;
    update public.matches set status='live',board_id=b.id,version=version+1 where id=m.id returning * into m;
    update public.tournaments set status='live',revision=revision+1 where id=t.id and status='ready';
   else
    if m.status<>'live' or m.board_id is distinct from b.id then raise exception 'Match is not assigned to this board' using errcode='22023';end if;
    if p_command='release' then
     update public.matches set status='ready',board_id=null,version=version+1 where id=m.id returning * into m;
    else
     update public.matches set frozen=(p_command='freeze'),version=version+1 where id=m.id returning * into m;
    end if;
   end if;
   result:=jsonb_build_object('id',m.id,'match',app_private.live_match_snapshot(m),'changed',true);
  end if;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_board_'||p_command,e.organization_id,jsonb_build_object('event_id',e.id,'board_id',b.id,'match_id',p_match,'previous_status',old_status));
 return result;
end $$;
revoke all on function app_private.competition_board_command(uuid,text,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function app_private.competition_board_command(uuid,text,uuid,uuid,bigint,text) to authenticated;
create function public.competition_board_command(p_event uuid,p_command text,p_board uuid default null,p_match uuid default null,p_version bigint default null,p_label text default null)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_board_command(p_event,p_command,p_board,p_match,p_version,p_label)$$;
revoke all on function public.competition_board_command(uuid,text,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.competition_board_command(uuid,text,uuid,uuid,bigint,text) to authenticated;

create function app_private.competition_board_floor(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events; boards jsonb; ready jsonb; ready_count int;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Event unavailable' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'label',b.label,'number',b.board_number,'enabled',b.enabled,
 'pairing_pending',s.claimed_at is null and s.pairing_expires_at>now(),'paired',s.claimed_at is not null and s.expires_at>now(),
 'last_seen_at',s.last_seen_at,'battery_percent',s.battery_percent,'charging',s.charging,'battery_supported',s.battery_supported,
 'match',case when m.id is not null then app_private.live_match_snapshot(m) end) order by b.board_number),'[]') into boards
 from public.event_boards b left join app_private.board_sessions s on s.organization_id=b.organization_id and s.event_id=b.event_id and s.board_id=b.id and s.revoked_at is null
 left join public.matches m on m.organization_id=b.organization_id and m.event_id=b.event_id and m.board_id=b.id
 where b.organization_id=e.organization_id and b.event_id=e.id;
 select count(*) into ready_count from public.matches m join public.tournaments t on t.id=m.tournament_id
 where m.organization_id=e.organization_id and m.event_id=e.id and m.status='ready' and not m.frozen and not t.frozen;
 select coalesce(jsonb_agg(x.snapshot),'[]') into ready from (select app_private.live_match_snapshot(m) snapshot from public.matches m
 join public.tournaments t on t.id=m.tournament_id where m.organization_id=e.organization_id and m.event_id=e.id and m.status='ready'
 and not m.frozen and not t.frozen order by m.rounder_round,m.match_number,m.tournament_id limit 256)x;
 return jsonb_build_object('event_name',e.name,'event_status',e.status,'boards',boards,'ready',ready,'ready_count',ready_count);
end $$;
revoke all on function app_private.competition_board_floor(uuid) from public,anon,authenticated;
grant execute on function app_private.competition_board_floor(uuid) to authenticated;
create function public.competition_board_floor(p_event uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_board_floor(p_event)$$;
revoke all on function public.competition_board_floor(uuid) from public,anon,authenticated;
grant execute on function public.competition_board_floor(uuid) to authenticated;

-- Pairing uses 122-bit random UUID codes, not guessable six-digit PINs; expires in 10 minutes.
create function app_private.competition_tablet_pair(p_code uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare s app_private.board_sessions;e public.events;key uuid;
begin
 select * into s from app_private.board_sessions where pairing_digest=app_private.board_token_digest(p_code);
 if not found then raise exception 'Invalid or expired pairing code' using errcode='42501';end if;
 select * into e from public.events where id=s.event_id and organization_id=s.organization_id for update;
 select * into s from app_private.board_sessions where pairing_digest=app_private.board_token_digest(p_code) for update;
 if not found or s.revoked_at is not null or s.claimed_at is not null or s.pairing_expires_at<=now() or e.status not in('scheduled','live')
 or not exists(select 1 from public.event_boards where organization_id=s.organization_id and event_id=s.event_id and id=s.board_id and enabled) then
  raise exception 'Invalid or expired pairing code' using errcode='42501';end if;
 key:=gen_random_uuid();
 update app_private.board_sessions set session_digest=app_private.board_token_digest(key),claimed_at=now(),expires_at=now()+interval '12 hours',last_seen_at=now() where id=s.id;
 return jsonb_build_object('session_key',key,'expires_hours',12);
end $$;
revoke all on function app_private.competition_tablet_pair(uuid) from public,anon,authenticated;
grant execute on function app_private.competition_tablet_pair(uuid) to anon,authenticated;
create function public.competition_tablet_pair(p_code uuid)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_tablet_pair(p_code)$$;
revoke all on function public.competition_tablet_pair(uuid) from public,anon,authenticated;
grant execute on function public.competition_tablet_pair(uuid) to anon,authenticated;

create function app_private.active_board_session(p_token uuid)
returns app_private.board_sessions language plpgsql stable security invoker set search_path='' as $$
declare s app_private.board_sessions;
begin
 select x.* into s from app_private.board_sessions x
 join public.events e on e.organization_id=x.organization_id and e.id=x.event_id
 join public.event_boards b on b.organization_id=x.organization_id and b.event_id=x.event_id and b.id=x.board_id
 where x.session_digest=app_private.board_token_digest(p_token) and x.revoked_at is null and x.expires_at>now()
 and b.enabled and e.status in('scheduled','live');
 if not found then raise exception 'Tablet session expired or revoked; pair again' using errcode='42501';end if;
 return s;
end $$;
revoke all on function app_private.active_board_session(uuid) from public,anon,authenticated;

create function app_private.competition_tablet_read(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s app_private.board_sessions;m public.matches;b public.event_boards;
begin
 s:=app_private.active_board_session(p_token);
 select * into b from public.event_boards where organization_id=s.organization_id and event_id=s.event_id and id=s.board_id;
 select * into m from public.matches where organization_id=s.organization_id and event_id=s.event_id and board_id=s.board_id and status='live';
 return jsonb_build_object('board_label',b.label,'match',case when m.id is not null then app_private.live_match_snapshot(m) end);
end $$;
revoke all on function app_private.competition_tablet_read(uuid) from public,anon,authenticated;
grant execute on function app_private.competition_tablet_read(uuid) to anon,authenticated;
create function public.competition_tablet_read(p_token uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_tablet_read(p_token)$$;
revoke all on function public.competition_tablet_read(uuid) from public,anon,authenticated;
grant execute on function public.competition_tablet_read(uuid) to anon,authenticated;

create function app_private.competition_tablet_heartbeat(p_token uuid,p_supported boolean,p_percent int,p_charging boolean)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare s app_private.board_sessions;
begin
 if p_supported is null or (p_supported and (p_percent is null or p_percent not between 0 and 100 or p_charging is null))
 or (not p_supported and (p_percent is not null or p_charging is not null)) then raise exception 'Invalid battery report' using errcode='22023';end if;
 s:=app_private.active_board_session(p_token);
 update app_private.board_sessions set last_seen_at=now(),battery_supported=p_supported,battery_percent=p_percent,charging=p_charging
 where id=s.id and revoked_at is null and expires_at>now() and (last_seen_at is null or last_seen_at<=now()-interval '20 seconds' or battery_supported is null);
 return true;
end $$;
revoke all on function app_private.competition_tablet_heartbeat(uuid,boolean,int,boolean) from public,anon,authenticated;
grant execute on function app_private.competition_tablet_heartbeat(uuid,boolean,int,boolean) to anon,authenticated;
create function public.competition_tablet_heartbeat(p_token uuid,p_supported boolean,p_percent int,p_charging boolean)
returns boolean language sql volatile security invoker set search_path='' as $$select app_private.competition_tablet_heartbeat(p_token,p_supported,p_percent,p_charging)$$;
revoke all on function public.competition_tablet_heartbeat(uuid,boolean,int,boolean) from public,anon,authenticated;
grant execute on function public.competition_tablet_heartbeat(uuid,boolean,int,boolean) to anon,authenticated;

-- One scoring transaction for every stage and actor. Parent event serializes writes; exact
-- request replay is acknowledged without writing a second round, even after board release.
create function app_private.submit_competition_round(p_event uuid,p_match uuid,p_token uuid,p_request uuid,p_version bigint,p_round int,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;s app_private.board_sessions;prior public.match_rounds;
 actor uuid; a int;b int;finished boolean;lock_id uuid; last_round public.match_rounds;
begin
 if p_request is null or p_version is null or p_round is null or p_round not between 1 and 1000 or p_a_thrower is null or p_b_thrower is null
 or p_a_in is null or p_a_on is null or p_b_in is null or p_b_on is null or p_a_in not between 0 and 4 or p_a_on not between 0 and 4
 or p_b_in not between 0 and 4 or p_b_on not between 0 and 4 or p_a_in+p_a_on>4 or p_b_in+p_b_on>4 then
  raise exception 'Enter valid four-bag counts and actual throwers' using errcode='22023';end if;
 if p_token is not null then s:=app_private.active_board_session(p_token);p_event:=s.event_id;end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 if p_token is null then
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);actor:=(select auth.uid());
 else
  s:=app_private.active_board_session(p_token);
  select id into lock_id from app_private.board_sessions where id=s.id and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'Tablet session expired or revoked' using errcode='42501';end if;
 end if;
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 select * into prior from public.match_rounds where request_id=p_request;
 if found then
  if (prior.organization_id,prior.event_id,prior.tournament_id,prior.match_id,prior.recorded_by,prior.recorded_by_board_session,
 prior.round_number,prior.a_thrower_id,prior.b_thrower_id,prior.a_in::int,prior.a_on::int,prior.b_in::int,prior.b_on::int)
 is distinct from (e.organization_id,e.id,t.id,m.id,actor,s.id,p_round,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on) then
  raise exception 'Request already used for different round' using errcode='22023';end if;
  return jsonb_build_object('changed',false,'match',app_private.live_match_snapshot(m));
 end if;
 if e.status not in('scheduled','live') or m.status<>'live' or t.status<>'live' or m.frozen or t.frozen
 or (p_token is not null and m.board_id is distinct from s.board_id) then
  raise exception 'Match is not live on your board or is frozen' using errcode='42501';end if;
 if m.version<>p_version or m.next_round<>p_round then raise exception 'Round changed; refresh before submitting' using errcode='40001';end if;
 if not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and participant_id=p_a_thrower and active)
 or not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and participant_id=p_b_thrower and active) then
  raise exception 'Choose an actual member of each competing side' using errcode='22023';end if;
 -- In doubles, rotate throwers each round. Solo entries keep their only real player.
 select * into last_round from public.match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=p_round-1;
 if found and ((last_round.a_thrower_id=p_a_thrower and (select count(*) from public.entry_members where entry_id=m.a_entry_id and active)=2)
 or (last_round.b_thrower_id=p_b_thrower and (select count(*) from public.entry_members where entry_id=m.b_entry_id and active)=2)) then
  raise exception 'Doubles partners must alternate throws' using errcode='22023';end if;
 insert into public.match_rounds(organization_id,event_id,tournament_id,match_id,round_number,request_id,a_entry_id,b_entry_id,a_thrower_id,b_thrower_id,
 a_in,a_on,b_in,b_on,recorded_by,recorded_by_board_session)
 values(e.organization_id,e.id,t.id,m.id,p_round,p_request,m.a_entry_id,m.b_entry_id,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on,actor,s.id);
 select coalesce(sum(a_points),0),coalesce(sum(b_points),0) into a,b from public.match_rounds
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id;
 finished:=a<>b and (greatest(a,b)>=21 or (t.round_limit is not null and p_round>=t.round_limit));
 update public.matches set a_score=a,b_score=b,next_round=p_round+1,version=version+1,
 status=case when finished then 'final' else 'live' end,board_id=case when finished then null else board_id end
 where id=m.id returning * into m;
 if finished then
  if m.rounder_round>0 then perform app_private.advance_rounder_wave(e,t);
  elsif m.bracket_side is not null then
   perform app_private.resolve_elimination_slots(e,t);
   if not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('pending','ready','live')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;end if;
  end if;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values(actor,case when finished then 'competition_match_finalized' else 'competition_round_saved' end,e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'board_session_id',s.id,'round',p_round,'version',m.version,'score_a',a,'score_b',b));
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;
revoke all on function app_private.submit_competition_round(uuid,uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) from public,anon,authenticated;
-- Separate wrapper prevents unauthenticated clients from submitting a null-token manager command.
create function app_private.director_score_round(p_event uuid,p_match uuid,p_request uuid,p_version bigint,p_round int,p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language sql volatile security definer set search_path='' as $$select app_private.submit_competition_round(p_event,p_match,null,p_request,p_version,p_round,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on)$$;
revoke all on function app_private.director_score_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function app_private.director_score_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) to authenticated;
create function public.competition_director_round(p_event uuid,p_match uuid,p_request uuid,p_version bigint,p_round int,p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.director_score_round(p_event,p_match,p_request,p_version,p_round,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on)$$;
revoke all on function public.competition_director_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function public.competition_director_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) to authenticated;
create function app_private.tablet_score_round(p_token uuid,p_match uuid,p_request uuid,p_version bigint,p_round int,p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if p_token is null then raise exception 'Pair tablet first' using errcode='42501';end if;
 return app_private.submit_competition_round(null,p_match,p_token,p_request,p_version,p_round,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on);
end $$;
revoke all on function app_private.tablet_score_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function app_private.tablet_score_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) to anon,authenticated;
create function public.competition_tablet_round(p_token uuid,p_match uuid,p_request uuid,p_version bigint,p_round int,p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.tablet_score_round(p_token,p_match,p_request,p_version,p_round,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on)$$;
revoke all on function public.competition_tablet_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function public.competition_tablet_round(uuid,uuid,uuid,bigint,int,uuid,uuid,int,int,int,int) to anon,authenticated;

-- Private demo spectator code: explicit event-scoped opt-in, expiring/revocable, safe projection only.
create table app_private.spectator_shares (
 organization_id uuid not null,event_id uuid not null,share_digest bytea not null unique,
 expires_at timestamptz not null,created_by uuid not null references public.profiles(id),
 primary key(organization_id,event_id),foreign key(organization_id,event_id) references public.events(organization_id,id)
);
alter table app_private.spectator_shares enable row level security;
revoke all on app_private.spectator_shares from public,anon,authenticated;
create function app_private.competition_spectator_share(p_event uuid,p_revoke boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events; key uuid;
begin
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.status not in('scheduled','live') then raise exception 'Schedule event first' using errcode='22023';end if;
 if p_revoke is true then delete from app_private.spectator_shares where organization_id=e.organization_id and event_id=e.id;
 else
  key:=gen_random_uuid();
  insert into app_private.spectator_shares(organization_id,event_id,share_digest,expires_at,created_by)
  values(e.organization_id,e.id,app_private.board_token_digest(key),now()+interval '24 hours',(select auth.uid()))
  on conflict(organization_id,event_id) do update set share_digest=excluded.share_digest,expires_at=excluded.expires_at,created_by=excluded.created_by;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),
 case when p_revoke is true then 'competition_spectator_revoked' else 'competition_spectator_shared' end,e.organization_id,jsonb_build_object('event_id',e.id));
 return jsonb_build_object('share_code',key,'expires_hours',24,'changed',true);
end $$;
revoke all on function app_private.competition_spectator_share(uuid,boolean) from public,anon,authenticated;
grant execute on function app_private.competition_spectator_share(uuid,boolean) to authenticated;
create function public.competition_spectator_share(p_event uuid,p_revoke boolean default false)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_spectator_share(p_event,p_revoke)$$;
revoke all on function public.competition_spectator_share(uuid,boolean) from public,anon,authenticated;
grant execute on function public.competition_spectator_share(uuid,boolean) to authenticated;

create function app_private.competition_spectator_read(p_code uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events; tournaments jsonb; matches jsonb; selected uuid;
begin
 select x.* into e from app_private.spectator_shares s join public.events x on x.organization_id=s.organization_id and x.id=s.event_id
 where s.share_digest=app_private.board_token_digest(p_code) and s.expires_at>now() and x.status in('scheduled','live','completed');
 if not found then raise exception 'Invalid or expired spectator code' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'format',t.format,'status',t.status) order by t.name),'[]') into tournaments
 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status in('ready','live','completed');
 if p_tournament is not null and not exists(select 1 from jsonb_array_elements(tournaments) x where x->>'id'=p_tournament::text) then raise exception 'Tournament unavailable' using errcode='42501';end if;
 selected:=coalesce(p_tournament,(tournaments->0->>'id')::uuid);
 select coalesce(jsonb_agg(x.row order by x.priority,x.match_number),'[]') into matches from (
 select case m.status when 'live' then 0 when 'ready' then 1 when 'final' then 2 else 3 end priority,m.match_number,
 jsonb_build_object('id',m.id,'match_number',m.match_number,'stage',case when m.rounder_round>0 then 'rounders' else 'elimination' end,
 'round',case when m.rounder_round>0 then m.rounder_round else m.bracket_round end,'side',m.bracket_side,'a',a.display_name,'b',b.display_name,
 'score_a',m.a_score,'score_b',m.b_score,'status',m.status,'board',bq.label) row
 from public.matches m left join public.tournament_entries a on a.id=m.a_entry_id left join public.tournament_entries b on b.id=m.b_entry_id
 left join public.event_boards bq on bq.id=m.board_id
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=selected
 and m.status in('live','ready','final') order by priority,case when m.status='final' then -m.match_number else m.match_number end limit 256)x;
 return jsonb_build_object('event_name',e.name,'tournaments',tournaments,'selected',selected,'matches',matches);
end $$;
revoke all on function app_private.competition_spectator_read(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_spectator_read(uuid,uuid) to anon,authenticated;
create function public.competition_spectator_read(p_code uuid,p_tournament uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_spectator_read(p_code,p_tournament)$$;
revoke all on function public.competition_spectator_read(uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_spectator_read(uuid,uuid) to anon,authenticated;
