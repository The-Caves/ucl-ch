-- Rollback-only real roles, public opt-ins, confirmed score and privacy checks.
begin;
create temporary table spectator_qa(name text primary key,passed boolean not null);
grant select,insert on spectator_qa to anon,authenticated;
create temporary table spectator_state(k text primary key,v jsonb not null);
grant select,insert,update on spectator_state to anon,authenticated;
create function pg_temp.s_id(n int) returns uuid language sql immutable as $$
 select ('f0c51000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.publish(n int,child int,flag boolean) returns jsonb language plpgsql as $$
declare e public.events;t public.tournaments;
begin
 select * into e from public.events where id=pg_temp.s_id(n);
 if child is not null then select * into t from public.tournaments where id=pg_temp.s_id(child);end if;
 return public.set_spectator_publication(pg_temp.s_id(n),e.revision,e.spectator_publication_version,
  case when child is not null then pg_temp.s_id(child) end,t.revision,t.spectator_publication_version,flag);
end $$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select pg_temp.s_id(n),'ucl-spectator-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Spectator QA '||n),now()
from generate_series(1,8)n;
update public.profiles set display_name=case right(id::text,1) when '3' then 'Confidential Hidden Player' else 'Spectator QA '||right(id::text,1) end,
 city='Confidential Profile City',state=case right(id::text,1) when '6' then 'SC' else 'NC' end,discoverable=right(id::text,1) in ('2','5','6','8')
where id::text like 'f0c51000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by,public_listing) values
 (pg_temp.s_id(101),'Spectator Private Org',pg_temp.s_id(1),false),
 (pg_temp.s_id(102),'Spectator Listed Other Org',pg_temp.s_id(4),true);
insert into app_private.director_appointments(user_id,role,state_code) values
 (pg_temp.s_id(1),'local','NC'),(pg_temp.s_id(4),'local','SC');
insert into app_private.platform_admins(user_id) values(pg_temp.s_id(5));
insert into public.events(id,organization_id,name,city,state,venue,venue_address,description,event_tier,starts_at,status,door_fee_cents) values
 (pg_temp.s_id(201),pg_temp.s_id(101),'Spectator QA Event','Raleigh','NC','Public Venue','Confidential Venue Street','Confidential Event Description','local',now()+interval '1 day','scheduled',500),
 (pg_temp.s_id(202),pg_temp.s_id(102),'Spectator QA Other','Columbia','SC','Other Venue','','','local',now()+interval '2 days','scheduled',0),
 (pg_temp.s_id(203),pg_temp.s_id(101),'Spectator QA Draft','Raleigh','NC','Private Venue','','','local',now()+interval '3 days','draft',0),
 (pg_temp.s_id(204),pg_temp.s_id(101),'Spectator QA Cancelled','Raleigh','NC','Private Venue','','','local',now()+interval '4 days','cancelled',0),
 (pg_temp.s_id(205),pg_temp.s_id(101),'Spectator QA Cross State','Columbia','SC','Other Venue','','','local',now()+interval '5 days','scheduled',0);
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,status,round_limit,description,entry_fee_cents,entry_fee_enabled)
values (pg_temp.s_id(301),pg_temp.s_id(101),pg_temp.s_id(201),'Spectator QA Singles','singles','single','draft',2,'Confidential Tournament Description',100,true),
 (pg_temp.s_id(302),pg_temp.s_id(101),pg_temp.s_id(201),'Confidential Private Sibling','singles','single','live',2,'',0,false),
 (pg_temp.s_id(303),pg_temp.s_id(101),pg_temp.s_id(201),'Confidential Draft Child','singles','single','draft',2,'',0,false),
 (pg_temp.s_id(304),pg_temp.s_id(102),pg_temp.s_id(202),'Confidential Cross Tenant','singles','single','ready',2,'',0,false),
 (pg_temp.s_id(305),pg_temp.s_id(101),pg_temp.s_id(201),'Spectator QA Swap','singles_swap','single','draft',2,'',0,false),
 (pg_temp.s_id(306),pg_temp.s_id(101),pg_temp.s_id(201),'Spectator QA Paged','singles','single','ready',2,'',0,false);
