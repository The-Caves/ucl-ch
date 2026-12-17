-- Rollback-only synthetic verified-rating and seed planning QA, actual SQL roles.
begin;
create temporary table seed_qa(name text primary key,passed boolean not null);
grant select,insert on seed_qa to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c26000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  'ucl-seed-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Seed QA '||n),now()
from generate_series(1,8) n;
update public.profiles set display_name='Seed QA '||right(id::text,1),discoverable=false where id::text like 'f0c26000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
 ('f0c26000-0000-4000-8000-000000000101','Seed QA Org','f0c26000-0000-4000-8000-000000000001'),
 ('f0c26000-0000-4000-8000-000000000102','Seed QA Other Org','f0c26000-0000-4000-8000-000000000008');
insert into app_private.director_appointments(user_id,role) values('f0c26000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
 ('f0c26000-0000-4000-8000-000000000201','f0c26000-0000-4000-8000-000000000101','Seed QA Event','NC','local',now()+interval '1 day','scheduled'),
 ('f0c26000-0000-4000-8000-000000000202','f0c26000-0000-4000-8000-000000000102','Seed QA Other Event','SC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,csr_min,ppr_max,qualification_rounds,pairing_method)
select ('f0c26000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,'Seed QA '||n,
 case when n=302 then 'fixed_doubles' when n=303 then 'blind_draw_doubles' when n=304 then 'singles_swap' when n=305 then 'doubles_swap' else 'singles' end,
 'double',case when n=301 then 'csr' when n=302 then 'ppr' when n in (306,309) then 'csr' when n=307 then 'manual' else 'random' end,
 case when n in (301,302,304,305) then 1500 end,case when n=301 then 9.0 end,
 case when n in (304,305) then 4 end,case when n in (304,305) then 'top_bottom' end
from generate_series(301,309) n join public.events e on e.id=case when n=308 then 'f0c26000-0000-4000-8000-000000000202'::uuid else 'f0c26000-0000-4000-8000-000000000201'::uuid end;
-- These artificial verified inputs exist only inside this rollback transaction.
insert into app_private.player_rating_snapshots(profile_id,discipline,completed_games,recorded_rounds,csr,ppr,source_version,algorithm_version)
select ('f0c26000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,discipline,
 case when n=5 then 9 else 12 end,case when n=6 then 0 else 60 end,
 case n when 2 then 1600 when 3 then 1700 when 4 then 1400 when 5 then 1800 when 6 then 1600 else 1550 end,
 case n when 2 then 6.0 when 3 then 7.0 when 4 then 8.0 when 5 then 9.0 when 6 then null else 6.5 end,
 'synthetic-fixture-v1','qa-only'
from generate_series(2,6) n cross join unnest(array['singles','doubles']) discipline;
-- A newer fact supersedes an old valid one (no fallback to stale qualifying rows).
insert into app_private.player_rating_snapshots(profile_id,discipline,completed_games,recorded_rounds,csr,ppr,source_version,algorithm_version)
values('f0c26000-0000-4000-8000-000000000004','doubles',12,60,1550,8.5,'synthetic-fixture-v2','qa-only'),
 ('f0c26000-0000-4000-8000-000000000005','doubles',12,60,1650,7.5,'synthetic-fixture-v2','qa-only');
set local role authenticated;
set local request.jwt.claim.sub='f0c26000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c26000-0000-4000-8000-000000000201';
  s uuid:='f0c26000-0000-4000-8000-000000000301'; d uuid:='f0c26000-0000-4000-8000-000000000302';
  b uuid:='f0c26000-0000-4000-8000-000000000303'; ss uuid:='f0c26000-0000-4000-8000-000000000304';
  ds uuid:='f0c26000-0000-4000-8000-000000000305'; missing uuid:='f0c26000-0000-4000-8000-000000000306';
  manual uuid:='f0c26000-0000-4000-8000-000000000307';
  a uuid:='f0c26000-0000-4000-8000-000000000002'; c uuid:='f0c26000-0000-4000-8000-000000000003';
  low uuid:='f0c26000-0000-4000-8000-000000000004'; provisional uuid:='f0c26000-0000-4000-8000-000000000005';
  norounds uuid:='f0c26000-0000-4000-8000-000000000006'; unrated uuid:='f0c26000-0000-4000-8000-000000000007';
  pa uuid; pc uuid; p3 uuid; p4 uuid; p5 uuid; t1 uuid; t2 uuid; plan uuid; old_plan uuid; r jsonb; target uuid;
begin
  r:=public.competition_registration_candidates(e,s,'Seed QA');
  insert into seed_qa values('Rated candidate lookup requires verified discipline, ten games and both bounds',
    jsonb_array_length(r)=2 and exists(select 1 from jsonb_array_elements(r) x where x->>'id'=a::text)
    and exists(select 1 from jsonb_array_elements(r) x where x->>'id'=c::text));
  foreach target in array array[low,provisional,norounds,unrated] loop
    begin
      perform public.competition_registration_write(e,s,'register',target);
      insert into seed_qa values('Ineligible player denied '||right(target::text,3),false);
    exception when invalid_parameter_value then insert into seed_qa values('Ineligible player denied '||right(target::text,3),true); end;
  end loop;
  r:=public.competition_registration_write(e,s,'register',a); pa:=(r->>'participant_id')::uuid;
  r:=public.competition_registration_write(e,s,'register',c); pc:=(r->>'participant_id')::uuid;
  insert into seed_qa values('Eligible singles registration succeeds',r->>'status'='registered');
  r:=public.competition_registration_write(e,s,'register',a);
  insert into seed_qa values('Rated duplicate is idempotent',not (r->>'changed')::boolean);
  begin
    perform public.competition_seed_write(e,s,'prepare',null);
    insert into seed_qa values('Unconfirmed roster blocks seeding',false);
  exception when invalid_parameter_value then insert into seed_qa values('Unconfirmed roster blocks seeding',true); end;
  perform public.competition_registration_write(e,s,'check_in',pa);
  perform public.competition_registration_write(e,s,'check_in',pc);
  r:=public.competition_seed_write(e,s,'prepare',null); plan:=(r->>'id')::uuid;
  r:=public.competition_record(e,s,false,null,0,'');
  insert into seed_qa values('CSR preview orders highest first without seeding yet',r->'seed_plan'->'entries'->0->>'display_name'='Seed QA 3'
    and r->'seed_plan'->>'locked'='false' and r->'tournament'->>'status'='registration');
  old_plan:=plan;
  r:=public.competition_seed_write(e,s,'prepare',null); plan:=(r->>'id')::uuid;
  begin
    perform public.competition_seed_write(e,s,'lock',old_plan);
    insert into seed_qa values('Old preview cannot be locked',false);
  exception when serialization_failure then insert into seed_qa values('Old preview cannot be locked',true); end;
  r:=public.competition_seed_write(e,s,'lock',plan);
  insert into seed_qa values('CSR seeds locked transactionally',r->>'status'='locked' and (r->>'changed')::boolean);
  r:=public.competition_seed_write(e,s,'lock',plan);
  insert into seed_qa values('Lock retry is idempotent',not (r->>'changed')::boolean);
  r:=public.competition_record(e,s,true,null,0,'');
  insert into seed_qa values('Locked seeds persisted and tournament ready',r->'tournament'->>'status'='ready'
    and exists(select 1 from jsonb_array_elements(r->'roster') x where x->>'id'=pc::text and x->>'seed'='1')
    and exists(select 1 from jsonb_array_elements(r->'roster') x where x->>'id'=pa::text and x->>'seed'='2'));
  begin
    perform public.competition_registration_write(e,s,'withdraw',pa);
    insert into seed_qa values('Seed lock closes registration writes',false);
  exception when invalid_parameter_value then insert into seed_qa values('Seed lock closes registration writes',true); end;
  -- Fixed team eligibility is per-player rather than combined rating.
  begin
    perform public.competition_team_registration_write(e,d,'register',a,unrated,null);
    insert into seed_qa values('One unrated partner denies whole team',false);
  exception when invalid_parameter_value then insert into seed_qa values('One unrated partner denies whole team',true); end;
  r:=public.competition_team_registration_write(e,d,'register',a,c,null); t1:=(r->>'entry_id')::uuid;
  r:=public.competition_team_registration_write(e,d,'register',low,provisional,null); t2:=(r->>'entry_id')::uuid;
  insert into seed_qa values('Doubles eligibility uses doubles current snapshots',r->>'status'='registered');
  perform public.competition_team_registration_write(e,d,'check_in',null,null,t1);
  perform public.competition_team_registration_write(e,d,'check_in',null,null,t2);
  r:=public.competition_seed_write(e,d,'prepare',null); plan:=(r->>'id')::uuid;
  r:=public.competition_record(e,d,false,null,0,'');
  insert into seed_qa values('PPR team preview uses each partner average',jsonb_array_length(r->'seed_plan'->'entries')=2
    and jsonb_array_length(r->'seed_plan'->'entries'->0->'members')=2
    and r->'seed_plan'->'entries'->0->>'display_name'='Seed QA 4 / Seed QA 5');
  perform public.competition_seed_write(e,d,'lock',plan);

  -- Blind draw odd-player intake. No actual teams until explicit confirmation.
  r:=public.competition_registration_write(e,b,'register',a); p3:=(r->>'participant_id')::uuid;
  r:=public.competition_registration_write(e,b,'register',c); p4:=(r->>'participant_id')::uuid;
  r:=public.competition_registration_write(e,b,'register',unrated); p5:=(r->>'participant_id')::uuid;
  perform public.competition_registration_write(e,b,'check_in',p3);
  perform public.competition_registration_write(e,b,'check_in',p4);
  perform public.competition_registration_write(e,b,'check_in',p5);
  r:=public.competition_seed_write(e,b,'prepare',null); plan:=(r->>'id')::uuid;
  r:=public.competition_record(e,b,false,null,0,'');
  insert into seed_qa values('Blind draw has two preview teams, one solo, no actual entries',r->>'entry_count'='0' and
    jsonb_array_length(r->'seed_plan'->'entries')=2 and (select count(*) from jsonb_array_elements(r->'seed_plan'->'entries') x where (x->>'solo')::boolean)=1);
  -- Change the checked-in roster and prove stale preview is rejected without creating teams.
  perform public.competition_registration_write(e,b,'withdraw',p5);
  r:=public.competition_registration_write(e,b,'register',low); p5:=(r->>'participant_id')::uuid;
  perform public.competition_registration_write(e,b,'check_in',p5);
  begin
    perform public.competition_seed_write(e,b,'lock',plan);
    insert into seed_qa values('Changed checked-in roster invalidates plan',false);
  exception when serialization_failure then insert into seed_qa values('Changed checked-in roster invalidates plan',true); end;
  r:=public.competition_seed_write(e,b,'prepare',null); plan:=(r->>'id')::uuid;
  perform public.competition_seed_write(e,b,'lock',plan);
  r:=public.competition_record(e,b,false,null,0,'');
  insert into seed_qa values('Blind draw forms two real entries and locks seeds',r->>'entry_count'='2'
    and r->'seed_plan'->>'locked'='true' and r->'tournament'->>'status'='ready');
  r:=public.competition_registration_write(e,ss,'register',a);
  insert into seed_qa values('Rated singles swap supports eligible individual',r->>'status'='registered');
  r:=public.competition_registration_write(e,ds,'register',low);
  insert into seed_qa values('Rated doubles swap uses doubles discipline',r->>'status'='registered');
  begin
    perform public.competition_seed_write(e,ss,'prepare',null);
    insert into seed_qa values('Swap cannot bypass qualification workflow',false);
  exception when invalid_parameter_value then insert into seed_qa values('Swap cannot bypass qualification workflow',true); end;
  begin
    perform public.competition_seed_write(e,manual,'prepare',null);
    insert into seed_qa values('Manual seeding not silently randomized',false);
  exception when invalid_parameter_value then insert into seed_qa values('Manual seeding not silently randomized',true); end;
  r:=public.competition_registration_write(e,missing,'register',a); perform public.competition_registration_write(e,missing,'check_in',(r->>'participant_id')::uuid);
  r:=public.competition_registration_write(e,missing,'register',unrated); perform public.competition_registration_write(e,missing,'check_in',(r->>'participant_id')::uuid);
  begin
    perform public.competition_seed_write(e,missing,'prepare',null);
    insert into seed_qa values('Missing official metric blocks rating-based seeding',false);
  exception when invalid_parameter_value then insert into seed_qa values('Missing official metric blocks rating-based seeding',true); end;
  begin
    perform public.competition_seed_write('f0c26000-0000-4000-8000-000000000202','f0c26000-0000-4000-8000-000000000308','prepare',null);
    insert into seed_qa values('Cross-organization seed write denied',false);
  exception when insufficient_privilege then insert into seed_qa values('Cross-organization seed write denied',true); end;
  -- A second CSR plan will be checked after a trusted newer snapshot is inserted.
  target:='f0c26000-0000-4000-8000-000000000309';
  r:=public.competition_registration_write(e,target,'register',a);
  perform public.competition_registration_write(e,target,'check_in',(r->>'participant_id')::uuid);
  r:=public.competition_registration_write(e,target,'register',c);
  perform public.competition_registration_write(e,target,'check_in',(r->>'participant_id')::uuid);
  perform public.competition_seed_write(e,target,'prepare',null);
  perform set_config('request.jwt.claim.sub',a::text,true);
  begin
    perform public.competition_seed_write(e,b,'prepare',null);
    insert into seed_qa values('Player seed mutation denied',false);
  exception when insufficient_privilege then insert into seed_qa values('Player seed mutation denied',true); end;
end $$;
reset role;
insert into app_private.player_rating_snapshots(profile_id,discipline,completed_games,recorded_rounds,csr,ppr,source_version,algorithm_version)
values('f0c26000-0000-4000-8000-000000000003','singles',13,65,1500,6,'synthetic-fixture-v3','qa-only');
set local role authenticated;
set local request.jwt.claim.sub='f0c26000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c26000-0000-4000-8000-000000000201'; t uuid:='f0c26000-0000-4000-8000-000000000309'; r jsonb; p uuid;
begin
  r:=public.competition_record(e,t,false,null,0,''); p:=(r->'seed_plan'->>'id')::uuid;
  begin
    perform public.competition_seed_write(e,t,'lock',p);
    insert into seed_qa values('Latest rating snapshot invalidates stale CSR plan',false);
  exception when serialization_failure then insert into seed_qa values('Latest rating snapshot invalidates stale CSR plan',true); end;
  perform public.competition_seed_write(e,t,'prepare',null);
  r:=public.competition_record(e,t,false,null,0,'');
  insert into seed_qa values('Regenerated CSR preview uses latest facts',r->'seed_plan'->'entries'->0->>'display_name'='Seed QA 2');
end $$;
reset role;
insert into seed_qa values('One durable eligibility decision per successful rated entrant',
 (select count(*) from app_private.registration_rating_decisions where organization_id='f0c26000-0000-4000-8000-000000000101')=8);
insert into seed_qa values('No ghost profile or duplicate active members in odd blind draw',
 (select count(*) from public.entry_members where tournament_id='f0c26000-0000-4000-8000-000000000303')=3
 and (select count(distinct participant_id) from public.entry_members where tournament_id='f0c26000-0000-4000-8000-000000000303')=3);
insert into seed_qa values('No fixtures or scores were manufactured',
 not exists(select 1 from public.matches where event_id='f0c26000-0000-4000-8000-000000000201'));
insert into seed_qa values('No direct client access to snapshots, eligibility history or seed plans',
 not has_table_privilege('authenticated','app_private.player_rating_snapshots','INSERT')
 and not has_table_privilege('authenticated','app_private.registration_rating_decisions','SELECT')
 and not has_table_privilege('authenticated','app_private.tournament_seed_plans','UPDATE')
 and not has_function_privilege('anon','public.competition_seed_write(uuid,uuid,text,uuid)','EXECUTE'));
insert into seed_qa values('Exactly three locked plans and three lock audit transitions',
 (select count(*) from app_private.tournament_seed_plans where organization_id='f0c26000-0000-4000-8000-000000000101' and locked_at is not null)=3
 and (select count(*) from app_private.authorization_audit where organization_id='f0c26000-0000-4000-8000-000000000101' and action='competition_seeds_locked')=3);
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from seed_qa;
do $$ begin if exists(select 1 from seed_qa where not passed) then raise exception 'Rating and seed QA failed'; end if; end $$;
rollback;
