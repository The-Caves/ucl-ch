-- Scoped, two-director review of disputed elimination results. Preserve all played rounds.
create table app_private.competition_repair_cases (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,
 root_match_id uuid not null,root_match_number integer not null,root_version bigint not null,tournament_revision bigint not null,
 kind text not null check(kind in('winner','roster')),reason text not null check(char_length(btrim(reason)) between 3 and 1000),
 proposal jsonb,impact jsonb not null,requested_by uuid not null references public.profiles(id),
 status text not null default 'pending' check(status in('pending','applied','rejected','cancelled','manual_review')),
 reviewed_by uuid references public.profiles(id),review_reason text,created_at timestamptz not null default now(),reviewed_at timestamptz,
 foreign key(organization_id,event_id,tournament_id,root_match_id) references public.matches(organization_id,event_id,tournament_id,id),
 check((kind='winner')=(proposal is not null)),
 check((status='pending')=(reviewed_at is null))
);
create unique index competition_repair_one_pending on app_private.competition_repair_cases(organization_id,event_id,tournament_id) where status='pending';
create index competition_repair_history_idx on app_private.competition_repair_cases(organization_id,event_id,tournament_id,created_at desc);
create index competition_repair_root_idx on app_private.competition_repair_cases(organization_id,event_id,tournament_id,root_match_id);
create index competition_repair_requester_idx on app_private.competition_repair_cases(requested_by);
create index competition_repair_reviewer_idx on app_private.competition_repair_cases(reviewed_by);
alter table app_private.competition_repair_cases enable row level security;
revoke all on app_private.competition_repair_cases from public,anon,authenticated;
create table app_private.competition_repair_retired_matches (
 repair_id uuid not null references app_private.competition_repair_cases(id),
 old_match_id uuid not null references public.matches(id),replacement_match_id uuid not null,
 snapshot jsonb not null,old_edges jsonb not null,created_at timestamptz not null default now(),
 primary key(repair_id,old_match_id),unique(replacement_match_id),unique(old_match_id)
);
alter table app_private.competition_repair_retired_matches enable row level security;
revoke all on app_private.competition_repair_retired_matches from public,anon,authenticated;
alter table public.matches add column retired_by_repair uuid references app_private.competition_repair_cases(id);
create index matches_retired_repair_idx on public.matches(retired_by_repair) where retired_by_repair is not null;
alter table public.matches add constraint matches_retired_void check(retired_by_repair is null or (status='void' and board_id is null and bracket_side is null));
-- Historical original numbers, coordinates, board/result status, and edges are preserved in snapshot.
-- Only active replacements reuse those numbers. Original match IDs and bags remain intact.
create function app_private.competition_repair_plan(e public.events,t public.tournaments,root uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with recursive downstream(id) as (
 select target_match_id from app_private.bracket_match_sources where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and source_match_id=root
 union
 select s.target_match_id from app_private.bracket_match_sources s join downstream d on s.source_match_id=d.id
 where s.organization_id=e.organization_id and s.event_id=e.id and s.tournament_id=t.id
)
select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'version',m.version,'match_number',m.match_number,'status',m.status,
 'side',m.bracket_side,'a_score',m.a_score,'b_score',m.b_score,'next_round',m.next_round,'assigned',m.board_id is not null,
 'a',a.display_name,'b',b.display_name,'recorded_rounds',m.next_round-1,'forfeit',m.forfeit_winner_entry_id is not null)
 order by m.match_number,m.id),'[]'::jsonb)
from downstream d join public.matches m on m.id=d.id and m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id
left join public.tournament_entries a on a.id=m.a_entry_id left join public.tournament_entries b on b.id=m.b_entry_id
where m.retired_by_repair is null
$$;
revoke all on function app_private.competition_repair_plan(public.events,public.tournaments,uuid) from public,anon,authenticated;

create function app_private.can_review_competition_repair(e public.events)
returns boolean language sql stable security invoker set search_path='' as $$
 select app_private.can_manage_competition(e.organization_id,e.state) and exists(
 select 1 from app_private.director_appointments d where d.user_id=(select auth.uid()) and d.revoked_at is null and
 (d.role='national' or (d.role='state' and d.state_code=e.state and e.event_tier in('local','regional','open'))))
$$;
revoke all on function app_private.can_review_competition_repair(public.events) from public,anon,authenticated;

