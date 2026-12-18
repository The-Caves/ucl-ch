-- Local tournament corrections are direct, audited actions. A roster can only be corrected before play.
-- Supersedes earlier substitution/independent-review policy; raw match rounds are never reassigned to an outsider.
create or replace function app_private.assert_substitution_open(e public.events,t public.tournaments)
returns void language plpgsql stable security invoker set search_path='' as $$
begin
 if e.status not in('scheduled','live') or not (t.status='ready' and not exists(
  select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
   and (x.status in('live','final') or x.next_round>1 or x.forfeit_winner_entry_id is not null))
 and not exists(select 1 from public.match_rounds x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id)) then
  raise exception 'Tournament roster is locked once play starts; no player substitution is allowed' using errcode='22023';end if;
 if not t.frozen then raise exception 'Pause the unplayed bracket before correcting registration' using errcode='22023';end if;
 if t.format not in('singles','fixed_doubles','blind_draw_doubles') or not exists(
  select 1 from app_private.tournament_brackets g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id) then
  raise exception 'Substitution supports generated elimination brackets without locked Rounders qualification' using errcode='22023';end if;
end $$;

create or replace function app_private.can_review_competition_repair(e public.events)
returns boolean language sql stable security invoker set search_path='' as $$
 select app_private.can_manage_competition(e.organization_id,e.state) and exists(
 select 1 from app_private.director_appointments d where d.user_id=(select auth.uid()) and d.revoked_at is null and
 ((d.role='local' and d.state_code=e.state and e.event_tier='local') or d.role='national' or (d.role='state' and d.state_code=e.state and e.event_tier in('local','regional','open'))))
$$;

