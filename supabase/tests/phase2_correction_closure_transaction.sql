-- Real staging transaction; all identities, matches, histories and audits roll back.
begin;
create temporary table qa(name text primary key,passed boolean not null);
create temporary table st(k text primary key,v jsonb);
grant select,insert on qa to anon,authenticated;
grant select,insert,update on st to anon,authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c2d000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-closure-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Closure QA '||n),now() from generate_series(1,7)n;
update public.profiles set display_name='Closure QA '||right(id::text,2) where id::text like 'f0c2d000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values('f0c2d000-0000-4000-8000-000000000101','Closure QA Org','f0c2d000-0000-4000-8000-000000000001');
insert into app_private.director_appointments(user_id,role,state_code) values('f0c2d000-0000-4000-8000-000000000001','local','NC'),('f0c2d000-0000-4000-8000-000000000007','national',null);
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
('f0c2d000-0000-4000-8000-000000000201','f0c2d000-0000-4000-8000-000000000101','Closure QA Event','NC','local',now()+interval '1 day','scheduled'),
('f0c2d000-0000-4000-8000-000000000202','f0c2d000-0000-4000-8000-000000000101','Rounders QA Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit,qualification_rounds,pairing_method)
values
('f0c2d000-0000-4000-8000-000000000301','f0c2d000-0000-4000-8000-000000000101','f0c2d000-0000-4000-8000-000000000201','Closure QA','singles','double','manual',30,null,null),
('f0c2d000-0000-4000-8000-000000000302','f0c2d000-0000-4000-8000-000000000101','f0c2d000-0000-4000-8000-000000000202','Rounders QA','singles_swap','single','qualification',1,2,'top_bottom_random');
set local role authenticated;
set local request.jwt.claim.sub='f0c2d000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c2d000-0000-4000-8000-000000000201';t uuid:='f0c2d000-0000-4000-8000-000000000301';
 r jsonb; m jsonb;root jsonb;h jsonb; a uuid;b uuid;board uuid; c uuid;rev bigint;final_match uuid;
begin
 for i in 2..3 loop
  r:=public.competition_registration_write(e,t,'register',('f0c2d000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);perform public.competition_generate_bracket(e,t);
 select revision into rev from public.events where id=e;
 begin
  perform public.competition_event_lifecycle(e,rev,'close','QA premature close');
  insert into qa values('Cannot close unfinished event',false);
 exception when invalid_parameter_value then insert into qa values('Cannot close unfinished event',true);end;
 -- A forfeit before any board assignment is play activity. Undo must not unlock the roster.
 m:=public.competition_board_floor(e)->'ready'->0;
 perform public.competition_director_control(e,t,'forfeit',(m->>'id')::uuid,(m->>'version')::bigint,'QA first unassigned forfeit','a');
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause before undo',null);
 select x into root from jsonb_array_elements(public.competition_repair_workspace(e,t)->'matches')x where x->>'id'=m->>'id';
 r:=public.competition_request_forfeit_repair(e,t,(root->>'id')::uuid,(root->>'version')::bigint,'resume','QA undo unassigned forfeit');
 perform public.competition_review_repair(e,t,(r->>'id')::uuid,'apply','QA confirmed undo');
 r:=public.competition_repair_workspace(e,t);
 insert into qa values('Undo of first forfeit cannot reopen tournament roster',r->>'substitution_locked'='true' and r->>'substitution_supported'='false' and r->>'tournament_status'='live');
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resume initial match',null);
 board:=(public.competition_board_command(e,'add',null,null,null,'Closure Board')->>'id')::uuid;
 perform public.competition_board_command(e,'pair',board);
 m:=public.competition_board_floor(e)->'ready'->0;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,0,0,0,0)->'match';
 perform public.competition_director_control(e,t,'forfeit',(m->>'id')::uuid,(m->>'version')::bigint,'QA erroneous root forfeit','a');
 select x into root from jsonb_array_elements(public.competition_repair_workspace(e,t)->'matches')x where x->>'id'=m->>'id';
 insert into st values('root',root);
 m:=public.competition_board_floor(e)->'ready'->0;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,(m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,0,0,0,0)->'match';
 final_match:=(m->>'id')::uuid;
 insert into st values('original_final',m);
 perform public.competition_director_control(e,t,'forfeit',final_match,(m->>'version')::bigint,'QA dependent final forfeit','a');
 insert into qa values('Original tournament completed',(select status='completed' from public.tournaments where id=t));
 r:=public.competition_request_forfeit_repair(e,t,(root->>'id')::uuid,(root->>'version')::bigint,'resume','QA improperly recorded forfeit');c:=(r->>'id')::uuid;
 insert into qa values('Forfeit preview names both dependent nodes',r->>'impact_count'='2');
 r:=public.competition_review_repair(e,t,c,'apply','QA verify original score sheet');
 insert into qa values('Local requester applies reviewed repair',r->>'status'='applied' and r->>'replacement_count'='2');
 insert into qa values('Root returns ready with real original round',(select status='ready' and forfeit_winner_entry_id is null and next_round=2 and a_score=0 and b_score=0 from public.matches where id=(root->>'id')::uuid));
 insert into qa values('Old played dependent void and detached',(select retired_by_repair=c and status='void' and next_round=2 from public.matches where id=final_match));
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'Resume real game',null);
 m:=public.competition_board_floor(e)->'ready'->0;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 insert into qa values('Original match and ledger resume',(m->>'id')=(root->>'id') and m->>'next_round'='2');
 for i in 2..30 loop
  m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,i,a,b,0,case when i=30 then 1 else 0 end,0,0)->'match';
 end loop;
 insert into st values('long_match',m);
 insert into qa values('Thirty round match completed',m->>'status'='final' and m->>'score_a'='1');
 h:=public.competition_match_history(e,t,(m->>'id')::uuid,0);
 insert into qa values('History newest page bounded to 25',h->>'count'='30' and jsonb_array_length(h->'match'->'rounds')=25 and h->'match'->'rounds'->0->>'round_number'='6');
 h:=public.competition_match_history(e,t,(m->>'id')::uuid,25);
 insert into qa values('History includes earliest rounds',jsonb_array_length(h->'match'->'rounds')=5 and h->'match'->'rounds'->0->>'round_number'='1');
 h:=public.competition_match_history(e,t,final_match,0);
 insert into qa values('Retired dependent history readable but not writable',h->>'archived'='true' and h->>'can_correct'='false' and h->>'count'='1');
 m:=public.competition_board_floor(e)->'ready'->0;
 perform public.competition_director_control(e,t,'forfeit',(m->>'id')::uuid,(m->>'version')::bigint,'QA completed final','a');
 select revision into rev from public.events where id=e;
 r:=public.competition_event_lifecycle(e,rev,'close','All tournaments done');
 insert into qa values('Event closes only after all tournaments finalize',r->>'status'='completed');
 root:=(select v from st where k='long_match');
 h:=public.competition_match_history(e,t,(root->>'id')::uuid,25);
 insert into qa values('Closed event history read-only',h->>'can_correct'='false');
 begin
  perform public.competition_correct_recorded_round(e,(root->>'id')::uuid,(root->>'version')::bigint,1,'Closed event must reopen',a,b,0,1,0,0);
  insert into qa values('Closed event rejects corrections',false);
 exception when invalid_parameter_value then insert into qa values('Closed event rejects corrections',true);end;
 r:=public.competition_event_lifecycle(e,(r->>'revision')::bigint,'reopen','Audited correction');
 insert into qa values('Reopen is live not registration',r->>'status'='live' and (select status='completed' from public.tournaments where id=t));
 r:=public.competition_correct_recorded_round(e,(root->>'id')::uuid,(root->>'version')::bigint,1,'QA correct oldest round',a,b,0,1,0,0);
 root:=r->'match';
 insert into qa values('Older round correction updates final score',root->>'score_a'='2' and root->>'status'='final');
 h:=public.competition_match_history(e,t,(root->>'id')::uuid,25);
 insert into qa values('History retains original and corrected bag counts',h->'match'->'rounds'->0->>'a_on'='1' and h->'match'->'rounds'->0->'original'->>'a_on'='0');
 select x into m from jsonb_array_elements(public.competition_repair_workspace(e,t)->'matches')x where x->>'side'='F' and x->>'forfeit_winner'='a';
 r:=public.competition_request_forfeit_repair(e,t,(m->>'id')::uuid,(m->>'version')::bigint,'reverse_winner','Wrong forfeit winner');
 r:=public.competition_review_repair(e,t,(r->>'id')::uuid,'apply','Verify actual winner');
 insert into qa values('Wrong final forfeit winner reversed without fake score',exists(select 1 from public.matches where id=(m->>'id')::uuid and forfeit_winner_entry_id=b_entry_id and a_score=0 and b_score=0 and next_round=1));
 insert into qa values('Corrected forfeit produces championship reset',exists(select 1 from public.matches where tournament_id=t and bracket_side='F' and bracket_round=2 and status='ready'));
 r:=public.competition_request_repair(e,t,(root->>'id')::uuid,(root->>'version')::bigint,'winner','Earlier round winner repair',
 jsonb_build_object('round_number',1,'a_in',0,'a_on',0,'b_in',4,'b_on',0,'a_thrower',a,'b_thrower',b));
 c:=(r->>'id')::uuid;
 insert into qa values('Earlier winner reversal previews dependent closure',r->>'impact_count'='2');
 r:=public.competition_review_repair(e,t,c,'apply','QA confirmed earlier round winner');
 insert into qa values('Older round reversal safely rebuilds bracket',r->>'status'='applied' and exists(select 1 from public.matches where id=(root->>'id')::uuid and status='final' and a_score=1 and b_score=12));