create function app_private.competition_repair_workspace(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments; cases jsonb; matches jsonb;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) into cases from (
 select r.id,r.root_match_id,r.kind,r.reason,r.proposal,r.impact,r.status,r.review_reason,r.created_at,r.reviewed_at,
 r.root_match_number match_number, r.requested_by=(select auth.uid()) mine,
 (r.status='pending' and r.requested_by<>(select auth.uid()) and app_private.can_review_competition_repair(e)) can_review,
 (select count(*) from app_private.competition_repair_retired_matches a where a.repair_id=r.id) replaced_matches
 from app_private.competition_repair_cases r join public.matches m on m.id=r.root_match_id
 where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id order by r.created_at desc limit 30)c;
 select coalesce(jsonb_agg(app_private.live_match_snapshot(m) order by m.match_number),'[]') into matches from public.matches m
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.bracket_side is not null and m.retired_by_repair is null and m.status in('ready','live','final');
 return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'tournament_status',t.status,'frozen',t.frozen,'cases',cases,'matches',matches);
end $$;
revoke all on function app_private.competition_repair_workspace(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_repair_workspace(uuid,uuid) to authenticated;
create function public.competition_repair_workspace(p_event uuid,p_tournament uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_repair_workspace(p_event,p_tournament)$$;
revoke all on function public.competition_repair_workspace(uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_repair_workspace(uuid,uuid) to authenticated;

create function app_private.competition_request_repair(p_event uuid,p_tournament uuid,p_match uuid,p_version bigint,p_kind text,p_reason text,p_proposal jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;r app_private.competition_repair_cases;impact jsonb; prior record;
 ain int;aon int;bin int;bon int;aa uuid;bb uuid; a int;b int;finished boolean;
begin
 if p_kind is null or p_kind not in('winner','roster') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Valid issue and reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Tournament unavailable' using errcode='42501';end if;
 if e.status not in('scheduled','live') or t.status not in('ready','live','completed') or (t.status<>'completed' and not t.frozen) then
 raise exception 'Pause the active tournament before requesting repair' using errcode='22023';end if;
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
 if m.retired_by_repair is not null or m.bracket_side is null or m.status not in('ready','live','final') then raise exception 'Only current elimination matches can be reported' using errcode='22023';end if;
 if p_kind='winner' then
  if m.status<>'final' or m.forfeit_winner_entry_id is not null or p_proposal is null or jsonb_typeof(p_proposal)<>'object' or octet_length(p_proposal::text)>1000 then
   raise exception 'Winner repair requires a scored final and a last-round correction' using errcode='22023';end if;
  ain:=(p_proposal->>'a_in')::int;aon:=(p_proposal->>'a_on')::int;bin:=(p_proposal->>'b_in')::int;bon:=(p_proposal->>'b_on')::int;
  aa:=(p_proposal->>'a_thrower')::uuid;bb:=(p_proposal->>'b_thrower')::uuid;
  if ain is null or aon is null or bin is null or bon is null or aa is null or bb is null
    or ain not between 0 and 4 or aon not between 0 and 4 or bin not between 0 and 4 or bon not between 0 and 4 or ain+aon>4 or bin+bon>4 then raise exception 'Invalid four-bag correction' using errcode='22023';end if;
  select * into prior from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=m.next_round-1;
  if not found then raise exception 'No recorded last round' using errcode='22023';end if;
  if not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and participant_id=aa and active)
   or not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and participant_id=bb and active) then raise exception 'Wrong side thrower' using errcode='22023';end if;
  if exists(select 1 from app_private.effective_match_rounds x where x.match_id=m.id and x.round_number=m.next_round-2
    and ((x.a_thrower_id=aa and (select count(*) from public.entry_members where entry_id=m.a_entry_id and active)=2)
      or (x.b_thrower_id=bb and (select count(*) from public.entry_members where entry_id=m.b_entry_id and active)=2))) then raise exception 'Doubles partners must alternate' using errcode='22023';end if;
  a:=m.a_score-prior.a_points+greatest(0,3*ain+aon-3*bin-bon);
  b:=m.b_score-prior.b_points+greatest(0,3*bin+bon-3*ain-aon);
  finished:=a<>b and (greatest(a,b)>=21 or (t.round_limit is not null and prior.round_number>=t.round_limit));
  if not finished or (a>b)=(m.a_score>m.b_score) then raise exception 'Proposed correction must reverse a valid final winner' using errcode='22023';end if;
  p_proposal:=jsonb_build_object('a_in',ain,'a_on',aon,'b_in',bin,'b_on',bon,'a_thrower',aa,'b_thrower',bb,'score_a',a,'score_b',b,'old_score_a',m.a_score,'old_score_b',m.b_score);
 else p_proposal:=null;end if;
 impact:=app_private.competition_repair_plan(e,t,m.id);
 if jsonb_array_length(impact)>254 then raise exception 'Repair exceeds supported graph' using errcode='22023';end if;
 select * into r from app_private.competition_repair_cases where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='pending';
 if found then
  if r.requested_by=(select auth.uid()) and r.root_match_id=m.id and r.root_version=m.version and r.kind=p_kind and r.reason=btrim(p_reason) and r.proposal is not distinct from p_proposal then return jsonb_build_object('id',r.id,'changed',false);end if;
  raise exception 'Resolve or cancel the existing repair case first' using errcode='22023';end if;
 insert into app_private.competition_repair_cases(organization_id,event_id,tournament_id,root_match_id,root_match_number,root_version,tournament_revision,kind,reason,proposal,impact,requested_by)
 values(e.organization_id,e.id,t.id,m.id,m.match_number,m.version,t.revision,p_kind,btrim(p_reason),p_proposal,impact,(select auth.uid())) returning * into r;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_repair_requested',e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'repair_id',r.id,'kind',p_kind,'reason',r.reason,'impact',impact,'proposal',p_proposal));
 return jsonb_build_object('id',r.id,'changed',true,'impact_count',jsonb_array_length(impact));
end $$;
revoke all on function app_private.competition_request_repair(uuid,uuid,uuid,bigint,text,text,jsonb) from public,anon,authenticated;
grant execute on function app_private.competition_request_repair(uuid,uuid,uuid,bigint,text,text,jsonb) to authenticated;
create function public.competition_request_repair(p_event uuid,p_tournament uuid,p_match uuid,p_version bigint,p_kind text,p_reason text,p_proposal jsonb default null)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_request_repair(p_event,p_tournament,p_match,p_version,p_kind,p_reason,p_proposal)$$;
revoke all on function public.competition_request_repair(uuid,uuid,uuid,bigint,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.competition_request_repair(uuid,uuid,uuid,bigint,text,text,jsonb) to authenticated;

create function app_private.competition_review_repair(p_event uuid,p_tournament uuid,p_case uuid,p_decision text,p_reason text)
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
  if r.requested_by=(select auth.uid()) or not app_private.can_review_competition_repair(e) then raise exception 'Independent state/national reviewer with organization access required' using errcode='42501';end if;
  perform 1 from app_private.director_appointments d where d.user_id=(select auth.uid()) and d.revoked_at is null and
   (d.role='national' or (d.role='state' and d.state_code=e.state and e.event_tier in('local','regional','open'))) limit 1 for share;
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
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',r.root_match_id,'repair_id',r.id,'reason',btrim(p_reason),'impact_count',jsonb_array_length(r.impact),'result',result));
 return jsonb_build_object('status',accepted,'replacement_count',case when accepted='applied' then jsonb_array_length(r.impact) else 0 end);
end $$;
revoke all on function app_private.competition_review_repair(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function app_private.competition_review_repair(uuid,uuid,uuid,text,text) to authenticated;
create function public.competition_review_repair(p_event uuid,p_tournament uuid,p_case uuid,p_decision text,p_reason text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_review_repair(p_event,p_tournament,p_case,p_decision,p_reason)$$;
revoke all on function public.competition_review_repair(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.competition_review_repair(uuid,uuid,uuid,text,text) to authenticated;

create or replace function app_private.competition_director_control(p_event uuid,p_tournament uuid,p_command text,p_match uuid,p_version bigint,p_reason text,p_winner text)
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
 if p_command='resume_tournament' and exists(select 1 from app_private.competition_repair_cases where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='pending') then
  raise exception 'Resolve or cancel the pending repair before resuming' using errcode='22023';end if;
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
create or replace function app_private.my_staging_competition_stats()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not app_private.confirmed_workspace_actor() then raise exception 'Confirmed player account required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x) order by discipline),'[]') from (
 select discipline,count(*) games,count(*) filter(where won) wins,count(*) filter(where not won) losses,
 sum(scored_rounds) recorded_rounds,round(sum(bag_points)::numeric/nullif(sum(scored_rounds),0),3) ppr,sum(bags_in) bags_in,sum(bags_on) bags_on
 from app_private.match_player_facts f where profile_id=(select auth.uid()) and exists(select 1 from public.matches m where m.id=f.match_id and m.status='final' and m.retired_by_repair is null) group by discipline)x);
end $$;
alter table app_private.competition_repair_retired_matches add constraint competition_repair_replacement_fk foreign key(replacement_match_id) references public.matches(id) deferrable initially deferred;
