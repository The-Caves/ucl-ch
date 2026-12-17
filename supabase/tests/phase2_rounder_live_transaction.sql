-- All accounts, tables' synthetic rows, tokens and scores roll back.
begin;
create temporary table live_qa(name text primary key,passed boolean not null);
grant select,insert on live_qa to anon,authenticated;
create temporary table qa_state(k text primary key,v jsonb);
grant select,insert,update on qa_state to anon,authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c28000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'ucl-live-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Live QA '||lpad(n::text,3,'0')),now()
from generate_series(1,10) n;
update public.profiles set display_name='Live QA '||right(id::text,3),discoverable=false where id::text like 'f0c28000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
 ('f0c28000-0000-4000-8000-000000000101','Live QA Org','f0c28000-0000-4000-8000-000000000001'),
 ('f0c28000-0000-4000-8000-000000000102','Other QA Org','f0c28000-0000-4000-8000-000000000010');
insert into app_private.director_appointments(user_id,role) values('f0c28000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
 ('f0c28000-0000-4000-8000-000000000201','f0c28000-0000-4000-8000-000000000101','Live QA Event','NC','local',now()+interval '1 day','scheduled'),
 ('f0c28000-0000-4000-8000-000000000202','f0c28000-0000-4000-8000-000000000102','Other QA Event','SC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,qualification_rounds,pairing_method,round_limit)
select ('f0c28000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,'Live QA '||n,
 case when n=301 then 'doubles_swap' when n=302 then 'singles_swap' else 'singles' end,'double',
 case when n in(301,302) then 'qualification' else 'manual' end,
 case when n in(301,302) then 3 end,case when n in(301,302) then 'top_top' end,2
from generate_series(301,303)n join public.events e on e.id='f0c28000-0000-4000-8000-000000000201';
set local role authenticated;
set local request.jwt.claim.sub='f0c28000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c28000-0000-4000-8000-000000000201';t uuid; p uuid;r jsonb; n int; i int; b uuid; m jsonb; plan uuid;
begin
 for n in 301..303 loop
  t:=('f0c28000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  for i in 2..case n when 301 then 8 when 302 then 6 else 3 end loop
   p:=('f0c28000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
   r:=public.competition_registration_write(e,t,'register',p);
   perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
  end loop;
  if n<>303 then
   r:=public.competition_rounders_start(e,t,case n when 301 then 'ppr' else 'record' end,2,case n when 301 then 'top_top' else 'top_bottom' end);
   insert into live_qa values('Rounders generated '||n,(r->>'match_count')::int=case n when 301 then 3 else 6 end);
   begin
    perform public.competition_rounders_finish(e,t);
    insert into live_qa values('Cannot skip rounders '||n,false);
   exception when invalid_parameter_value then insert into live_qa values('Cannot skip rounders '||n,true);end;
   r:=public.competition_rounders_read(e,t);
   insert into live_qa values('Rounders scoped read '||n,(r->>'started')::boolean and jsonb_array_length(r->'rounds')=3);
  else
   r:=public.competition_seed_write(e,t,'prepare',null);plan:=(r->>'id')::uuid;
   perform public.competition_seed_write(e,t,'lock',plan);
   perform public.competition_generate_bracket(e,t);
  end if;
 end loop;
 r:=public.competition_board_command(e,'add',null,null,null,'QA Board 1');b:=(r->>'id')::uuid;
 insert into qa_state values('board',to_jsonb(b));
 r:=public.competition_board_command(e,'pair',b);
 insert into qa_state values('pair',r->'pairing_code');
 r:=public.competition_board_floor(e);
 m:=r->'ready'->0;
 r:=public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint);
 insert into qa_state values('assigned',r->'match');
 insert into live_qa values('Board assignment live',r->'match'->>'status'='live');
 r:=public.competition_spectator_share(e,false);insert into qa_state values('share',r->'share_code');
 begin
  perform public.competition_board_floor('f0c28000-0000-4000-8000-000000000202');
  insert into live_qa values('Cross-org board read denied',false);
 exception when insufficient_privilege then insert into live_qa values('Cross-org board read denied',true);end;
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare r jsonb;m jsonb;a uuid;b uuid;key uuid;code uuid; request uuid:=gen_random_uuid(); v bigint; match_id uuid; share uuid; n int;
begin
 select (qa_state.v#>>'{}')::uuid into code from qa_state where k='pair';
 select (qa_state.v#>>'{}')::uuid into share from qa_state where k='share';
 r:=public.competition_tablet_pair(code);key:=(r->>'session_key')::uuid;insert into qa_state values('session',to_jsonb(key));
 begin
  perform public.competition_tablet_pair(code);
  insert into live_qa values('Pair code single use',false);
 exception when insufficient_privilege then insert into live_qa values('Pair code single use',true);end;
 r:=public.competition_tablet_read(key);m:=r->'match'; match_id:=(m->>'id')::uuid;v:=(m->>'version')::bigint;
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 insert into live_qa values('Tablet sees exact assigned names and round',m->>'status'='live' and m->>'next_round'='1');
 perform public.competition_tablet_heartbeat(key,true,19,false);
 begin
  perform public.competition_tablet_round(key,match_id,gen_random_uuid(),v,1,a,b,4,1,0,0);
  insert into live_qa values('Invalid bag totals rejected',false);
 exception when invalid_parameter_value then insert into live_qa values('Invalid bag totals rejected',true);end;
 begin
  perform public.competition_tablet_round(key,match_id,gen_random_uuid(),v,1,b,a,4,0,0,0);
  insert into live_qa values('Wrong side throwers rejected',false);
 exception when invalid_parameter_value then insert into live_qa values('Wrong side throwers rejected',true);end;
 r:=public.competition_tablet_round(key,match_id,request,v,1,a,b,4,0,0,0);
 insert into live_qa values('Server computes cancellation and advances round',r->'match'->>'score_a'='12' and r->'match'->>'next_round'='2');
 r:=public.competition_tablet_round(key,match_id,request,v,1,a,b,4,0,0,0);
 insert into live_qa values('Exact request replay idempotent',not(r->>'changed')::boolean);
 begin
  perform public.competition_tablet_round(key,match_id,gen_random_uuid(),v,1,a,b,3,0,0,0);
  insert into live_qa values('Stale second-device round rejected',false);
 exception when serialization_failure then insert into live_qa values('Stale second-device round rejected',true);end;
 r:=public.competition_spectator_read(share,(m->>'tournament_id')::uuid);
 insert into live_qa values('Spectator independently sees committed score',exists(select 1 from jsonb_array_elements(r->'matches')x where x->>'id'=match_id::text and x->>'score_a'='12') and not (r::text like '%a_members%'));
 r:=public.competition_tablet_read(key);m:=r->'match';
 v:=(m->>'version')::bigint;
 a:=coalesce((m->'a_members'->1->>'id')::uuid,a);b:=coalesce((m->'b_members'->1->>'id')::uuid,b);
 r:=public.competition_tablet_round(key,match_id,gen_random_uuid(),v,2,a,b,4,0,0,0);
 insert into live_qa values('Final round releases board and commits score',r->'match'->>'status'='final' and r->'match'->>'score_a'='24');
 r:=public.competition_tablet_read(key);insert into live_qa values('Tablet returns idle after final',r->'match'='null'::jsonb);
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c28000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c28000-0000-4000-8000-000000000201';board uuid; i int;j int;r jsonb;m jsonb; t uuid; a uuid;b uuid;
begin
 select (qa_state.v#>>'{}')::uuid into board from qa_state where k='board';
 r:=public.competition_board_floor(e);
 insert into live_qa values('Director sees tablet battery',r->'boards'->0->>'battery_percent'='19' and r->'boards'->0->>'paired'='true');
 -- The tablet's final score was 24–0, so changing the final round from 12 to 9 retains its winner.
 select v into m from qa_state where k='assigned';
 begin
  select (m->>'id')::uuid into t;
  -- Use director-visible scoped match/round ledger; no direct mutation.
  select jsonb_build_object('version',x.version,'round',x.next_round-1,'a',x.a_score,'b',x.b_score) into r from public.matches x where x.id=t;
  select x.a_thrower_id,x.b_thrower_id into a,b from public.match_rounds x where x.match_id=t and x.round_number=2;
  r:=public.competition_correct_round(e,t,(r->>'version')::bigint,'Synthetic last round correction',a,b,3,0,0,0);
  insert into live_qa values('Final same-winner correction uses effective score',r->'match'->>'score_a'='21' and r->'match'->>'status'='final');
  begin
   perform public.competition_correct_round(e,t,(r->'match'->>'version')::bigint,'Synthetic prohibited reversal',a,b,0,0,4,0);
   insert into live_qa values('Final winner reversal rejected',false);
  exception when invalid_parameter_value then insert into live_qa values('Final winner reversal rejected',true);end;
 end;
 -- Assign every ready match (including elimination matches) and play both real ledger rounds.
 for i in 1..80 loop
  r:=public.competition_board_floor(e);
  if jsonb_array_length(r->'ready')=0 then
   exit;
  end if;
  m:=r->'ready'->0;
  r:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);m:=r->'match';
  for j in 0..1 loop
   a:=coalesce((m->'a_members'->j->>'id')::uuid,(m->'a_members'->0->>'id')::uuid);
   b:=coalesce((m->'b_members'->j->>'id')::uuid,(m->'b_members'->0->>'id')::uuid);
   r:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,(m->>'next_round')::int,a,b,4,0,0,0);m:=r->'match';
  end loop;
  if m->>'status'<>'final' then raise exception 'Score failed to finalize';end if;
 end loop;
 for i in 301..302 loop
  t:=('f0c28000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  r:=public.competition_rounders_read(e,t);
  insert into live_qa values('Every real player ranked from ledger '||i,not exists(select 1 from jsonb_array_elements(r->'standings') x where (x->>'games')::int<1 or x->>'ppr' is null));
  r:=public.competition_rounders_finish(e,t);
  insert into live_qa values('Rounders form elimination bracket '||i,r->>'status'='generated' and (r->>'match_count')::int=7);
  r:=public.competition_rounders_finish(e,t);
  insert into live_qa values('Rounder conversion idempotent '||i,not (r->>'changed')::boolean);
 end loop;
 -- Score the generated elimination graphs, proving the same ledger and resolver connect both stages.
 for i in 1..80 loop
  r:=public.competition_board_floor(e);exit when jsonb_array_length(r->'ready')=0;
  m:=r->'ready'->0;r:=public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);m:=r->'match';
  for j in 0..1 loop
   a:=coalesce((m->'a_members'->j->>'id')::uuid,(m->'a_members'->0->>'id')::uuid);
   b:=coalesce((m->'b_members'->j->>'id')::uuid,(m->'b_members'->0->>'id')::uuid);
   r:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,(m->>'next_round')::int,a,b,4,0,0,0);m:=r->'match';
  end loop;
 end loop;
 perform public.competition_board_command(e,'revoke',board);
 perform public.competition_spectator_share(e,true);
end $$;
-- Player gets one registration per tournament, not one per rotating team.
do $$ begin
 perform set_config('request.jwt.claim.sub','f0c28000-0000-4000-8000-000000000002',true);
 insert into live_qa values('Player sees one registration per tournament',jsonb_array_length(public.player_competition_summary())=3);
 insert into live_qa values('Owner sees own verified staging stats',jsonb_array_length(public.my_staging_competition_stats())>=1);
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare key uuid;share uuid;
begin
 select (qa_state.v#>>'{}')::uuid into key from qa_state where k='session';
 select (qa_state.v#>>'{}')::uuid into share from qa_state where k='share';
 begin
  perform public.competition_tablet_read(key);
  insert into live_qa values('Revoked tablet denied',false);
 exception when insufficient_privilege then insert into live_qa values('Revoked tablet denied',true);end;
 begin
  perform public.competition_spectator_read(share,null);
  insert into live_qa values('Revoked spectator denied',false);
 exception when insufficient_privilege then insert into live_qa values('Revoked spectator denied',true);end;
end $$;
reset role;
insert into live_qa values('All three tournaments completed by real ledger scoring',(select count(*) from public.tournaments where event_id='f0c28000-0000-4000-8000-000000000201' and status='completed')=3);
insert into live_qa values('No fake rounder participants or scores',not exists(select 1 from public.matches m where m.event_id='f0c28000-0000-4000-8000-000000000201' and status='final' and not exists(select 1 from public.match_rounds x where x.match_id=m.id)));
insert into live_qa values('One real entry per rounder player and stage',not exists(select 1 from public.entry_members where event_id='f0c28000-0000-4000-8000-000000000201' and active group by tournament_id,rounder_round,participant_id having count(*)>1));
insert into live_qa values('Correction records immutable original and effective overlay',
 (select count(*) from app_private.round_corrections where event_id='f0c28000-0000-4000-8000-000000000201')=1
 and exists(select 1 from app_private.round_corrections c join public.match_rounds x on x.match_id=c.match_id and x.round_number=c.round_number
 where c.event_id='f0c28000-0000-4000-8000-000000000201' and x.a_in=4 and c.a_in=3));
insert into live_qa values('Every verified final projects one fact per member',
 (select count(*) from app_private.match_player_facts where event_id='f0c28000-0000-4000-8000-000000000201')=
 (select count(*) from public.matches m join public.entry_members em on em.entry_id in(m.a_entry_id,m.b_entry_id)
 where m.event_id='f0c28000-0000-4000-8000-000000000201' and m.status='final'));
insert into live_qa values('No private staging facts promoted as official ratings',not exists(select 1 from app_private.player_rating_snapshots where profile_id::text like 'f0c28000-0000-4000-8000-%'));
insert into live_qa values('No direct token or scoring writes',not has_table_privilege('anon','app_private.board_sessions','select') and not has_table_privilege('authenticated','public.match_rounds','insert'));
do $$
declare method text;n int;good boolean;
begin
 foreach method in array array['top_top','top_bottom','top_middle','top_bottom_random','random'] loop
  foreach n in array array[4,5,32,127,128,255,256] loop
   with pairs as materialized(select * from app_private.rounder_pairs(n,method,2)),players as(select rank_a r from pairs union all select rank_b from pairs where rank_b is not null)
   select count(*)=n and count(distinct r)=n and min(r)=1 and max(r)=n into good from players;
   insert into live_qa values(method||' unique ranks '||n,good);
  end loop;
 end loop;
 insert into live_qa values('Top top rank pair 1/2',exists(select 1 from app_private.rounder_pairs(8,'top_top',2) where rank_a=1 and rank_b=2));
 insert into live_qa values('Top bottom rank pair 1/8',exists(select 1 from app_private.rounder_pairs(8,'top_bottom',2) where rank_a=1 and rank_b=8));
 insert into live_qa values('Top middle rank pair 1/5',exists(select 1 from app_private.rounder_pairs(8,'top_middle',2) where rank_a=1 and rank_b=5));
end $$;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from live_qa;
do $$begin if exists(select 1 from live_qa where not passed) then raise exception 'Rounder/live QA failed: %',(select jsonb_agg(name) from live_qa where not passed);end if;end$$;
rollback;
