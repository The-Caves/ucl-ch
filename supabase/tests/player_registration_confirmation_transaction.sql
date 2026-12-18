-- Rollback-only contract: reviewed settings are checked against current rows
-- under the same parent/child locks as every authorized registration write.
begin;
create temp table registration_confirmation_qa(name text primary key,passed boolean not null);
grant select,insert on registration_confirmation_qa to authenticated;
create function pg_temp.confirm_id(n int) returns uuid language sql immutable
as $$ select ('f0c48000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
grant execute on function pg_temp.confirm_id(int) to authenticated;
create function pg_temp.review_token(tid uuid) returns text language sql stable
as $$ select v->>'configuration_token' from jsonb_array_elements(public.player_registration_options()) v
 where v->>'tournament_id'=tid::text $$;
grant execute on function pg_temp.review_token(uuid) to authenticated;
create function pg_temp.expect_registration_error(label text,e uuid,t uuid,token text,partner uuid,code text,message_fragment text)
returns void language plpgsql
as $$
begin
  begin
    perform public.player_register(e,t,token,partner);
    insert into registration_confirmation_qa values(label,false);
  exception when others then
    insert into registration_confirmation_qa values(label,sqlstate=code and strpos(sqlerrm,message_fragment)>0);
  end;
end $$;
grant execute on function pg_temp.expect_registration_error(text,uuid,uuid,text,uuid,text,text) to authenticated;

insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select pg_temp.confirm_id(n),'ucl-confirmation-qa-'||n||'@example.invalid',
 jsonb_build_object('display_name','Confirmation QA '||n),now() from generate_series(1,7)n;
update public.profiles set discoverable=true where id in(select pg_temp.confirm_id(n) from generate_series(1,7)n);
insert into public.organizations(id,name,created_by) values(pg_temp.confirm_id(101),'Confirmation QA Org',pg_temp.confirm_id(1));
insert into app_private.director_appointments(user_id,role,state_code) values(pg_temp.confirm_id(1),'local','NC');
insert into public.events(id,organization_id,name,venue,city,state,event_tier,starts_at,status,registration_opens_at,registration_closes_at,participant_capacity,door_fee_cents)
values
 (pg_temp.confirm_id(201),pg_temp.confirm_id(101),'Confirmation QA Event','Confirmation QA Venue','Raleigh','NC','local',
  now()+interval '2 days','scheduled',now()-interval '1 day',now()+interval '1 day',20,0),
 (pg_temp.confirm_id(202),pg_temp.confirm_id(101),'Second Confirmation QA Event','Second QA Venue','Raleigh','NC','local',
  now()+interval '2 days','scheduled',null,null,20,0);
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,entry_capacity,round_limit,seeding_method)
select pg_temp.confirm_id(n),pg_temp.confirm_id(101),pg_temp.confirm_id(case when n>=304 then 202 else 201 end),
 'Confirmation QA '||n,'singles','single',4,4,'manual' from generate_series(301,306)n;
-- Both partners must qualify under the unchanged official doubles policy.
insert into app_private.player_rating_snapshots(profile_id,discipline,completed_games,recorded_rounds,csr,ppr,source_version,algorithm_version)
values (pg_temp.confirm_id(2),'doubles',10,50,700,7,'confirmation-qa','qa'),
 (pg_temp.confirm_id(3),'doubles',10,50,400,7,'confirmation-qa','qa'),
 (pg_temp.confirm_id(5),'doubles',10,50,700,7,'confirmation-qa','qa');

insert into registration_confirmation_qa values
 ('Configuration helper not granted to authenticated',not has_function_privilege('authenticated','app_private.registration_configuration_token(public.events,public.tournaments)','execute')),
 ('No legacy unversioned registration overload',to_regprocedure('public.player_register(uuid,uuid,uuid)') is null),
 ('Configuration trigger functions not granted to authenticated',not has_function_privilege('authenticated','app_private.bump_event_registration_config()','execute') and not has_function_privilege('authenticated','app_private.bump_tournament_registration_config()','execute'));

