-- Milestone 3.9: bounded, event-scoped set-based joins; identical queue and bracket response contracts.
-- No changes to score writes, authorization, queue hold precedence or ranking.
CREATE OR REPLACE FUNCTION app_private.competition_queue_rows(p_organization uuid, p_event uuid)
 RETURNS TABLE(match_id uuid, tournament_id uuid, match_version bigint, hold_code text, busy_boards text[], queue_rank bigint, ready_at timestamp with time zone, resuming boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with scoped as materialized (
  select m.id,m.organization_id,m.event_id,m.tournament_id,m.status,m.version,m.frozen,m.board_id,m.a_entry_id,m.b_entry_id,m.rounder_round,m.bracket_side,m.bracket_round,m.last_assigned_at,m.ready_since,m.created_at,m.next_round,m.match_number,m.retired_by_repair from public.matches m where m.organization_id=p_organization and m.event_id=p_event
 ), progress as (
  select m.tournament_id,count(*) filter(where m.status='live') active_count,max(m.last_assigned_at) last_dispatch,
    min(m.rounder_round) filter(where m.rounder_round>0 and m.status not in('final','void')) earlier_rounder,
    min(m.bracket_round) filter(where m.bracket_side='L' and m.status not in('final','void')) earlier_lower
  from scoped m group by m.tournament_id
 ), members as materialized (
  select em.tournament_id,em.entry_id,em.participant_id
  from public.entry_members em where em.organization_id=p_organization and em.event_id=p_event
 ), match_members as materialized (
  -- Resolve both entry slots by exact equality, once for ready/live matches.
  -- Preserve the same membership set as the existing manual assignment guard.
  select m.id,m.status,m.board_id,em.participant_id
  from scoped m
  cross join lateral (values (m.a_entry_id),(m.b_entry_id)) slot(entry_id)
  join members em on em.tournament_id=m.tournament_id and em.entry_id=slot.entry_id
  where m.status in('ready','live') and m.retired_by_repair is null
 ), occupied as materialized (
  select distinct mm.participant_id,b.label
  from match_members mm join public.event_boards b
   on b.organization_id=p_organization and b.event_id=p_event and b.id=mm.board_id
  where mm.status='live'
 ), conflicts as (
  select mm.id,array_agg(distinct o.label order by o.label) boards
  from match_members mm join occupied o on o.participant_id=mm.participant_id
  where mm.status='ready' group by mm.id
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
   coalesce(b.boards,'{}'::text[]) boards,p.active_count,p.last_dispatch,
   case when m.rounder_round>0 then m.rounder_round-1
    when m.bracket_side='F' then 1000000+m.bracket_round
    when m.bracket_side='W' then case when m.bracket_round=1 then 0 else 3*(m.bracket_round-2)+2 end
    when m.bracket_side='L' then case when m.bracket_round=1 then 1 else 3*((m.bracket_round-2)/2)+3+case when m.bracket_round%2=1 then 1 else 0 end end
    else 0 end wave,
   coalesce(m.ready_since,m.created_at) ready_at,m.next_round>1 resuming,m.match_number
  from scoped m join public.tournaments t on t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id
  join public.events e on e.organization_id=m.organization_id and e.id=m.event_id
  join progress p on p.tournament_id=m.tournament_id
  left join conflicts b on b.id=m.id
  where m.status='ready' and m.retired_by_repair is null
 )
 select c.id,c.tournament_id,c.version,c.hold,c.boards,
 row_number() over(partition by (c.hold is null) order by c.resuming desc,c.last_dispatch asc nulls first,
   c.active_count,c.wave,c.ready_at,c.tournament_id,c.match_number,c.id),
 c.ready_at,c.resuming
 from classified c;
$function$
;
CREATE OR REPLACE FUNCTION app_private.competition_bracket(p_event uuid, p_tournament uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.events;t public.tournaments;g app_private.tournament_brackets; rows jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into g from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  if not found then return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'generated',false,'matches','[]'::jsonb);end if;
  with scoped as materialized (
    select m.* from public.matches m where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id
  ), entrants as materialized (
    select a.id,a.display_name from public.tournament_entries a where a.organization_id=e.organization_id and a.event_id=e.id and a.tournament_id=t.id
  ), edges as materialized (
    select d.target_match_id,jsonb_object_agg(d.target_slot,jsonb_build_object('id',s.id,'matchNumber',s.match_number,'outcome',d.source_outcome)) sources
    from app_private.bracket_match_sources d join scoped s on s.id=d.source_match_id
    where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id
    group by d.target_match_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'matchNumber',m.match_number,'side',m.bracket_side,'round',m.bracket_round,
    'slot',m.bracket_slot,'status',m.status,'resolution',m.bracket_resolution,'conditionalReset',m.conditional_reset,
    'a',a.display_name,'b',b.display_name,'scoreA',m.a_score,'scoreB',m.b_score,'forfeitWinner',case when m.forfeit_winner_entry_id=m.a_entry_id then 'a' when m.forfeit_winner_entry_id=m.b_entry_id then 'b' end,
    'sourceA',d.sources->'a','sourceB',d.sources->'b')
    order by m.match_number),'[]'::jsonb) into rows
  from scoped m
  left join entrants a on a.id=m.a_entry_id
  left join entrants b on b.id=m.b_entry_id
  left join edges d on d.target_match_id=m.id
  where m.bracket_side is not null;
  return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'generated',true,'field_size',g.field_size,
    'competitor_count',g.competitor_count,'elimination',g.elimination,'match_count',g.match_count,'algorithm',g.algorithm_version,'matches',rows);
end $function$
;

-- Preserve the manual assignment hard guard; scope the candidate and active rows before joining.
CREATE OR REPLACE FUNCTION app_private.competition_board_command(p_event uuid, p_command text, p_board uuid, p_match uuid, p_version bigint, p_label text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if exists(
     with candidate as materialized (
      select participant_id from public.entry_members
      where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id in(m.a_entry_id,m.b_entry_id)
     ), running as materialized (
      select tournament_id,a_entry_id,b_entry_id from public.matches
      where organization_id=e.organization_id and event_id=e.id and status='live'
     )
     select 1 from running r
     cross join lateral (values (r.a_entry_id),(r.b_entry_id)) s(entry_id)
     join public.entry_members em on em.organization_id=e.organization_id and em.event_id=e.id and em.tournament_id=r.tournament_id and em.entry_id=s.entry_id
     join candidate c on c.participant_id=em.participant_id
    ) then
     raise exception 'A competitor is already playing another match' using errcode='22023';end if;
    update public.matches set status='live',board_id=b.id,version=version+1 where id=m.id returning * into m;
    update public.tournaments set status='live',revision=revision+1 where id=t.id and status='ready';
   else
    if m.status<>'live' or m.board_id is distinct from b.id then raise exception 'Match is not assigned to this board' using errcode='22023';end if;
    if p_command='release' then
     update public.matches set status='ready',board_id=null,frozen=false,version=version+1 where id=m.id returning * into m;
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
end $function$
;
