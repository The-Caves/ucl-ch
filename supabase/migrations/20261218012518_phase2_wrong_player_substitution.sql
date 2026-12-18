-- Wrong registration identity: scoped, reviewed replacement of an elimination entrant.
-- The original entry and played rounds remain immutable history; no bag points are transferred.
create table app_private.competition_substitution_cases (
 case_id uuid primary key references app_private.competition_repair_cases(id),
 original_entry_id uuid not null references public.tournament_entries(id),
 original_participant_id uuid not null references public.event_participants(id),
 replacement_profile_id uuid not null references public.profiles(id),
 entry_snapshot jsonb not null, replacement_name text not null,
 replacement_entry_id uuid references public.tournament_entries(id),
 replacement_participant_id uuid references public.event_participants(id),
 check ((replacement_entry_id is null) = (replacement_participant_id is null))
);
create index competition_substitution_original_entry_idx on app_private.competition_substitution_cases(original_entry_id);
create index competition_substitution_original_player_idx on app_private.competition_substitution_cases(original_participant_id);
create index competition_substitution_replacement_profile_idx on app_private.competition_substitution_cases(replacement_profile_id);
create index competition_substitution_replacement_entry_idx on app_private.competition_substitution_cases(replacement_entry_id);
create index competition_substitution_replacement_player_idx on app_private.competition_substitution_cases(replacement_participant_id);
alter table app_private.competition_substitution_cases enable row level security;
revoke all on app_private.competition_substitution_cases from public,anon,authenticated;

-- A locked rounders qualification is not a transferable seed. Draws without
-- qualification history are supported alongside singles and fixed doubles.
create function app_private.assert_substitution_open(e public.events,t public.tournaments)
returns void language plpgsql stable security invoker set search_path='' as $$
begin
 if e.status not in('scheduled','live') or t.status not in('ready','live','completed')
  or (t.status<>'completed' and not t.frozen) then
  raise exception 'Pause the active tournament before requesting a substitution' using errcode='22023';end if;
 if t.format not in('singles','fixed_doubles','blind_draw_doubles') or not exists(
  select 1 from app_private.tournament_brackets g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id) then
  raise exception 'Substitution supports generated elimination brackets without locked Rounders qualification' using errcode='22023';end if;
end $$;
revoke all on function app_private.assert_substitution_open(public.events,public.tournaments) from public,anon,authenticated;

create function app_private.substitution_entry_snapshot(e public.events,t public.tournaments,p_entry uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',te.id,'name',te.display_name,'seed',te.seed,'members',
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name,'slot',em.slot) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=te.organization_id and em.event_id=te.event_id and em.tournament_id=te.tournament_id and em.entry_id=te.id and em.active),'[]'))
 from public.tournament_entries te
 where te.organization_id=e.organization_id and te.event_id=e.id and te.tournament_id=t.id
 and te.id=p_entry and te.status='checked_in' and te.seed is not null and te.rounder_round=0
$$;
revoke all on function app_private.substitution_entry_snapshot(public.events,public.tournaments,uuid) from public,anon,authenticated;

