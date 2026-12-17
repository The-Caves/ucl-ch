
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
create temporary table ucl_competition_qa(test text primary key,passed boolean not null);
grant select,insert on ucl_competition_qa to authenticated,anon;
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
do $$
declare e uuid:=gen_random_uuid(); t uuid; fields jsonb; tf jsonb; detail jsonb; fmt text;
begin
 fields:=jsonb_build_object('organization_id','f0c20000-0000-4000-8000-000000000101','state',(select code from ucl_qa_states where slot=1),
 'event_tier','local','name','QA Draft','venue','Test Hall','city','Test City','time_zone','America/New_York',
 'starts_local','2027-01-15T18:00','ends_local','2027-01-15T22:00','registration_opens_local','2027-01-01T12:00','registration_closes_local','2027-01-15T17:00','participant_capacity',128);
 perform public.competition_write('create_event',e,null,null,fields);
 detail:=public.competition_event_detail(e,0);
 insert into ucl_competition_qa values('Venue-local time and capacity saved',(detail->'event'->>'starts_at')::timestamptz='2027-01-15 23:00:00+00'::timestamptz and (detail->'event'->>'participant_capacity')::integer=128);
 begin
  perform public.competition_write('schedule_event',e,null,0,'{}');
  insert into ucl_competition_qa values('Cannot schedule without tournament',false);
 exception when invalid_parameter_value then insert into ucl_competition_qa values('Cannot schedule without tournament',true); end;
 begin
  perform public.competition_write('edit_event',e,null,0,fields||'{"event_tier":"national"}');
  insert into ucl_competition_qa values('Local cannot elevate event tier',false);
 exception when insufficient_privilege then insert into ucl_competition_qa values('Local cannot elevate event tier',true); end;
 perform public.competition_write('edit_event',e,null,0,fields||'{"name":"Updated QA Draft"}');
 begin
  perform public.competition_write('edit_event',e,null,0,fields);
  insert into ucl_competition_qa values('Stale revision denied',false);
 exception when serialization_failure then insert into ucl_competition_qa values('Stale revision denied',true); end;
 foreach fmt in array array['singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap'] loop
  t:=gen_random_uuid();
  tf:=jsonb_build_object('name','QA '||fmt,'format',fmt,'elimination','double','entry_fee_cents',1250,'entry_capacity',64,'seeding_method','random');
  if fmt in ('singles_swap','doubles_swap') then tf:=tf||'{"qualification_rounds":4,"pairing_method":"top_bottom"}'; end if;
  perform public.competition_write('create_tournament',e,t,null,tf);
  insert into ucl_competition_qa values('Create '||fmt,true);
 end loop;
 perform public.competition_write('edit_tournament',e,t,0,tf||'{"entry_fee_cents":2000}');
 detail:=public.competition_event_detail(e,0);
 insert into ucl_competition_qa values('Five tournaments and edited cents saved',(detail->>'tournament_count')::int=5 and exists(select 1 from jsonb_array_elements(detail->'tournaments') x where x->>'id'=t::text and (x->>'entry_fee_cents')::integer=2000));
 perform public.competition_write('schedule_event',e,null,1,'{}');
 insert into ucl_competition_qa values('Schedule persists',public.competition_event_detail(e,0)->'event'->>'status'='scheduled');
 perform public.competition_write('cancel_tournament',e,t,1,'{"reason":"QA cancellation"}');
 perform public.competition_write('cancel_event',e,null,2,'{"reason":"QA cancellation"}');
 detail:=public.competition_event_detail(e,0);
 insert into ucl_competition_qa values('Cancel cascades to all drafts',detail->'event'->>'status'='cancelled' and not exists(select 1 from jsonb_array_elements(detail->'tournaments') x where x->>'status'<>'cancelled'));
 insert into ucl_competition_qa values('Cancellation audit present',exists(select 1 from jsonb_array_elements(detail->'audit') x where x->>'action'='competition_cancel_event' and x->>'reason'='QA cancellation'));
 perform set_config('request.jwt.claim.sub','f0c20000-0000-4000-8000-000000000004',true);
 begin
  perform public.competition_event_detail(e,0);
  insert into ucl_competition_qa values('Non-director manager cannot access detail',false);
 exception when insufficient_privilege then insert into ucl_competition_qa values('Non-director manager cannot access detail',true); end;
end $$;
reset role;
insert into ucl_competition_qa values('Anon cannot execute competition RPCs',not has_function_privilege('anon','public.competition_write(text,uuid,uuid,bigint,jsonb)','EXECUTE') and not has_function_privilege('anon','public.competition_event_detail(uuid,integer)','EXECUTE'));
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(test) filter(where not passed),'[]') failed from ucl_competition_qa;
do $$ begin if exists(select 1 from ucl_competition_qa where not passed) then raise exception 'Competition QA failed'; end if; end $$;
rollback;
