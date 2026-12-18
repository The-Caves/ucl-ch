-- Milestone 2 correction closure. Every write uses the same event lock as scoring.
-- No post-start player substitution, unregistered thrower, fabricated bag or official rating write.

create function app_private.competition_event_lifecycle(p_event uuid,p_revision bigint,p_command text,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events; before_row jsonb;
begin
 if p_command is null or p_command not in('close','reopen') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
  raise exception 'Valid event action and reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.revision is distinct from p_revision then raise exception 'Event changed; refresh' using errcode='40001';end if;
 before_row:=jsonb_build_object('status',e.status,'revision',e.revision);
 if p_command='close' then
  if e.status not in('scheduled','live') or not exists(select 1 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status='completed')
   or exists(select 1 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status not in('completed','cancelled'))
   or exists(select 1 from app_private.competition_repair_cases r where r.organization_id=e.organization_id and r.event_id=e.id and r.status='pending')
   or exists(select 1 from public.matches m where m.organization_id=e.organization_id and m.event_id=e.id and m.status in('ready','live','pending')) then
    raise exception 'Complete or cancel all tournaments and resolve pending repairs before closing' using errcode='22023';end if;
  update public.events set status='completed',revision=revision+1 where id=e.id returning * into e;
  update app_private.board_sessions set revoked_at=now() where organization_id=e.organization_id and event_id=e.id and revoked_at is null;
 else
  if e.status<>'completed' then raise exception 'Only a completed event may be reopened for corrections' using errcode='22023';end if;
  -- Live, not scheduled: never reopen registration or seed edits; child tournaments remain locked.
  update public.events set status='live',revision=revision+1 where id=e.id returning * into e;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_event_'||p_command,e.organization_id,
 jsonb_build_object('event_id',e.id,'reason',btrim(p_reason),'before',before_row,'after',jsonb_build_object('status',e.status,'revision',e.revision)));
 return jsonb_build_object('changed',true,'status',e.status,'revision',e.revision);
end $$;