-- Root is the seed's first upper match (possibly a bye), not a later match selected
-- by a caller. Every actual appearance must be reachable from this root.
create function app_private.substitution_impact(e public.events,t public.tournaments,p_entry uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare m public.matches; impact jsonb;
begin
 select * into strict m from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id
 and bracket_side='W' and bracket_round=1 and retired_by_repair is null and p_entry in(a_entry_id,b_entry_id);
 impact:=jsonb_build_array(jsonb_build_object('id',m.id,'version',m.version,'match_number',m.match_number,'status',m.status,
 'side',m.bracket_side,'a_score',m.a_score,'b_score',m.b_score,'next_round',m.next_round,'assigned',m.board_id is not null,
 'a',(select display_name from public.tournament_entries where id=m.a_entry_id),'b',(select display_name from public.tournament_entries where id=m.b_entry_id),
 'recorded_rounds',m.next_round-1,'forfeit',m.forfeit_winner_entry_id is not null))
 || app_private.competition_repair_plan(e,t,m.id);
 if jsonb_array_length(impact)>255 or exists(
 select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.retired_by_repair is null
 and x.bracket_side is not null and p_entry in(x.a_entry_id,x.b_entry_id)
 and not exists(select 1 from jsonb_array_elements(impact) j where (j->>'id')::uuid=x.id)) then
 raise exception 'Entry appears outside its expected bracket branch; manual review required' using errcode='22023';end if;
 return impact;
exception when no_data_found or too_many_rows then
 raise exception 'Cannot identify a unique original seed match' using errcode='22023';
end $$;
revoke all on function app_private.substitution_impact(public.events,public.tournaments,uuid) from public,anon,authenticated;

-- Eligibility is verified again on approval, including bans, duplicate entry,
-- official rating restrictions, and existing event participant capacity.
create function app_private.substitution_candidate(e public.events,t public.tournaments,p_profile uuid)
returns public.profiles language plpgsql volatile security invoker set search_path='' as $$
declare p public.profiles; ep public.event_participants;
begin
 select pr.* into p from public.profiles pr join auth.users u on u.id=pr.id
 where pr.id=p_profile and u.email_confirmed_at is not null and not u.is_anonymous
 and (u.banned_until is null or u.banned_until<=now())
 and not exists(select 1 from app_private.platform_admins a where a.user_id=pr.id and a.disabled_at is null)
 for share of pr,u;
 if not found then raise exception 'Replacement player unavailable' using errcode='42501';end if;
 select * into ep from public.event_participants where organization_id=e.organization_id and event_id=e.id and profile_id=p.id;
 if ep.id is not null and (exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and participant_id=ep.id and active)
 or exists(select 1 from app_private.tournament_player_registrations where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and participant_id=ep.id and status<>'withdrawn')) then
 raise exception 'Replacement is already registered in this tournament' using errcode='22023';end if;
 if app_private.rating_restricted(t) and app_private.eligible_rating_snapshot(t,p.id) is null then
 raise exception 'Replacement does not meet official rating requirements' using errcode='22023';end if;
 if ep.id is null and e.participant_capacity is not null and (select count(*) from public.event_participants where organization_id=e.organization_id and event_id=e.id)>=e.participant_capacity then
 raise exception 'Event participant record capacity reached; select an existing event participant' using errcode='22023';end if;
 return p;
end $$;
revoke all on function app_private.substitution_candidate(public.events,public.tournaments,uuid) from public,anon,authenticated;

