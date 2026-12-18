-- Milestone 3.4–3.7: event-owned scheduling across child tournaments,
-- honest hold reasons, director-confirmed recommendation and atomic board moves.
-- No new roster, rating or scoring policy. Existing event lock and hard guards
-- remain authoritative for all assignments, including manual choices.
alter table public.matches
 add column ready_since timestamptz,
 add column last_assigned_at timestamptz;

create function app_private.track_match_dispatch()
returns trigger language plpgsql volatile security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.status='ready' then new.ready_since:=clock_timestamp();end if;
  if new.status='live' then new.last_assigned_at:=clock_timestamp();end if;
 else
  if new.status='ready' and old.status<>'ready' then new.ready_since:=clock_timestamp();end if;
  if new.status='live' and old.status<>'live' then new.last_assigned_at:=clock_timestamp();end if;
 end if;
 return new;
end $$;
revoke all on function app_private.track_match_dispatch() from public,anon,authenticated;
create trigger ucl_match_dispatch_timestamps before insert or update of status on public.matches
 for each row execute function app_private.track_match_dispatch();

-- Use explicit event/org scope and materialize the relevant match set once.
-- Held means both entries are already determined but assignment is disallowed;
-- pending nodes are not "held" because earlier outcomes have not resolved slots.
-- Existing rows without tracked timestamps use created_at as a deterministic
-- ready-order fallback; do not fabricate historical assignment times.
create function app_private.competition_queue_rows(p_organization uuid,p_event uuid)
returns table(match_id uuid,tournament_id uuid,match_version bigint,hold_code text,busy_boards text[],
 queue_rank bigint,ready_at timestamptz,resuming boolean)
language sql stable security invoker set search_path='' as $$
 with scoped as materialized (
  select m.* from public.matches m where m.organization_id=p_organization and m.event_id=p_event
 ), progress as (
  select m.tournament_id,count(*) filter(where m.status='live') active_count,max(m.last_assigned_at) last_dispatch,
    min(m.rounder_round) filter(where m.rounder_round>0 and m.status not in('final','void')) earlier_rounder,
    min(m.bracket_round) filter(where m.bracket_side='L' and m.status not in('final','void')) earlier_lower
  from scoped m group by m.tournament_id
 ), occupied as materialized (
  select distinct em.participant_id,b.label,b.board_number
  from scoped m join public.entry_members em on em.organization_id=m.organization_id and em.event_id=m.event_id
   and em.tournament_id=m.tournament_id and em.entry_id in(m.a_entry_id,m.b_entry_id)
  join public.event_boards b on b.organization_id=m.organization_id and b.event_id=m.event_id and b.id=m.board_id
  where m.status='live'
 ), classified as (
  select m.id,m.tournament_id,m.version,
   case when e.status not in('scheduled','live') then 'event_closed'
    when t.status not in('ready','live') then 'tournament_unavailable'
    when t.frozen then 'tournament_paused'
    when m.frozen then 'match_paused'
    when m.rounder_round>0 and p.earlier_rounder<m.rounder_round then 'earlier_rounders'
    when m.bracket_side='W' and m.bracket_round>=3 and t.elimination='double'
      and p.earlier_lower<=2*m.bracket_round-4 then 'lower_bracket'
    when cardinality(b.boards)>0 then 'player_busy' end as hold,
   b.boards,p.active_count,p.last_dispatch,
   case when m.rounder_round>0 then m.rounder_round-1
    when m.bracket_side='F' then 1000000+m.bracket_round
    when m.bracket_side='W' then case when m.bracket_round=1 then 0 else 3*(m.bracket_round-2)+2 end
    when m.bracket_side='L' then case when m.bracket_round=1 then 1 else 3*((m.bracket_round-2)/2)+3+case when m.bracket_round%2=1 then 1 else 0 end end
    else 0 end wave,
   coalesce(m.ready_since,m.created_at) ready_at,m.next_round>1 resuming,m.match_number
  from scoped m join public.tournaments t on t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id
  join public.events e on e.organization_id=m.organization_id and e.id=m.event_id
  join progress p on p.tournament_id=m.tournament_id
  cross join lateral (
   select coalesce(array_agg(distinct o.label order by o.label),'{}'::text[]) boards
   from public.entry_members c join occupied o on o.participant_id=c.participant_id
   where c.organization_id=m.organization_id and c.event_id=m.event_id and c.tournament_id=m.tournament_id
     and c.entry_id in(m.a_entry_id,m.b_entry_id)
  ) b
  where m.status='ready' and m.retired_by_repair is null
 )
 select c.id,c.tournament_id,c.version,c.hold,c.boards,
 row_number() over(partition by (c.hold is null) order by c.resuming desc,c.last_dispatch asc nulls first,
   c.active_count,c.wave,c.ready_at,c.tournament_id,c.match_number,c.id),
 c.ready_at,c.resuming
 from classified c;