revoke all on function app_private.competition_event_lifecycle(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function app_private.competition_event_lifecycle(uuid,bigint,text,text) to authenticated;
create function public.competition_event_lifecycle(p_event uuid,p_revision bigint,p_command text,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_event_lifecycle(p_event,p_revision,p_command,p_reason)$$;
revoke all on function public.competition_event_lifecycle(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.competition_event_lifecycle(uuid,bigint,text,text) to authenticated;

-- A locked qualification can be recalculated ONLY with a paused entirely unplayed elimination bracket.
-- Rounders themselves have already started; their individual roster and actual matches never change.
create function app_private.assert_rounder_reseed_open(e public.events,t public.tournaments)
returns void language plpgsql stable security invoker set search_path='' as $$
begin
 if e.status not in('scheduled','live') or t.status<>'ready' or not t.frozen
 or not exists(select 1 from app_private.tournament_brackets g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id)
 or exists(select 1 from public.matches m where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round=0
  and (m.status in('live','final') or m.next_round>1 or m.forfeit_winner_entry_id is not null or m.retired_by_repair is not null))
 or exists(select 1 from public.match_rounds x join public.matches m on m.id=x.match_id where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round=0)
 or exists(select 1 from app_private.competition_repair_cases r where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status='pending') then
  raise exception 'Pause the unplayed elimination bracket before correcting locked Rounders; started elimination teams cannot be changed' using errcode='22023';end if;
end $$;
revoke all on function app_private.assert_rounder_reseed_open(public.events,public.tournaments) from public,anon,authenticated;

create function app_private.rebuild_locked_rounders(e public.events,t public.tournaments,p_reason text)
returns void language plpgsql volatile security invoker set search_path='' as $$
declare cfg app_private.tournament_rounders;pl app_private.tournament_seed_plans;g app_private.tournament_brackets;
 stats jsonb; old_plan jsonb;old_matches jsonb;old_entry jsonb; entries jsonb:='[]';j jsonb; old_rank int;
 players uuid[];new_entry uuid;seed int;ordered_before jsonb;ordered_after jsonb; ranks_changed boolean;
begin
 select * into cfg from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null for update;
 if not found then return;end if;
 perform app_private.assert_rounder_reseed_open(e,t);
 select * into strict g from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id for update;
 select * into strict pl from app_private.tournament_seed_plans where id=g.seed_plan_id and organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null for update;
 stats:=app_private.rounder_standings(e,t,cfg.ranking);
 if jsonb_array_length(stats)<>cfg.player_count or exists(select 1 from jsonb_array_elements(stats) x where (x->>'games')::int<1 or (cfg.ranking='ppr' and x->>'ppr' is null))
 or exists(select 1 from jsonb_array_elements(stats) x where not exists(select 1 from jsonb_array_elements(cfg.standings_locked) y where y->>'participant_id'=x->>'participant_id')) then raise exception 'Corrected qualification must contain the same fully ranked roster' using errcode='22023';end if;
 select jsonb_agg(x->'participant_id' order by (x->>'rank')::int) into ordered_before from jsonb_array_elements(cfg.standings_locked)x;
 select jsonb_agg(x->'participant_id' order by (x->>'rank')::int) into ordered_after from jsonb_array_elements(stats)x;
 ranks_changed:=ordered_before is distinct from ordered_after;
 old_plan:=to_jsonb(pl);
 select coalesce(jsonb_agg(to_jsonb(m) order by m.match_number),'[]') into old_matches from public.matches m
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and bracket_side is not null;
 if ranks_changed then
  -- Maintain the original rank-slot mapping, including the specific random draw permutation.
  -- Old checked-in elimination entries are archived as withdrawn: never alter rounder teams.
  update public.tournament_entries set status='withdrawn',seed=null where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status='checked_in';
  for old_entry in select value from jsonb_array_elements(pl.seed_entries) order by (value->>'seed')::int loop
   players:=array[]::uuid[];seed:=(old_entry->>'seed')::int;
   for j in select value from jsonb_array_elements(old_entry->'members') loop
    select (x->>'rank')::int into strict old_rank from jsonb_array_elements(cfg.standings_locked)x where x->>'participant_id'=j#>>'{}';
    players:=array_append(players,(stats->(old_rank-1)->>'participant_id')::uuid);
   end loop;
   new_entry:=app_private.create_stage_entry(e,t,players,0,seed);
   entries:=entries||jsonb_build_array(jsonb_build_object('seed',seed,'entry_id',new_entry,'display_name',(select display_name from public.tournament_entries where id=new_entry),'members',to_jsonb(players),'solo',cfg.elimination_team_size=2 and cardinality(players)=1));
  end loop;
  if jsonb_array_length(entries)<>g.competitor_count then raise exception 'Corrected seed count mismatch' using errcode='22023';end if;
  update public.matches m set status='pending',a_entry_id=a.id,b_entry_id=b.id,bracket_resolution=null,bye_winner_entry_id=null,
    version=m.version+1,frozen=false
  from app_private.elimination_graph(g.field_size,t.elimination) spec
  left join public.tournament_entries a on a.organization_id=e.organization_id and a.event_id=e.id and a.tournament_id=t.id and a.rounder_round=0 and a.seed=spec.seed_a and a.status='checked_in'
  left join public.tournament_entries b on b.organization_id=e.organization_id and b.event_id=e.id and b.tournament_id=t.id and b.rounder_round=0 and b.seed=spec.seed_b and b.status='checked_in'
  where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round=0 and m.bracket_side=spec.side and m.bracket_round=spec.round_no and m.bracket_slot=spec.slot_no;
  perform app_private.resolve_elimination_slots(e,t);
 else entries:=pl.seed_entries;end if;
 update app_private.tournament_rounders set standings_locked=stats,locked_at=now() where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
 update public.tournaments set revision=revision+1 where id=t.id returning * into t;
 update app_private.tournament_seed_plans set source_roster=stats,seed_entries=entries,tournament_revision=t.revision,locked_at=now(),locked_by=(select auth.uid()) where id=pl.id;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_rounders_recalculated',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'reason',btrim(p_reason),'ranks_changed',ranks_changed,
 'before',jsonb_build_object('standings',cfg.standings_locked,'seed_plan',old_plan,'unplayed_matches',old_matches),
 'after',jsonb_build_object('standings',stats,'seed_entries',entries,'revision',t.revision)));
end $$;
revoke all on function app_private.rebuild_locked_rounders(public.events,public.tournaments,text) from public,anon,authenticated;

create or replace function app_private.competition_correct_recorded_round(p_event uuid,p_match uuid,p_version bigint,p_round int,p_reason text,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;last_round record; a int;b int;finished boolean;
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
 if m.forfeit_winner_entry_id is not null or e.status not in('scheduled','live') or m.status not in('live','ready','final') or t.status not in('ready','live','completed') or m.retired_by_repair is not null then
 raise exception 'Correction unavailable after lock or in this match state' using errcode='22023';end if;
 if m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null) then perform app_private.assert_rounder_reseed_open(e,t);end if;
 select * into last_round from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=coalesce(p_round,m.next_round-1);
 if not found then raise exception 'No recorded round to correct' using errcode='22023';end if;
 if not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and participant_id=p_a_thrower and active)
 or not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and participant_id=p_b_thrower and active) then raise exception 'Wrong side thrower' using errcode='22023';end if;
 if exists(select 1 from app_private.effective_match_rounds x where x.match_id=m.id and x.round_number in(last_round.round_number-1,last_round.round_number+1)
 and ((x.a_thrower_id=p_a_thrower and (select count(*) from public.entry_members where entry_id=m.a_entry_id and active)=2)
 or (x.b_thrower_id=p_b_thrower and (select count(*) from public.entry_members where entry_id=m.b_entry_id and active)=2))) then
 raise exception 'Doubles partners must alternate throws' using errcode='22023';end if;
 a:=m.a_score-last_round.a_points+greatest(0,3*p_a_in+p_a_on-3*p_b_in-p_b_on);
 b:=m.b_score-last_round.b_points+greatest(0,3*p_b_in+p_b_on-3*p_a_in-p_a_on);
 finished:=a<>b and (greatest(a,b)>=21 or (t.round_limit is not null and m.next_round-1>=t.round_limit));
 if exists(
  select 1 from (
   select x.round_number,
    sum(case when x.round_number=last_round.round_number then greatest(0,3*p_a_in+p_a_on-3*p_b_in-p_b_on) else x.a_points end) over(order by x.round_number) ca,
    sum(case when x.round_number=last_round.round_number then greatest(0,3*p_b_in+p_b_on-3*p_a_in-p_a_on) else x.b_points end) over(order by x.round_number) cb
   from app_private.effective_match_rounds x where x.match_id=m.id
  ) totals where round_number<m.next_round-1 and ca<>cb and (greatest(ca,cb)>=21 or (t.round_limit is not null and round_number>=t.round_limit))
 ) then raise exception 'Correction would end the match before later recorded rounds; review the full match history' using errcode='22023';end if;
 if m.status='final' and not finished then
 raise exception 'A finalized correction must still produce a valid final result' using errcode='22023';end if;
 if m.status='final' and (a>b)<>(m.a_score>m.b_score) and m.rounder_round>0 and not t.frozen then raise exception 'Pause the tournament to change a final Rounders winner' using errcode='22023';end if;
 if m.status='final' and (a>b)<>(m.a_score>m.b_score) and m.rounder_round=0 then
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
  if m.rounder_round>0 then perform app_private.advance_rounder_wave(e,t);perform app_private.rebuild_locked_rounders(e,t,p_reason);
  else
   perform app_private.resolve_elimination_slots(e,t);
   if t.status<>'completed' and not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('pending','ready','live')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;end if;
  end if;
 end if;
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;