set local role authenticated;
do $$
declare
 e uuid:=pg_temp.confirm_id(201); t uuid:=pg_temp.confirm_id(301); sibling uuid:=pg_temp.confirm_id(302);
 director uuid:=pg_temp.confirm_id(1); player uuid:=pg_temp.confirm_id(2);
 before_token text; current_token text; sibling_token text; other_event_token text;
 event_fields jsonb; tournament_fields jsonb; change_field text; change_value jsonb; label text; n int;
 e_revision bigint:=0; t_revision bigint:=1; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',director::text,true);
 for n in 301..306 loop
  perform public.set_player_registration(pg_temp.confirm_id(case when n>=304 then 202 else 201 end),pg_temp.confirm_id(n),0,true);
 end loop;
 perform set_config('request.jwt.claim.sub',player::text,true);
 before_token:=pg_temp.review_token(t); sibling_token:=pg_temp.review_token(sibling); other_event_token:=pg_temp.review_token(pg_temp.confirm_id(304));
 insert into registration_confirmation_qa values
  ('Discovery has scoped version tokens',before_token ~ '^[0-9a-f]{64}$' and sibling_token ~ '^[0-9a-f]{64}$' and other_event_token ~ '^[0-9a-f]{64}$'
   and before_token<>sibling_token and before_token<>other_event_token);
 perform pg_temp.expect_registration_error('Missing confirmation fails closed',e,t,null,null,'40001','Refresh and review');
 perform pg_temp.expect_registration_error('Malformed confirmation fails closed',e,t,'bad',null,'40001','Refresh and review');
 perform pg_temp.expect_registration_error('Another tournament token cannot confirm',e,t,sibling_token,null,'40001','Refresh and review');
 perform pg_temp.expect_registration_error('Another event token cannot confirm',e,t,other_event_token,null,'40001','Refresh and review');

 -- Real authorized director event edits, keeping all other values constant.
 event_fields:=jsonb_build_object('name','Confirmation QA Event','venue','Confirmation QA Venue','city','Raleigh',
  'state','NC','event_tier','local','time_zone','UTC','starts_local',(now()+interval '2 days') at time zone 'UTC',
  'registration_opens_local',(now()-interval '1 day') at time zone 'UTC',
  'registration_closes_local',(now()+interval '1 day') at time zone 'UTC','participant_capacity',20,'door_fee_cents',0);
 for label,change_field,change_value in values
  ('door fee','door_fee_cents',to_jsonb(500)),('event schedule','starts_local',to_jsonb((now()+interval '3 days') at time zone 'UTC')),
  ('inherited opening','registration_opens_local',to_jsonb((now()-interval '2 days') at time zone 'UTC')),
  ('inherited closing','registration_closes_local',to_jsonb((now()+interval '36 hours') at time zone 'UTC')),
  ('event capacity','participant_capacity',to_jsonb(30)),('event location','city',to_jsonb('Cary'::text))
 loop
  perform set_config('request.jwt.claim.sub',director::text,true);
  event_fields:=event_fields||jsonb_build_object(change_field,change_value);
  perform public.competition_write('edit_event',e,null,e_revision,event_fields);
  e_revision:=e_revision+1;
  perform set_config('request.jwt.claim.sub',player::text,true);
  perform pg_temp.expect_registration_error('Stale '||label||' rejected',e,t,before_token,null,'40001','Refresh and review');
  current_token:=pg_temp.review_token(t);
  insert into registration_confirmation_qa values
   ('Changing '||label||' rotates affected child tokens only',current_token is not null and current_token<>before_token
    and pg_temp.review_token(sibling)<>sibling_token and pg_temp.review_token(pg_temp.confirm_id(304))=other_event_token);
  before_token:=current_token; sibling_token:=pg_temp.review_token(sibling);
 end loop;
 -- An exact no-op edit increments the manager's operational revision but not
 -- the reviewed configuration token.
 perform set_config('request.jwt.claim.sub',director::text,true);
 perform public.competition_write('edit_event',e,null,e_revision,event_fields);
 perform set_config('request.jwt.claim.sub',player::text,true);
 insert into registration_confirmation_qa values('No-op event edit preserves token',pg_temp.review_token(t)=before_token);

 tournament_fields:=jsonb_build_object('name','Confirmation QA 301','format','singles','elimination','single',
   'entry_capacity',4,'round_limit',4,'seeding_method','manual','entry_fee_enabled',false,'entry_fee_cents',0);
 for label,change_value in values
  ('entry fee enabled',jsonb_build_object('entry_fee_enabled',true,'entry_fee_cents',1500)),
  ('entry fee amount',jsonb_build_object('entry_fee_cents',2500)),
  ('format',jsonb_build_object('format','fixed_doubles')),
  ('elimination',jsonb_build_object('elimination','double')),
  ('CSR eligibility',jsonb_build_object('csr_min',500)),
  ('PPR eligibility',jsonb_build_object('ppr_min',5)),
  ('tournament schedule',jsonb_build_object('starts_local',(now()+interval '4 days') at time zone 'UTC')),
  ('tournament window',jsonb_build_object('registration_closes_local',(now()+interval '2 days') at time zone 'UTC')),
  ('tournament capacity',jsonb_build_object('entry_capacity',3))
 loop
  perform set_config('request.jwt.claim.sub',director::text,true);
  tournament_fields:=tournament_fields||change_value;
  perform public.competition_write('edit_tournament',e,t,t_revision,tournament_fields);
  t_revision:=t_revision+1;
  perform set_config('request.jwt.claim.sub',player::text,true);
  perform pg_temp.expect_registration_error('Stale '||label||' rejected',e,t,before_token,null,'40001','Refresh and review');
  current_token:=pg_temp.review_token(t);
  insert into registration_confirmation_qa values
   ('Changing '||label||' rotates only edited tournament token',current_token is not null and current_token<>before_token
    and pg_temp.review_token(sibling)=sibling_token);
  before_token:=current_token;
 end loop;
 perform set_config('request.jwt.claim.sub',director::text,true);
 perform public.competition_write('edit_tournament',e,t,t_revision,tournament_fields);
 t_revision:=t_revision+1;
 perform set_config('request.jwt.claim.sub',player::text,true);
 insert into registration_confirmation_qa values('No-op tournament edit preserves token',pg_temp.review_token(t)=before_token);
 perform set_config('request.jwt.claim.sub',director::text,true);
 perform public.set_player_registration(e,t,t_revision,false);
 perform public.set_player_registration(e,t,t_revision+1,true);
 perform set_config('request.jwt.claim.sub',player::text,true);
 perform pg_temp.expect_registration_error('Opt-out and re-enable requires new confirmation',e,t,before_token,null,'40001','Refresh and review');
 current_token:=pg_temp.review_token(t);
 select v into r from jsonb_array_elements(public.player_registration_options()) v where v->>'tournament_id'=t::text;
 insert into registration_confirmation_qa values('Refreshed discovery reflects actual reviewed fee schedule format limits and token',
  r->>'format'='fixed_doubles' and (r->>'entry_fee_cents')::int=2500 and (r->>'door_fee_cents')::int=500
  and (r->>'csr_min')::int=500 and (r->>'ppr_min')::numeric=5
  and (r->>'entry_capacity')::int=3 and (r->>'participant_capacity')::int=30
  and (r->>'starts_at')::timestamptz=now()+interval '4 days'
  and (r->>'closes_at')::timestamptz=now()+interval '2 days'
  and r->>'configuration_token'=current_token and current_token<>before_token);
 perform pg_temp.expect_registration_error('Ineligible doubles partner cannot use valid reviewed token',e,t,current_token,pg_temp.confirm_id(3),'22023','official rating requirements');
 perform pg_temp.expect_registration_error('Unrated doubles partner cannot use valid reviewed token',e,t,current_token,pg_temp.confirm_id(4),'22023','official rating requirements');
