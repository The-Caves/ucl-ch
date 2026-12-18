-- Rollback-only venue benchmark. No actual Auth sessions or public spectator load.
-- All profiles, events, boards, matches and rounds are fictional and rolled back.
begin;
create temporary table qa(name text primary key,passed boolean not null);
create temporary table samples(operation text, sample_ms numeric, payload_bytes int);
create temporary table fixture(k text primary key,v jsonb);
grant select,insert on qa,samples to authenticated,anon;
grant select,insert,update on fixture to authenticated,anon;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c39000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-venue-perf-'||n||'@example.invalid',
 jsonb_build_object('display_name','Venue QA '||lpad(n::text,3,'0')),now() from generate_series(1,130)n;
update public.profiles set display_name='Venue QA '||right(id::text,3),discoverable=false where id::text like 'f0c39000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
('f0c39000-0000-4000-8000-000000000201','Venue QA A','f0c39000-0000-4000-8000-000000000001'),
('f0c39000-0000-4000-8000-000000000202','Venue QA B','f0c39000-0000-4000-8000-000000000002');
insert into app_private.director_appointments(user_id,role,state_code) values
('f0c39000-0000-4000-8000-000000000001','local','NC'),('f0c39000-0000-4000-8000-000000000002','local','SC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
('f0c39000-0000-4000-8000-000000000301','f0c39000-0000-4000-8000-000000000201','Venue QA A','NC','local',now(),'scheduled'),
('f0c39000-0000-4000-8000-000000000302','f0c39000-0000-4000-8000-000000000202','Venue QA B','SC','local',now(),'scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
select ('f0c39000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,
 'Venue Bracket '||n,'singles',case when n=403 then 'single' else 'double' end,'manual',4
from generate_series(401,404)n join public.events e on e.id=case when n=404 then 'f0c39000-0000-4000-8000-000000000302'::uuid else 'f0c39000-0000-4000-8000-000000000301'::uuid end;

-- Real registration, check-in, seed, bracket and dispatch APIs, with synthetic
-- claims in one local SQL transaction. No externally visible fixture.
set local role authenticated;
do $$
declare e uuid;t uuid;n int;i int;size int;r jsonb;q jsonb;b uuid;m jsonb;started timestamptz;
begin
 for n in 401..404 loop
  e:=case when n=404 then 'f0c39000-0000-4000-8000-000000000302'::uuid else 'f0c39000-0000-4000-8000-000000000301'::uuid end;
  perform set_config('request.jwt.claim.sub',case when n=404 then 'f0c39000-0000-4000-8000-000000000002' else 'f0c39000-0000-4000-8000-000000000001' end,true);
  t:=('f0c39000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;size:=case when n=401 then 128 else 64 end;
  for i in 3..size+2 loop
   r:=public.competition_registration_write(e,t,'register',('f0c39000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
   perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
  end loop;
  r:=public.competition_seed_write(e,t,'prepare',null);perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
  started:=clock_timestamp();perform public.competition_generate_bracket(e,t);
  insert into samples values('generate_'||n,extract(epoch from clock_timestamp()-started)*1000,null);
  r:=public.competition_bracket(e,t);
  insert into qa values('Actual bracket size and match count '||n,(r->>'competitor_count')::int=size and jsonb_array_length(r->'matches')=case when n=403 then size-1 else 2*size-1 end);
 end loop;
 for n in 301..302 loop
  e:=('f0c39000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  perform set_config('request.jwt.claim.sub',case when n=301 then 'f0c39000-0000-4000-8000-000000000001' else 'f0c39000-0000-4000-8000-000000000002' end,true);
  for i in 1..case when n=301 then 12 else 6 end loop
   b:=(public.competition_board_command(e,'add',null,null,null,'QA Board '||i)->>'id')::uuid;
   insert into fixture values('board-'||n||'-'||i,to_jsonb(b));
   r:=public.competition_board_command(e,'pair',b);insert into fixture values('pair-'||n||'-'||i,r->'pairing_code');
  end loop;
  r:=public.competition_spectator_share(e,false);insert into fixture values('share-'||n,r->'share_code');
  q:=public.competition_board_floor(e);
  insert into qa values('Initial queue exact count '||n,(q->>'ready_count')::int=case when n=301 then 128 else 32 end and (q->>'held_count')::int=0);
  for i in 1..8 loop
   started:=clock_timestamp();q:=public.competition_board_floor(e);
   insert into samples values('floor_initial_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(q::text));
  end loop;
  for i in 1..case when n=301 then 12 else 6 end loop
   q:=public.competition_board_floor(e);m:=q->'ready'->0;
   b:=(select (v#>>'{}')::uuid from fixture where k='board-'||n||'-'||i);
   started:=clock_timestamp();r:=public.competition_assign_next(e,b,(m->>'id')::uuid,(m->>'version')::bigint);
   insert into samples values('assign_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(r::text));
   insert into qa values('Assigned board '||n||'-'||i,r->'match'->>'status'='live');
  end loop;
  q:=public.competition_board_floor(e);
  insert into qa values('All physical boards active '||n, (select count(*) from jsonb_array_elements(q->'boards') x where x->'match'<>'null'::jsonb)=case when n=301 then 12 else 6 end);
  insert into qa values('Queue accounts for every assigned and held initial match '||n,(q->>'ready_count')::int+(q->>'held_count')::int=case when n=301 then 116 else 26 end);
  if n=301 then
   insert into qa values('Shared players held and three tournaments scheduled',(q->>'held_count')::int>0 and (select count(*) from jsonb_array_elements(q->'tournament_queue') x where (x->>'active_count')::int>0)=3);
  end if;
  for i in 1..8 loop
   started:=clock_timestamp();q:=public.competition_board_floor(e);
   insert into samples values('floor_active_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(q::text));
   started:=clock_timestamp();r:=public.competition_bracket(e,case when n=301 then 'f0c39000-0000-4000-8000-000000000401'::uuid else 'f0c39000-0000-4000-8000-000000000404'::uuid end);
   insert into samples values('bracket_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(r::text));
  end loop;
 end loop;
 -- Different authenticated actor cannot read other venue.
 begin perform public.competition_board_floor('f0c39000-0000-4000-8000-000000000301');insert into qa values('Other tenant board floor denied',false);
 exception when insufficient_privilege then insert into qa values('Other tenant board floor denied',true);end;
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare n int;i int;r jsonb;q jsonb;m jsonb;key uuid;share uuid;started timestamptz;
begin
 for n in 301..302 loop
  share:=(select (v#>>'{}')::uuid from fixture where k='share-'||n);
  for i in 1..case when n=301 then 12 else 6 end loop
   r:=public.competition_tablet_pair((select (v#>>'{}')::uuid from fixture where k='pair-'||n||'-'||i));
   key:=(r->>'session_key')::uuid;insert into fixture values('session-'||n||'-'||i,to_jsonb(key));
   started:=clock_timestamp();q:=public.competition_tablet_read(key);
   insert into samples values('tablet_read_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(q::text));
   m:=q->'match';
   started:=clock_timestamp();r:=public.competition_tablet_round(key,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,(m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0);
   insert into samples values('score_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(r::text));
   insert into qa values('Real round saved '||n||'-'||i,r->'match'->>'score_a'='12' and r->'match'->>'next_round'='2');
  end loop;
  for i in 1..8 loop
   started:=clock_timestamp();r:=public.competition_spectator_read(share,case when n=301 then 'f0c39000-0000-4000-8000-000000000401'::uuid else 'f0c39000-0000-4000-8000-000000000404'::uuid end);
   insert into samples values('spectator_'||n,extract(epoch from clock_timestamp()-started)*1000,octet_length(r::text));
  end loop;
  insert into qa values('Spectator sees actual score '||n,exists(select 1 from jsonb_array_elements(r->'matches') x where x->>'score_a'='12' and x->>'status'='live'));
 end loop;
end $$;
reset role;
-- Verify global venue invariants from actual relational state.
insert into qa values('Exactly 572 generated match nodes', (select count(*) from public.matches where event_id in('f0c39000-0000-4000-8000-000000000301','f0c39000-0000-4000-8000-000000000302'))=572);
insert into qa values('18 distinct active boards with exactly 18 ledger rows',
 (select count(*) from public.matches where event_id in('f0c39000-0000-4000-8000-000000000301','f0c39000-0000-4000-8000-000000000302') and status='live')=18
 and (select count(*) from public.match_rounds where event_id in('f0c39000-0000-4000-8000-000000000301','f0c39000-0000-4000-8000-000000000302'))=18);
insert into qa values('No player duplicated across active boards of same venue',not exists(
 select m.event_id,em.participant_id from public.matches m join public.entry_members em
 on em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id in(m.a_entry_id,m.b_entry_id)
 where m.event_id in('f0c39000-0000-4000-8000-000000000301','f0c39000-0000-4000-8000-000000000302') and m.status='live' group by m.event_id,em.participant_id having count(*)>1));
select (select count(*) from qa) total_checks,(select count(*) from qa where passed) passed,
 coalesce((select jsonb_agg(name) from qa where not passed),'[]') failed,
 (select jsonb_agg(to_jsonb(x) order by operation) from (select operation,count(*) n,round(percentile_cont(.5) within group(order by sample_ms)::numeric,2) median_ms,round(max(sample_ms),2) max_ms,max(payload_bytes) max_json_bytes from samples group by operation)x) timings;
do $$ begin
 if exists(select 1 from qa where passed is distinct from true) or not exists(select 1 from qa) then
  raise exception 'Database regression failed: %',(select string_agg(name,', ') from qa where passed is distinct from true);
 end if;
end $$;
rollback;