create or replace function app_private.competition_correct_throwing_ends(p_event uuid,p_match uuid,p_version bigint,p_swap_a boolean,p_swap_b boolean,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches; aa uuid[];bb uuid[];n int;
begin
 if p_swap_a is null or p_swap_b is null or not(p_swap_a or p_swap_b) or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
  raise exception 'Select the incorrect throwing ends and specify a reason' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
 if e.status not in('scheduled','live') or t.status not in('ready','live','completed') or m.status not in('ready','live','final') or m.retired_by_repair is not null or m.forfeit_winner_entry_id is not null or m.next_round<=1 then
  raise exception 'Throwing-end correction unavailable in this match state' using errcode='22023';end if;
 if m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null) then perform app_private.assert_rounder_reseed_open(e,t);end if;
 select array_agg(participant_id order by slot) into aa from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and active;
 select array_agg(participant_id order by slot) into bb from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and active;
 if (p_swap_a and cardinality(aa) is distinct from 2) or (p_swap_b and cardinality(bb) is distinct from 2)
 or aa is null or bb is null or exists(select 1 from app_private.effective_match_rounds x where x.match_id=m.id and (not (x.a_thrower_id=any(aa)) or not (x.b_thrower_id=any(bb)))) then
  raise exception 'Only two actual registered partners on each selected side can be corrected' using errcode='22023';end if;
 insert into app_private.round_corrections(organization_id,event_id,tournament_id,match_id,round_number,a_thrower_id,b_thrower_id,a_in,a_on,b_in,b_on,actor,reason)
 select e.organization_id,e.id,t.id,m.id,x.round_number,
 case when p_swap_a then case when x.a_thrower_id=aa[1] then aa[2] else aa[1] end else x.a_thrower_id end,
 case when p_swap_b then case when x.b_thrower_id=bb[1] then bb[2] else bb[1] end else x.b_thrower_id end,
 x.a_in,x.a_on,x.b_in,x.b_on,(select auth.uid()),btrim(p_reason)
 from app_private.effective_match_rounds x where x.match_id=m.id;
 get diagnostics n=row_count;
 if n<>m.next_round-1 then raise exception 'Incomplete round ledger' using errcode='22023';end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_throwing_ends_corrected',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'reason',btrim(p_reason),'swap_a',p_swap_a,'swap_b',p_swap_b,'members_a',aa,'members_b',bb,'rounds',n,'previous_version',m.version));
 update public.matches set version=version+1 where id=m.id returning * into m;
 if m.rounder_round>0 then perform app_private.rebuild_locked_rounders(e,t,p_reason);end if;
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;

