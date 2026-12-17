-- Forfeiture is an explicit outcome, never manufactured bag points or a fabricated 21–0.
alter table public.matches add column forfeit_winner_entry_id uuid;
alter table public.matches add constraint matches_forfeit_winner_fk
 foreign key(organization_id,event_id,tournament_id,forfeit_winner_entry_id)
 references public.tournament_entries(organization_id,event_id,tournament_id,id);
create index matches_forfeit_winner_idx on public.matches(organization_id,event_id,tournament_id,forfeit_winner_entry_id)
 where forfeit_winner_entry_id is not null;
alter table public.matches add constraint matches_forfeit_valid check
 (forfeit_winner_entry_id is null or (status='final' and forfeit_winner_entry_id in(a_entry_id,b_entry_id)));
alter table public.matches drop constraint matches_check3;
alter table public.matches add constraint matches_final_outcome_valid check
 (status<>'final' or a_score<>b_score or forfeit_winner_entry_id is not null);
create or replace function app_private.resolve_elimination_slots(e public.events,t public.tournaments)
returns integer language plpgsql volatile security invoker set search_path=''
as $$
declare m public.matches; src record; a uuid; b uuid; a_done boolean; b_done boolean; resolved uuid;
  new_status text; resolution text; changed int:=0; skip_reset boolean;
begin
  for m in select * from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id
     and bracket_side is not null and status='pending' order by match_number for update loop
    a:=m.a_entry_id;b:=m.b_entry_id;a_done:=true;b_done:=true;skip_reset:=false;
    for src in select d.target_slot,d.source_outcome,x.status,x.a_entry_id,x.b_entry_id,x.a_score,x.b_score,x.bye_winner_entry_id,x.forfeit_winner_entry_id
      from app_private.bracket_match_sources d join public.matches x on x.organization_id=d.organization_id
      and x.event_id=d.event_id and x.tournament_id=d.tournament_id and x.id=d.source_match_id
      where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id and d.target_match_id=m.id
    loop
      resolved:=null;
      if src.status='final' then
        if src.source_outcome='winner' then resolved:=case when coalesce(src.forfeit_winner_entry_id=src.a_entry_id,src.a_score>src.b_score) then src.a_entry_id else src.b_entry_id end;
        else resolved:=case when coalesce(src.forfeit_winner_entry_id=src.a_entry_id,src.a_score>src.b_score) then src.b_entry_id else src.a_entry_id end;end if;
      elsif src.status='void' and src.source_outcome='winner' then resolved:=src.bye_winner_entry_id;end if;
      if src.target_slot='a' then a:=resolved;a_done:=src.status in ('final','void');
      else b:=resolved;b_done:=src.status in ('final','void');end if;
      if m.conditional_reset and (src.status='void' or (src.status='final' and coalesce(src.forfeit_winner_entry_id=src.a_entry_id,src.a_score>src.b_score))) then skip_reset:=true;end if;
    end loop;
    new_status:='pending';resolution:=null;resolved:=null;
    if a_done and b_done then
      if skip_reset then a:=null;b:=null;new_status:='void';resolution:='reset_not_needed';
      elsif a is not null and b is not null then new_status:='ready';
      elsif a is not null or b is not null then new_status:='void';resolution:='bye';resolved:=coalesce(a,b);
      else new_status:='void';resolution:='empty';end if;
    end if;
    if (m.a_entry_id,m.b_entry_id,m.status,m.bracket_resolution,m.bye_winner_entry_id)
      is distinct from (a,b,new_status,resolution,resolved) then
      update public.matches set a_entry_id=a,b_entry_id=b,status=new_status,bracket_resolution=resolution,
        bye_winner_entry_id=resolved,version=version+1
        where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=m.id;
      changed:=changed+1;
    end if;
  end loop;
  return changed;