update public.tournaments set qualification_rounds=2,pairing_method='random',seeding_method='qualification' where id=pg_temp.s_id(305);
insert into spectator_qa values
 ('All records default private',not exists(select 1 from public.events where spectator_published) and not exists(select 1 from public.tournaments where spectator_published)),
 ('No public base-table grant',not has_table_privilege('anon','public.events','select') and not has_table_privilege('anon','public.matches','select') and not has_table_privilege('anon','public.match_rounds','select') and not has_table_privilege('anon','public.event_participants','select')),
 ('No direct public or player mutation grants',not has_table_privilege('anon','public.events','update') and not has_table_privilege('authenticated','public.events','update') and not has_table_privilege('authenticated','public.tournaments','update')),
 ('No loose helpers',not has_function_privilege('anon','app_private.spectator_profile(uuid)','execute') and not has_function_privilege('authenticated','app_private.spectator_match_row(public.events,public.tournaments,public.matches)','execute')),
 ('Anon publication denied by grants',not has_function_privilege('anon','public.set_spectator_publication(uuid,bigint,bigint,uuid,bigint,bigint,boolean)','execute'));
set local role anon;
set local request.jwt.claim.sub='';
insert into spectator_qa values('Public listing and org listing not publication',jsonb_array_length(public.public_spectator_events('Spectator QA')->'items')=0);
do $$ begin
 begin perform public.public_spectator_event(pg_temp.s_id(201)); insert into spectator_qa values('Guessed event denied before publish',false);
 exception when insufficient_privilege then insert into spectator_qa values('Guessed event denied before publish',true);end;
 begin perform public.public_spectator_event(pg_temp.s_id(999)); insert into spectator_qa values('Unknown event denied identically',false);
 exception when insufficient_privilege then insert into spectator_qa values('Unknown event denied identically',sqlerrm='Public competition unavailable');end;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000002';
do $$ begin
 begin perform public.set_spectator_publication(pg_temp.s_id(201),0,0,null,null,null,true);insert into spectator_qa values('Player publication denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Player publication denied',true);end;
 insert into spectator_qa values('Player lacks direct private event read',not exists(select 1 from public.events where id=pg_temp.s_id(201)));
end $$;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000004';
do $$ begin
 begin perform public.set_spectator_publication(pg_temp.s_id(201),0,0,null,null,null,true);insert into spectator_qa values('Other director publication denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Other director publication denied',true);end;
end $$;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000005';
do $$ begin
 begin perform public.set_spectator_publication(pg_temp.s_id(201),0,0,null,null,null,true);insert into spectator_qa values('Platform administrator publication denied under existing write policy',false);
 exception when insufficient_privilege then insert into spectator_qa values('Platform administrator publication denied under existing write policy',true);end;
