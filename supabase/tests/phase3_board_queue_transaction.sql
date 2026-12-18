-- Rollback-only staged integration: actual tournament setup, score receipts,
-- event-scoped queue, director writes and independently paired board sessions.
begin;
create temporary table qa(name text primary key,passed boolean not null);
create temporary table st(k text primary key,v jsonb);
grant select,insert on qa to anon,authenticated;
grant select,insert,update on st to anon,authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c34000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-queue-qa-'||n||'@example.invalid',
 jsonb_build_object('display_name','Queue QA '||lpad(n::text,2,'0')),now() from generate_series(1,16)n;
update public.profiles set display_name='Queue QA '||right(id::text,2),discoverable=false where id::text like 'f0c34000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
('f0c34000-0000-4000-8000-000000000101','Queue QA Org','f0c34000-0000-4000-8000-000000000001'),
('f0c34000-0000-4000-8000-000000000102','Other Queue QA Org','f0c34000-0000-4000-8000-000000000016');
insert into app_private.director_appointments(user_id,role,state_code) values
('f0c34000-0000-4000-8000-000000000001','local','NC'),
('f0c34000-0000-4000-8000-000000000016','local','SC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
('f0c34000-0000-4000-8000-000000000201','f0c34000-0000-4000-8000-000000000101','Queue QA Event','NC','local',now()+interval '1 day','scheduled'),
('f0c34000-0000-4000-8000-000000000202','f0c34000-0000-4000-8000-000000000102','Other Queue QA Event','SC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,qualification_rounds,pairing_method,round_limit)
select ('f0c34000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,
 case n when 301 then 'QA Elimination A' when 302 then 'QA Overlap B' when 303 then 'QA Separate C' else 'QA Rounders D' end,
 case when n=304 then 'singles_swap' else 'singles' end,case when n=301 then 'double' else 'single' end,
 case when n=304 then 'qualification' else 'manual' end,case when n=304 then 2 end,case when n=304 then 'top_top' end,2
from generate_series(301,304)n join public.events e on e.id='f0c34000-0000-4000-8000-000000000201';
insert into public.event_boards(id,organization_id,event_id,board_number,label) values
('f0c34000-0000-4000-8000-000000000801','f0c34000-0000-4000-8000-000000000102','f0c34000-0000-4000-8000-000000000202',1,'Other Venue Board');
set local role authenticated;
set local request.jwt.claim.sub='f0c34000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c34000-0000-4000-8000-000000000201';t uuid;i int;n int;nums int[];r jsonb;q jsonb;m jsonb;b uuid;bid uuid;expected_version bigint;
begin
 for n in 301..304 loop
  t:=('f0c34000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  nums:=case n when 301 then array[2,3,4,5,6,7,8,9] when 302 then array[2,9] when 303 then array[10,11] else array[12,13,14,15] end;
  foreach i in array nums loop
   r:=public.competition_registration_write(e,t,'register',('f0c34000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
   perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
  end loop;
  if n=304 then perform public.competition_rounders_start(e,t,'record',1,'top_top');
  else
   r:=public.competition_seed_write(e,t,'prepare',null);perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
   perform public.competition_generate_bracket(e,t);
  end if;
 end loop;
 for i in 1..3 loop
  b:=(public.competition_board_command(e,'add',null,null,null,'Queue Board '||i)->>'id')::uuid;
  insert into st values('board'||i,to_jsonb(b));
  r:=public.competition_board_command(e,'pair',b);insert into st values('pair'||i,r->'pairing_code');
 end loop;
 q:=public.competition_board_floor(e);
 insert into qa values('Queue includes four brackets and exact ready count',q->>'queue_policy'='ucl-event-fair-wave-v1' and q->>'ready_count'='8' and q->>'held_count'='0' and jsonb_array_length(q->'tournament_queue')=4);
 insert into qa values('All initial queue matches ranked and dated',not exists(select 1 from jsonb_array_elements(q->'ready') x where x->>'ready_since' is null or x->>'queue_rank' is null));
 m:=q->'ready'->0;
 insert into qa values('First recommendation starts oldest eligible tournament',m->>'tournament_id'='f0c34000-0000-4000-8000-000000000301');
 b:=(select (v#>>'{}')::uuid from st where k='board1');
 expected_version:=(m->>'version')::bigint;
 r:=public.competition_assign_next(e,b,(m->>'id')::uuid,expected_version);m:=r->'match';
 insert into st values('first',m);
 insert into qa values('Recommendation assigned exact preview',m->>'status'='live' and (m->>'version')::bigint=expected_version+1);
 q:=public.competition_board_floor(e);
 insert into qa values('Overlapping bracket omitted from eligible list',not exists(select 1 from jsonb_array_elements(q->'ready') x where x->>'tournament_id'='f0c34000-0000-4000-8000-000000000302'));
 insert into qa values('Held matchup identifies busy board',exists(select 1 from jsonb_array_elements(q->'held') x where x->>'tournament_id'='f0c34000-0000-4000-8000-000000000302' and x->>'hold_code'='player_busy' and x->'busy_boards' ? 'Queue Board 1'));
 b:=(select (v#>>'{}')::uuid from st where k='board2');
 begin
  perform public.competition_assign_next(e,b,(m->>'id')::uuid,0);
  insert into qa values('Competing director stale recommendation rejected',false);
 exception when serialization_failure then insert into qa values('Competing director stale recommendation rejected',true);end;
 select x into m from jsonb_array_elements(q->'held') x where x->>'tournament_id'='f0c34000-0000-4000-8000-000000000302';
 begin
  perform public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint);
  insert into qa values('Manual assignment cannot bypass busy player',false);
 exception when invalid_parameter_value then insert into qa values('Manual assignment cannot bypass busy player',true);end;
 m:=q->'ready'->0;
 insert into qa values('Next recommendation rotates to untouched eligible tournament',m->>'tournament_id'='f0c34000-0000-4000-8000-000000000303');
 r:=public.competition_assign_next(e,b,(m->>'id')::uuid,(m->>'version')::bigint);
 insert into qa values('Separate bracket plays simultaneously',r->'match'->>'status'='live');
 q:=public.competition_board_floor(e);
 insert into qa values('Tournament summary counts active and held',
 exists(select 1 from jsonb_array_elements(q->'tournament_queue') x where x->>'id'='f0c34000-0000-4000-8000-000000000301' and x->>'active_count'='1' and x->>'ready_count'='3') and
 exists(select 1 from jsonb_array_elements(q->'tournament_queue') x where x->>'id'='f0c34000-0000-4000-8000-000000000302' and x->>'held_count'='1'));
 begin
  perform public.competition_board_floor('f0c34000-0000-4000-8000-000000000202');
  insert into qa values('Cross-tenant queue denied',false);
 exception when insufficient_privilege then insert into qa values('Cross-tenant queue denied',true);end;
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare i int;r jsonb;key uuid;m jsonb;a uuid;b uuid;rid uuid:=gen_random_uuid();
begin
 for i in 1..3 loop
  r:=public.competition_tablet_pair((select (v#>>'{}')::uuid from st where k='pair'||i));
  insert into st values('session'||i,r->'session_key');
 end loop;
 key:=(select (v#>>'{}')::uuid from st where k='session1');
 m:=public.competition_tablet_read(key)->'match';a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 r:=public.competition_tablet_round(key,(m->>'id')::uuid,rid,(m->>'version')::bigint,1,a,b,4,0,0,0);
 insert into st values('receipt_id',to_jsonb(rid)),('scored',r->'match');
 insert into qa values('Original physical tablet commits real first round',r->'match'->>'score_a'='12' and r->'match'->>'next_round'='2');
 begin
  perform public.competition_board_floor('f0c34000-0000-4000-8000-000000000201');
  insert into qa values('Anonymous cannot read director queue',false);
 exception when insufficient_privilege then insert into qa values('Anonymous cannot read director queue',true);end;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c34000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c34000-0000-4000-8000-000000000201';m jsonb;r jsonb;src uuid;dst uuid;occupied uuid;
begin
 select v into m from st where k='scored';
 src:=(select (v#>>'{}')::uuid from st where k='board1');dst:=(select (v#>>'{}')::uuid from st where k='board3');occupied:=(select (v#>>'{}')::uuid from st where k='board2');
 -- Release a partly scored independent match: resume must outrank new work.
 r:=public.competition_board_floor(e)->'boards'->1->'match';
 r:=public.competition_director_round(e,(r->>'id')::uuid,gen_random_uuid(),(r->>'version')::bigint,1,(r->'a_members'->0->>'id')::uuid,(r->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
 r:=public.competition_board_command(e,'release',occupied,(r->>'id')::uuid,(r->>'version')::bigint)->'match';
 insert into qa values('Released scored match is prioritized for resume',exists(select 1 from jsonb_array_elements(public.competition_board_floor(e)->'ready') x where x->>'id'=r->>'id' and x->>'queue_rank'='1' and x->>'resuming'='true' and x->>'score_a'='12' and x->>'next_round'='2'));
 r:=public.competition_board_command(e,'assign',occupied,(r->>'id')::uuid,(r->>'version')::bigint)->'match';
 insert into qa values('Manual resume preserves scored round and roster',r->>'score_a'='12' and r->>'next_round'='2' and r->>'status'='live');

 begin
  perform public.competition_move_board(e,src,occupied,(m->>'id')::uuid,(m->>'version')::bigint,'QA occupied destination');
  insert into qa values('Occupied destination rejected',false);
 exception when invalid_parameter_value then insert into qa values('Occupied destination rejected',true);end;
 begin
  perform public.competition_move_board(e,src,'f0c34000-0000-4000-8000-000000000801',(m->>'id')::uuid,(m->>'version')::bigint,'QA other event');
  insert into qa values('Cross-event board move rejected',false);
 exception when insufficient_privilege then insert into qa values('Cross-event board move rejected',true);end;
 begin
  perform public.competition_move_board(e,src,dst,(m->>'id')::uuid,0,'QA stale score');
  insert into qa values('Stale move after score rejected',false);
 exception when serialization_failure then insert into qa values('Stale move after score rejected',true);end;
 begin
  perform public.competition_move_board(e,src,dst,(m->>'id')::uuid,(m->>'version')::bigint,'');
  insert into qa values('Move requires audited reason',false);
 exception when invalid_parameter_value then insert into qa values('Move requires audited reason',true);end;
 m:=public.competition_board_command(e,'freeze',src,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 r:=public.competition_move_board(e,src,dst,(m->>'id')::uuid,(m->>'version')::bigint,'QA tablet low battery, move physical boards');
 insert into st values('moved',r->'match');
 insert into qa values('Move preserves id, score, next round, frozen status and increments version',r->'match'->>'id'=m->>'id' and r->'match'->>'score_a'='12' and r->'match'->>'next_round'='2' and r->'match'->>'frozen'='true' and (r->'match'->>'version')::bigint=(m->>'version')::bigint+1);
 r:=public.competition_board_floor(e);
 insert into qa values('Exactly one board owns moved match',r->'boards'->0->'match'='null'::jsonb and r->'boards'->2->'match'->>'id'=m->>'id' and r->'boards'->1->'match'->>'status'='live');
 insert into qa values('Busy hold follows competitor to new physical board',exists(select 1 from jsonb_array_elements(r->'held') x where x->>'hold_code'='player_busy' and x->'busy_boards' ? 'Queue Board 3'));
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare oldkey uuid;newkey uuid;m jsonb;r jsonb;a uuid;b uuid;old_version bigint;
begin
 oldkey:=(select (v#>>'{}')::uuid from st where k='session1');newkey:=(select (v#>>'{}')::uuid from st where k='session3');
 insert into qa values('Old tablet returns idle after move',public.competition_tablet_read(oldkey)->'match'='null'::jsonb);
 m:=public.competition_tablet_read(newkey)->'match';
 insert into qa values('Destination tablet receives original paused score',m->>'frozen'='true' and m->>'score_a'='12' and m->>'next_round'='2');
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 begin
  perform public.competition_tablet_round(newkey,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,2,a,b,4,0,0,0);
  insert into qa values('Moved paused match cannot score',false);
 exception when insufficient_privilege then insert into qa values('Moved paused match cannot score',true);end;
 select (v->>'version')::bigint into old_version from st where k='first';
 r:=public.competition_tablet_round(oldkey,(m->>'id')::uuid,(select (v#>>'{}')::uuid from st where k='receipt_id'),old_version,1,a,b,4,0,0,0);
 insert into qa values('Old physical tablet can recover exact original receipt without duplicate',r->>'changed'='false' and r->'match'->>'score_a'='12');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c34000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c34000-0000-4000-8000-000000000201';m jsonb;dst uuid;
begin
 select v into m from st where k='moved';dst:=(select (v#>>'{}')::uuid from st where k='board3');
 m:=public.competition_board_command(e,'unfreeze',dst,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 insert into st values('resumed',m);
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare oldkey uuid;newkey uuid;m jsonb;r jsonb;a uuid;b uuid;
begin
 oldkey:=(select (v#>>'{}')::uuid from st where k='session1');newkey:=(select (v#>>'{}')::uuid from st where k='session3');
 m:=public.competition_tablet_read(newkey)->'match';a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 begin
  perform public.competition_tablet_round(oldkey,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,2,a,b,4,0,0,0);
  insert into qa values('Old tablet cannot submit a fresh round after move',false);
 exception when insufficient_privilege then insert into qa values('Old tablet cannot submit a fresh round after move',true);end;
 r:=public.competition_tablet_round(newkey,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,2,a,b,4,0,0,0);
 insert into qa values('Destination tablet finishes original match exactly once',r->'match'->>'status'='final' and r->'match'->>'score_a'='24' and public.competition_tablet_read(newkey)->'match'='null'::jsonb);
end $$;
reset role;
insert into qa values('Original ledger retains both rounds and physical recording sessions',
 (select count(*)=2 and count(distinct recorded_by_board_session)=2 from public.match_rounds where match_id=(select (v->>'id')::uuid from st where k='scored')));
insert into qa values('Move audit has before, after, actor, reason and score retained',
 exists(select 1 from app_private.authorization_audit where action='competition_board_move' and actor_user_id='f0c34000-0000-4000-8000-000000000001' and details->>'reason'='QA tablet low battery, move physical boards'
 and details->'before'->>'board_label'='Queue Board 1' and details->'after'->>'board_label'='Queue Board 3'
 and details->'before'->>'score_a'=details->'after'->>'score_a' and details->'before'->>'next_round'=details->'after'->>'next_round'));
insert into qa values('Recommended dispatches separately audited',
 (select count(*)=2 from app_private.authorization_audit where action='competition_board_assign_recommended' and details->>'event_id'='f0c34000-0000-4000-8000-000000000201'));
-- Rollback-only synthetic future-ready Rounders row to independently exercise
-- a safety gate that ordinary scheduling normally never exposes.
update public.matches set status='ready',version=version+1 where tournament_id='f0c34000-0000-4000-8000-000000000304' and rounder_round=2 and match_number=3;
set local role authenticated;
set local request.jwt.claim.sub='f0c34000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c34000-0000-4000-8000-000000000201';ta uuid:='f0c34000-0000-4000-8000-000000000301';td uuid:='f0c34000-0000-4000-8000-000000000304';
 m jsonb;q jsonb;b uuid;a_throw uuid;b_throw uuid;rev bigint; i int;
begin
 b:=(select (v#>>'{}')::uuid from st where k='board1');
 q:=public.competition_board_floor(e);
 insert into qa values('Shared player hold lifted when prior match finalized',exists(select 1 from jsonb_array_elements(q->'ready') x where x->>'tournament_id'='f0c34000-0000-4000-8000-000000000302'));
 select x into m from jsonb_array_elements(q->'held') x where x->>'tournament_id'=td::text and x->>'rounder_round'='2';
 insert into qa values('Future Rounder held until earlier wave complete',coalesce(m->>'hold_code'='earlier_rounders',false));
 begin
  perform public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint);
  insert into qa values('Manual assignment cannot bypass Rounder wave',false);
 exception when invalid_parameter_value then insert into qa values('Manual assignment cannot bypass Rounder wave',true);end;
 select revision into rev from public.tournaments where id=td;
 perform public.competition_director_control(e,td,'freeze_tournament',null,rev,'QA pause Rounders',null);
 q:=public.competition_board_floor(e);
 insert into qa values('Paused tournament classified as held',exists(select 1 from jsonb_array_elements(q->'held') x where x->>'tournament_id'=td::text and x->>'hold_code'='tournament_paused') and not exists(select 1 from jsonb_array_elements(q->'ready') x where x->>'tournament_id'=td::text));
 select revision into rev from public.tournaments where id=td;
 perform public.competition_director_control(e,td,'resume_tournament',null,rev,'QA resume Rounders',null);
 -- Play only winners rounds one and two. The upper final becomes ready
 -- but the connected lower graph still needs to catch up.
 for i in 1..10 loop
  q:=public.competition_board_floor(e);
  select x into m from jsonb_array_elements(q->'ready') x where x->>'tournament_id'=ta::text and x->>'side'='W' and (x->>'bracket_round')::int<3 limit 1;
  exit when m is null;
  m:=public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
  a_throw:=(m->'a_members'->0->>'id')::uuid;b_throw:=(m->'b_members'->0->>'id')::uuid;
  for j in 1..2 loop
   m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,(m->>'next_round')::int,a_throw,b_throw,4,0,0,0)->'match';
  end loop;
 end loop;
 q:=public.competition_board_floor(e);
 select x into m from jsonb_array_elements(q->'held') x where x->>'tournament_id'=ta::text and x->>'side'='W' and x->>'bracket_round'='3';
 insert into qa values('Winners final held while lower bracket behind',coalesce(m->>'hold_code'='lower_bracket',false));
 begin
  perform public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint);
  insert into qa values('Manual assignment cannot bypass lower bracket pacing',false);
 exception when invalid_parameter_value then insert into qa values('Manual assignment cannot bypass lower bracket pacing',true);end;
 for i in 1..10 loop
  q:=public.competition_board_floor(e);
  select x into m from jsonb_array_elements(q->'ready') x where x->>'tournament_id'=ta::text and x->>'side'='L' and (x->>'bracket_round')::int<=2 limit 1;
  exit when m is null;
  m:=public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
  a_throw:=(m->'a_members'->0->>'id')::uuid;b_throw:=(m->'b_members'->0->>'id')::uuid;
  for j in 1..2 loop
   m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,(m->>'next_round')::int,a_throw,b_throw,4,0,0,0)->'match';
  end loop;
 end loop;
 q:=public.competition_board_floor(e);
 insert into qa values('Upper final eligible when lower bracket catches up',exists(select 1 from jsonb_array_elements(q->'ready') x where x->>'tournament_id'=ta::text and x->>'side'='W' and x->>'bracket_round'='3'));
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c34000-0000-4000-8000-000000000016';
do $$
declare e uuid:='f0c34000-0000-4000-8000-000000000201';
begin
 begin
  perform public.competition_assign_next(e,gen_random_uuid(),gen_random_uuid(),0);
  insert into qa values('Other director cannot assign recommendation',false);
 exception when insufficient_privilege then insert into qa values('Other director cannot assign recommendation',true);end;
 begin
  perform public.competition_move_board(e,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),0,'Denied QA cross organization');
  insert into qa values('Other director cannot move match',false);
 exception when insufficient_privilege then insert into qa values('Other director cannot move match',true);end;
end $$;
reset role;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from qa;
do $$begin if exists(select 1 from qa where not passed) then raise exception 'Phase 3 queue checks failed: %',(select string_agg(name,', ') from qa where not passed);end if;end$$;
rollback;