end $$;
create or replace function app_private.rounder_standings(e public.events,t public.tournaments,ranking text)
returns jsonb language sql stable security invoker set search_path='' as $$
 with roster as (
  select r.participant_id,ep.display_name from app_private.tournament_player_registrations r
  join public.event_participants ep on ep.organization_id=r.organization_id and ep.event_id=r.event_id and ep.id=r.participant_id
  where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status='checked_in'
 ), games as (
  select em.participant_id,count(*)::int games,count(*) filter(where (coalesce(m.forfeit_winner_entry_id=m.a_entry_id,m.a_score>m.b_score))=(em.entry_id=m.a_entry_id))::int wins,
   sum(case when m.forfeit_winner_entry_id is not null then 0 when em.entry_id=m.a_entry_id then m.a_score-m.b_score else m.b_score-m.a_score end)::int diff
  from public.matches m join public.entry_members em on em.organization_id=m.organization_id and em.event_id=m.event_id
   and em.tournament_id=m.tournament_id and em.entry_id in(m.a_entry_id,m.b_entry_id)
  where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round>0 and m.status='final'
  group by em.participant_id
 ), thrown as (
  select p.participant_id,count(*)::int throws,sum(p.points)::int points
  from app_private.effective_match_rounds x join public.matches m on m.organization_id=x.organization_id and m.event_id=x.event_id
   and m.tournament_id=x.tournament_id and m.id=x.match_id
  cross join lateral(values(x.a_thrower_id,3*x.a_in+x.a_on),(x.b_thrower_id,3*x.b_in+x.b_on))p(participant_id,points)
  where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and m.rounder_round>0 and m.status='final'
  group by p.participant_id
 ), metrics as (
  select r.*,coalesce(g.games,0) games,coalesce(g.wins,0) wins,coalesce(g.games-g.wins,0) losses,coalesce(g.diff,0) point_diff,
   g.wins::numeric/nullif(g.games,0) win_pct, g.diff::numeric/nullif(g.games,0) diff_per_game,
   coalesce(th.throws,0) scored_rounds, th.points::numeric/nullif(th.throws,0) ppr,
   (select count(*) from app_private.rounder_sitouts s where s.organization_id=e.organization_id and s.event_id=e.id
    and s.tournament_id=t.id and s.participant_id=r.participant_id) sitouts
  from roster r left join games g using(participant_id) left join thrown th using(participant_id)
 ), ranked as (
  select *,row_number() over(order by case when ranking='record' then win_pct else ppr end desc nulls last,
   case when ranking='record' then ppr else win_pct end desc nulls last,diff_per_game desc nulls last,participant_id) rank
  from metrics
 ) select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('ppr',round(r.ppr,3),'win_pct',round(r.win_pct,4)) order by rank),'[]'::jsonb) from ranked r
$$;
create or replace function app_private.project_match_player_facts()
returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
 if new.status<>'final' or new.forfeit_winner_entry_id is not null or not exists(select 1 from app_private.effective_match_rounds x where x.organization_id=new.organization_id and x.event_id=new.event_id and x.tournament_id=new.tournament_id and x.match_id=new.id) then return new;end if;
 insert into app_private.match_player_facts(organization_id,event_id,tournament_id,match_id,participant_id,profile_id,discipline,won,scored_rounds,bag_points,bags_in,bags_on,match_version)
 select new.organization_id,new.event_id,new.tournament_id,new.id,em.participant_id,ep.profile_id,
 case when new.rounder_round>0 then case when t.format='singles_swap' then 'singles' else 'doubles' end
 when t.format in('singles_swap','doubles_swap') then case when cfg.elimination_team_size=1 then 'singles' else 'doubles' end
 when t.format='singles' then 'singles' else 'doubles' end,
 (new.a_score>new.b_score)=(em.entry_id=new.a_entry_id),coalesce(s.scored_rounds,0),coalesce(s.bag_points,0),coalesce(s.bags_in,0),coalesce(s.bags_on,0),new.version
 from public.entry_members em join public.event_participants ep on ep.organization_id=em.organization_id and ep.event_id=em.event_id and ep.id=em.participant_id
 join public.tournaments t on t.organization_id=em.organization_id and t.event_id=em.event_id and t.id=em.tournament_id
 left join app_private.tournament_rounders cfg on cfg.organization_id=t.organization_id and cfg.event_id=t.event_id and cfg.tournament_id=t.id
 left join lateral(select count(*)::int scored_rounds,sum(z.points)::int bag_points,sum(z.ins)::int bags_in,sum(z.ons)::int bags_on
 from app_private.effective_match_rounds x cross join lateral(values(x.a_thrower_id,3*x.a_in+x.a_on,x.a_in,x.a_on),(x.b_thrower_id,3*x.b_in+x.b_on,x.b_in,x.b_on))z(pid,points,ins,ons)
 where x.organization_id=new.organization_id and x.event_id=new.event_id and x.tournament_id=new.tournament_id and x.match_id=new.id and z.pid=em.participant_id)s on true
 where em.organization_id=new.organization_id and em.event_id=new.event_id and em.tournament_id=new.tournament_id and em.entry_id in(new.a_entry_id,new.b_entry_id)
 on conflict(organization_id,event_id,tournament_id,match_id,participant_id) do update
 set won=excluded.won,scored_rounds=excluded.scored_rounds,bag_points=excluded.bag_points,bags_in=excluded.bags_in,bags_on=excluded.bags_on,
 match_version=excluded.match_version,updated_at=now();
 return new;