end $$;
do $$
declare e uuid:='f0c2d000-0000-4000-8000-000000000202';t uuid:='f0c2d000-0000-4000-8000-000000000302';r jsonb;m jsonb;root jsonb; f jsonb;old_stats jsonb;new_stats jsonb;board uuid;a uuid;b uuid;rev bigint;
begin
 for i in 2..5 loop
  r:=public.competition_registration_write(e,t,'register',('f0c2d000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 perform public.competition_rounders_start(e,t,'record',2,'top_bottom_random');
 board:=(public.competition_board_command(e,'add',null,null,null,'Rounders Board')->>'id')::uuid;
 for i in 1..4 loop
  m:=public.competition_board_floor(e)->'ready'->0;
  m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
  a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
  if i=4 then
   m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,0,1,0,1)->'match';
   perform public.competition_director_control(e,t,'forfeit',(m->>'id')::uuid,(m->>'version')::bigint,'QA rounder forfeit','a');
   f:=public.competition_match_history(e,t,(m->>'id')::uuid,0)->'match';
  else
   m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,4,0,0,0)->'match';
  end if;
  if i=1 then root:=m;end if;
 end loop;
 r:=public.competition_rounders_finish(e,t);
 insert into qa values('Rounders qualification generated',r->>'status'='generated');
 old_stats:=public.competition_rounders_read(e,t)->'standings';
 insert into st values('old_standings',old_stats);
 select revision into rev from public.tournaments where id=t;
 a:=(root->'a_members'->0->>'id')::uuid;b:=(root->'b_members'->0->>'id')::uuid;
 begin
  perform public.competition_correct_recorded_round(e,(root->>'id')::uuid,(root->>'version')::bigint,1,'Must pause locked qualification',a,b,0,0,4,0);
  insert into qa values('Unpaused locked qualification denied',false);
 exception when invalid_parameter_value then insert into qa values('Unpaused locked qualification denied',true);end;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause unplayed bracket',null);
 r:=public.competition_correct_recorded_round(e,(root->>'id')::uuid,(root->>'version')::bigint,1,'Correct actual Rounders winner',a,b,0,0,4,0);
 root:=r->'match';
 new_stats:=public.competition_rounders_read(e,t)->'standings';
 insert into qa values('Locked Rounders correction changes real standings',new_stats<>old_stats and root->>'score_b'='12');
 insert into qa values('Every original competitor remains exactly once in new elimination seed roster',(select count(*)=4 and count(distinct participant_id)=4 from public.entry_members where tournament_id=t and rounder_round=0 and active));
 insert into qa values('Unplayed elimination stays frozen and ready',(select status='ready' and frozen from public.tournaments where id=t));
 insert into qa values('No elimination round or bag fabricated',not exists(select 1 from public.match_rounds r join public.matches m on m.id=r.match_id where m.tournament_id=t and m.rounder_round=0));
 r:=public.competition_correct_rounder_forfeit(e,(f->>'id')::uuid,(f->>'version')::bigint,'reverse_winner','QA wrong Rounders forfeit winner');
 insert into qa values('Corrected locked Rounders forfeit retains raw points',r->'match'->>'forfeit_winner'='b' and r->'match'->>'score_a'='0' and r->'match'->>'score_b'='0');
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA release corrected bracket',null);
 m:=public.competition_board_floor(e)->'ready'->0;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause after elimination starts',null);
 begin
  perform public.competition_correct_recorded_round(e,(root->>'id')::uuid,(root->>'version')::bigint,1,'Cannot change started elimination teams',a,b,4,0,0,0);
  insert into qa values('Locked Rounders reseeding denied after elimination assignment',false);
 exception when invalid_parameter_value then insert into qa values('Locked Rounders reseeding denied after elimination assignment',true);end;
 insert into st values('rounder_root',root);