end $$;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000001';
do $$
declare e uuid:=pg_temp.s_id(201);t uuid:=pg_temp.s_id(301);r jsonb; plan uuid; b uuid;m jsonb; i int; tv bigint; cfg bigint;
begin
 begin perform public.set_spectator_publication(pg_temp.s_id(205),0,0,null,null,null,true);insert into spectator_qa values('Same-org cross-state director publication denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Same-org cross-state director publication denied',true);end;
 begin perform pg_temp.publish(203,null,true);insert into spectator_qa values('Draft event cannot publish',false);
 exception when invalid_parameter_value then insert into spectator_qa values('Draft event cannot publish',true);end;
 begin perform pg_temp.publish(204,null,true);insert into spectator_qa values('Cancelled event cannot publish',false);
 exception when invalid_parameter_value then insert into spectator_qa values('Cancelled event cannot publish',true);end;
 begin perform pg_temp.publish(201,303,true);insert into spectator_qa values('Child cannot publish before parent',false);
 exception when invalid_parameter_value then insert into spectator_qa values('Child cannot publish before parent',true);end;
 r:=pg_temp.publish(201,null,true);
 insert into spectator_qa values('Private live sibling does not reveal operational status',public.public_spectator_event(e)->'event'->>'status'='scheduled' and jsonb_array_length(public.public_spectator_event(e)->'items')=0);
 insert into spectator_qa values('Director explicitly publishes event',r->>'published'='true' and r->>'changed'='true');
 r:=pg_temp.publish(201,null,true);
 insert into spectator_qa values('Identical fresh publication idempotent',r->>'changed'='false');
 begin perform public.set_spectator_publication(e,0,0,null,null,null,false);insert into spectator_qa values('Old publication version rejected',false);
 exception when serialization_failure then insert into spectator_qa values('Old publication version rejected',true);end;
 begin perform pg_temp.publish(201,303,true);insert into spectator_qa values('Draft child cannot publish',false);
 exception when invalid_parameter_value then insert into spectator_qa values('Draft child cannot publish',true);end;
 begin perform public.set_spectator_publication(e,0,1,pg_temp.s_id(304),0,0,true);insert into spectator_qa values('Cross tenant child ID rejected',false);
 exception when insufficient_privilege then insert into spectator_qa values('Cross tenant child ID rejected',true);end;
 for i in 2..3 loop
  r:=public.competition_registration_write(e,t,'register',pg_temp.s_id(i));
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);plan:=(r->>'id')::uuid;
 perform public.competition_seed_write(e,t,'lock',plan);
 select revision,registration_config_revision into tv,cfg from public.tournaments where id=t;
 r:=pg_temp.publish(201,301,true);
 insert into spectator_qa values('Publication does not change operational or registration revisions',
  (select revision=tv and registration_config_revision=cfg from public.tournaments where id=t));
 -- The existing seed lock remains valid and generates the actual bracket.
 r:=public.competition_generate_bracket(e,t);
 insert into spectator_qa values('Locked seed launch still succeeds after publication',r->>'match_count'='1');
 r:=public.competition_board_command(e,'add',null,null,null,'Public Board 1');b:=(r->>'id')::uuid;
 r:=public.competition_board_floor(e);m:=r->'ready'->0;
 r:=public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint);
 insert into spectator_state values('assigned',r->'match');
 r:=public.competition_spectator_share(e,false);
 insert into spectator_state values('share',r->'share_code');
 -- Rounders standings use established authoritative ranking, not a new algorithm.
 t:=pg_temp.s_id(305);
 foreach i in array array[2,3,6,7] loop
  r:=public.competition_registration_write(e,t,'register',pg_temp.s_id(i));
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 perform public.competition_rounders_start(e,t,'record',1,'random');
 perform pg_temp.publish(201,305,true);
