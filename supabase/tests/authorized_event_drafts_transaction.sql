
-- UCL staging (or local disposable DB) only. All rows rolled back.
-- These are actual Postgres roles/claims, not Auth-issued access tokens.
begin;
-- Choose two vacant state-director jurisdictions without altering existing grants.
create temporary table ucl_qa_states as
select code, row_number() over (order by ord) as slot
from unnest(array['NC','SC','AK','HI','AL','AZ','AR','CA','CO','CT','DE','DC','FL','GA','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','ND','OH','OK','OR','PA','RI','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY']) with ordinality as x(code,ord)
where not exists (select 1 from app_private.director_appointments d where d.role='state' and d.state_code=code and d.revoked_at is null)
order by ord limit 2;
do $$ begin
 if (select count(*) from ucl_qa_states)<>2 then raise exception 'Two vacant state jurisdictions are required; use a disposable local database'; end if;
end $$;
grant select on ucl_qa_states to authenticated,anon;
create temporary table ucl_event_qa(test text primary key,passed boolean not null);
grant select,insert on ucl_event_qa to authenticated,anon;
insert into auth.users(id,email,raw_user_meta_data) values
('f0c20000-0000-4000-8000-000000000001','ucl-event-qa-local@example.invalid','{"display_name":"QA local"}'),
('f0c20000-0000-4000-8000-000000000002','ucl-event-qa-state@example.invalid','{"display_name":"QA state"}'),
('f0c20000-0000-4000-8000-000000000003','ucl-event-qa-national@example.invalid','{"display_name":"QA national"}'),
('f0c20000-0000-4000-8000-000000000004','ucl-event-qa-player@example.invalid','{"display_name":"QA player"}'),
('f0c20000-0000-4000-8000-000000000005','ucl-event-qa-approvednomembership@example.invalid','{"display_name":"QA approvedNoMembership"}'),
('f0c20000-0000-4000-8000-000000000006','ucl-event-qa-scorekeeper@example.invalid','{"display_name":"QA scorekeeper"}'),
('f0c20000-0000-4000-8000-000000000007','ucl-event-qa-suspended@example.invalid','{"display_name":"QA suspended"}'),
('f0c20000-0000-4000-8000-000000000008','ucl-event-qa-otherorg@example.invalid','{"display_name":"QA otherOrg"}'),
('f0c20000-0000-4000-8000-000000000009','ucl-event-qa-pending@example.invalid','{"display_name":"QA pending"}');
update auth.users set email_confirmed_at=now() where id::text like 'f0c20000-0000-4000-8000-00000000000%';
insert into public.organizations(id,name,created_by) values
('f0c20000-0000-4000-8000-000000000101','QA Fictional State A organization','f0c20000-0000-4000-8000-000000000001'),('f0c20000-0000-4000-8000-000000000102','QA Fictional other organization','f0c20000-0000-4000-8000-000000000008');
insert into public.organization_memberships(organization_id,user_id,role,status) values
('f0c20000-0000-4000-8000-000000000101','f0c20000-0000-4000-8000-000000000002','director','active'),
('f0c20000-0000-4000-8000-000000000101','f0c20000-0000-4000-8000-000000000003','director','active'),
('f0c20000-0000-4000-8000-000000000101','f0c20000-0000-4000-8000-000000000004','director','active'),
('f0c20000-0000-4000-8000-000000000101','f0c20000-0000-4000-8000-000000000006','scorekeeper','active'),
('f0c20000-0000-4000-8000-000000000101','f0c20000-0000-4000-8000-000000000007','director','suspended'),
('f0c20000-0000-4000-8000-000000000101','f0c20000-0000-4000-8000-000000000009','director','active');
insert into app_private.director_appointments(user_id,role,state_code) values
('f0c20000-0000-4000-8000-000000000001','local',(select code from ucl_qa_states where slot=1)),('f0c20000-0000-4000-8000-000000000002','state',(select code from ucl_qa_states where slot=1)),('f0c20000-0000-4000-8000-000000000003','national',null),
('f0c20000-0000-4000-8000-000000000005','local',(select code from ucl_qa_states where slot=1)),('f0c20000-0000-4000-8000-000000000006','local',(select code from ucl_qa_states where slot=1)),('f0c20000-0000-4000-8000-000000000007','local',(select code from ucl_qa_states where slot=1));
insert into public.director_applications(applicant_user_id,requested_role,state_code,statement)
values('f0c20000-0000-4000-8000-000000000009','local',(select code from ucl_qa_states where slot=1),'Fictional pending application');
set local role authenticated;
set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000001';

