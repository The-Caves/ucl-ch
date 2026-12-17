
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
 'venue_id','','save_venue',true,'venue_address','100 Fictional QA St','postal_code','12345','door_fee_cents',500,
 'starts_local','2027-01-15T18:00','ends_local','2027-01-15T22:00','registration_opens_local','2027-01-01T12:00','registration_closes_local','2027-01-15T17:00','participant_capacity',128);
 perform public.competition_write('create_event',e,null,null,fields);
 detail:=public.competition_event_detail(e,0);
 insert into ucl_competition_qa values('Normalized saved venue and door fee',(detail->'event'->>'door_fee_cents')::int=500 and (detail->'event'->>'venue_id') is not null and jsonb_array_length(public.competition_venues('f0c20000-0000-4000-8000-000000000101','Test Hall'))=1);
 fields:=fields||jsonb_build_object('venue_id',detail->'event'->>'venue_id','venue_address','Incorrect replacement','postal_code','00000');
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
 insert into ucl_competition_qa values('Saved venue canonical address',public.competition_event_detail(e,0)->'event'->>'venue_address'='100 Fictional QA St');
 begin
  perform public.competition_write('edit_event',e,null,0,fields);
  insert into ucl_competition_qa values('Stale revision denied',false);
 exception when serialization_failure then insert into ucl_competition_qa values('Stale revision denied',true); end;
 foreach fmt in array array['singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap'] loop
  t:=gen_random_uuid();
  tf:=jsonb_build_object('name','QA '||fmt,'format',fmt,'elimination','double','entry_fee_cents',1250,'entry_fee_enabled',true,'entry_capacity',64,'seeding_method','random','csr_min',1400,'csr_max',1600,'ppr_min',5.5,'ppr_max',8,'starts_local','2027-01-15T19:00');
  if fmt in ('singles_swap','doubles_swap') then tf:=tf||'{"qualification_rounds":4,"pairing_method":"top_bottom"}'; end if;
  perform public.competition_write('create_tournament',e,t,null,tf);
  insert into ucl_competition_qa values('Create '||fmt,true);
 end loop;
 begin
  perform public.competition_write('edit_tournament',e,t,0,tf||'{"ppr_max":3}');
  insert into ucl_competition_qa values('Invalid eligibility range denied',false);
 exception when check_violation then insert into ucl_competition_qa values('Invalid eligibility range denied',true); end;
 perform public.competition_write('edit_tournament',e,t,0,tf||'{"entry_fee_cents":2000}');
 detail:=public.competition_record(e,t,false,null,0,'');
 insert into ucl_competition_qa values('Tournament direct route and eligibility saved',(detail->'tournament'->>'csr_min')::integer=1400 and (detail->'tournament'->>'ppr_min')::numeric=5.5 and (detail->'tournament'->>'entry_fee_enabled')::boolean);
 insert into ucl_competition_qa values('Tournament roster is scoped and empty',public.competition_record(e,t,true,null,0,'')->>'roster_count'='0');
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
  perform public.competition_record(e,t,true,null,0,'');
  insert into ucl_competition_qa values('Non-director manager cannot access detail',false);
 exception when insufficient_privilege then insert into ucl_competition_qa values('Non-director manager cannot access detail',true); end;
 insert into ucl_competition_qa values('Non-director cannot list venues',jsonb_array_length(public.competition_venues('f0c20000-0000-4000-8000-000000000101',''))=0);
end $$;
reset role;
-- Populate one roster manually as fixture setup; directors still cannot write
-- entries directly and the transaction rolls back every synthetic row.
insert into public.event_participants(id,organization_id,event_id,profile_id,display_name)
select 'f0c20000-0000-4000-8000-000000000201',organization_id,id,'f0c20000-0000-4000-8000-000000000004','QA Registered Player'
from public.events where name='Updated QA Draft' and organization_id='f0c20000-0000-4000-8000-000000000101';
insert into public.tournament_entries(id,organization_id,event_id,tournament_id,display_name,status)
select 'f0c20000-0000-4000-8000-000000000202',organization_id,event_id,id,'QA Registered Player','checked_in'
from public.tournaments where name='QA singles' and organization_id='f0c20000-0000-4000-8000-000000000101';
insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
select organization_id,event_id,tournament_id,id,'f0c20000-0000-4000-8000-000000000201',1
from public.tournament_entries where id='f0c20000-0000-4000-8000-000000000202';
create temporary table ucl_roster_scope as
select event_id,id as tournament_id from public.tournaments where organization_id='f0c20000-0000-4000-8000-000000000101' and name='QA singles';
grant select on ucl_roster_scope to authenticated;
set local role authenticated;
set local request.jwt.claim.sub = 'f0c20000-0000-4000-8000-000000000001';
insert into ucl_competition_qa
select 'Registered player roster safe profile',
  (r->>'roster_count')::integer=1 and r->'roster'->0->>'display_name'='QA Registered Player'
  and r->'roster'->0->>'status'='checked_in' and (r->'roster'->0->>'has_profile')::boolean
  and not (r->'roster'->0 ? 'email') and not (r->'roster'->0 ? 'profile_id')
from (select public.competition_record(event_id,tournament_id,true,null,0,'Registered') as r from ucl_roster_scope) q;
insert into ucl_competition_qa
select 'Unrelated player cannot be opened',public.competition_record(event_id,tournament_id,true,'f0c20000-0000-4000-8000-000000000999',0,'')->>'roster_count'='0'
from ucl_roster_scope;
reset role;
insert into ucl_competition_qa values('Anon cannot execute competition RPCs',not has_function_privilege('anon','public.competition_write(text,uuid,uuid,bigint,jsonb)','EXECUTE') and not has_function_privilege('anon','public.competition_event_detail(uuid,integer)','EXECUTE'));
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(test) filter(where not passed),'[]') failed from ucl_competition_qa;
do $$ begin if exists(select 1 from ucl_competition_qa where not passed) then raise exception 'Competition QA failed'; end if; end $$;
rollback;