end $$;
create or replace function app_private.live_match_snapshot(m public.matches)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',m.id,'tournament_id',m.tournament_id,'tournament_name',t.name,'match_number',m.match_number,
 'rounder_round',m.rounder_round,'side',m.bracket_side,'bracket_round',m.bracket_round,'version',m.version,'status',m.status,
 'frozen',m.frozen or t.frozen,'next_round',m.next_round,'round_limit',t.round_limit,'score_a',m.a_score,'score_b',m.b_score,'forfeit_winner',case when m.forfeit_winner_entry_id=m.a_entry_id then 'a' when m.forfeit_winner_entry_id=m.b_entry_id then 'b' end,
 'a',a.display_name,'b',b.display_name,
 'a_members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id=m.a_entry_id),'[]'),
 'b_members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id=m.b_entry_id),'[]'),
 'rounds',coalesce((select jsonb_agg(to_jsonb(r) order by r.round_number) from (
 select round_number,a_in,a_on,b_in,b_on,a_points,b_points,a_thrower_id,b_thrower_id,correction_id
 from app_private.effective_match_rounds x where x.organization_id=m.organization_id and x.event_id=m.event_id and x.tournament_id=m.tournament_id and x.match_id=m.id
 order by round_number desc limit 12)r),'[]'))
 from public.tournaments t
 left join public.tournament_entries a on a.id=m.a_entry_id left join public.tournament_entries b on b.id=m.b_entry_id
 where t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id
$$;
create or replace function app_private.competition_spectator_read(p_code uuid,p_tournament uuid)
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
 'score_a',m.a_score,'score_b',m.b_score,'forfeit_winner',case when m.forfeit_winner_entry_id=m.a_entry_id then 'a' when m.forfeit_winner_entry_id=m.b_entry_id then 'b' end,'status',m.status,'board',bq.label) row
 from public.matches m left join public.tournament_entries a on a.id=m.a_entry_id left join public.tournament_entries b on b.id=m.b_entry_id
 left join public.event_boards bq on bq.id=m.board_id
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=selected
 and m.status in('live','ready','final') order by priority,case when m.status='final' then -m.match_number else m.match_number end limit 256)x;
 return jsonb_build_object('event_name',e.name,'tournaments',tournaments,'selected',selected,'matches',matches);
end $$;
create or replace function app_private.competition_bracket(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events;t public.tournaments;g app_private.tournament_brackets; rows jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into g from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  if not found then return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'generated',false,'matches','[]'::jsonb);end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'matchNumber',m.match_number,'side',m.bracket_side,'round',m.bracket_round,
    'slot',m.bracket_slot,'status',m.status,'resolution',m.bracket_resolution,'conditionalReset',m.conditional_reset,
    'a',a.display_name,'b',b.display_name,'scoreA',m.a_score,'scoreB',m.b_score,'forfeitWinner',case when m.forfeit_winner_entry_id=m.a_entry_id then 'a' when m.forfeit_winner_entry_id=m.b_entry_id then 'b' end,
    'sourceA',case when sa.id is not null then jsonb_build_object('id',sa.id,'matchNumber',sa.match_number,'outcome',da.source_outcome) end,
    'sourceB',case when sb.id is not null then jsonb_build_object('id',sb.id,'matchNumber',sb.match_number,'outcome',db.source_outcome) end)
    order by m.match_number),'[]'::jsonb) into rows
  from public.matches m
  left join public.tournament_entries a on a.organization_id=m.organization_id and a.event_id=m.event_id and a.tournament_id=m.tournament_id and a.id=m.a_entry_id
  left join public.tournament_entries b on b.organization_id=m.organization_id and b.event_id=m.event_id and b.tournament_id=m.tournament_id and b.id=m.b_entry_id
  left join app_private.bracket_match_sources da on da.organization_id=m.organization_id and da.event_id=m.event_id and da.tournament_id=m.tournament_id and da.target_match_id=m.id and da.target_slot='a'
  left join app_private.bracket_match_sources db on db.organization_id=m.organization_id and db.event_id=m.event_id and db.tournament_id=m.tournament_id and db.target_match_id=m.id and db.target_slot='b'
  left join public.matches sa on sa.organization_id=da.organization_id and sa.event_id=da.event_id and sa.tournament_id=da.tournament_id and sa.id=da.source_match_id
  left join public.matches sb on sb.organization_id=db.organization_id and sb.event_id=db.event_id and sb.tournament_id=db.tournament_id and sb.id=db.source_match_id
  where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.bracket_side is not null;
  return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'generated',true,'field_size',g.field_size,
    'competitor_count',g.competitor_count,'elimination',g.elimination,'match_count',g.match_count,'algorithm',g.algorithm_version,'matches',rows);
