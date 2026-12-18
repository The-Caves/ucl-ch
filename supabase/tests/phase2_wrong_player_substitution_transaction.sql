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
insert into app_private.director_appointments(user_id,role,state_code) values('f0c2b000-0000-4000-8000-000000000001','local','NC'),('f0c2b000-0000-4000-8000-000000000002','national',null),('f0c2b000-0000-4000-8000-000000000012','national',null);
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
values('f0c2b000-0000-4000-8000-000000000201','f0c2b000-0000-4000-8000-000000000101','Substitution QA Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
values
('f0c2b000-0000-4000-8000-000000000301','f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000201','Singles Bye QA','singles','double','manual',1),
('f0c2b000-0000-4000-8000-000000000302','f0c2b000-0000-4000-8000-000000000101','f0c2b000-0000-4000-8000-000000000201','Doubles Correction QA','fixed_doubles','single','manual',2),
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
 for n in 301..303 loop
  t:=('f0c2b000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  if n=301 then
   select bye_winner_entry_id into entry from public.matches where tournament_id=t and bracket_resolution='bye' and bracket_side='W' and bracket_round=1;
  elsif n=303 then
   select x.id into entry from public.tournament_entries x where tournament_id=t and status='checked_in' and (select count(*) from public.entry_members em where em.entry_id=x.id and em.active)=1;
  else
   select id into entry from public.tournament_entries where tournament_id=t and status='checked_in' order by seed limit 1;
  end if;
  select participant_id into outgoing from public.entry_members where entry_id=entry and active order by slot limit 1;
  select revision into rev from public.tournaments where id=t;
  begin
   perform public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'QA unpaused');
   insert into qa values(n||' must pause before roster correction',false);
  exception when invalid_parameter_value then insert into qa values(n||' must pause before roster correction',true);end;
  perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause',null);
  select revision into rev from public.tournaments where id=t;
  r:=public.competition_repair_workspace(e,t);
  insert into qa values(n||' local correction available before play',r->>'substitution_supported'='true' and r->>'local_direct'='true');
  r:=public.competition_substitution_candidates(e,t,'Substitution QA');
  insert into qa values(n||' eligible directory excludes unconfirmed and protected data',exists(select 1 from jsonb_array_elements(r) j where j->>'id'=replacement::text) and not exists(select 1 from jsonb_array_elements(r) j where j->>'id'='f0c2b000-0000-4000-8000-000000000011') and not (r::text like '%email%' or r::text like '%phone%'));
  begin
   perform public.competition_request_substitution(e,t,rev-1,entry,outgoing,replacement,'QA stale version');
   insert into qa values(n||' stale revision denied',false);
  exception when serialization_failure then insert into qa values(n||' stale revision denied',true);end;
  r:=public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'Correct wrongly registered identity');c:=(r->>'id')::uuid;
  insert into st values(n||'case',to_jsonb(c)),(n||'entry',to_jsonb(entry)),(n||'outgoing',to_jsonb(outgoing));
  r:=public.competition_request_substitution(e,t,rev,entry,outgoing,replacement,'Correct wrongly registered identity');
  insert into qa values(n||' preview retry idempotent',r->>'id'=c::text and r->>'changed'='false');
  r:=public.competition_repair_workspace(e,t);
  insert into qa values(n||' requesting local director can apply',r->'cases'->0->>'mine'='true' and r->'cases'->0->>'can_review'='true');
  begin
   perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA premature resume',null);
   insert into qa values(n||' pending correction blocks resume',false);
  exception when invalid_parameter_value then insert into qa values(n||' pending correction blocks resume',true);end;
  r:=public.competition_apply_substitution(e,t,c,'QA confirms correct pre-start registration');
  entry:=(r->>'replacement_entry_id')::uuid;
  insert into st values(n||'new_entry',to_jsonb(entry));
  insert into qa values(n||' roster correction applied before play',r->>'status'='applied' and (select status='ready' and frozen from public.tournaments where id=t));
  insert into qa values(n||' new entry checked in, original inactive',(select status='checked_in' and seed is not null from public.tournament_entries where id=entry) and not exists(select 1 from public.entry_members where entry_id=(select (v#>>'{}')::uuid from st where k=n||'entry') and active));
  insert into qa values(n||' no bag history transferred',not exists(select 1 from public.match_rounds where tournament_id=t));
 end loop;
 -- A ready-match forfeit also locks the tournament even without any board assignment.
 t:='f0c2b000-0000-4000-8000-000000000301';
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'Resume singles',null);
 select x into m from jsonb_array_elements(public.competition_board_floor(e)->'ready') x where x->>'tournament_id'=t::text;
 perform public.competition_director_control(e,t,'forfeit',(m->>'id')::uuid,(m->>'version')::bigint,'QA pre-assignment forfeit','a');
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'Pause after forfeit',null);
 select revision into rev from public.tournaments where id=t;
 entry:=(select (v#>>'{}')::uuid from st where k='301new_entry');
 select participant_id into outgoing from public.entry_members where entry_id=entry and active;
 begin
  perform public.competition_request_substitution(e,t,rev,entry,outgoing,'f0c2b000-0000-4000-8000-000000000009','QA forbidden following forfeit');
  insert into qa values('Forfeit locks whole roster before board assignment',false);
 exception when invalid_parameter_value then insert into qa values('Forfeit locks whole roster before board assignment',true);end;
 t:='f0c2b000-0000-4000-8000-000000000302';
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'Resume corrected bracket',null);
 select x into m from jsonb_array_elements(public.competition_board_floor(e)->'ready') x where x->>'tournament_id'=t::text;
 m:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint)->'match';
 select a_entry_id into entry from public.matches where id=(m->>'id')::uuid;
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'Pause at first board assignment',null);
 select revision into rev from public.tournaments where id=t;
 r:=public.competition_repair_workspace(e,t);
 insert into qa values('Roster locked before first scored bag',r->>'substitution_supported'='false' and r->>'substitution_locked'='true' and jsonb_array_length(r->'substitution_entries')=0);
 begin
  perform public.competition_request_substitution(e,t,rev,entry,a,'f0c2b000-0000-4000-8000-000000000009','QA forbidden after assignment');
  insert into qa values('Cannot replace anyone after assignment even frozen',false);
 exception when invalid_parameter_value then insert into qa values('Cannot replace anyone after assignment even frozen',true);end;
 begin
  perform public.competition_substitution_candidates(e,t,'Substitution QA');
  insert into qa values('No replacement lookup once started',false);
 exception when invalid_parameter_value then insert into qa values('No replacement lookup once started',true);end;
 begin
  perform public.competition_apply_substitution(e,t,(select (v#>>'{}')::uuid from st where k='302case'),'Cannot reapply');
  insert into qa values('Cannot apply replacement once started',false);
 exception when invalid_parameter_value then insert into qa values('Cannot apply replacement once started',true);end;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resume',null);
 m:=public.competition_board_floor(e)->'boards'->0->'match';
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,a,b,2,1,1,0)->'match';
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause scored tournament',null);
 select revision into rev from public.tournaments where id=t;
 begin
  perform public.competition_request_substitution(e,t,rev,entry,a,'f0c2b000-0000-4000-8000-000000000009','QA forbidden after scoring');
  insert into qa values('Cannot substitute after scored round',false);
 exception when invalid_parameter_value then insert into qa values('Cannot substitute after scored round',true);end;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resume',null);
 m:=public.competition_board_floor(e)->'boards'->0->'match';
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,2,(m->'a_members'->1->>'id')::uuid,(m->'b_members'->1->>'id')::uuid,4,0,0,0)->'match';
 insert into st values('match',m);
 insert into qa values('Scored doubles tournament completed',m->>'status'='final' and (select status='completed' from public.tournaments where id=t));
 select revision into rev from public.tournaments where id=t;
 begin
  perform public.competition_request_substitution(e,t,rev,entry,a,'f0c2b000-0000-4000-8000-000000000009','QA forbidden after completion');
  insert into qa values('Completed tournament cannot substitute',false);
 exception when invalid_parameter_value then insert into qa values('Completed tournament cannot substitute',true);end;
 -- Correct an earlier round, retaining the actual registered participants and original ledger.
 r:=public.competition_correct_recorded_round(e,(m->>'id')::uuid,(m->>'version')::bigint,1,'QA correct first round bags',a,b,3,0,1,0);
 m:=r->'match';
 insert into qa values('Earlier round correction updates score',m->>'score_a'='18' and m->>'status'='final');
 r:=public.competition_correct_throwing_ends(e,(m->>'id')::uuid,(m->>'version')::bigint,true,false,'QA misplaced throwing ends');
 m:=r->'match';
 insert into qa values('Throwing-end correction leaves team result intact',m->>'score_a'='18' and m->>'score_b'='0' and m->>'status'='final');
 insert into st values('corrected',m);
 begin
  perform public.competition_correct_recorded_round(e,(m->>'id')::uuid,(m->>'version')::bigint,1,'QA non-member forbidden','f0c2b000-0000-4000-8000-000000000009',b,3,0,1,0);
  insert into qa values('An outside player cannot receive bags',false);
 exception when invalid_parameter_value then insert into qa values('An outside player cannot receive bags',true);end;
end $$;
reset role;
do $$
declare mid uuid:=(select (v->>'id')::uuid from st where k='match');
begin
 insert into qa values('Original recorded rounds remain immutable',(select count(*)=2 and max(a_in) filter(where round_number=1)=2 from public.match_rounds where match_id=mid));
 insert into qa values('Effective earlier score correction recorded',(select a_in=3 from app_private.effective_match_rounds where match_id=mid and round_number=1));
 insert into qa values('Effective thrower corrected to actual partner',(select x.a_thrower_id<>r.a_thrower_id from app_private.effective_match_rounds x join public.match_rounds r on r.match_id=x.match_id and r.round_number=x.round_number where x.match_id=mid and x.round_number=1));
 insert into qa values('Projected facts still only include registered four players',(select count(*)=4 and sum(bag_points)=24 from app_private.match_player_facts where match_id=mid));
 insert into qa values('Same local director audit retained',(select count(*)=3 from app_private.competition_repair_cases where requested_by=reviewed_by and status='applied' and organization_id='f0c2b000-0000-4000-8000-000000000101'));
 insert into qa values('Pre-start original seed preserved',(select count(*)=3 from app_private.competition_substitution_cases s join public.tournament_entries n on n.id=s.replacement_entry_id where n.seed=(s.entry_snapshot->>'seed')::int and n.organization_id='f0c2b000-0000-4000-8000-000000000101'));
 insert into qa values('No official ratings fabricated',(select count(*)=0 from app_private.player_rating_snapshots));
 insert into qa values('Private proposal table not readable',not has_table_privilege('authenticated','app_private.competition_substitution_cases','select'));
 insert into qa values('Anonymous correction denied',not has_function_privilege('anon','public.competition_correct_throwing_ends(uuid,uuid,bigint,boolean,boolean,text)','execute'));
end $$;
set local role authenticated;
set local request.jwt.claim.sub='f0c2b000-0000-4000-8000-000000000012';
do $$ begin
 perform public.competition_apply_substitution('f0c2b000-0000-4000-8000-000000000201','f0c2b000-0000-4000-8000-000000000301',(select (v#>>'{}')::uuid from st where k='301case'),'Cross tenant');
 insert into qa values('Unrelated director denied',false);
exception when insufficient_privilege then insert into qa values('Unrelated director denied',true);end $$;
reset role;
select name,passed from qa order by name;
do $$ begin
 if exists(select 1 from qa where passed is distinct from true) or not exists(select 1 from qa) then
  raise exception 'Database regression failed: %',(select string_agg(name,', ') from qa where passed is distinct from true);
 end if;
end $$;
rollback;
