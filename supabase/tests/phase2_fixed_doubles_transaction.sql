-- Rollback-only QA against UCL staging (actual PostgreSQL roles and synthetic claims).
begin;
create temporary table doubles_qa(name text primary key,passed boolean not null);
grant select,insert on doubles_qa to authenticated,anon;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c24100-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'ucl-fixed-doubles-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Fixed Doubles Test '||n),now()
from generate_series(1,8) n;
update public.profiles set display_name='Fixed Doubles Test '||right(id::text,1),discoverable=true
 where id::text like 'f0c24100-0000-4000-8000-%' and id::text not like '%000004';
insert into public.organizations(id,name,created_by) values
 ('f0c24100-0000-4000-8000-000000000101','Fixed Doubles QA Org','f0c24100-0000-4000-8000-000000000001'),
 ('f0c24100-0000-4000-8000-000000000102','Other Doubles QA Org','f0c24100-0000-4000-8000-000000000008');
insert into app_private.director_appointments(user_id,role) values ('f0c24100-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status,participant_capacity) values
 ('f0c24100-0000-4000-8000-000000000201','f0c24100-0000-4000-8000-000000000101','Doubles QA Event','NC','local',now()+interval '1 day','scheduled',5),
 ('f0c24100-0000-4000-8000-000000000202','f0c24100-0000-4000-8000-000000000102','Other Doubles QA Event','SC','local',now()+interval '1 day','scheduled',5);
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,entry_capacity,csr_min)
select ('f0c24100-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,
 'Doubles QA '||n,case when n=303 then 'singles' else 'fixed_doubles' end,'double',2,case when n=304 then 1400 end
from generate_series(301,304) n join public.events e
 on e.id=case when n=302 then 'f0c24100-0000-4000-8000-000000000202'::uuid else 'f0c24100-0000-4000-8000-000000000201'::uuid end;
set local role anon;
insert into doubles_qa values('Private profile remains hidden from public',
  not exists(select 1 from public.public_player_directory('Fixed Doubles Test') where id='f0c24100-0000-4000-8000-000000000004'));
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c24100-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c24100-0000-4000-8000-000000000201'; t uuid:='f0c24100-0000-4000-8000-000000000301';
 a uuid:='f0c24100-0000-4000-8000-000000000002'; b uuid:='f0c24100-0000-4000-8000-000000000003';
 c uuid:='f0c24100-0000-4000-8000-000000000004'; d uuid:='f0c24100-0000-4000-8000-000000000005';
 x uuid:='f0c24100-0000-4000-8000-000000000006'; y uuid:='f0c24100-0000-4000-8000-000000000007';
 ab uuid; cd uuid; ax uuid; r jsonb;
begin
 r:=public.competition_registration_candidates(e,t,'Fixed Doubles Test');
 insert into doubles_qa values('Director finds confirmed private and public profiles, no contact info',
   jsonb_array_length(r)=8 and exists(select 1 from jsonb_array_elements(r) q where q->>'id'=c::text)
   and not exists(select 1 from jsonb_array_elements(r) q where q?'email' or q?'phone'));
 begin
  perform public.competition_team_registration_write(e,t,'register',a,a,null);
  insert into doubles_qa values('Same player cannot occupy both slots',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Same player cannot occupy both slots',true); end;
 r:=public.competition_team_registration_write(e,t,'register',a,b,null); ab:=(r->>'entry_id')::uuid;
 insert into doubles_qa values('Two-player team registered atomically',r->>'status'='registered' and (r->>'changed')::boolean);
 r:=public.competition_team_registration_write(e,t,'register',b,a,null);
 insert into doubles_qa values('Reversed pair retry returns same entry',r->>'entry_id'=ab::text and not (r->>'changed')::boolean);
 begin
  perform public.competition_team_registration_write(e,t,'register',a,c,null);
  insert into doubles_qa values('Member cannot be active on two teams',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Member cannot be active on two teams',true); end;
 r:=public.competition_team_registration_write(e,t,'register',c,d,null); cd:=(r->>'entry_id')::uuid;
 insert into doubles_qa values('Private confirmed player may join without public opt-in',r->>'status'='registered');
 begin
  perform public.competition_team_registration_write(e,t,'register',x,y,null);
  insert into doubles_qa values('Team capacity enforced',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Team capacity enforced',true); end;
 r:=public.competition_team_registration_write(e,t,'check_in',null,null,ab);
 insert into doubles_qa values('Team check-in is one transition',r->>'status'='checked_in' and (r->>'changed')::boolean);
 r:=public.competition_team_registration_write(e,t,'check_in',null,null,ab);
 insert into doubles_qa values('Retry check-in idempotent',not (r->>'changed')::boolean);
 r:=public.competition_record(e,t,true,null,0,'');
 insert into doubles_qa values('Roster paginates by teams with two member identities',
   r->>'team_roster_count'='2' and r->>'entry_count'='2'
   and not exists(select 1 from jsonb_array_elements(r->'team_roster') q where jsonb_array_length(q->'members')<>2)
   and exists(select 1 from jsonb_array_elements(r->'team_roster') q where q->>'id'=ab::text and q->>'status'='checked_in'));
 r:=public.competition_record(e,t,true,null,0,'Test 4');
 insert into doubles_qa values('Team search matches either teammate',r->>'team_roster_count'='1' and r->'team_roster'->0->>'id'=cd::text);
 perform public.competition_team_registration_write(e,t,'withdraw',null,null,ab);
 begin
  perform public.competition_team_registration_write(e,t,'check_in',null,null,ab);
  insert into doubles_qa values('Withdrawn team cannot check in',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Withdrawn team cannot check in',true); end;
 r:=public.competition_team_registration_write(e,t,'register',a,x,null); ax:=(r->>'entry_id')::uuid;
 insert into doubles_qa values('New partner after withdrawal gets new entry',ax<>ab and r->>'status'='registered');
 r:=public.competition_record(e,t,true,null,0,'');
 insert into doubles_qa values('Withdrawn team history and membership retained',r->>'team_roster_count'='3'
   and exists(select 1 from jsonb_array_elements(r->'team_roster') q where q->>'id'=ab::text and q->>'status'='withdrawn' and jsonb_array_length(q->'members')=2));
 perform public.competition_team_registration_write(e,t,'withdraw',null,null,ax);
 r:=public.competition_team_registration_write(e,t,'register',b,a,null);
 insert into doubles_qa values('Exact withdrawn team can be restored',r->>'entry_id'=ab::text and r->>'status'='registered');
 perform public.competition_team_registration_write(e,t,'withdraw',null,null,ab);
 begin
  perform public.competition_team_registration_write(e,t,'register',a,y,null);
  insert into doubles_qa values('Parent player capacity blocks atomic pair',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Parent player capacity blocks atomic pair',true); end;
 begin
  perform public.competition_registration_write(e,t,'register',a);
  insert into doubles_qa values('Singles endpoint cannot register one member of doubles',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Singles endpoint cannot register one member of doubles',true); end;
 begin
  perform public.competition_team_registration_write(e,'f0c24100-0000-4000-8000-000000000303','register',a,b,null);
  insert into doubles_qa values('Team endpoint rejects singles tournament',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Team endpoint rejects singles tournament',true); end;
 begin
  perform public.competition_team_registration_write(e,'f0c24100-0000-4000-8000-000000000304','register',a,b,null);
  insert into doubles_qa values('Rated team registration fails closed',false);
 exception when invalid_parameter_value then insert into doubles_qa values('Rated team registration fails closed',true); end;
 begin
  perform public.competition_team_registration_write('f0c24100-0000-4000-8000-000000000202','f0c24100-0000-4000-8000-000000000302','register',a,b,null);
  insert into doubles_qa values('Other organization team mutation denied',false);
 exception when insufficient_privilege then insert into doubles_qa values('Other organization team mutation denied',true); end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin
  perform public.competition_registration_candidates(e,t,'Fixed Doubles');
  insert into doubles_qa values('Player cannot query private director lookup',false);
 exception when insufficient_privilege then insert into doubles_qa values('Player cannot query private director lookup',true); end;
 begin
  perform public.competition_team_registration_write(e,t,'register',a,b,null);
  insert into doubles_qa values('Player cannot use director team endpoint',false);
 exception when insufficient_privilege then insert into doubles_qa values('Player cannot use director team endpoint',true); end;
end $$;
reset role;
insert into doubles_qa values('Member active flags track team statuses',
 not exists(select 1 from public.entry_members m join public.tournament_entries t
 on t.organization_id=m.organization_id and t.event_id=m.event_id and t.tournament_id=m.tournament_id and t.id=m.entry_id
 where m.organization_id='f0c24100-0000-4000-8000-000000000101' and m.active is distinct from (t.status<>'withdrawn')));
insert into doubles_qa values('Failed registrations leave no partial event participant',
  (select count(*) from public.event_participants where event_id='f0c24100-0000-4000-8000-000000000201')=5);
insert into doubles_qa values('Exactly eight audited team transitions, no duplicate audit',
  (select count(*) from app_private.authorization_audit where organization_id='f0c24100-0000-4000-8000-000000000101'
    and action like 'competition_team_registration_%')=8);
insert into doubles_qa values('Anon cannot execute team writes',not has_function_privilege('anon',
  'public.competition_team_registration_write(uuid,uuid,text,uuid,uuid,uuid)','EXECUTE'));
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from doubles_qa;
do $$ begin if exists(select 1 from doubles_qa where not passed) then raise exception 'Fixed doubles QA failed'; end if;end $$;
rollback;