create or replace function app_private.competition_apply_substitution(p_event uuid,p_tournament uuid,p_case uuid,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;r app_private.competition_repair_cases;s app_private.competition_substitution_cases;p public.profiles;ep public.event_participants;
 old public.matches;te public.tournament_entries;new_entry uuid;new_id uuid;n int;new_name text;
 seed_a uuid;seed_b uuid;old_members jsonb;row_member jsonb;
begin
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Review reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.assert_substitution_open(e,t);
 select * into r from app_private.competition_repair_cases where id=p_case and organization_id=e.organization_id and event_id=e.id and tournament_id=t.id for update;
 if not found then raise exception 'Repair unavailable' using errcode='42501';end if;
 if (e.event_tier<>'local' and r.requested_by=(select auth.uid())) or not app_private.can_review_competition_repair(e) then raise exception 'Authorized local director or independent state/national reviewer required' using errcode='42501';end if;
 perform 1 from app_private.director_appointments d where d.user_id=(select auth.uid()) and d.revoked_at is null
 and ((d.role='local' and d.state_code=e.state and e.event_tier='local') or d.role='national' or (d.role='state' and d.state_code=e.state and e.event_tier in('local','regional','open'))) limit 1 for share;
 if not found then raise exception 'Reviewer appointment unavailable' using errcode='42501';end if;
 select * into s from app_private.competition_substitution_cases where case_id=r.id for update;
 if not found or r.kind<>'roster' or r.status<>'pending' then raise exception 'Pending substitution required' using errcode='22023';end if;
 if t.revision is distinct from r.tournament_revision or app_private.substitution_entry_snapshot(e,t,s.original_entry_id) is distinct from s.entry_snapshot
 or app_private.substitution_impact(e,t,s.original_entry_id) is distinct from r.impact then
 raise exception 'Substitution plan changed; cancel and submit a fresh request' using errcode='40001';end if;
 p:=app_private.substitution_candidate(e,t,s.replacement_profile_id);
 select * into ep from public.event_participants where organization_id=e.organization_id and event_id=e.id and profile_id=p.id;
 if coalesce(ep.display_name,p.display_name) is distinct from s.replacement_name then raise exception 'Replacement name changed; submit fresh review' using errcode='40001';end if;
 select * into te from public.tournament_entries where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=s.original_entry_id for update;
 if ep.id is null then
  insert into public.event_participants(organization_id,event_id,profile_id,display_name) values(e.organization_id,e.id,p.id,p.display_name) returning * into ep;
 end if;
 perform app_private.record_rating_decision(e,t,ep.id,p.id);
 if t.format='blind_draw_doubles' then
  update app_private.tournament_player_registrations set status='withdrawn',updated_at=now()
  where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and participant_id=s.original_participant_id and status='checked_in';
  if not found then raise exception 'Original player pool registration changed' using errcode='40001';end if;
  insert into app_private.tournament_player_registrations(organization_id,event_id,tournament_id,participant_id,status)
  values(e.organization_id,e.id,t.id,ep.id,'checked_in')
  on conflict(organization_id,event_id,tournament_id,participant_id) do update set status='checked_in',updated_at=now();
 end if;
 old_members:=s.entry_snapshot->'members';
 select string_agg(left(case when (j->>'id')::uuid=s.original_participant_id then ep.display_name else j->>'name' end,78),' / ' order by (j->>'slot')::int)
 into new_name from jsonb_array_elements(old_members) j;
 -- Keep the historical entry and memberships (they are referenced by raw rounds).
 -- Its seed is recorded in the case snapshot and is now held by the replacement.
 update public.tournament_entries set status='withdrawn',seed=null where id=te.id;
 insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status,seed)
 values(e.organization_id,e.id,t.id,new_name,'checked_in',te.seed) returning id into new_entry;
 for row_member in select value from jsonb_array_elements(old_members) loop
  insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
  values(e.organization_id,e.id,t.id,new_entry,case when (row_member->>'id')::uuid=s.original_participant_id then ep.id else (row_member->>'id')::uuid end,(row_member->>'slot')::smallint);
 end loop;
 select coalesce(max(match_number),0) into n from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
 -- Retire the seed match AND all reachable winners/losers matches; only original
 -- seed-fed slots survive, and incoming dependent slots are resolved from the graph.
 for old in select x.* from public.matches x join jsonb_array_elements(r.impact) v on x.id=(v->>'id')::uuid
  where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id order by x.match_number for update of x loop
  new_id:=gen_random_uuid();n:=n+1;
  seed_a:=case when exists(select 1 from app_private.bracket_match_sources d where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id and d.target_match_id=old.id and d.target_slot='a') then null
   when old.a_entry_id=te.id then new_entry else old.a_entry_id end;
  seed_b:=case when exists(select 1 from app_private.bracket_match_sources d where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id and d.target_match_id=old.id and d.target_slot='b') then null
   when old.b_entry_id=te.id then new_entry else old.b_entry_id end;
  insert into app_private.competition_repair_retired_matches(repair_id,old_match_id,replacement_match_id,snapshot,old_edges)
  values(r.id,old.id,new_id,to_jsonb(old),coalesce((select jsonb_agg(to_jsonb(d) order by d.target_match_id,d.target_slot) from app_private.bracket_match_sources d where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id and (d.source_match_id=old.id or d.target_match_id=old.id)),'[]'));
  update public.matches set status='void',board_id=null,frozen=false,forfeit_winner_entry_id=null,
   bracket_side=null,bracket_round=null,bracket_slot=null,conditional_reset=false,bracket_resolution=null,bye_winner_entry_id=null,
   match_number=n,retired_by_repair=r.id,version=version+1 where id=old.id;
  insert into public.matches(id,organization_id,event_id,tournament_id,match_number,status,bracket_side,bracket_round,bracket_slot,conditional_reset,version,a_entry_id,b_entry_id)
  values(new_id,e.organization_id,e.id,t.id,old.match_number,'pending',old.bracket_side,old.bracket_round,old.bracket_slot,old.conditional_reset,old.version+1,seed_a,seed_b);
 end loop;
 update app_private.bracket_match_sources d set
 source_match_id=coalesce((select a.replacement_match_id from app_private.competition_repair_retired_matches a where a.repair_id=r.id and a.old_match_id=d.source_match_id),d.source_match_id),
 target_match_id=coalesce((select a.replacement_match_id from app_private.competition_repair_retired_matches a where a.repair_id=r.id and a.old_match_id=d.target_match_id),d.target_match_id)
 where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id
 and exists(select 1 from app_private.competition_repair_retired_matches a where a.repair_id=r.id and a.old_match_id in(d.source_match_id,d.target_match_id));
 perform app_private.resolve_elimination_slots(e,t);
 update public.tournaments set revision=revision+1,frozen=true where id=t.id;
 update app_private.competition_substitution_cases set replacement_entry_id=new_entry,replacement_participant_id=ep.id where case_id=r.id;
 update app_private.competition_repair_cases set status='applied',reviewed_by=(select auth.uid()),review_reason=btrim(p_reason),reviewed_at=now() where id=r.id;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_substitution_applied',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'repair_id',r.id,'before',s.entry_snapshot,'after',app_private.substitution_entry_snapshot(e,t,new_entry),'replacement_count',jsonb_array_length(r.impact),'decision_mode',case when e.event_tier='local' then 'local_direct' else 'independent' end,'reason',btrim(p_reason)));
 return jsonb_build_object('status','applied','replacement_count',jsonb_array_length(r.impact),'replacement_entry_id',new_entry);
