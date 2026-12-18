-- Rollback-only example of a completed double elimination bracket repair.
begin;
create temporary table qa(name text primary key,passed boolean not null);
grant select,insert on qa to authenticated,anon;
create temporary table repair_state(k text primary key,v jsonb);
grant select,insert,update on repair_state to authenticated,anon;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c2a000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-repair-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Repair QA '||n),now() from generate_series(1,5)n;
update public.profiles set display_name='Repair QA '||right(id::text,1) where id::text like 'f0c2a000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values('f0c2a000-0000-4000-8000-000000000101','Repair QA Org','f0c2a000-0000-4000-8000-000000000001');
insert into public.organization_memberships(organization_id,user_id,role,status) values('f0c2a000-0000-4000-8000-000000000101','f0c2a000-0000-4000-8000-000000000002','director','active');
insert into app_private.director_appointments(user_id,role) values('f0c2a000-0000-4000-8000-000000000001','national'),('f0c2a000-0000-4000-8000-000000000002','national'),('f0c2a000-0000-4000-8000-000000000005','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
values('f0c2a000-0000-4000-8000-000000000201','f0c2a000-0000-4000-8000-000000000101','Repair QA Event','NC','regional',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
values('f0c2a000-0000-4000-8000-000000000301','f0c2a000-0000-4000-8000-000000000101','f0c2a000-0000-4000-8000-000000000201','Repair QA','singles','double','manual',1);
set local role authenticated;
set local request.jwt.claim.sub='f0c2a000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c2a000-0000-4000-8000-000000000201';t uuid:='f0c2a000-0000-4000-8000-000000000301';p uuid;a uuid;b uuid; board uuid; m jsonb;r jsonb; root jsonb; proposal jsonb; case_id uuid;
begin
 for i in 3..4 loop
  p:=('f0c2a000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  r:=public.competition_registration_write(e,t,'register',p);
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);
 perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
 perform public.competition_generate_bracket(e,t);
 r:=public.competition_board_command(e,'add',null,null,null,'Repair Board');board:=(r->>'id')::uuid;
 insert into repair_state values('board',to_jsonb(board));
 r:=public.competition_board_command(e,'pair',board);insert into repair_state values('pair',r->'pairing_code');
 r:=public.competition_spectator_share(e,false);insert into repair_state values('share',r->'share_code');
 for i in 1..3 loop
  m:=public.competition_board_floor(e)->'ready'->0;
  r:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);m:=r->'match';
  a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
  r:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,case when i=2 then 0 else 4 end,0,case when i=2 then 4 else 0 end,0);m:=r->'match';
  insert into repair_state values('match'||i,m);
 end loop;
 insert into qa values('Completed original reset bracket',(select status='completed' from public.tournaments where id=t));
 root:=(select v from repair_state where k='match1');
 proposal:=jsonb_build_object('a_in',0,'a_on',0,'b_in',4,'b_on',0,'a_thrower',root->'a_members'->0->>'id','b_thrower',root->'b_members'->0->>'id');
 insert into repair_state values('proposal',proposal);
 r:=public.competition_request_repair(e,t,(root->>'id')::uuid,(root->>'version')::bigint,'winner','QA final reversal',proposal);case_id:=(r->>'id')::uuid;
 insert into repair_state values('case',to_jsonb(case_id));
 insert into qa values('Review lists both played dependent matches',r->>'impact_count'='2');
 r:=public.competition_request_repair(e,t,(root->>'id')::uuid,(root->>'version')::bigint,'winner','QA final reversal',proposal);
 insert into qa values('Exact request retry idempotent',r->>'id'=case_id::text and not(r->>'changed')::boolean);
 begin
  perform public.competition_review_repair(e,t,case_id,'apply','Self review');
  insert into qa values('Independent reviewer required',false);
 exception when insufficient_privilege then insert into qa values('Independent reviewer required',true);end;