end $$;
reset role;
do $$
declare root uuid:=(select (v->>'id')::uuid from st where k='long_match');t uuid:='f0c2d000-0000-4000-8000-000000000302';
begin
 insert into qa values('Original 30 rounds remain immutable',(select count(*)=30 and max(a_on) filter(where round_number=1)=0 from public.match_rounds where match_id=root));
 insert into qa values('Event close revokes stale board session',(select count(*)=1 and bool_and(revoked_at is not null) from app_private.board_sessions where event_id='f0c2d000-0000-4000-8000-000000000201'));
 insert into qa values('Both Rounders reseed before-and-after audit snapshots retained',(select count(*)=2 and bool_and(details ? 'before' and details ? 'after') from app_private.authorization_audit where organization_id='f0c2d000-0000-4000-8000-000000000101' and action='competition_rounders_recalculated'));
 insert into qa values('Rounders original raw winner retained',(select a_in=4 and b_in=0 from public.match_rounds where match_id=(select (v->>'id')::uuid from st where k='rounder_root') and round_number=1));
 insert into qa values('Rounder seed roster matches original four registered players',not exists(select participant_id from app_private.tournament_player_registrations where tournament_id=t and status='checked_in' except select participant_id from public.entry_members where tournament_id=t and rounder_round=0 and active));
 insert into qa values('No official rating facts created',(select count(*)=0 from app_private.player_rating_snapshots));
 insert into qa values('Anonymous cannot call director history or lifecycle',not has_function_privilege('anon','public.competition_match_history(uuid,uuid,uuid,int)','execute') and not has_function_privilege('anon','public.competition_event_lifecycle(uuid,bigint,text,text)','execute'));
end $$;
set local role authenticated;
set local request.jwt.claim.sub='f0c2d000-0000-4000-8000-000000000007';
do $$ begin
 perform public.competition_match_history('f0c2d000-0000-4000-8000-000000000201','f0c2d000-0000-4000-8000-000000000301',(select (v->>'id')::uuid from st where k='long_match'),0);
 insert into qa values('Cross-organization history denied',false);
exception when insufficient_privilege then insert into qa values('Cross-organization history denied',true);end $$;
reset role;
select name,passed from qa order by name;
do $$ begin
 if exists(select 1 from qa where passed is distinct from true) or not exists(select 1 from qa) then
  raise exception 'Database regression failed: %',(select string_agg(name,', ') from qa where passed is distinct from true);
 end if;
end $$;
rollback;