end $$;
reset role;
insert into registration_confirmation_qa values
 ('Rejected stale and ineligible requests created no participants',not exists(select 1 from public.event_participants where event_id=pg_temp.confirm_id(201))),
 ('Rejected stale and ineligible requests created no entries',not exists(select 1 from public.tournament_entries where event_id=pg_temp.confirm_id(201))),
 ('Rejected stale and ineligible requests created no rating decisions',not exists(select 1 from app_private.registration_rating_decisions where event_id=pg_temp.confirm_id(201))),
 ('Rejected stale and ineligible requests created no notices',not exists(select 1 from app_private.registration_notices where event_id=pg_temp.confirm_id(201)));

set local role authenticated;
do $$
declare e uuid:=pg_temp.confirm_id(201); t uuid:=pg_temp.confirm_id(301); sibling uuid:=pg_temp.confirm_id(302);
 player uuid:=pg_temp.confirm_id(2); director uuid:=pg_temp.confirm_id(1); token text; sibling_token text; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',player::text,true);
 token:=pg_temp.review_token(t); sibling_token:=pg_temp.review_token(sibling);
 perform set_config('request.jwt.claim.sub',director::text,true);
 perform public.competition_registration_write(e,sibling,'register',pg_temp.confirm_id(6));
 perform set_config('request.jwt.claim.sub',player::text,true);
 insert into registration_confirmation_qa values('Other player first registration and sibling write preserve tokens',
  pg_temp.review_token(t)=token and pg_temp.review_token(sibling)=sibling_token);
 r:=public.player_register(e,sibling,sibling_token);
 insert into registration_confirmation_qa values('Second player registers using originally reviewed token',(r->>'changed')::boolean);
 r:=public.player_register(e,t,token,pg_temp.confirm_id(5));
 insert into registration_confirmation_qa values('Freshly confirmed eligible doubles registration succeeds',(r->>'changed')::boolean and r->>'status'='registered');
 r:=public.player_register(e,t,token,pg_temp.confirm_id(5));
 insert into registration_confirmation_qa values('Exact retry after draft transition is idempotent',not (r->>'changed')::boolean and pg_temp.review_token(t)=token);