end $$;
reset role;
do $$
declare r jsonb;
begin
 r:=app_private.process_rating_candidate();
 insert into qa values('Original draft candidate processed',r->>'status'='complete');
end $$;
set local role authenticated;
set local request.jwt.claim.sub='f0c2a000-0000-4000-8000-000000000005';
do $$
begin
 perform public.competition_review_repair('f0c2a000-0000-4000-8000-000000000201','f0c2a000-0000-4000-8000-000000000301',(select (v#>>'{}')::uuid from repair_state where k='case'),'apply','Cross org');
 insert into qa values('Unrelated national director denied',false);
exception when insufficient_privilege then insert into qa values('Unrelated national director denied',true);
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c2a000-0000-4000-8000-000000000002';
do $$
declare e uuid:='f0c2a000-0000-4000-8000-000000000201';t uuid:='f0c2a000-0000-4000-8000-000000000301';c uuid;r jsonb;root jsonb;old_final uuid;new_final uuid;rev bigint;
begin
 c:=(select (v#>>'{}')::uuid from repair_state where k='case');
 root:=(select v from repair_state where k='match1');
 old_final:=(select (v->>'id')::uuid from repair_state where k='match2');
 r:=public.competition_repair_workspace(e,t);
 insert into qa values('Other reviewer sees approval action',r->'cases'->0->>'can_review'='true');
 r:=public.competition_review_repair(e,t,c,'apply','Verified QA score sheet');
 insert into qa values('Approved replacement count',r->>'status'='applied' and r->>'replacement_count'='2');
 insert into qa values('Tournament reopened and paused',(select status='live' and frozen from public.tournaments where id=t));
 insert into qa values('Corrected root final',exists(select 1 from public.matches where id=(root->>'id')::uuid and a_score=0 and b_score=12 and status='final'));
 r:=public.competition_bracket(e,t);
 insert into qa values('Graph remains same size; retired matches hidden',jsonb_array_length(r->'matches')=3 and not exists(select 1 from jsonb_array_elements(r->'matches')x where x->>'id'=old_final::text));
 select id into new_final from public.matches where tournament_id=t and bracket_side='F' and bracket_round=1 and status='ready';
 insert into qa values('Replacement final ready with swapped slots',exists(select 1 from public.matches f join public.matches w on w.id=(root->>'id')::uuid where f.id=new_final and f.a_entry_id=w.b_entry_id and f.b_entry_id=w.a_entry_id));
 insert into qa values('Reset final pending',exists(select 1 from public.matches where tournament_id=t and bracket_side='F' and bracket_round=2 and status='pending'));
 insert into repair_state values('replacement',to_jsonb(new_final));
 r:=public.competition_repair_workspace(e,t);
 insert into qa values('Reviewed case visible with replacement count',r->'cases'->0->>'status'='applied' and r->'cases'->0->>'replaced_matches'='2');
 r:=public.competition_request_repair(e,t,new_final,(select version from public.matches where id=new_final),'roster','Reported wrong player',null);
 c:=(r->>'id')::uuid;
 insert into repair_state values('roster',to_jsonb(c));
 select revision into rev from public.tournaments where id=t;
 begin
  perform public.competition_director_control(e,t,'resume_tournament',null,rev,'Premature resume',null);
  insert into qa values('Pending roster dispute blocks resume',false);
 exception when invalid_parameter_value then insert into qa values('Pending roster dispute blocks resume',true);end;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c2a000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c2a000-0000-4000-8000-000000000201';t uuid:='f0c2a000-0000-4000-8000-000000000301';c uuid;r jsonb; m jsonb;board uuid;rev bigint;
begin
 c:=(select (v#>>'{}')::uuid from repair_state where k='roster');
 begin
  perform public.competition_review_repair(e,t,c,'apply','Invalid roster apply');
  insert into qa values('Wrong roster cannot auto-transfer scores',false);
 exception when invalid_parameter_value then insert into qa values('Wrong roster cannot auto-transfer scores',true);end;
 r:=public.competition_review_repair(e,t,c,'manual_review','Manual investigation required');
 insert into qa values('Roster case separately referred',r->>'status'='manual_review');
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA confirms replay',null);
 board:=(select (v#>>'{}')::uuid from repair_state where k='board');
 m:=public.competition_board_floor(e)->'ready'->0;
 r:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);
 insert into qa values('Replacement assigned',r->'match'->>'id'=(select v#>>'{}' from repair_state where k='replacement'));
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare r jsonb;m jsonb;key uuid;code uuid;share uuid;old jsonb;t uuid:='f0c2a000-0000-4000-8000-000000000301';a uuid;b uuid;
begin
 code:=(select (v#>>'{}')::uuid from repair_state where k='pair');
 share:=(select (v#>>'{}')::uuid from repair_state where k='share');
 r:=public.competition_tablet_pair(code);key:=(r->>'session_key')::uuid;
 m:=public.competition_tablet_read(key)->'match';
 insert into qa values('Independent paired tablet sees replacement',m->>'id'=(select v#>>'{}' from repair_state where k='replacement'));
 old:=(select v from repair_state where k='match2');
 begin
  perform public.competition_tablet_round(key,(old->>'id')::uuid,gen_random_uuid(),(old->>'version')::bigint,1,(old->'a_members'->0->>'id')::uuid,(old->'b_members'->0->>'id')::uuid,4,0,0,0);
  insert into qa values('Fresh request to retired match denied',false);
 exception when insufficient_privilege or invalid_parameter_value or serialization_failure then insert into qa values('Fresh request to retired match denied',true);end;
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 r:=public.competition_tablet_round(key,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,4,0,0,0);
 insert into qa values('Tablet replay saves new result and final',r->'match'->>'status'='final' and r->'match'->>'score_a'='12');
 r:=public.competition_spectator_read(share,t);
 insert into qa values('Spectator sees corrected active graph only',exists(select 1 from jsonb_array_elements(r->'matches')x where x->>'id'=m->>'id' and x->>'score_a'='12') and not exists(select 1 from jsonb_array_elements(r->'matches')x where x->>'id'=old->>'id'));
end $$;
reset role;
do $$
declare t uuid:='f0c2a000-0000-4000-8000-000000000301';c uuid;root uuid;
begin
 c:=(select (v#>>'{}')::uuid from repair_state where k='case');
 root:=(select (v->>'id')::uuid from repair_state where k='match1');
 insert into qa values('Raw original ledger and replay retained',(select count(*)=4 from public.match_rounds where tournament_id=t));
 insert into qa values('Archived original downstream matches and edges',(select count(*)=2 and bool_and(jsonb_array_length(old_edges)>0) from app_private.competition_repair_retired_matches where repair_id=c));
 insert into qa values('Old match IDs remain void and detached',(select count(*)=2 and bool_and(status='void' and board_id is null and bracket_side is null) from public.matches where retired_by_repair=c));
 insert into qa values('Original corrected root raw round unchanged',(select a_in=4 and b_in=0 from public.match_rounds where match_id=root and round_number=1));
 insert into qa values('Effective corrected round stored',(select a_in=0 and b_in=4 from app_private.effective_match_rounds where match_id=root and round_number=1));
 insert into qa values('Tournament completes again',(select status='completed' from public.tournaments where id=t));
 insert into qa values('Draft candidate chain marked stale',(select status='stale' from app_private.rating_candidate_jobs where tournament_id=t));
end $$;
set local role authenticated;
set local request.jwt.claim.sub='f0c2a000-0000-4000-8000-000000000003';
insert into qa values('Player statistics exclude retired rounds',(public.my_staging_competition_stats()->0->>'games')::integer=2);
reset role;
select name,passed from qa order by name;
do $$ begin
 if exists(select 1 from qa where passed is distinct from true) or not exists(select 1 from qa) then
  raise exception 'Database regression failed: %',(select string_agg(name,', ') from qa where passed is distinct from true);
 end if;
end $$;
rollback;