end $$;

create or replace function app_private.competition_repair_workspace(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments; cases jsonb; matches jsonb; entries jsonb; supported boolean; roster_open boolean;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 roster_open:=t.status='ready' and not exists(
  select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
   and (x.status in('live','final') or x.next_round>1 or x.forfeit_winner_entry_id is not null))
 and not exists(select 1 from public.match_rounds x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id);
 select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) into cases from (
 select r.id,r.root_match_id,r.kind,r.reason,r.proposal,r.impact,r.status,r.review_reason,r.created_at,r.reviewed_at,
 r.root_match_number match_number,
 (select jsonb_build_object('entry_name',s.entry_snapshot->>'name','seed',s.entry_snapshot->'seed','outgoing_name',
 (select j->>'name' from jsonb_array_elements(s.entry_snapshot->'members') j where (j->>'id')::uuid=s.original_participant_id),
 'incoming_name',s.replacement_name,'applied',s.replacement_entry_id is not null) from app_private.competition_substitution_cases s where s.case_id=r.id) substitution, r.requested_by=(select auth.uid()) mine,
 (r.status='pending' and (roster_open or not exists(select 1 from app_private.competition_substitution_cases cs where cs.case_id=r.id)) and (e.event_tier='local' or r.requested_by<>(select auth.uid())) and app_private.can_review_competition_repair(e)) can_review,
 (select count(*) from app_private.competition_repair_retired_matches a where a.repair_id=r.id) replaced_matches
 from app_private.competition_repair_cases r join public.matches m on m.id=r.root_match_id
 where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id order by r.created_at desc limit 30)c;
 select coalesce(jsonb_agg(app_private.live_match_snapshot(m) order by m.match_number),'[]') into matches from public.matches m
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.bracket_side is not null and m.retired_by_repair is null and m.status in('ready','live','final');
 supported:=t.format in('singles','fixed_doubles','blind_draw_doubles') and e.status in('scheduled','live') and roster_open and exists(select 1 from app_private.tournament_brackets g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id);
 if supported then
  select coalesce(jsonb_agg(app_private.substitution_entry_snapshot(e,t,x.id) order by x.seed),'[]') into entries
  from public.tournament_entries x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.status='checked_in' and x.seed is not null and x.rounder_round=0;
 else entries:='[]';end if;
 return jsonb_build_object('local_direct',e.event_tier='local' and app_private.can_review_competition_repair(e),'substitution_locked',not roster_open,'substitution_supported',supported,'substitution_entries',entries,'tournament_revision',t.revision,'event_name',e.name,'tournament_name',t.name,'tournament_status',t.status,'frozen',t.frozen,'cases',cases,'matches',matches);