end $$;
reset role;
insert into registration_confirmation_qa values
 ('Successful reconfirmation records exactly two official decisions',(select count(*) from app_private.registration_rating_decisions where tournament_id=pg_temp.confirm_id(301))=2),
 ('Successful reconfirmation and retry produce exactly one notice',(select count(*) from app_private.registration_notices where tournament_id=pg_temp.confirm_id(301))=1);

-- Freeze and seed after discovery. Model true closed/frozen/locked states
-- without changing the historical lifecycle policies or requiring a live host.
create temp table reviewed_gate_tokens(tournament_id uuid primary key,token text not null);
grant insert,select on reviewed_gate_tokens to authenticated;
set local role authenticated;
set local request.jwt.claim.sub='f0c48000-0000-4000-8000-000000000002';
insert into reviewed_gate_tokens select pg_temp.confirm_id(n),pg_temp.review_token(pg_temp.confirm_id(n)) from generate_series(304,305)n;
set local request.jwt.claim.sub='f0c48000-0000-4000-8000-000000000001';
select public.competition_registration_write(pg_temp.confirm_id(202),pg_temp.confirm_id(305),'register',pg_temp.confirm_id(6));
reset role;
update public.tournaments set frozen=true where id=pg_temp.confirm_id(304);
update public.tournament_entries set seed=1 where tournament_id=pg_temp.confirm_id(305);
-- Close in the near future, discover while actually open, then wait for the
-- real deadline. This tests expiry even inside a pre-existing transaction.
update public.tournaments set registration_closes_at=clock_timestamp()+interval '3 seconds' where id=pg_temp.confirm_id(306);
set local role authenticated;
set local request.jwt.claim.sub='f0c48000-0000-4000-8000-000000000002';
insert into reviewed_gate_tokens values(pg_temp.confirm_id(306),pg_temp.review_token(pg_temp.confirm_id(306)));
reset role;
select pg_sleep_until((select registration_closes_at+interval '20 milliseconds' from public.tournaments where id=pg_temp.confirm_id(306)));
set local role authenticated;
do $$
declare e uuid:=pg_temp.confirm_id(202); token text; n int;
begin
 perform set_config('request.jwt.claim.sub',pg_temp.confirm_id(2)::text,true);
 for n in 304..306 loop
  select g.token into token from reviewed_gate_tokens g where g.tournament_id=pg_temp.confirm_id(n);
  perform pg_temp.expect_registration_error(case n when 304 then 'Frozen tournament rejects reviewed token'
    when 305 then 'Seeded tournament rejects reviewed token' else 'Expired window rejects previously reviewed current token' end,
    e,pg_temp.confirm_id(n),token,null,'22023',case n when 304 then 'editable scheduled tournament'
    when 305 then 'Registration is locked' else 'registration window is closed' end);
  insert into registration_confirmation_qa values('Unavailable tournament removed from discovery '||n,pg_temp.review_token(pg_temp.confirm_id(n)) is null);
 end loop;
end $$;
reset role;
insert into registration_confirmation_qa values
 ('Frozen and expired tournaments have no entries',not exists(select 1 from public.tournament_entries where tournament_id in(pg_temp.confirm_id(304),pg_temp.confirm_id(306)))),
 ('Locked tournament retains exactly the original seed',(select count(*) from public.tournament_entries where tournament_id=pg_temp.confirm_id(305) and seed=1)=1
   and (select count(*) from public.tournament_entries where tournament_id=pg_temp.confirm_id(305))=1);
select count(*) as checks,count(*) filter(where passed) as passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') as failures from registration_confirmation_qa;
do $$ begin if exists(select 1 from registration_confirmation_qa where not passed) then raise exception 'Player registration confirmation regression failed: %',(select jsonb_agg(name) from registration_confirmation_qa where not passed); end if;end $$;
rollback;