$$;
revoke all on function app_private.competition_queue_rows(uuid,uuid) from public,anon,authenticated;

-- Keep the old response fields; ready now means truly eligible. Hold details,
-- counts and tournament load are manager-only, not viewer or tablet data.
create or replace function app_private.competition_board_floor(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;boards jsonb;recent jsonb;queue jsonb;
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
 with q as materialized(select * from app_private.competition_queue_rows(e.organization_id,e.id)),
 q_counts as (select tournament_id,count(*) filter(where hold_code is null) ready_count,count(*) filter(where hold_code is not null) held_count from q group by tournament_id),
 m_counts as (select tournament_id,count(*) filter(where status='live') active_count,
  count(*) filter(where status='pending') pending_count,count(*) filter(where status='final') completed_count,
  max(last_assigned_at) last_dispatch
  from public.matches where organization_id=e.organization_id and event_id=e.id group by tournament_id),
 eligible as (select * from q where hold_code is null order by queue_rank limit 256),
 held as (select * from q where hold_code is not null order by queue_rank limit 128)
 select jsonb_build_object(
 'queue_policy','ucl-event-fair-wave-v1',
 'ready_count',(select count(*) from q where hold_code is null),
 'held_count',(select count(*) from q where hold_code is not null),
 'ready',coalesce((select jsonb_agg(app_private.live_match_snapshot(m)||jsonb_build_object('queue_rank',x.queue_rank,'ready_since',x.ready_at,'resuming',x.resuming) order by x.queue_rank)
  from eligible x join public.matches m on m.organization_id=e.organization_id and m.event_id=e.id and m.id=x.match_id),'[]'),
 'held',coalesce((select jsonb_agg(app_private.live_match_snapshot(m)||jsonb_build_object('hold_code',x.hold_code,'busy_boards',to_jsonb(x.busy_boards),'ready_since',x.ready_at,'resuming',x.resuming) order by x.queue_rank)
  from held x join public.matches m on m.organization_id=e.organization_id and m.event_id=e.id and m.id=x.match_id),'[]'),
 'tournament_queue',coalesce((select jsonb_agg(to_jsonb(x) order by x.name,x.id) from (
  select t.id,t.name,t.status,t.frozen,coalesce(qc.ready_count,0) ready_count,coalesce(qc.held_count,0) held_count,
  coalesce(mc.active_count,0) active_count,coalesce(mc.pending_count,0) pending_count,coalesce(mc.completed_count,0) completed_count,mc.last_dispatch
  from public.tournaments t left join q_counts qc on qc.tournament_id=t.id left join m_counts mc on mc.tournament_id=t.id
  where t.organization_id=e.organization_id and t.event_id=e.id and t.status<>'draft'
  order by t.name,t.id limit 128)x),'[]'),
 'tournament_queue_count',(select count(*) from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status<>'draft')
 ) into queue;
 select coalesce(jsonb_agg(x.snapshot),'[]') into recent from (
 select app_private.live_match_snapshot(m) snapshot from public.matches m
 join lateral(select max(r.recorded_at) last_at from public.match_rounds r where r.organization_id=m.organization_id and r.event_id=m.event_id and r.tournament_id=m.tournament_id and r.match_id=m.id) z on z.last_at is not null
 where m.organization_id=e.organization_id and m.event_id=e.id and m.status='final' order by z.last_at desc limit 20)x;
 return jsonb_build_object('recent',recent,'event_name',e.name,'event_status',e.status,'boards',boards)||queue;
end $$;

-- The visible recommendation is an optimistic contract, not a blind instruction.
-- Recompute under the parent event lock; if another director started a match,
-- return a refresh conflict rather than unexpectedly dispatch different teams.
create function app_private.competition_assign_next(p_event uuid,p_board uuid,p_match uuid,p_version bigint)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;q record;r jsonb;
begin
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.status not in('scheduled','live') then raise exception 'Schedule this event first' using errcode='22023';end if;
 select * into q from app_private.competition_queue_rows(e.organization_id,e.id) x
 where x.hold_code is null order by x.queue_rank limit 1;
 if not found or q.match_id is distinct from p_match or q.match_version is distinct from p_version then
  raise exception 'Recommended match changed; refresh the board queue' using errcode='40001';end if;
 r:=app_private.competition_board_command(e.id,'assign',p_board,q.match_id,q.match_version,null);
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),
 'competition_board_assign_recommended',e.organization_id,
 jsonb_build_object('event_id',e.id,'board_id',p_board,'match_id',q.match_id,'tournament_id',q.tournament_id,
 'policy','ucl-event-fair-wave-v1','previous_version',q.match_version,'new_version',r->'match'->'version'));
 return r;