end $$;
create or replace function app_private.competition_board_floor(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events; boards jsonb; ready jsonb; ready_count int;recent jsonb;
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
 select coalesce(jsonb_agg(x.snapshot),'[]') into recent from (
 select app_private.live_match_snapshot(m) snapshot from public.matches m
 join lateral(select max(r.recorded_at) last_at from public.match_rounds r where r.organization_id=m.organization_id and r.event_id=m.event_id and r.tournament_id=m.tournament_id and r.match_id=m.id) z on z.last_at is not null or m.forfeit_winner_entry_id is not null
 where m.organization_id=e.organization_id and m.event_id=e.id and m.status='final' order by coalesce(z.last_at,m.created_at) desc limit 20)x;
 return jsonb_build_object('recent',recent,'event_name',e.name,'event_status',e.status,'boards',boards,'ready',ready,'ready_count',ready_count);
end $$;
create or replace function app_private.competition_correct_round(p_event uuid,p_match uuid,p_version bigint,p_reason text,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;last_round record;prev record; a int;b int;finished boolean;
begin
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 or p_a_thrower is null or p_b_thrower is null
 or p_a_in is null or p_a_on is null or p_b_in is null or p_b_on is null or p_a_in not between 0 and 4 or p_a_on not between 0 and 4
 or p_b_in not between 0 and 4 or p_b_on not between 0 and 4 or p_a_in+p_a_on>4 or p_b_in+p_b_on>4 then
 raise exception 'Correction requires valid bag counts, throwers and a reason' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
 if m.forfeit_winner_entry_id is not null or e.status not in('scheduled','live') or m.status not in('live','ready','final') or (t.frozen and (m.status<>'final' or m.bracket_side is null or t.status not in('ready','live'))) or
 (m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null)) then
 raise exception 'Correction unavailable after lock or in this match state' using errcode='22023';end if;
 select * into last_round from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=m.next_round-1;
 if not found then raise exception 'No recorded round to correct' using errcode='22023';end if;
 if not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and participant_id=p_a_thrower and active)
 or not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and participant_id=p_b_thrower and active) then raise exception 'Wrong side thrower' using errcode='22023';end if;
 select * into prev from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=m.next_round-2;
 if found and ((prev.a_thrower_id=p_a_thrower and (select count(*) from public.entry_members where entry_id=m.a_entry_id and active)=2)
 or (prev.b_thrower_id=p_b_thrower and (select count(*) from public.entry_members where entry_id=m.b_entry_id and active)=2)) then
 raise exception 'Doubles partners must alternate throws' using errcode='22023';end if;
 a:=m.a_score-last_round.a_points+greatest(0,3*p_a_in+p_a_on-3*p_b_in-p_b_on);
 b:=m.b_score-last_round.b_points+greatest(0,3*p_b_in+p_b_on-3*p_a_in-p_a_on);
 finished:=a<>b and (greatest(a,b)>=21 or (t.round_limit is not null and last_round.round_number>=t.round_limit));
 if m.status='final' and not finished then
 raise exception 'A finalized correction must still produce a valid final result' using errcode='22023';end if;
 if m.status='final' and (a>b)<>(m.a_score>m.b_score) then
  if not t.frozen or m.bracket_side is null or t.status not in('ready','live') then
   raise exception 'Changing a finalized winner requires a frozen active elimination tournament' using errcode='22023';end if;
  -- Only rebuild descendants which have never started, including automatic bye/reset nodes.
  if exists(with recursive downstream(id) as (
    select target_match_id from app_private.bracket_match_sources where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and source_match_id=m.id
    union
    select d.target_match_id from app_private.bracket_match_sources d join downstream x on d.source_match_id=x.id
    where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id
   ) select 1 from downstream d join public.matches x on x.id=d.id where x.status in('live','final') or x.next_round>1
    or exists(select 1 from public.match_rounds r where r.match_id=x.id)) then
   raise exception 'Dependent matches have started; supervised commissioner review required' using errcode='22023';end if;
  with recursive downstream(id) as (
   select target_match_id from app_private.bracket_match_sources where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and source_match_id=m.id
   union
   select d.target_match_id from app_private.bracket_match_sources d join downstream x on d.source_match_id=x.id
   where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id
  ) update public.matches x set status='pending',a_entry_id=null,b_entry_id=null,bracket_resolution=null,bye_winner_entry_id=null,
   version=version+1,frozen=false where x.id in(select id from downstream);
 end if;
 if m.status='ready' and finished then raise exception 'Assign this released match before finalizing a correction' using errcode='22023';end if;
 insert into app_private.round_corrections(organization_id,event_id,tournament_id,match_id,round_number,a_thrower_id,b_thrower_id,a_in,a_on,b_in,b_on,actor,reason)
 values(e.organization_id,e.id,t.id,m.id,last_round.round_number,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on,(select auth.uid()),btrim(p_reason));
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_round_corrected',e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'round',last_round.round_number,'reason',btrim(p_reason),
 'before',jsonb_build_object('a_in',last_round.a_in,'a_on',last_round.a_on,'b_in',last_round.b_in,'b_on',last_round.b_on,'a_thrower',last_round.a_thrower_id,'b_thrower',last_round.b_thrower_id),
 'after',jsonb_build_object('a_in',p_a_in,'a_on',p_a_on,'b_in',p_b_in,'b_on',p_b_on,'a_thrower',p_a_thrower,'b_thrower',p_b_thrower),'score_a',a,'score_b',b));
 update public.matches set a_score=a,b_score=b,version=version+1,status=case when finished then 'final' else status end,board_id=case when finished then null else board_id end where id=m.id returning * into m;
 if finished then
  if m.rounder_round>0 then perform app_private.advance_rounder_wave(e,t);
  else
   perform app_private.resolve_elimination_slots(e,t);
   if t.status<>'completed' and not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('pending','ready','live')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;end if;
  end if;
 end if;
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;