end $$;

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
  result:=app_private.competition_correct_round(e.id,m.id,m.version,'Reviewed bracket repair: '||left(r.reason,900),
     (p->>'a_thrower')::uuid,(p->>'b_thrower')::uuid,(p->>'a_in')::int,(p->>'a_on')::int,(p->>'b_in')::int,(p->>'b_on')::int);
  -- Retain the pause until the director explicitly confirms the replay queue.
  update public.tournaments set revision=revision+1,frozen=(status<>'completed') where id=t.id;
 elsif p_decision='manual_review' and r.kind<>'roster' then raise exception 'A winner case must be applied or rejected' using errcode='22023';end if;
 update app_private.competition_repair_cases set status=accepted,reviewed_by=(select auth.uid()),review_reason=btrim(p_reason),reviewed_at=now() where id=r.id;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_repair_'||accepted,e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',r.root_match_id,'repair_id',r.id,'decision_mode',case when e.event_tier='local' then 'local_direct' else 'independent' end,'reason',btrim(p_reason),'impact_count',jsonb_array_length(r.impact),'result',result));
 return jsonb_build_object('status',accepted,'replacement_count',case when accepted='applied' then jsonb_array_length(r.impact) else 0 end);
end $$;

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
 if m.forfeit_winner_entry_id is not null or e.status not in('scheduled','live') or m.status not in('live','ready','final') or t.status not in('ready','live','completed') or m.retired_by_repair is not null or
 (m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null)) then
 raise exception 'Correction unavailable after lock or in this match state' using errcode='22023';end if;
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
revoke all on function app_private.competition_correct_recorded_round(uuid,uuid,bigint,int,text,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function app_private.competition_correct_recorded_round(uuid,uuid,bigint,int,text,uuid,uuid,int,int,int,int) to authenticated;
create or replace function app_private.competition_correct_round(p_event uuid,p_match uuid,p_version bigint,p_reason text,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language sql volatile security definer set search_path='' as $$
 select app_private.competition_correct_recorded_round(p_event,p_match,p_version,null,p_reason,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on)
$$;
create function public.competition_correct_recorded_round(p_event uuid,p_match uuid,p_version bigint,p_round int,p_reason text,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select app_private.competition_correct_recorded_round(p_event,p_match,p_version,p_round,p_reason,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on)
$$;
revoke all on function public.competition_correct_recorded_round(uuid,uuid,bigint,int,text,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function public.competition_correct_recorded_round(uuid,uuid,bigint,int,text,uuid,uuid,int,int,int,int) to authenticated;

-- Correct a doubles match whose existing partners were recorded on opposite throwing ends.
-- All original rounds and bag counts stay intact; only the actual thrower labels are corrected.
create function app_private.competition_correct_throwing_ends(p_event uuid,p_match uuid,p_version bigint,p_swap_a boolean,p_swap_b boolean,p_reason text)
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
 if e.status not in('scheduled','live') or t.status not in('ready','live','completed') or m.status not in('ready','live','final') or m.retired_by_repair is not null or m.forfeit_winner_entry_id is not null or m.next_round<=1
 or (m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null)) then
  raise exception 'Throwing-end correction unavailable in this match state' using errcode='22023';end if;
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
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;
revoke all on function app_private.competition_correct_throwing_ends(uuid,uuid,bigint,boolean,boolean,text) from public,anon,authenticated;
grant execute on function app_private.competition_correct_throwing_ends(uuid,uuid,bigint,boolean,boolean,text) to authenticated;
create function public.competition_correct_throwing_ends(p_event uuid,p_match uuid,p_version bigint,p_swap_a boolean,p_swap_b boolean,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_correct_throwing_ends(p_event,p_match,p_version,p_swap_a,p_swap_b,p_reason)$$;
revoke all on function public.competition_correct_throwing_ends(uuid,uuid,bigint,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.competition_correct_throwing_ends(uuid,uuid,bigint,boolean,boolean,text) to authenticated;