end $$;
revoke all on function app_private.competition_assign_next(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function app_private.competition_assign_next(uuid,uuid,uuid,bigint) to authenticated;
create function public.competition_assign_next(p_event uuid,p_board uuid,p_match uuid,p_version bigint)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_assign_next(p_event,p_board,p_match,p_version)$$;
revoke all on function public.competition_assign_next(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.competition_assign_next(uuid,uuid,uuid,bigint) to authenticated;

-- Move exactly one live match within its own event. Tablet pairing stays with
-- the physical board. Increment version and preserve both pause flags, all
-- actual entrants, raw/effective bag records, totals and next round.
create function app_private.competition_move_board(p_event uuid,p_source uuid,p_destination uuid,p_match uuid,p_version bigint,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;m public.matches;new_match public.matches;t public.tournaments;src public.event_boards;dst public.event_boards;
begin
 if p_reason is null or char_length(btrim(p_reason)) not between 3 and 1000 or p_source is null or p_destination is null or p_source=p_destination then
  raise exception 'Choose a different destination board and provide a reason' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.status not in('scheduled','live') then raise exception 'Event is not open for scoring' using errcode='22023';end if;
 -- Event lock serializes all score/assignment/revocation transactions; order
 -- the two physical-board locks as well for deterministic acquisition.
 perform b.id from public.event_boards b where b.organization_id=e.organization_id and b.event_id=e.id and b.id in(p_source,p_destination) order by b.id for update;
 select * into src from public.event_boards where organization_id=e.organization_id and event_id=e.id and id=p_source;
 select * into dst from public.event_boards where organization_id=e.organization_id and event_id=e.id and id=p_destination;
 if src.id is null or dst.id is null or not dst.enabled then raise exception 'Destination board unavailable' using errcode='42501';end if;
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 if m.version is distinct from p_version or m.board_id is distinct from p_source or m.status<>'live' then
  raise exception 'Match assignment changed; refresh before moving' using errcode='40001';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 if not found or t.status<>'live' then raise exception 'Tournament is not live' using errcode='22023';end if;
 if exists(select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.board_id=p_destination) then
  raise exception 'Destination board already has a match' using errcode='22023';end if;
 update public.matches set board_id=p_destination,version=version+1 where id=m.id returning * into new_match;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_board_move',e.organization_id,jsonb_build_object(
 'event_id',e.id,'tournament_id',t.id,'match_id',m.id,'reason',btrim(p_reason),
 'before',jsonb_build_object('board_id',src.id,'board_label',src.label,'version',m.version,'next_round',m.next_round,'score_a',m.a_score,'score_b',m.b_score,'frozen',m.frozen or t.frozen),
 'after',jsonb_build_object('board_id',dst.id,'board_label',dst.label,'version',new_match.version,'next_round',new_match.next_round,'score_a',new_match.a_score,'score_b',new_match.b_score,'frozen',new_match.frozen or t.frozen)));
 return jsonb_build_object('id',m.id,'changed',true,'source_board',src.id,'destination_board',dst.id,'match',app_private.live_match_snapshot(new_match));
end $$;
revoke all on function app_private.competition_move_board(uuid,uuid,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function app_private.competition_move_board(uuid,uuid,uuid,uuid,bigint,text) to authenticated;
create function public.competition_move_board(p_event uuid,p_source uuid,p_destination uuid,p_match uuid,p_version bigint,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_move_board(p_event,p_source,p_destination,p_match,p_version,p_reason)$$;
revoke all on function public.competition_move_board(uuid,uuid,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.competition_move_board(uuid,uuid,uuid,uuid,bigint,text) to authenticated;