-- All writes share the parent-event lock with tablet scoring. The reason and previous state are mandatory.
create function app_private.competition_director_control(p_event uuid,p_tournament uuid,p_command text,p_match uuid,p_version bigint,p_reason text,p_winner text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events; t public.tournaments; m public.matches; before_row jsonb; now_row jsonb;
begin
 if p_command is null or p_command not in('freeze_tournament','resume_tournament','forfeit') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
  raise exception 'A valid control and reason are required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Tournament unavailable' using errcode='42501';end if;
 if e.status not in('scheduled','live') or t.status not in('ready','live') then raise exception 'Tournament is not running' using errcode='22023';end if;
 if p_command in('freeze_tournament','resume_tournament') then
  if p_version is distinct from t.revision then raise exception 'Tournament changed; refresh' using errcode='40001';end if;
  if t.frozen=(p_command='freeze_tournament') then return jsonb_build_object('changed',false,'frozen',t.frozen);end if;
  before_row:=jsonb_build_object('frozen',t.frozen,'revision',t.revision);
  update public.tournaments set frozen=(p_command='freeze_tournament'),revision=revision+1 where id=t.id returning * into t;
  -- Invalidate outstanding score forms, including on resumption.
  update public.matches set version=version+1 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status in('live','ready');
  now_row:=jsonb_build_object('frozen',t.frozen,'revision',t.revision);
 else
  if t.frozen or p_winner is null or p_winner not in('a','b') then raise exception 'Resume tournament and select winning side' using errcode='22023';end if;
  select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=p_match for update;
  if not found then raise exception 'Match unavailable' using errcode='42501';end if;
  if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
  if m.status not in('ready','live') or m.frozen then raise exception 'Only a ready or live unfrozen match may be forfeited' using errcode='22023';end if;
  before_row:=app_private.live_match_snapshot(m);
  update public.matches set status='final',forfeit_winner_entry_id=case p_winner when 'a' then a_entry_id else b_entry_id end,board_id=null,frozen=false,version=version+1 where id=m.id returning * into m;
  if m.rounder_round>0 then perform app_private.advance_rounder_wave(e,t);
  elsif m.bracket_side is not null then
   perform app_private.resolve_elimination_slots(e,t);
   if not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('pending','ready','live')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;
   end if;
  end if;
  now_row:=app_private.live_match_snapshot(m);
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_'||p_command,e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',p_match,'reason',btrim(p_reason),'before',before_row,'after',now_row));
 return jsonb_build_object('changed',true,'result',now_row);
end $$;
revoke all on function app_private.competition_director_control(uuid,uuid,text,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function app_private.competition_director_control(uuid,uuid,text,uuid,bigint,text,text) to authenticated;
create function public.competition_director_control(p_event uuid,p_tournament uuid,p_command text,p_match uuid,p_version bigint,p_reason text,p_winner text default null)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_director_control(p_event,p_tournament,p_command,p_match,p_version,p_reason,p_winner)$$;
revoke all on function public.competition_director_control(uuid,uuid,text,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.competition_director_control(uuid,uuid,text,uuid,bigint,text,text) to authenticated;