end $$;
reset role;
-- Actual match IDs and two entry IDs, no account/participant IDs in the projection.
-- Large page fixture uses the same event's two registered participants.
do $$
declare a uuid;b uuid;pa uuid;pb uuid;
begin
 select id into pa from public.event_participants where event_id=pg_temp.s_id(201) and profile_id=pg_temp.s_id(2);
 select id into pb from public.event_participants where event_id=pg_temp.s_id(201) and profile_id=pg_temp.s_id(3);
 insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status) values(pg_temp.s_id(101),pg_temp.s_id(201),pg_temp.s_id(306),'Confidential Raw Team A','checked_in') returning id into a;
 insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status) values(pg_temp.s_id(101),pg_temp.s_id(201),pg_temp.s_id(306),'Confidential Raw Team B','checked_in') returning id into b;
 insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot) values
 (pg_temp.s_id(101),pg_temp.s_id(201),pg_temp.s_id(306),a,pa,1),(pg_temp.s_id(101),pg_temp.s_id(201),pg_temp.s_id(306),b,pb,1);
 insert into public.matches(organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 select pg_temp.s_id(101),pg_temp.s_id(201),pg_temp.s_id(306),i,a,b,'ready' from generate_series(1,66)i;
end $$;
-- Extra published directory rows test deterministic page boundaries.
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
select pg_temp.s_id(400+n),pg_temp.s_id(101),'Spectator Pagination '||n,'NC','local',now()+make_interval(days=>n),'scheduled' from generate_series(1,26)n;
set local role authenticated;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000001';
do $$ begin
 perform pg_temp.publish(201,306,true);
 for i in 401..426 loop perform pg_temp.publish(i,null,true);end loop;
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare e uuid:=pg_temp.s_id(201);t uuid:=pg_temp.s_id(301);m uuid; r jsonb; p jsonb; q jsonb; sh uuid;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 r:=public.public_spectator_events('Spectator QA','NC','scheduled');
 insert into spectator_qa values('Event becomes publicly listed only after opt-in',jsonb_array_length(r->'items')=0); -- published singles/rounders are live; no private siblings counted
 r:=public.public_spectator_events('Spectator QA','NC','live');
 insert into spectator_qa values('Public operational status follows published competition',jsonb_array_length(r->'items')=1 and r->'items'->0->>'id'=e::text);
 insert into spectator_qa values('Public event exact safe fields',not (r::text like '%Confidential%') and not (r->'items'->0 ?| array['organization_id','door_fee_cents','venue_address','description','revision','registration_opens_at']));
 r:=public.public_spectator_event(e);
 insert into spectator_qa values('Only individually published children listed',jsonb_array_length(r->'items')=3 and not r::text like '%Confidential%');
 begin perform public.public_spectator_tournament(e,pg_temp.s_id(302));insert into spectator_qa values('Private sibling guessed ID denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Private sibling guessed ID denied',true);end;
 begin perform public.public_spectator_tournament(e,pg_temp.s_id(304));insert into spectator_qa values('Cross tenant guessed tournament denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Cross tenant guessed tournament denied',true);end;
 begin perform public.public_spectator_match(e,pg_temp.s_id(306),m);insert into spectator_qa values('Cross tournament guessed match denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Cross tournament guessed match denied',true);end;
 r:=public.public_spectator_match(e,t,m);
 insert into spectator_state values('before_score',r);
 insert into spectator_qa values
 ('Public match correct board and zero confirmed score',r->'match'->>'board'='Public Board 1' and r->'match'->>'score_a'='0' and r->'match'->>'score_b'='0'),
 ('Public players only canonical public names, private side masked',r::text like '%Spectator QA 2%' and r::text like '%Private Player%' and not r::text like '%Confidential%'),
 ('Public match no account or participant IDs or private data',not(r::text like '%'||pg_temp.s_id(2)::text||'%') and not(r::text like '%'||pg_temp.s_id(3)::text||'%') and not(r::text like '%profile_id%') and not(r::text like '%request_id%') and not(r::text like '%recorded_by%') and not(r::text like '%entry_fee%')),
 ('Stable version for identical response',r->>'version'=public.public_spectator_match(e,t,m)->>'version' and r->>'schema_version'='1');
 p:=public.public_spectator_player_matches(pg_temp.s_id(2));
 insert into spectator_qa values('Discoverable player lookup spans only public tournaments',jsonb_array_length(p->'items')=25 and p->>'next_offset'='25' and not p::text like '%Confidential%');
 begin perform public.public_spectator_player_matches(pg_temp.s_id(3));insert into spectator_qa values('Hidden player lookup denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Hidden player lookup denied',true);end;
 begin perform public.public_spectator_player_matches(pg_temp.s_id(5));insert into spectator_qa values('Admin not searchable by spectator lookup',false);
 exception when insufficient_privilege then insert into spectator_qa values('Admin not searchable by spectator lookup',true);end;
 r:=public.public_spectator_standings(e,pg_temp.s_id(305));
 insert into spectator_qa values('Rounder standings safe authoritative rank list',r->>'kind'='rounders' and jsonb_array_length(r->'items')=4 and r->'items'->0->>'rank'='1' and not r::text like '%Confidential%' and not r::text like '%participant_id%' and not r::text like '%ppr%');
 p:=public.public_spectator_tournament(e,pg_temp.s_id(306));q:=public.public_spectator_tournament(e,pg_temp.s_id(306),64);
 insert into spectator_qa values('Bounded match pages and deterministic continuation',jsonb_array_length(p->'items')=64 and p->>'next_offset'='64' and jsonb_array_length(q->'items')=2 and q->'next_offset'='null'::jsonb and p->'items'->63->>'match_number'='64' and q->'items'->0->>'match_number'='65');
 p:=public.public_spectator_events('Spectator Pagination');q:=public.public_spectator_events('Spectator Pagination',null,null,25);
 insert into spectator_qa values('Bounded event discovery pages',jsonb_array_length(p->'items')=25 and p->>'next_offset'='25' and jsonb_array_length(q->'items')=1 and q->'next_offset'='null'::jsonb);
 insert into spectator_qa values('Search wildcard is literal',jsonb_array_length(public.public_spectator_events('%')->'items')=0);
 begin perform public.public_spectator_events('',null,null,10001);insert into spectator_qa values('Huge offset rejected',false);
 exception when invalid_parameter_value then insert into spectator_qa values('Huge offset rejected',true);end;
 begin perform public.public_spectator_events(repeat('a',81));insert into spectator_qa values('Overlong search rejected',false);
 exception when invalid_parameter_value then insert into spectator_qa values('Overlong search rejected',true);end;
 select (v#>>'{}')::uuid into sh from spectator_state where k='share';
 insert into spectator_qa values('Existing private share still works',public.competition_spectator_read(sh,t)->>'event_name'='Spectator QA Event');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000001';
do $$ declare m jsonb;r jsonb;
begin
 select v into m from spectator_state where k='assigned';
 r:=public.competition_director_round(pg_temp.s_id(201),(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,(m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0);
 insert into spectator_qa values('Existing director scoring commits first round',r->'match'->>'score_a'='12');
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$ declare m uuid;r jsonb;prior jsonb;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 select v into prior from spectator_state where k='before_score';
 r:=public.public_spectator_match(pg_temp.s_id(201),pg_temp.s_id(301),m);
 insert into spectator_qa values('Committed score changes authoritative version and timestamp',r->'match'->>'score_a'='12' and r->>'version'<>prior->>'version' and (r->'match'->>'score_version')::bigint>(prior->'match'->>'score_version')::bigint and (r->'match'->>'updated_at')::timestamptz >= (prior->'match'->>'updated_at')::timestamptz);
 insert into spectator_state values('after_score',r);
end $$;
reset role;
-- The same published fixture must never project disallowed account identities.
update auth.users set banned_until=now()+interval '1 day' where id=pg_temp.s_id(2);
update auth.users set email_confirmed_at=null where id=pg_temp.s_id(8);
set local role anon;
set local request.jwt.claim.sub='';
do $$ declare m uuid;r jsonb;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 r:=public.public_spectator_match(pg_temp.s_id(201),pg_temp.s_id(301),m);
 insert into spectator_qa values('Banned account masked even in published match',not r::text like '%Spectator QA 2%');
 begin perform public.public_spectator_player_matches(pg_temp.s_id(8));insert into spectator_qa values('Unconfirmed player lookup denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Unconfirmed player lookup denied',true);end;
end $$;
reset role;
update auth.users set banned_until=null,is_anonymous=true where id=pg_temp.s_id(2);
set local role anon;
set local request.jwt.claim.sub='';
do $$ declare m uuid;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 insert into spectator_qa values('Anonymous account masked in published match',not public.public_spectator_match(pg_temp.s_id(201),pg_temp.s_id(301),m)::text like '%Spectator QA 2%');
end $$;
reset role;
update auth.users set is_anonymous=false,deleted_at=now() where id=pg_temp.s_id(2);
set local role anon;
set local request.jwt.claim.sub='';
do $$ declare m uuid;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 insert into spectator_qa values('Soft-deleted account masked in published match',not public.public_spectator_match(pg_temp.s_id(201),pg_temp.s_id(301),m)::text like '%Spectator QA 2%');
end $$;
reset role;
update auth.users set deleted_at=null where id=pg_temp.s_id(2);
update public.profiles set discoverable=false where id=pg_temp.s_id(2);
set local role anon;
set local request.jwt.claim.sub='';
do $$ declare m uuid;r jsonb;prior jsonb;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 select v into prior from spectator_state where k='after_score';
 r:=public.public_spectator_match(pg_temp.s_id(201),pg_temp.s_id(301),m);
 insert into spectator_qa values('Profile privacy withdrawal immediately changes public version',not r::text like '%Spectator QA 2%' and r->>'version'<>prior->>'version');
 begin perform public.public_spectator_player_matches(pg_temp.s_id(2));insert into spectator_qa values('Newly hidden player lookup denied',false);
 exception when insufficient_privilege then insert into spectator_qa values('Newly hidden player lookup denied',true);end;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c51000-0000-4000-8000-000000000001';
do $$ declare e uuid:=pg_temp.s_id(201);t uuid:=pg_temp.s_id(301);r jsonb;sh uuid;m uuid;
begin
 select (v->>'id')::uuid into m from spectator_state where k='assigned';
 perform pg_temp.publish(201,301,false);
 begin perform public.public_spectator_match(e,t,m);insert into spectator_qa values('Child withdrawal blocks direct match even for director public route',false);
 exception when insufficient_privilege then insert into spectator_qa values('Child withdrawal blocks direct match even for director public route',true);end;
 r:=pg_temp.publish(201,null,false);
 insert into spectator_qa values('Event withdrawal clears remaining child opt-ins',r->>'withdrawn_children'='2');
 begin perform public.public_spectator_event(e);insert into spectator_qa values('Parent withdrawn unavailable immediately',false);
 exception when insufficient_privilege then insert into spectator_qa values('Parent withdrawn unavailable immediately',true);end;
 select (v#>>'{}')::uuid into sh from spectator_state where k='share';
 insert into spectator_qa values('Public withdrawal preserves existing private share',public.competition_spectator_read(sh,t)->>'event_name'='Spectator QA Event');
 perform pg_temp.publish(201,null,true);
 insert into spectator_qa values('Republish requires fresh opt-in for every child',jsonb_array_length(public.public_spectator_event(e)->'items')=0);
 insert into spectator_qa values('Existing director private bracket remains available',public.competition_bracket(e,t)->>'generated'='true');
end $$;
reset role;
insert into spectator_qa values('Publication audit has actor and before/after',
 exists(select 1 from app_private.authorization_audit where action='competition_spectator_publication' and actor_user_id=pg_temp.s_id(1) and details->>'event_id'=pg_temp.s_id(201)::text and details->>'before'='true' and details->>'after'='false'));
update public.events set status='cancelled' where id=pg_temp.s_id(201);
set local role anon;
set local request.jwt.claim.sub='';
do $$ begin
 begin perform public.public_spectator_event(pg_temp.s_id(201));insert into spectator_qa values('Lifecycle cancellation fails closed',false);
 exception when insufficient_privilege then insert into spectator_qa values('Lifecycle cancellation fails closed',true);end;
end $$;
reset role;
select count(*) assertions,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from spectator_qa;
do $$ begin if exists(select 1 from spectator_qa where not passed) then raise exception 'Public spectator QA failed: %',(select jsonb_agg(name) from spectator_qa where not passed);end if;end $$;
rollback;
