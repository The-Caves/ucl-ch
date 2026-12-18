-- Actual staging RPC exercise, all identities/events/results roll back.
begin;
create temporary table qa(name text primary key,passed boolean not null);
create temporary table st(k text primary key,v jsonb);
grant select,insert on qa to authenticated,anon;
grant select,insert,update on st to authenticated,anon;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c2b000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-sub-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Substitution QA '||n),case when n=11 then null else now() end from generate_series(1,12)n;
update public.profiles set display_name='Substitution QA '||right(id::text,2) where id::text like 'f0c2b000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values('f0c2b000-0000-4000-8000-000000000101','Substitution QA Org','f0c2b000-0000-4000-8000-000000000001');
insert into public.organization_memberships(organization_id,user_id,role,status) values('f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000002','director','active');
insert into app_private.director_appointments(user_id,role) values('f0c2b000-0000-4000-8000-000000000001','national'),('f0c2b000-0000-4000-8000-000000000002','national'),('f0c2b000-0000-4000-8000-000000000012','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
values('f0c2b000-0000-4000-8000-000000000201','f0c2b000-0000-4000-8000-000000000101','Substitution QA Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
values
('f0c2b000-0000-4000-8000-000000000301','f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000201','Singles Bye QA','singles','double','manual',1),
('f0c2b000-0000-4000-8000-000000000302','f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000201','Doubles Replay QA','fixed_doubles','single','manual',2),
('f0c2b000-0000-4000-8000-000000000303','f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000201','Draw QA','blind_draw_doubles','double','random',2),
('f0c2b000-0000-4000-8000-000000000304','f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000201','Swap QA','doubles_swap','double','qualification',2);
set local role authenticated;
set local request.jwt.claim.sub='f0c2b000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c2b000-0000-4000-8000-000000000201';t uuid;p uuid;p2 uuid;r jsonb;m jsonb;board uuid;
a uuid;b uuid;entry uuid;outgoing uuid;rev bigint;c uuid;replacement uuid:='f0c2b000-0000-4000-8000-000000000010';
begin
 for n in 301..303 loop
  t:=('f0c2b000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  if n=302 then
   for i in 0..1 loop
    p:=('f0c2b000-0000-4000-8000-'||lpad((3+2*i)::text,12,'0'))::uuid;
    p2:=('f0c2b000-0000-4000-8000-'||lpad((4+2*i)::text,12,'0'))::uuid;
    r:=public.competition_team_registration_write(e,t,'register',p,p2,null);
    perform public.competition_team_registration_write(e,t,'check_in',null,null,(r->>'entry_id')::uuid);
   end loop;
  else
   for i in 3..(case when n=301 then 5 else 7 end) loop
    r:=public.competition_registration_write(e,t,'register',('f0c2b000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
    perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
   end loop;
  end if;
  r:=public.competition_seed_write(e,t,'prepare',null);
  perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
  perform public.competition_generate_bracket(e,t);
 end loop;
 r:=public.competition_board_command(e,'add',null,null,null,'Substitution QA Board');board:=(r->>'id')::uuid;
 insert into st values('board',to_jsonb(board));
 t:='f0c2b000-0000-4000-8000-000000000301';
 -- Play other first-round game; leave the selected seed's bye unplayed.
 select x into m from jsonb_array_elements(public.competition_board_floor(e)->'ready') x where x->>'tournament_id'=t::text and x->>'side'='W';
 r:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);m:=r->'match';
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,4,0,0,0)->'match';
 insert into st values('unrelated',m);
 select bye_winner_entry_id into entry from public.matches where tournament_id=t and bracket_resolution='bye' and bracket_side='W' and bracket_round=1;
 select participant_id into outgoing from public.entry_members where entry_id=entry and active;
 select revision into rev from public.tournaments where id=t;
 begin
  perform public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'QA substitution before pause');
  insert into qa values('Active tournament must pause',false);
 exception when invalid_parameter_value then insert into qa values('Active tournament must pause',true);end;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause',null);
 select revision into rev from public.tournaments where id=t;
 r:=public.competition_repair_workspace(e,t);
 insert into qa values('Workspace shows eligible seed entries',r->>'substitution_supported'='true' and jsonb_array_length(r->'substitution_entries')=3);
 r:=public.competition_substitution_candidates(e,t,'Substitution QA');
 insert into qa values('Candidate directory excludes current competitors and unconfirmed accounts',not exists(select 1 from jsonb_array_elements(r) j where j->>'id' in('f0c2b000-0000-4000-8000-000000000003','f0c2b000-0000-4000-8000-000000000004','f0c2b000-0000-4000-8000-000000000005','f0c2b000-0000-4000-8000-000000000011')) and exists(select 1 from jsonb_array_elements(r) j where j->>'id'=replacement::text) and not (r::text like '%email%' or r::text like '%phone%'));
 begin
  perform public.competition_request_substitution(e,t,rev,entry,outgoing,'f0c2b000-0000-4000-8000-000000000004','QA duplicate');
  insert into qa values('Duplicate player rejected',false);
 exception when invalid_parameter_value then insert into qa values('Duplicate player rejected',true);end;
 begin
  perform public.competition_request_substitution(e,t,rev-1,entry,outgoing,replacement,'QA stale version');
  insert into qa values('Stale revision rejected',false);
 exception when serialization_failure then insert into qa values('Stale revision rejected',true);end;
 r:=public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'Correct wrongly registered singles identity');c:=(r->>'id')::uuid;
 insert into st values('singles_case',to_jsonb(c)),('singles_entry',to_jsonb(entry));
 r:=public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'Correct wrongly registered singles identity');
 insert into qa values('Substitution request retry idempotent',r->>'id'=c::text and r->>'changed'='false');
 begin
  perform public.competition_apply_substitution(e,t,c,'Unauthorized self review');
  insert into qa values('Self approval prohibited',false);
 exception when insufficient_privilege then insert into qa values('Self approval prohibited',true);end;
 begin
  perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA premature resume',null);
  insert into qa values('Pending substitution blocks resume',false);
 exception when invalid_parameter_value then insert into qa values('Pending substitution blocks resume',true);end;
 -- Play both rounds of the doubles final; both players have real recorded bags.
 t:='f0c2b000-0000-4000-8000-000000000302';
 select x into m from jsonb_array_elements(public.competition_board_floor(e)->'ready') x where x->>'tournament_id'=t::text;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 for i in 1..2 loop
  a:=(m->'a_members'->(i-1)->>'id')::uuid;b:=(m->'b_members'->(i-1)->>'id')::uuid;
  m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,i,a,b,4,0,0,0)->'match';
 end loop;
 insert into st values('old_doubles_match',m);
 insert into qa values('Original doubles tournament completed',m->>'status'='final' and (select status='completed' from public.tournaments where id=t));
 select a_entry_id into entry from public.matches where id=(m->>'id')::uuid;
 outgoing:=(m->'a_members'->0->>'id')::uuid;
 insert into st values('old_doubles_entry',to_jsonb(entry)),('old_doubles_player',to_jsonb(outgoing)),('retained_partner',m->'a_members'->1->'id');
 select revision into rev from public.tournaments where id=t;
 r:=public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'Correct wrongly registered doubles partner');
 insert into st values('doubles_case',r->'id');
 -- Blind draw: change the odd solo slot, not its pairing or seed.
 t:='f0c2b000-0000-4000-8000-000000000303';
 select x.id into entry from public.tournament_entries x where tournament_id=t and status='checked_in' and (select count(*) from public.entry_members em where em.entry_id=x.id and em.active)=1;
 select participant_id into outgoing from public.entry_members where entry_id=entry and active;
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause draw',null);
 select revision into rev from public.tournaments where id=t;
 r:=public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'Correct wrongly registered draw player');
 insert into st values('draw_case',r->'id'),('old_draw_player',to_jsonb(outgoing));
