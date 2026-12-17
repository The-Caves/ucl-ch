-- Synthetic staging QA only: all rows and scores roll back.
begin;
create temporary table bracket_qa(name text primary key,passed boolean not null);
grant select,insert on bracket_qa to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c27000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'ucl-bracket-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Bracket QA '||lpad(n::text,3,'0')),now()
from generate_series(1,6) n;
update public.profiles set display_name='Bracket QA '||right(id::text,3),discoverable=false where id::text like 'f0c27000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
 ('f0c27000-0000-4000-8000-000000000101','Bracket QA Org','f0c27000-0000-4000-8000-000000000001'),
 ('f0c27000-0000-4000-8000-000000000102','Bracket QA Other','f0c27000-0000-4000-8000-000000000006');
insert into app_private.director_appointments(user_id,role) values('f0c27000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
 ('f0c27000-0000-4000-8000-000000000201','f0c27000-0000-4000-8000-000000000101','Bracket QA Event','NC','local',now()+interval '1 day','scheduled'),
 ('f0c27000-0000-4000-8000-000000000202','f0c27000-0000-4000-8000-000000000102','Other QA Event','SC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,status)
select ('f0c27000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,'Bracket QA '||n,'singles',
 case when n in(301,304) then 'single' else 'double' end,case when n=301 then 'manual' else 'random' end,
 case when n in(301,307) then 'draft' else 'ready' end
from generate_series(301,307) n join public.events e on e.id=case when n=307 then 'f0c27000-0000-4000-8000-000000000202'::uuid else 'f0c27000-0000-4000-8000-000000000201'::uuid end;
-- Seeded, checked-in fixtures for the large graph tests; no synthetic auth accounts needed.
do $$
declare t public.tournaments; n int; e_id uuid; p_id uuid; i int; actor uuid:='f0c27000-0000-4000-8000-000000000001';
begin
 for t in select * from public.tournaments where id::text like 'f0c27000-0000-4000-8000-%' and status='ready' loop
  n:=case right(t.id::text,3) when '302' then 2 when '303' then 3 when '304' then 5 when '305' then 8 else 128 end;
  for i in 1..n loop
   insert into public.event_participants(organization_id,event_id,display_name) values(t.organization_id,t.event_id,'Synthetic Team '||i) returning id into p_id;
   insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status,seed)
   values(t.organization_id,t.event_id,t.id,'Synthetic Team '||i,'checked_in',i) returning id into e_id;
   insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot) values(t.organization_id,t.event_id,t.id,e_id,p_id,1);
  end loop;
  insert into app_private.tournament_seed_plans(organization_id,event_id,tournament_id,tournament_revision,seeding_method,source_roster,seed_entries,prepared_by,locked_by,locked_at)
  values(t.organization_id,t.event_id,t.id,t.revision,'random','[]',(select jsonb_agg(jsonb_build_object('seed',seed,'entry_id',id,'display_name',display_name) order by seed) from public.tournament_entries where tournament_id=t.id),actor,actor,now());
 end loop;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='f0c27000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c27000-0000-4000-8000-000000000201'; t uuid:='f0c27000-0000-4000-8000-000000000301';
 p uuid; r jsonb; plan uuid; old_plan uuid; i int; target uuid; expected int; first_name text;
begin
 begin
  perform public.competition_generate_bracket(e,t);
  insert into bracket_qa values('Generation before seed lock denied',false);
 exception when invalid_parameter_value then insert into bracket_qa values('Generation before seed lock denied',true);end;
 for i in 2..5 loop
  r:=public.competition_registration_write(e,t,'register',('f0c27000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);old_plan:=(r->>'id')::uuid;
 r:=public.competition_record(e,t,false,null,0,'');first_name:=r->'seed_plan'->'entries'->3->>'display_name';
 begin
  perform public.competition_seed_reorder(e,t,old_plan,array[1,1,2,3]);
  insert into bracket_qa values('Duplicate seed rejected',false);
 exception when invalid_parameter_value then insert into bracket_qa values('Duplicate seed rejected',true);end;
 r:=public.competition_seed_reorder(e,t,old_plan,array[4,2,1,3]);plan:=(r->>'id')::uuid;
 r:=public.competition_record(e,t,false,null,0,'');
 insert into bracket_qa values('Manual order becomes new preview',plan<>old_plan and r->'seed_plan'->'entries'->0->>'display_name'=first_name and r->'seed_plan'->'entries'->0->>'seed'='1');
 r:=public.competition_seed_reorder(e,t,plan,array[1,2,3,4]);
 insert into bracket_qa values('Unchanged manual order idempotent',not (r->>'changed')::boolean);
 begin
  perform public.competition_seed_write(e,t,'lock',old_plan);
  insert into bracket_qa values('Superseded plan cannot lock',false);
 exception when serialization_failure then insert into bracket_qa values('Superseded plan cannot lock',true);end;
 perform public.competition_seed_write(e,t,'lock',plan);
 r:=public.competition_generate_bracket(e,t);
 insert into bracket_qa values('Manual locked seeds generate single elimination',r->>'match_count'='3' and (r->>'changed')::boolean);
 r:=public.competition_generate_bracket(e,t);
 insert into bracket_qa values('Generation retry idempotent',not (r->>'changed')::boolean);
 r:=public.competition_record(e,t,false,null,0,'');
 insert into bracket_qa values('Record indicates generated graph',r->>'bracket_generated'='true');
 for i in 302..306 loop
  target:=('f0c27000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  expected:=case i when 302 then 3 when 303 then 7 when 304 then 7 when 305 then 15 else 255 end;
  r:=public.competition_generate_bracket(e,target);
  insert into bracket_qa values('Generated fixture '||i,(r->>'match_count')::int=expected);
  r:=public.competition_bracket(e,target);
  insert into bracket_qa values('Scoped graph read '||i,jsonb_array_length(r->'matches')=expected and (r->>'generated')::boolean);
 end loop;
 begin
  perform public.competition_generate_bracket('f0c27000-0000-4000-8000-000000000202','f0c27000-0000-4000-8000-000000000307');
  insert into bracket_qa values('Other organization denied generation',false);
 exception when insufficient_privilege then insert into bracket_qa values('Other organization denied generation',true);end;
 perform set_config('request.jwt.claim.sub','f0c27000-0000-4000-8000-000000000002',true);
 begin
  perform public.competition_bracket(e,t);
  insert into bracket_qa values('Player cannot read manager graph',false);
 exception when insufficient_privilege then insert into bracket_qa values('Player cannot read manager graph',true);end;
 begin
  perform public.competition_generate_bracket(e,t);
  insert into bracket_qa values('Player cannot generate even existing graph',false);
 exception when insufficient_privilege then insert into bracket_qa values('Player cannot generate even existing graph',true);end;
end $$;
reset role;
insert into bracket_qa values('No anonymized client writes or direct graph access',
 not has_function_privilege('anon','public.competition_generate_bracket(uuid,uuid)','execute')
 and not has_function_privilege('authenticated','app_private.resolve_elimination_slots(public.events,public.tournaments)','execute')
 and not has_table_privilege('authenticated','app_private.bracket_match_sources','select'));
insert into bracket_qa values('Byes have no played score or board assignment',exists(select 1 from public.matches where event_id='f0c27000-0000-4000-8000-000000000201' and bracket_resolution='bye' and bye_winner_entry_id is not null) and not exists(select 1 from public.matches where event_id='f0c27000-0000-4000-8000-000000000201' and (status='final' or a_score<>0 or b_score<>0 or board_id is not null)));
-- Check every supported field size and independent structural proof of disjoint crossover ancestry.
do $$
declare n int; ct int; good boolean;
begin
 foreach n in array array[2,4,8,16,32,64,128] loop
  select count(*) into ct from app_private.elimination_graph(n,'single');
  insert into bracket_qa values('Single graph node count '||n,ct=n-1);
  select count(*) into ct from app_private.elimination_graph(n,'double');
  insert into bracket_qa values('Double graph node count '||n,ct=2*n-1);
  with recursive g as materialized (select * from app_private.elimination_graph(n,'double')),
   reach(node_key,seed) as (
    select g.node_key,s.seed from g cross join lateral(values(g.seed_a),(g.seed_b))s(seed) where s.seed is not null
    union select dest.node_key,r.seed from reach r join g dest on dest.source_a=r.node_key or dest.source_b=r.node_key)
  select not exists(select 1 from g where side='L' and round_no%2=0
   and (select count(*) from g z where z.side='L' and z.round_no=g.round_no)>1
   and exists(select 1 from reach a join reach b on a.seed=b.seed where a.node_key=g.source_a and b.node_key=g.source_b)) into good;
  insert into bracket_qa values('Sibling crossover disjoint ancestry '||n,good);
 end loop;
end $$;
-- Privileged synthetic finalization solely to exercise the internal resolver, not a production scoring API.
do $$
declare e public.events; t public.tournaments; n int; finals int; waves int; reset_needed boolean; valid boolean; champion uuid;
begin
 select * into e from public.events where id='f0c27000-0000-4000-8000-000000000201' for update;
 for t in select * from public.tournaments where event_id=e.id order by id for update loop
  select count(*) into n from public.tournament_entries where tournament_id=t.id;
  reset_needed:=right(t.id::text,3) in ('305','306');waves:=0;
  loop
   exit when not exists(select 1 from public.matches where tournament_id=t.id and status='ready');
   if exists(select 1 from (select a_entry_id id from public.matches where tournament_id=t.id and status='ready' union all select b_entry_id from public.matches where tournament_id=t.id and status='ready') x group by id having count(*)>1) then raise exception 'Competitor simultaneously ready twice';end if;
   update public.matches set status='final',a_score=case when reset_needed and bracket_side='F' and bracket_round=1 then 10 else 21 end,
    b_score=case when reset_needed and bracket_side='F' and bracket_round=1 then 21 else 10 end
    where tournament_id=t.id and status='ready';
   perform app_private.resolve_elimination_slots(e,t);
   waves:=waves+1;if waves>40 then raise exception 'Unbounded advancement';end if;
  end loop;
  select count(*) into finals from public.matches where tournament_id=t.id and status='final';
  insert into bracket_qa values('Real advancement completes '||right(t.id::text,3),not exists(select 1 from public.matches where tournament_id=t.id and status='pending')
    and finals=case when t.elimination='single' then n-1 else 2*n-2+reset_needed::int end);
  select case when a_score>b_score then a_entry_id else b_entry_id end into champion from public.matches where tournament_id=t.id and status='final' order by match_number desc limit 1;
  select not exists(select 1 from public.tournament_entries x where x.tournament_id=t.id and
   (select count(*) from public.matches m where m.tournament_id=t.id and m.status='final' and x.id=case when m.a_score>m.b_score then m.b_entry_id else m.a_entry_id end)
   <>case when x.id=champion then reset_needed::int when t.elimination='single' then 1 else 2 end) into valid;
  insert into bracket_qa values('Correct elimination losses '||right(t.id::text,3),valid);
 end loop;
end $$;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from bracket_qa;
do $$ begin if exists(select 1 from bracket_qa where not passed) then raise exception 'Manual bracket QA failed: %',(select jsonb_agg(name) from bracket_qa where not passed);end if;end $$;
rollback;