create function app_private.competition_substitution_candidates(p_event uuid,p_tournament uuid,p_search text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments;term text;pattern text;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.assert_substitution_open(e,t);
 term:=lower(btrim(coalesce(p_search,'')));
 if char_length(term)<2 or char_length(term)>80 then return '[]'::jsonb;end if;
 pattern:=replace(replace(replace(term,chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%';
 return (select coalesce(jsonb_agg(to_jsonb(c)),'[]') from (
 select p.id,coalesce(ep.display_name,p.display_name) display_name,p.username,p.state
 from public.profiles p join auth.users u on u.id=p.id
 left join public.event_participants ep on ep.organization_id=e.organization_id and ep.event_id=e.id and ep.profile_id=p.id
 where u.email_confirmed_at is not null and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now())
 and not exists(select 1 from app_private.platform_admins a where a.user_id=p.id and a.disabled_at is null)
 and (lower(p.display_name) like pattern or lower(p.last_name) like pattern or lower(p.username) like pattern)
 and not exists(select 1 from public.entry_members em where em.organization_id=e.organization_id and em.event_id=e.id and em.tournament_id=t.id and em.participant_id=ep.id and em.active)
 and not exists(select 1 from app_private.tournament_player_registrations r where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.participant_id=ep.id and r.status<>'withdrawn')
 and (not app_private.rating_restricted(t) or app_private.eligible_rating_snapshot(t,p.id) is not null)
 and (ep.id is not null or e.participant_capacity is null or (select count(*) from public.event_participants where organization_id=e.organization_id and event_id=e.id)<e.participant_capacity)
 order by lower(coalesce(ep.display_name,p.display_name)),p.id limit 25)c);
end $$;
revoke all on function app_private.competition_substitution_candidates(uuid,uuid,text) from public,anon,authenticated;
grant execute on function app_private.competition_substitution_candidates(uuid,uuid,text) to authenticated;
create function public.competition_substitution_candidates(p_event uuid,p_tournament uuid,p_search text)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_substitution_candidates(p_event,p_tournament,p_search)$$;
revoke all on function public.competition_substitution_candidates(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.competition_substitution_candidates(uuid,uuid,text) to authenticated;

create function app_private.competition_request_substitution(p_event uuid,p_tournament uuid,p_revision bigint,p_entry uuid,p_old_participant uuid,p_replacement_profile uuid,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;r app_private.competition_repair_cases;s app_private.competition_substitution_cases;p public.profiles;
 snap jsonb;impact jsonb;root jsonb;replacement_name text;
begin
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.assert_substitution_open(e,t);
 if t.revision is distinct from p_revision then raise exception 'Tournament changed; refresh' using errcode='40001';end if;
 snap:=app_private.substitution_entry_snapshot(e,t,p_entry);
 if snap is null or not exists(select 1 from jsonb_array_elements(snap->'members') j where (j->>'id')::uuid=p_old_participant) then
 raise exception 'Select an active member of this seeded entry' using errcode='22023';end if;
 p:=app_private.substitution_candidate(e,t,p_replacement_profile);
 select coalesce((select display_name from public.event_participants where organization_id=e.organization_id and event_id=e.id and profile_id=p.id),p.display_name) into replacement_name;
 impact:=app_private.substitution_impact(e,t,p_entry);root:=impact->0;
 select * into r from app_private.competition_repair_cases where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='pending';
 if found then
  select * into s from app_private.competition_substitution_cases where case_id=r.id;
  if found and r.requested_by=(select auth.uid()) and r.reason=btrim(p_reason) and s.original_entry_id=p_entry and s.original_participant_id=p_old_participant
   and s.replacement_profile_id=p_replacement_profile and s.entry_snapshot=snap and s.replacement_name=replacement_name and r.impact=impact
   then return jsonb_build_object('id',r.id,'changed',false,'impact_count',jsonb_array_length(impact));end if;
  raise exception 'Resolve or cancel the existing repair case first' using errcode='22023';end if;
 insert into app_private.competition_repair_cases(organization_id,event_id,tournament_id,root_match_id,root_match_number,root_version,tournament_revision,kind,reason,proposal,impact,requested_by)
 values(e.organization_id,e.id,t.id,(root->>'id')::uuid,(root->>'match_number')::int,(root->>'version')::bigint,t.revision,'roster',btrim(p_reason),null,impact,(select auth.uid())) returning * into r;
 insert into app_private.competition_substitution_cases(case_id,original_entry_id,original_participant_id,replacement_profile_id,entry_snapshot,replacement_name)
 values(r.id,p_entry,p_old_participant,p_replacement_profile,snap,replacement_name);
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_substitution_requested',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'repair_id',r.id,'original_entry',snap,'original_participant_id',p_old_participant,'replacement_profile_id',p_replacement_profile,'replacement_name',replacement_name,'reason',r.reason,'impact',impact));
 return jsonb_build_object('id',r.id,'changed',true,'impact_count',jsonb_array_length(impact));
end $$;
revoke all on function app_private.competition_request_substitution(uuid,uuid,bigint,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function app_private.competition_request_substitution(uuid,uuid,bigint,uuid,uuid,uuid,text) to authenticated;
create function public.competition_request_substitution(p_event uuid,p_tournament uuid,p_revision bigint,p_entry uuid,p_old_participant uuid,p_replacement_profile uuid,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_request_substitution(p_event,p_tournament,p_revision,p_entry,p_old_participant,p_replacement_profile,p_reason)$$;
revoke all on function public.competition_request_substitution(uuid,uuid,bigint,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.competition_request_substitution(uuid,uuid,bigint,uuid,uuid,uuid,text) to authenticated;

create function app_private.competition_apply_substitution(p_event uuid,p_tournament uuid,p_case uuid,p_reason text)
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
 if r.requested_by=(select auth.uid()) or not app_private.can_review_competition_repair(e) then raise exception 'Independent state/national reviewer with organization access required' using errcode='42501';end if;
 perform 1 from app_private.director_appointments d where d.user_id=(select auth.uid()) and d.revoked_at is null
 and (d.role='national' or (d.role='state' and d.state_code=e.state and e.event_tier in('local','regional','open'))) limit 1 for share;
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
 if t.status='completed' then update public.tournaments set status='live',frozen=true,revision=revision+1 where id=t.id returning * into t;end if;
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
 values((select auth.uid()),'competition_substitution_applied',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'repair_id',r.id,'before',s.entry_snapshot,'after',app_private.substitution_entry_snapshot(e,t,new_entry),'replacement_count',jsonb_array_length(r.impact),'reason',btrim(p_reason)));
 return jsonb_build_object('status','applied','replacement_count',jsonb_array_length(r.impact),'replacement_entry_id',new_entry);
end $$;
revoke all on function app_private.competition_apply_substitution(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function app_private.competition_apply_substitution(uuid,uuid,uuid,text) to authenticated;
create function public.competition_apply_substitution(p_event uuid,p_tournament uuid,p_case uuid,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_apply_substitution(p_event,p_tournament,p_case,p_reason)$$;
revoke all on function public.competition_apply_substitution(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.competition_apply_substitution(uuid,uuid,uuid,text) to authenticated;

create or replace function app_private.competition_repair_workspace(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments; cases jsonb; matches jsonb; entries jsonb; supported boolean;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) into cases from (
 select r.id,r.root_match_id,r.kind,r.reason,r.proposal,r.impact,r.status,r.review_reason,r.created_at,r.reviewed_at,
 r.root_match_number match_number,
 (select jsonb_build_object('entry_name',s.entry_snapshot->>'name','seed',s.entry_snapshot->'seed','outgoing_name',
 (select j->>'name' from jsonb_array_elements(s.entry_snapshot->'members') j where (j->>'id')::uuid=s.original_participant_id),
 'incoming_name',s.replacement_name,'applied',s.replacement_entry_id is not null) from app_private.competition_substitution_cases s where s.case_id=r.id) substitution, r.requested_by=(select auth.uid()) mine,
 (r.status='pending' and r.requested_by<>(select auth.uid()) and app_private.can_review_competition_repair(e)) can_review,
 (select count(*) from app_private.competition_repair_retired_matches a where a.repair_id=r.id) replaced_matches
 from app_private.competition_repair_cases r join public.matches m on m.id=r.root_match_id
 where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id order by r.created_at desc limit 30)c;
 select coalesce(jsonb_agg(app_private.live_match_snapshot(m) order by m.match_number),'[]') into matches from public.matches m
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.bracket_side is not null and m.retired_by_repair is null and m.status in('ready','live','final');
 supported:=t.format in('singles','fixed_doubles','blind_draw_doubles') and e.status in('scheduled','live') and t.status in('ready','live','completed') and exists(select 1 from app_private.tournament_brackets g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id);
 if supported then
  select coalesce(jsonb_agg(app_private.substitution_entry_snapshot(e,t,x.id) order by x.seed),'[]') into entries
  from public.tournament_entries x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.status='checked_in' and x.seed is not null and x.rounder_round=0;
 else entries:='[]';end if;
 return jsonb_build_object('substitution_supported',supported,'substitution_entries',entries,'tournament_revision',t.revision,'event_name',e.name,'tournament_name',t.name,'tournament_status',t.status,'frozen',t.frozen,'cases',cases,'matches',matches);
end $$;