end $$;
reset role;
do $$
declare r jsonb;
begin
 r:=app_private.process_rating_candidate();
 insert into qa values('Original doubles candidate processed',r->>'status'='complete');
end $$;
set local role authenticated;
set local request.jwt.claim.sub='f0c2b000-0000-4000-8000-000000000012';
do $$
begin
 perform public.competition_apply_substitution('f0c2b000-0000-4000-8000-000000000201','f0c2b000-0000-4000-8000-000000000301',(select (v#>>'{}')::uuid from st where k='singles_case'),'Cross tenant');
 insert into qa values('Unrelated national director denied',false);
exception when insufficient_privilege then insert into qa values('Unrelated national director denied',true);end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c2b000-0000-4000-8000-000000000002';
do $$
declare e uuid:='f0c2b000-0000-4000-8000-000000000201';t uuid;c uuid;r jsonb;new_entry uuid;old_entry uuid;outgoing uuid;board uuid;m jsonb;rev bigint;a uuid;b uuid;
begin
 t:='f0c2b000-0000-4000-8000-000000000301';
 c:=(select (v#>>'{}')::uuid from st where k='singles_case');
 old_entry:=(select (v#>>'{}')::uuid from st where k='singles_entry');
 r:=public.competition_repair_workspace(e,t);
 insert into qa values('Independent reviewer sees original and replacement identities',r->'cases'->0->>'can_review'='true' and r->'cases'->0->'substitution'->>'incoming_name'='Substitution QA 10');
 r:=public.competition_apply_substitution(e,t,c,'QA confirmed actual player');new_entry:=(r->>'replacement_entry_id')::uuid;
 insert into st values('new_singles_entry',to_jsonb(new_entry));
 insert into qa values('Singles original entry withdrawn and replacement checked in',exists(select 1 from public.tournament_entries where id=old_entry and status='withdrawn' and seed is null) and exists(select 1 from public.tournament_entries where id=new_entry and status='checked_in' and seed is not null));
 insert into qa values('Bye resolved for replacement entrant',exists(select 1 from public.matches where tournament_id=t and bracket_resolution='bye' and bye_winner_entry_id=new_entry));
 insert into qa values('Unrelated completed first round stays intact',exists(select 1 from public.matches where id=(select (v->>'id')::uuid from st where k='unrelated') and status='final' and version=(select (v->>'version')::bigint from st where k='unrelated') and retired_by_repair is null));
 insert into qa values('No active match refers to old singles entry',not exists(select 1 from public.matches where tournament_id=t and bracket_side is not null and old_entry in(a_entry_id,b_entry_id)));
 insert into qa values('Singles tournament stays paused',(select frozen from public.tournaments where id=t));
 -- Completed doubles replacement now reopens a frozen bracket.
 t:='f0c2b000-0000-4000-8000-000000000302';
 c:=(select (v#>>'{}')::uuid from st where k='doubles_case');
 old_entry:=(select (v#>>'{}')::uuid from st where k='old_doubles_entry');
 outgoing:=(select (v#>>'{}')::uuid from st where k='old_doubles_player');
 r:=public.competition_apply_substitution(e,t,c,'QA verified incorrect partner');new_entry:=(r->>'replacement_entry_id')::uuid;
 insert into st values('new_doubles_entry',to_jsonb(new_entry));
 insert into qa values('Completed doubles reopened and paused',(select status='live' and frozen from public.tournaments where id=t));
 insert into qa values('Unchanged teammate stays active on replacement',exists(select 1 from public.entry_members where entry_id=new_entry and participant_id=(select (v#>>'{}')::uuid from st where k='retained_partner') and active) and (select count(*)=2 from public.entry_members where entry_id=new_entry and active));
 insert into qa values('Old member history preserved inactive',exists(select 1 from public.entry_members where entry_id=old_entry and participant_id=outgoing and not active));
 insert into qa values('No original score copied',exists(select 1 from public.matches where tournament_id=t and status='ready' and new_entry in(a_entry_id,b_entry_id) and a_score=0 and b_score=0 and next_round=1));
 -- Replay using actual replacement participants.
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resumes replay',null);
 board:=(select (v#>>'{}')::uuid from st where k='board');
 select x into m from jsonb_array_elements(public.competition_board_floor(e)->'ready')x where x->>'tournament_id'=t::text;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 insert into qa values('Tablet scoring snapshot shows new roster',exists(select 1 from jsonb_array_elements((m->'a_members')||(m->'b_members'))j where j->>'name'='Substitution QA 10') and not exists(select 1 from jsonb_array_elements((m->'a_members')||(m->'b_members'))j where j->>'id'=outgoing::text));
 for i in 1..2 loop
  a:=(m->'a_members'->(i-1)->>'id')::uuid;b:=(m->'b_members'->(i-1)->>'id')::uuid;
  m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,i,a,b,4,0,0,0)->'match';
 end loop;
 insert into st values('new_doubles_match',m);
 insert into qa values('Replay records new rounds and closes tournament',m->>'status'='final' and (select status='completed' from public.tournaments where id=t));
 -- Odd blind draw solo entry and roster pool both follow replacement.
 t:='f0c2b000-0000-4000-8000-000000000303';
 c:=(select (v#>>'{}')::uuid from st where k='draw_case');
 r:=public.competition_apply_substitution(e,t,c,'QA verified draw identity');
 insert into st values('new_draw_entry',r->'replacement_entry_id');
 insert into qa values('Draw solo remains one real person',(select count(*)=1 from public.entry_members where entry_id=(r->>'replacement_entry_id')::uuid and active));
end $$;
reset role;
do $$
declare t uuid:='f0c2b000-0000-4000-8000-000000000302';old_match uuid;outgoing uuid;old_entry uuid;c uuid;r jsonb;
begin
 old_match:=(select (v->>'id')::uuid from st where k='old_doubles_match');
 outgoing:=(select (v#>>'{}')::uuid from st where k='old_doubles_player');
 old_entry:=(select (v#>>'{}')::uuid from st where k='old_doubles_entry');
 c:=(select (v#>>'{}')::uuid from st where k='doubles_case');
 insert into qa values('Raw historical doubles rounds remain intact',(select count(*)=2 and bool_or(a_thrower_id=outgoing) from public.match_rounds where match_id=old_match));
 insert into qa values('Retired match and original edge snapshot preserved',exists(select 1 from app_private.competition_repair_retired_matches where repair_id=c and old_match_id=old_match and snapshot->>'status'='final') and exists(select 1 from public.matches where id=old_match and status='void' and retired_by_repair=c));
 insert into qa values('Original seed preserved in reviewed snapshot',exists(select 1 from app_private.competition_substitution_cases s join public.tournament_entries n on n.id=s.replacement_entry_id where s.case_id=c and n.seed=(s.entry_snapshot->>'seed')::int));
 insert into qa values('Original doubles candidate invalidated',(select status='stale' from app_private.rating_candidate_jobs where tournament_id=t));
 r:=app_private.prepare_rating_candidate_replay('QA substitution candidate replay');
 r:=app_private.process_rating_candidate();
 insert into qa values('Recalculated candidate from replacement match',r->>'status'='complete' and exists(select 1 from app_private.rating_candidate_history where profile_id='f0c2b000-0000-4000-8000-000000000010' and superseded_by_replay is null and match_id=(select (v->>'id')::uuid from st where k='new_doubles_match')) and not exists(select 1 from app_private.rating_candidate_history where match_id=old_match and superseded_by_replay is null));
 insert into qa values('Old candidate calculations retained',(select count(*)=4 from app_private.rating_candidate_history where match_id=old_match and superseded_by_replay is not null));
 insert into qa values('Draw old pool player withdrawn',exists(select 1 from app_private.tournament_player_registrations where tournament_id='f0c2b000-0000-4000-8000-000000000303' and participant_id=(select (v#>>'{}')::uuid from st where k='old_draw_player') and status='withdrawn'));
 insert into qa values('Draw replacement pool registration checked in',exists(select 1 from app_private.tournament_player_registrations r join public.event_participants ep on ep.id=r.participant_id where r.tournament_id='f0c2b000-0000-4000-8000-000000000303' and ep.profile_id='f0c2b000-0000-4000-8000-000000000010' and r.status='checked_in'));
 insert into qa values('No official ratings fabricated',(select count(*)=0 from app_private.player_rating_snapshots));
 insert into qa values('Private proposal table not readable by clients',not has_table_privilege('authenticated','app_private.competition_substitution_cases','select') and not has_table_privilege('anon','app_private.competition_substitution_cases','select'));
 insert into qa values('Anonymous approval prohibited',not has_function_privilege('anon','public.competition_apply_substitution(uuid,uuid,uuid,text)','execute'));
end $$;
-- Test a restricted field and a stale pending case without persisting synthetic official ratings.
update public.tournaments set csr_min=1400,csr_max=1600 where id='f0c2b000-0000-4000-8000-000000000301';
insert into app_private.player_rating_snapshots(profile_id,discipline,completed_games,recorded_rounds,csr,ppr,source_version,algorithm_version)
values('f0c2b000-0000-4000-8000-000000000008','singles',10,30,1500,7,'qa-rollback','qa-rollback');
set local role authenticated;
set local request.jwt.claim.sub='f0c2b000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c2b000-0000-4000-8000-000000000201';t uuid:='f0c2b000-0000-4000-8000-000000000301';entry uuid;outgoing uuid;rev bigint;r jsonb;
begin
 entry:=(select (v#>>'{}')::uuid from st where k='new_singles_entry');
 select participant_id into outgoing from public.entry_members where entry_id=entry and active;
 select revision into rev from public.tournaments where id=t;
 r:=public.competition_substitution_candidates(e,t,'Substitution QA');
 insert into qa values('Rating restriction filters candidate search',exists(select 1 from jsonb_array_elements(r) j where j->>'id'='f0c2b000-0000-4000-8000-000000000008') and not exists(select 1 from jsonb_array_elements(r) j where j->>'id'='f0c2b000-0000-4000-8000-000000000009'));
 begin
  perform public.competition_request_substitution(e,t,rev,entry,outgoing,'f0c2b000-0000-4000-8000-000000000009','QA unrated player');
  insert into qa values('Direct request cannot bypass official rating restrictions',false);
 exception when invalid_parameter_value then insert into qa values('Direct request cannot bypass official rating restrictions',true);end;
 r:=public.competition_request_substitution(e,t,rev,entry,outgoing,'f0c2b000-0000-4000-8000-000000000008','QA restricted replacement');
 insert into st values('stale_case',r->'id');
 insert into qa values('Eligible rated replacement may request',r->>'changed'='true');
end $$;
reset role;
update public.tournaments set revision=revision+1 where id='f0c2b000-0000-4000-8000-000000000301';
set local role authenticated;
set local request.jwt.claim.sub='f0c2b000-0000-4000-8000-000000000002';
do $$
begin
 perform public.competition_apply_substitution('f0c2b000-0000-4000-8000-000000000201','f0c2b000-0000-4000-8000-000000000301',(select (v#>>'{}')::uuid from st where k='stale_case'),'QA stale reviewed plan');
 insert into qa values('Approval rejects stale reviewed plan',false);
exception when serialization_failure then insert into qa values('Approval rejects stale reviewed plan',true);end $$;
reset role;
select name,passed from qa order by name;
rollback;