insert into ucl_event_qa values ('State A local creates State A draft',public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05') is not null);
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=2),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('State A local cannot create State B draft',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('State A local cannot create State B draft',true);
end $$;

do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000102','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('State A local cannot create draft in another organization',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('State A local cannot create draft in another organization',true);
end $$;

do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city','XX','2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('invalid state code denied',false);
exception when invalid_parameter_value then
  insert into ucl_event_qa values ('invalid state code denied',true);
end $$;

do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','x','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('invalid event name denied',false);
exception when invalid_parameter_value then
  insert into ucl_event_qa values ('invalid event name denied',true);
end $$;

do $$ begin
 insert into public.events(organization_id,name,starts_at,state,status) values('f0c20000-0000-4000-8000-000000000101','Bypass','2027-01-15',(select code from ucl_qa_states where slot=2),'live');
 insert into ucl_event_qa values ('direct event insert remains blocked',false);
exception when insufficient_privilege then insert into ucl_event_qa values ('direct event insert remains blocked',true); end $$;
set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000002';

insert into ucl_event_qa values ('State A state creates State A draft',public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05') is not null);
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=2),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('State A state cannot create State B draft',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('State A state cannot create State B draft',true);
end $$;

set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000003';

insert into ucl_event_qa values ('national can create State B draft with membership',public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=2),'2027-01-15 18:00:00-05') is not null);
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000102','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('national cannot create in unassigned organization',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('national cannot create in unassigned organization',true);
end $$;

set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000004';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('org manager without league appointment denied',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('org manager without league appointment denied',true);
end $$;

set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000009';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('pending application with membership denied',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('pending application with membership denied',true);
end $$;

set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000005';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('approved local without org membership denied',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('approved local without org membership denied',true);
end $$;

set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000006';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('scorekeeper with appointment cannot create event',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('scorekeeper with appointment cannot create event',true);
end $$;

set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000007';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('suspended org manager denied',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('suspended org manager denied',true);
end $$;

reset role;
update app_private.director_appointments set revoked_at=now() where user_id='f0c20000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000001';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('revoked local denied immediately',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('revoked local denied immediately',true);
end $$;

reset role;
set local role anon;
set local request.jwt.claim.sub = '';
do $$ begin
  perform public.create_league_event_draft('f0c20000-0000-4000-8000-000000000101','Fictional QA event','Fictional venue','Fictional city',(select code from ucl_qa_states where slot=1),'2027-01-15 18:00:00-05');
  insert into ucl_event_qa values ('anonymous cannot create draft',false);
exception when insufficient_privilege then
  insert into ucl_event_qa values ('anonymous cannot create draft',true);
end $$;

reset role;
insert into ucl_event_qa values ('exactly three private local drafts created',
(select count(*)=3 and bool_and(status='draft' and event_tier='local') from public.events where organization_id='f0c20000-0000-4000-8000-000000000101'));
insert into ucl_event_qa values ('each successful draft created an audit record',
(select count(*)=3 from app_private.authorization_audit a
 join public.events e on e.id=(a.details->>'event_id')::uuid
 where a.organization_id='f0c20000-0000-4000-8000-000000000101' and a.action='league_event_draft_created' and e.organization_id=a.organization_id));
insert into ucl_event_qa values ('public RPC is invoker only and anonymous denied',
(select not p.prosecdef and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE')
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_league_event_draft'));
select count(*) as total_checks,count(*) filter(where passed) as passed,
coalesce(jsonb_agg(test) filter(where not passed),'[]'::jsonb) as failed from ucl_event_qa;
do $$ begin if exists(select 1 from ucl_event_qa where not passed) then
raise exception 'UCL event authorization QA failures: %',(select string_agg(test,', ') from ucl_event_qa where not passed);
end if;end $$;
rollback;

