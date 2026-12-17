-- Rollback-only staging QA: synthetic identities and competitions, actual Postgres roles.
begin;
create temporary table registration_qa(name text primary key, passed boolean not null);
grant select,insert on registration_qa to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c24000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
       'ucl-registration-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Registration QA '||n),now()
from generate_series(1,7) n;
update public.profiles set display_name='Registration QA '||right(id::text,1), discoverable=true
  where id::text like 'f0c24000-0000-4000-8000-%' and id::text not like '%000005';
update auth.users set email_confirmed_at=null where id='f0c24000-0000-4000-8000-000000000007';
insert into public.organizations(id,name,created_by) values
  ('f0c24000-0000-4000-8000-000000000101','Registration QA Organization','f0c24000-0000-4000-8000-000000000001'),
  ('f0c24000-0000-4000-8000-000000000102','Registration QA Other Organization','f0c24000-0000-4000-8000-000000000007');
insert into app_private.director_appointments(user_id,role)
  values('f0c24000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status,participant_capacity) values
  ('f0c24000-0000-4000-8000-000000000201','f0c24000-0000-4000-8000-000000000101','Registration QA Event','NC','local',now()+interval '1 day','scheduled',3),
  ('f0c24000-0000-4000-8000-000000000202','f0c24000-0000-4000-8000-000000000102','Registration QA Other Event','SC','local',now()+interval '1 day','scheduled',3);
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,entry_capacity,csr_min)
select ('f0c24000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,
 'Registration QA '||n,'singles','double',case when n=301 then 2 else 5 end,
 case when n=303 then 1400 end
from generate_series(301,304) n
join public.events e on e.id=case when n=304 then 'f0c24000-0000-4000-8000-000000000202'::uuid else 'f0c24000-0000-4000-8000-000000000201'::uuid end;
set local role authenticated;
set local request.jwt.claim.sub='f0c24000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c24000-0000-4000-8000-000000000201'; t uuid:='f0c24000-0000-4000-8000-000000000301';
 t2 uuid:='f0c24000-0000-4000-8000-000000000302'; rated uuid:='f0c24000-0000-4000-8000-000000000303';
 a uuid:='f0c24000-0000-4000-8000-000000000002'; b uuid:='f0c24000-0000-4000-8000-000000000003';
 c uuid:='f0c24000-0000-4000-8000-000000000004'; hidden uuid:='f0c24000-0000-4000-8000-000000000005';
 d uuid:='f0c24000-0000-4000-8000-000000000006'; unconfirmed uuid:='f0c24000-0000-4000-8000-000000000007'; pa uuid; pb uuid; r jsonb;
begin
 r:=public.competition_registration_candidates(e,t,'Registration QA');
 insert into registration_qa values('Director lookup independent of public visibility, excludes unconfirmed/contact info',
   jsonb_array_length(r)=6 and exists(select 1 from jsonb_array_elements(r) x where x->>'id'=hidden::text)
   and not exists(select 1 from jsonb_array_elements(r) x where x->>'id'=unconfirmed::text or x?'email'));
 insert into registration_qa values('Minimum search and literal wildcard',
   jsonb_array_length(public.competition_registration_candidates(e,t,'R'))=0 and
   jsonb_array_length(public.competition_registration_candidates(e,t,'%%'))=0);
 r:=public.competition_registration_write(e,t,'register',a); pa:=(r->>'participant_id')::uuid;
 insert into registration_qa values('First registration persisted',r->>'status'='registered' and (r->>'changed')::boolean);
 r:=public.competition_registration_write(e,t,'register',a);
 insert into registration_qa values('Retry reuses existing entry',not (r->>'changed')::boolean and r->>'participant_id'=pa::text);
 r:=public.competition_registration_write(e,t,'register',b); pb:=(r->>'participant_id')::uuid;
 begin
  perform public.competition_registration_write(e,t,'register',c);
  insert into registration_qa values('Tournament capacity enforced',false);
 exception when invalid_parameter_value then insert into registration_qa values('Tournament capacity enforced',true); end;
 begin
  perform public.competition_registration_write(e,t,'register',unconfirmed);
  insert into registration_qa values('Unconfirmed UUID cannot register',false);
 exception when insufficient_privilege then insert into registration_qa values('Unconfirmed UUID cannot register',true); end;
 r:=public.competition_registration_write(e,t,'check_in',pa);
 insert into registration_qa values('Check in persisted',r->>'status'='checked_in' and (r->>'changed')::boolean);
 r:=public.competition_registration_write(e,t,'check_in',pa);
 insert into registration_qa values('Check in retry idempotent',not (r->>'changed')::boolean);
 r:=public.competition_registration_write(e,t,'withdraw',pb);
 insert into registration_qa values('Withdrawal releases tournament capacity',r->>'status'='withdrawn');
 r:=public.competition_registration_write(e,t,'register',c);
 insert into registration_qa values('New entry after withdrawal',r->>'status'='registered');
 r:=public.competition_registration_write(e,t2,'register',a);
 insert into registration_qa values('Parent event identity reused',r->>'participant_id'=pa::text);
 begin
  perform public.competition_registration_write(e,t2,'register',d);
  insert into registration_qa values('Event capacity enforced across child tournaments',false);
 exception when invalid_parameter_value then insert into registration_qa values('Event capacity enforced across child tournaments',true); end;
 begin
  perform public.competition_registration_write(e,rated,'register',a);
  insert into registration_qa values('Rated registrations fail closed',false);
 exception when invalid_parameter_value then insert into registration_qa values('Rated registrations fail closed',true); end;
 begin
  perform public.competition_registration_candidates(e,'f0c24000-0000-4000-8000-000000000304','Registration');
  insert into registration_qa values('Cross-event tournament denied',false);
 exception when insufficient_privilege then insert into registration_qa values('Cross-event tournament denied',true); end;
 begin
  perform public.competition_registration_write('f0c24000-0000-4000-8000-000000000202','f0c24000-0000-4000-8000-000000000304','register',a);
  insert into registration_qa values('Cross-organization write denied',false);
 exception when insufficient_privilege then insert into registration_qa values('Cross-organization write denied',true); end;
 r:=public.competition_record(e,t,true,null,0,'');
 insert into registration_qa values('Roster reports checked-in and withdrawn accurately',
   (r->>'entry_count')::int=2 and (r->>'roster_count')::int=3 and r->'tournament'->>'status'='registration'
   and exists(select 1 from jsonb_array_elements(r->'roster') x where x->>'id'=pa::text and x->>'status'='checked_in')
   and exists(select 1 from jsonb_array_elements(r->'roster') x where x->>'id'=pb::text and x->>'status'='withdrawn'));
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin
  perform public.competition_registration_candidates(e,t,'Registration QA');
  insert into registration_qa values('Player cannot search registration directory',false);
 exception when insufficient_privilege then insert into registration_qa values('Player cannot search registration directory',true); end;
 begin
  perform public.competition_registration_write(e,t,'check_in',pa);
  insert into registration_qa values('Player cannot check themselves in via director RPC',false);
 exception when insufficient_privilege then insert into registration_qa values('Player cannot check themselves in via director RPC',true); end;
end $$;
reset role;
insert into registration_qa values('Anons cannot execute roster commands',
  not has_function_privilege('anon','public.competition_registration_write(uuid,uuid,text,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.competition_registration_candidates(uuid,uuid,text)','EXECUTE'));
insert into registration_qa values('Exactly six audited transitions, no duplicate audit',
  (select count(*) from app_private.authorization_audit
   where organization_id='f0c24000-0000-4000-8000-000000000101' and action like 'competition_registration_%')=6);
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from registration_qa;
do $$ begin if exists(select 1 from registration_qa where not passed) then raise exception 'Registration QA failed'; end if; end $$;
rollback;