-- Reuse the existing immutable reviewed bracket-impact case. Only an actual explicit forfeit is eligible.
create function app_private.competition_request_forfeit_repair(p_event uuid,p_tournament uuid,p_match uuid,p_version bigint,p_mode text,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;r app_private.competition_repair_cases;impact jsonb;proposal jsonb;
begin
 if p_mode is null or p_mode not in('reverse_winner','resume') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Select a valid forfeit correction and reason' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 if e.status not in('scheduled','live') or t.status not in('ready','live','completed') or (t.status<>'completed' and not t.frozen) then raise exception 'Pause the tournament or reopen the completed event first' using errcode='22023';end if;
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
 if m.status<>'final' or m.forfeit_winner_entry_id is null or m.retired_by_repair is not null or m.bracket_side is null then raise exception 'Only an actual finalized elimination forfeit can be repaired here' using errcode='22023';end if;
 impact:=app_private.competition_repair_plan(e,t,m.id);
 proposal:=jsonb_build_object('operation','forfeit','mode',p_mode,'old_winner',m.forfeit_winner_entry_id,'old_score_a',m.a_score,'old_score_b',m.b_score);
 select * into r from app_private.competition_repair_cases where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='pending';
 if found then
  if r.requested_by=(select auth.uid()) and r.root_match_id=m.id and r.root_version=m.version and r.proposal=proposal and r.reason=btrim(p_reason) and r.impact=impact then return jsonb_build_object('id',r.id,'changed',false);end if;
  raise exception 'Resolve existing repair case first' using errcode='22023';end if;
 insert into app_private.competition_repair_cases(organization_id,event_id,tournament_id,root_match_id,root_match_number,root_version,tournament_revision,kind,reason,proposal,impact,requested_by)
 values(e.organization_id,e.id,t.id,m.id,m.match_number,m.version,t.revision,'winner',btrim(p_reason),proposal,impact,(select auth.uid())) returning * into r;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_forfeit_repair_requested',e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'repair_id',r.id,'proposal',proposal,'impact',impact,'reason',r.reason));
 return jsonb_build_object('id',r.id,'changed',true,'impact_count',jsonb_array_length(impact));
end $$;

revoke all on function app_private.competition_request_forfeit_repair(uuid,uuid,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function app_private.competition_request_forfeit_repair(uuid,uuid,uuid,bigint,text,text) to authenticated;
create function public.competition_request_forfeit_repair(p_event uuid,p_tournament uuid,p_match uuid,p_version bigint,p_mode text,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_request_forfeit_repair(p_event,p_tournament,p_match,p_version,p_mode,p_reason)$$;
revoke all on function public.competition_request_forfeit_repair(uuid,uuid,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.competition_request_forfeit_repair(uuid,uuid,uuid,bigint,text,text) to authenticated;

create or replace function app_private.competition_review_repair(p_event uuid,p_tournament uuid,p_case uuid,p_decision text,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;r app_private.competition_repair_cases;m public.matches;old public.matches;
 new_id uuid; n int; accepted text; result jsonb; p jsonb;
begin
 if p_decision is null or p_decision not in('apply','reject','cancel','manual_review') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Decision and reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into r from app_private.competition_repair_cases where id=p_case and organization_id=e.organization_id and event_id=e.id and tournament_id=t.id for update;
 if not found then raise exception 'Repair unavailable' using errcode='42501';end if;
 if p_decision='cancel' then
  if r.requested_by<>(select auth.uid()) then raise exception 'Only requester can cancel' using errcode='42501';end if;
 else
  if (e.event_tier<>'local' and r.requested_by=(select auth.uid())) or not app_private.can_review_competition_repair(e) then raise exception 'Authorized local director or independent state/national reviewer required' using errcode='42501';end if;
  perform 1 from app_private.director_appointments d where d.user_id=(select auth.uid()) and d.revoked_at is null and
   ((d.role='local' and d.state_code=e.state and e.event_tier='local') or d.role='national' or (d.role='state' and d.state_code=e.state and e.event_tier in('local','regional','open'))) limit 1 for share;
  if not found then raise exception 'Reviewer appointment unavailable' using errcode='42501';end if;
 end if;
 if r.status<>'pending' then raise exception 'Repair already decided' using errcode='22023';end if;
 accepted:=case p_decision when 'cancel' then 'cancelled' when 'reject' then 'rejected' when 'manual_review' then 'manual_review' else 'applied' end;
 if p_decision='apply' then
  if r.kind<>'winner' then raise exception 'Roster issues require manual review; no score reassignment is automatic' using errcode='22023';end if;
  select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=r.root_match_id for update;
  if not found or m.version is distinct from r.root_version or t.revision is distinct from r.tournament_revision or m.status<>'final' or m.retired_by_repair is not null
   or e.status not in('scheduled','live') or t.status not in('ready','live','completed') or (t.status<>'completed' and not t.frozen)
   or app_private.competition_repair_plan(e,t,m.id) is distinct from r.impact then raise exception 'Repair plan changed; cancel and submit a fresh review' using errcode='40001';end if;
  -- Reopening a completed tournament invalidates any processed rating candidate chain.
  if t.status='completed' then update public.tournaments set status='live',frozen=true,revision=revision+1 where id=t.id returning * into t;end if;
  select coalesce(max(match_number),0) into n from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  -- Retire affected nodes, preserving their actual match IDs, entries and every original round;
  -- archive original coordinates, result status, score, board and graph edges before changing anything.
  for old in select x.* from public.matches x join jsonb_array_elements(r.impact) v on x.id=(v->>'id')::uuid
   where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id order by x.match_number for update of x loop
   new_id:=gen_random_uuid();n:=n+1;
   insert into app_private.competition_repair_retired_matches(repair_id,old_match_id,replacement_match_id,snapshot,old_edges)
    values(r.id,old.id,new_id,to_jsonb(old),coalesce((select jsonb_agg(to_jsonb(s) order by s.target_match_id,s.target_slot) from app_private.bracket_match_sources s
      where s.organization_id=e.organization_id and s.event_id=e.id and s.tournament_id=t.id and (s.source_match_id=old.id or s.target_match_id=old.id)),'[]'));
   update public.matches set status='void',board_id=null,frozen=false,forfeit_winner_entry_id=null,
    bracket_side=null,bracket_round=null,bracket_slot=null,conditional_reset=false,bracket_resolution=null,bye_winner_entry_id=null,
    match_number=n,retired_by_repair=r.id,version=version+1 where id=old.id;
   insert into public.matches(id,organization_id,event_id,tournament_id,match_number,status,bracket_side,bracket_round,bracket_slot,conditional_reset,version)
    values(new_id,e.organization_id,e.id,t.id,old.match_number,'pending',old.bracket_side,old.bracket_round,old.bracket_slot,old.conditional_reset,old.version+1);
  end loop;
  update app_private.bracket_match_sources s set
   source_match_id=coalesce((select a.replacement_match_id from app_private.competition_repair_retired_matches a where a.repair_id=r.id and a.old_match_id=s.source_match_id),s.source_match_id),
   target_match_id=coalesce((select a.replacement_match_id from app_private.competition_repair_retired_matches a where a.repair_id=r.id and a.old_match_id=s.target_match_id),s.target_match_id)
  where s.organization_id=e.organization_id and s.event_id=e.id and s.tournament_id=t.id
  and exists(select 1 from app_private.competition_repair_retired_matches a where a.repair_id=r.id and a.old_match_id in(s.source_match_id,s.target_match_id));
  p:=r.proposal;
  if p->>'operation'='forfeit' then
   if m.forfeit_winner_entry_id is null or m.forfeit_winner_entry_id is distinct from (p->>'old_winner')::uuid or p->>'mode' not in('reverse_winner','resume') then raise exception 'Forfeit changed; request fresh correction' using errcode='40001';end if;
   update public.matches set forfeit_winner_entry_id=case when p->>'mode'='resume' then null when m.forfeit_winner_entry_id=m.a_entry_id then m.b_entry_id else m.a_entry_id end,
    status=case when p->>'mode'='resume' then 'ready' else 'final' end,board_id=null,frozen=false,version=version+1 where id=m.id returning * into old;
   if p->>'mode'='resume' and t.status='ready' then update public.tournaments set status='live',revision=revision+1 where id=t.id returning * into t;end if;
   perform app_private.resolve_elimination_slots(e,t);
   if not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('ready','live','pending')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;end if;
   result:=jsonb_build_object('before',app_private.live_match_snapshot(m),'after',app_private.live_match_snapshot(old),'operation',p);
  else
   result:=app_private.competition_correct_round(e.id,m.id,m.version,'Reviewed bracket repair: '||left(r.reason,900),
     (p->>'a_thrower')::uuid,(p->>'b_thrower')::uuid,(p->>'a_in')::int,(p->>'a_on')::int,(p->>'b_in')::int,(p->>'b_on')::int);
  end if;
  -- Retain the pause until the director explicitly confirms the replay queue.
  update public.tournaments set revision=revision+1,frozen=(status<>'completed') where id=t.id;
 elsif p_decision='manual_review' and r.kind<>'roster' then raise exception 'A winner case must be applied or rejected' using errcode='22023';end if;
 update app_private.competition_repair_cases set status=accepted,reviewed_by=(select auth.uid()),review_reason=btrim(p_reason),reviewed_at=now() where id=r.id;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_repair_'||accepted,e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',r.root_match_id,'repair_id',r.id,'decision_mode',case when e.event_tier='local' then 'local_direct' else 'independent' end,'reason',btrim(p_reason),'impact_count',jsonb_array_length(r.impact),'result',result));
 return jsonb_build_object('status',accepted,'replacement_count',case when accepted='applied' then jsonb_array_length(r.impact) else 0 end);
end $$;

create function app_private.competition_correct_rounder_forfeit(p_event uuid,p_match uuid,p_version bigint,p_mode text,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;before_row jsonb;
begin
 if p_mode is null or p_mode not in('reverse_winner','resume') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Mode and reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
 if e.status not in('scheduled','live') or t.status not in('ready','live') or not t.frozen or m.status<>'final' or m.rounder_round=0 or m.forfeit_winner_entry_id is null then raise exception 'Pause the tournament and select a finalized Rounders forfeit' using errcode='22023';end if;
 if exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null) then
  perform app_private.assert_rounder_reseed_open(e,t);
  if p_mode='resume' then raise exception 'Resume a forfeited Rounders match before locking qualification; only the forfeited winner may be corrected after lock' using errcode='22023';end if;
 end if;
 if p_mode='resume' and exists(select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.rounder_round>m.rounder_round and (x.status in('live','final') or x.next_round>1)) then
  raise exception 'Later Rounders have started; cannot resume this earlier match automatically' using errcode='22023';end if;
 before_row:=app_private.live_match_snapshot(m);
 update public.matches set forfeit_winner_entry_id=case when p_mode='resume' then null when forfeit_winner_entry_id=a_entry_id then b_entry_id else a_entry_id end,
 status=case when p_mode='resume' then 'ready' else 'final' end,board_id=null,frozen=false,version=version+1 where id=m.id returning * into m;
 if p_mode='resume' then
  update public.tournaments set status='live',revision=revision+1 where id=t.id and status='ready';
  update public.matches set status='pending',version=version+1 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round>m.rounder_round and status='ready';
 end if;
 perform app_private.rebuild_locked_rounders(e,t,p_reason);
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_rounder_forfeit_corrected',e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'reason',btrim(p_reason),'before',before_row,'after',app_private.live_match_snapshot(m)));
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;

revoke all on function app_private.competition_correct_rounder_forfeit(uuid,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function app_private.competition_correct_rounder_forfeit(uuid,uuid,bigint,text,text) to authenticated;
create function public.competition_correct_rounder_forfeit(p_event uuid,p_match uuid,p_version bigint,p_mode text,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_correct_rounder_forfeit(p_event,p_match,p_version,p_mode,p_reason)$$;
revoke all on function public.competition_correct_rounder_forfeit(uuid,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.competition_correct_rounder_forfeit(uuid,uuid,bigint,text,text) to authenticated;

-- Scoped, bounded history, including archived/retired matches as read-only. Keep tablet/public snapshots small.
create function app_private.competition_match_history(p_event uuid,p_tournament uuid,p_match uuid,p_offset int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;rows jsonb;ct int;off int; locked boolean;reseed_allowed boolean;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=p_match;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 off:=greatest(coalesce(p_offset,0),0);
 select count(*) into ct from public.match_rounds x where x.match_id=m.id;
 off:=least(off,greatest(((ct-1)/25)*25,0));
 select coalesce(jsonb_agg(to_jsonb(x) order by x.round_number),'[]') into rows from (
 select x.round_number,x.a_in,x.a_on,x.b_in,x.b_on,x.a_points,x.b_points,x.a_thrower_id,x.b_thrower_id,x.correction_id,
 jsonb_build_object('a_in',raw.a_in,'a_on',raw.a_on,'b_in',raw.b_in,'b_on',raw.b_on,'a_thrower_id',raw.a_thrower_id,'b_thrower_id',raw.b_thrower_id) original
 from app_private.effective_match_rounds x join public.match_rounds raw on raw.match_id=x.match_id and raw.round_number=x.round_number
 where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.match_id=m.id order by x.round_number desc offset off limit 25)x;
 locked:=m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null);
 reseed_allowed:=locked and t.status='ready' and t.frozen and not exists(select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.rounder_round=0 and (x.status in('live','final') or x.next_round>1 or x.retired_by_repair is not null));
 return jsonb_build_object('event_name',e.name,'event_status',e.status,'tournament_name',t.name,'tournament_status',t.status,'frozen',t.frozen,
 'offset',off,'count',ct,'match',app_private.live_match_snapshot(m)||jsonb_build_object('rounds',rows),
 'archived',m.retired_by_repair is not null,'rounders_locked',locked,'rounders_reseed_allowed',reseed_allowed,
 'can_correct',e.status in('scheduled','live') and m.status in('ready','live','final') and m.retired_by_repair is null and (not locked or reseed_allowed));
end $$;

revoke all on function app_private.competition_match_history(uuid,uuid,uuid,int) from public,anon,authenticated;
grant execute on function app_private.competition_match_history(uuid,uuid,uuid,int) to authenticated;
create function public.competition_match_history(p_event uuid,p_tournament uuid,p_match uuid,p_offset int)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_match_history(p_event,p_tournament,p_match,p_offset)$$;
revoke all on function public.competition_match_history(uuid,uuid,uuid,int) from public,anon,authenticated;
grant execute on function public.competition_match_history(uuid,uuid,uuid,int) to authenticated;
