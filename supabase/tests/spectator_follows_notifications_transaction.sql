begin;
create temporary table qa_53b(name text primary key,passed boolean not null);
grant select,insert on qa_53b to anon,authenticated;
create temporary table qa_53b_notice_key(k text not null);
grant select,insert on qa_53b_notice_key to authenticated;
create function pg_temp.s53b(n int) returns uuid language sql immutable as $$
 select ('f0c53b00-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values
 (pg_temp.s53b(1),'spectator-53b-owner@example.invalid','{"display_name":"Visible QA"}',now()),
 (pg_temp.s53b(2),'spectator-53b-other@example.invalid','{"display_name":"Hidden QA"}',now()),
 (pg_temp.s53b(3),'spectator-53b-unconfirmed@example.invalid','{"display_name":"Unconfirmed QA"}',null);
update public.profiles set discoverable=(id=pg_temp.s53b(1)),state='NC',city='Confidential City' where id in(pg_temp.s53b(1),pg_temp.s53b(2));
insert into public.organizations(id,name,created_by) values (pg_temp.s53b(10),'53B Org',pg_temp.s53b(1)),(pg_temp.s53b(11),'53B Other',pg_temp.s53b(2));
insert into public.events(id,organization_id,name,state,starts_at,status,spectator_published,spectator_published_at) values
 (pg_temp.s53b(201),pg_temp.s53b(10),'Public Event','NC',now(),'scheduled',true,now()),
 (pg_temp.s53b(202),pg_temp.s53b(11),'Hidden Event','SC',now(),'scheduled',false,null),
 (pg_temp.s53b(203),pg_temp.s53b(11),'Other Public Event','SC',now(),'scheduled',true,now());
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,status,spectator_published,spectator_published_at) values
 (pg_temp.s53b(301),pg_temp.s53b(10),pg_temp.s53b(201),'Public Singles','singles','single','live',true,now()),
 (pg_temp.s53b(302),pg_temp.s53b(10),pg_temp.s53b(201),'Hidden Child','singles','single','live',false,null),
 (pg_temp.s53b(303),pg_temp.s53b(11),pg_temp.s53b(202),'Hidden Parent Competition','singles','single','live',true,now());
insert into public.event_participants(id,organization_id,event_id,profile_id,display_name) values
 (pg_temp.s53b(401),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(1),'Private Raw A'),
 (pg_temp.s53b(402),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(2),'Private Raw B');
insert into public.tournament_entries(id,organization_id,event_id,tournament_id,display_name,status)
 select pg_temp.s53b(500+n),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(t),'Private Entry '||n,'checked_in'
 from (values (1,301),(2,301),(3,302),(4,302))v(n,t);
insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
 select pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(t),pg_temp.s53b(500+n),pg_temp.s53b(401+(n+1)%2),1
 from (values (1,301),(2,301),(3,302),(4,302))v(n,t);
insert into public.event_boards(id,organization_id,event_id,board_number,label) values(pg_temp.s53b(600),pg_temp.s53b(10),pg_temp.s53b(201),1,'Board 7');
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 values(pg_temp.s53b(700),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),1,pg_temp.s53b(501),pg_temp.s53b(502),'ready');

insert into qa_53b values
 ('Private tables RLS enabled', (select bool_and(relrowsecurity) from pg_class where oid in ('app_private.spectator_follows'::regclass,'app_private.spectator_notice_reads'::regclass))),
 ('Authenticated table grants denied',not has_table_privilege('authenticated','app_private.spectator_follows','select,insert,update,delete')
  and not has_table_privilege('authenticated','app_private.spectator_notice_reads','select,insert,update,delete')),
 ('Public wrapper invoker',not (select prosecdef from pg_proc where oid='public.my_spectator_activity(timestamptz,text)'::regprocedure)),
 ('Private candidate helper not callable',not has_function_privilege('authenticated','app_private.spectator_activity_candidates(uuid,uuid)','execute'));
set local role anon;
do $$begin
 begin perform public.my_spectator_follows();insert into qa_53b values('Anon list denied',false);exception when insufficient_privilege then insert into qa_53b values('Anon list denied',true);end;
 begin perform public.my_spectator_activity();insert into qa_53b values('Anon feed denied',false);exception when insufficient_privilege then insert into qa_53b values('Anon feed denied',true);end;
 begin perform public.write_spectator_follow('add','event',pg_temp.s53b(201));insert into qa_53b values('Anon write denied',false);exception when insufficient_privilege then insert into qa_53b values('Anon write denied',true);end;
end$$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c53b00-0000-4000-8000-000000000003';
do $$begin begin perform public.my_spectator_follows();insert into qa_53b values('Unconfirmed denied',false);exception when insufficient_privilege then insert into qa_53b values('Unconfirmed denied',true);end;end$$;
set local request.jwt.claim.sub='f0c53b00-0000-4000-8000-000000000001';
do $$declare r jsonb;begin
 perform public.write_spectator_follow('add','player',pg_temp.s53b(1));
 perform public.write_spectator_follow('add','event',pg_temp.s53b(201));
 perform public.write_spectator_follow('add','player',pg_temp.s53b(1));
 r:=public.my_spectator_follows();
 insert into qa_53b values('Follow dedupe and safe fields',jsonb_array_length(r)=2 and r::text like '%Visible QA%' and r::text not like '%Confidential City%' and r::text not like '%owner_id%'),
 ('No historical catch-up',jsonb_array_length(public.my_spectator_activity()->'items')=0);
 begin perform public.write_spectator_follow('add','player',pg_temp.s53b(2));insert into qa_53b values('Hidden player denied',false);exception when insufficient_privilege then insert into qa_53b values('Hidden player denied',true);end;
 begin perform public.write_spectator_follow('add','event',pg_temp.s53b(202));insert into qa_53b values('Hidden event denied',false);exception when insufficient_privilege then insert into qa_53b values('Hidden event denied',true);end;
 begin perform public.write_spectator_follow('add','event',pg_temp.s53b(999));insert into qa_53b values('Unknown event denied',false);exception when insufficient_privilege then insert into qa_53b values('Unknown event denied',true);end;
 begin perform public.write_spectator_follow('add','bogus',pg_temp.s53b(201));insert into qa_53b values('Invalid target denied',false);exception when invalid_parameter_value then insert into qa_53b values('Invalid target denied',true);end;
end$$;
reset role;
-- New status transitions after following. Hidden sibling must never appear.
update public.events set status='live' where id=pg_temp.s53b(201);
update public.matches set status='live',board_id=pg_temp.s53b(600) where id=pg_temp.s53b(700);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,a_score,b_score,forfeit_winner_entry_id)
 values(pg_temp.s53b(701),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),2,pg_temp.s53b(501),pg_temp.s53b(502),'final',12,0,pg_temp.s53b(502)),
 (pg_temp.s53b(702),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(302),1,pg_temp.s53b(503),pg_temp.s53b(504),'final',21,0,null);
create temporary table qa_53b_scope as select id,owner_id,target_kind from app_private.spectator_follows;
grant select on qa_53b_scope to authenticated;
set local role authenticated;
do $$declare r jsonb;k text;begin
 r:=public.my_spectator_activity();
 insert into qa_53b values
 ('Event and player dedupe; only published lifecycle and matches',jsonb_array_length(r->'items')=3 and not (r::text like '%Hidden Child%')),
 ('Authoritative trailing forfeit winner',exists(select 1 from jsonb_array_elements(r->'items') x where x->>'object_id'=pg_temp.s53b(701)::text and x->'match'->>'winner_entry_id'=pg_temp.s53b(502)::text and x->'match'->>'result_type'='forfeit' and x->'match'->>'score_a'='12')),
 ('Live board only and profile privacy',exists(select 1 from jsonb_array_elements(r->'items') x where x->>'object_id'=pg_temp.s53b(700)::text and x->'match'->>'board'='Board 7')
  and r::text like '%Private Player%' and r::text not like '%Hidden QA%' and r::text not like '%Private Raw%' and r::text not like '%Confidential City%' and r::text not like '%'||pg_temp.s53b(2)::text||'%');
 select x->>'key' into strict k from jsonb_array_elements(r->'items') x where x->>'object_id'=pg_temp.s53b(700)::text;
 insert into qa_53b_notice_key values(k);
 perform public.read_spectator_notice(pg_temp.s53b(700),k);
 perform public.read_spectator_notice(pg_temp.s53b(700),k);
 insert into qa_53b values('Read receipt idempotent',exists(select 1 from jsonb_array_elements(public.my_spectator_activity()->'items') x where x->>'key'=k and x->>'read'='true'));
 begin perform public.read_spectator_notice(pg_temp.s53b(702),k);insert into qa_53b values('Forged receipt denied',false);exception when insufficient_privilege then insert into qa_53b values('Forged receipt denied',true);end;
 begin perform public.my_spectator_activity(now(),null);insert into qa_53b values('Malformed cursor denied',false);exception when invalid_parameter_value then insert into qa_53b values('Malformed cursor denied',true);end;
end$$;
set local request.jwt.claim.sub='f0c53b00-0000-4000-8000-000000000002';
do $$declare f uuid:=(select id from qa_53b_scope where target_kind='event');begin
 insert into qa_53b values('Other account list and feed empty',jsonb_array_length(public.my_spectator_follows())=0 and jsonb_array_length(public.my_spectator_activity()->'items')=0);
 begin perform public.read_spectator_notice(pg_temp.s53b(700),(select k from qa_53b_notice_key));insert into qa_53b values('Another recipient cannot mark known notice key',false);exception when insufficient_privilege then insert into qa_53b values('Another recipient cannot mark known notice key',true);end;
 begin perform public.write_spectator_follow('mute',p_follow=>f);insert into qa_53b values('Cannot mute another follow',false);exception when insufficient_privilege then insert into qa_53b values('Cannot mute another follow',true);end;
 perform public.write_spectator_follow('remove',p_follow=>f);
 insert into qa_53b values('Other account removal idempotent without disclosure',jsonb_array_length(public.my_spectator_follows())=0);
end$$;
reset role;
-- Ordinary score updates must NOT create a new notice or reset read state.
create temporary table qa_activity_stamp as select spectator_activity_at from public.matches where id=pg_temp.s53b(700);
update public.matches set a_score=2,version=version+1 where id=pg_temp.s53b(700);
update public.event_boards set enabled=false where id=pg_temp.s53b(600);
insert into qa_53b values('Ordinary score does not change activity timestamp',(select spectator_activity_at from public.matches where id=pg_temp.s53b(700))=(select spectator_activity_at from qa_activity_stamp));
set local role authenticated;
set local request.jwt.claim.sub='f0c53b00-0000-4000-8000-000000000001';
insert into qa_53b values('Current score board masking and same receipt',exists(select 1 from jsonb_array_elements(public.my_spectator_activity()->'items') x where x->>'object_id'=pg_temp.s53b(700)::text and x->'match'->>'score_a'='2' and x->'match'->>'board' is null and x->>'read'='true'));
reset role;
update public.matches set status='final',board_id=null,a_score=21,version=version+1 where id=pg_temp.s53b(700);
set local role authenticated;
insert into qa_53b values('New status replaces prior notice and starts unread',
 exists(select 1 from jsonb_array_elements(public.my_spectator_activity()->'items') x where x->>'object_id'=pg_temp.s53b(700)::text and x->>'status'='final' and x->>'read'='false')
 and not exists(select 1 from jsonb_array_elements(public.my_spectator_activity()->'items') x where x->>'object_id'=pg_temp.s53b(700)::text and x->>'status'='live'));
-- Mute event: player-match activity remains; mute player: no activity.
select public.write_spectator_follow('mute',p_follow=>(select id from qa_53b_scope where target_kind='event'));
insert into qa_53b values('Mute event preserves independently followed player matches',jsonb_array_length(public.my_spectator_activity()->'items')=2);
select public.write_spectator_follow('mute',p_follow=>(select id from qa_53b_scope where target_kind='player'));
insert into qa_53b values('Mute all hides activity',jsonb_array_length(public.my_spectator_activity()->'items')=0);
select public.write_spectator_follow('unmute',p_follow=>(select id from qa_53b_scope where target_kind='player'));
insert into qa_53b values('Unmute does not deliver backlog',jsonb_array_length(public.my_spectator_activity()->'items')=0);
reset role;
-- Generate post-unmute matches, test keyset pagination and current visibility.
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 select pg_temp.s53b(800+n),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),10+n,pg_temp.s53b(501),pg_temp.s53b(502),'ready' from generate_series(1,27)n;
set local role authenticated;
do $$declare p jsonb;n jsonb;begin
 p:=public.my_spectator_activity();n:=public.my_spectator_activity((p->'next_cursor'->>'at')::timestamptz,p->'next_cursor'->>'key');
 insert into qa_53b values('25+2 disjoint cursor pages',jsonb_array_length(p->'items')=25 and jsonb_array_length(n->'items')=2 and n->>'next_cursor' is null and not exists(select 1 from jsonb_array_elements(p->'items') x join jsonb_array_elements(n->'items') y on x->>'key'=y->>'key'));
end$$;
reset role;
-- Exact duplicate-name membership: two other participants have a ready
-- match after A's follow, but A is not a member of either entry.
update public.profiles set discoverable=true,display_name='Visible QA' where id=pg_temp.s53b(2);
insert into public.event_participants(id,organization_id,event_id,profile_id,display_name) values
 (pg_temp.s53b(403),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(3),'Other Guest');
insert into public.tournament_entries(id,organization_id,event_id,tournament_id,display_name,status)
 values(pg_temp.s53b(505),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),'Other Entry','checked_in');
insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
 values(pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),pg_temp.s53b(505),pg_temp.s53b(403),1);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 values(pg_temp.s53b(799),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),90,pg_temp.s53b(502),pg_temp.s53b(505),'ready');
set local role authenticated;
insert into qa_53b values('Duplicate display name is not membership',not exists(select 1 from jsonb_array_elements(public.my_spectator_activity()->'items') x where x->>'object_id'=pg_temp.s53b(799)::text));
reset role;
update public.profiles set discoverable=false where id=pg_temp.s53b(2);
update public.tournaments set spectator_published=false,spectator_published_at=null where id=pg_temp.s53b(301);
set local role authenticated;
insert into qa_53b values('Child withdrawal immediately hides activity',jsonb_array_length(public.my_spectator_activity()->'items')=0);
reset role;
update public.tournaments set spectator_published=true,spectator_published_at=clock_timestamp() where id=pg_temp.s53b(301);
set local role authenticated;
insert into qa_53b values('Republishing does not resurrect previous activity',jsonb_array_length(public.my_spectator_activity()->'items')=0);
reset role;
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 values(pg_temp.s53b(798),pg_temp.s53b(10),pg_temp.s53b(201),pg_temp.s53b(301),91,pg_temp.s53b(501),pg_temp.s53b(502),'ready');
set local role authenticated;
insert into qa_53b values('New public activity after republish',jsonb_array_length(public.my_spectator_activity()->'items')=1);
reset role;
update public.profiles set discoverable=false where id=pg_temp.s53b(1);
set local role authenticated;
insert into qa_53b values('Discoverability withdrawal masks stored target and hides activity',
 exists(select 1 from jsonb_array_elements(public.my_spectator_follows()) x where x->>'kind'='player' and x->>'label' is null and x->>'target_id' is null)
 and jsonb_array_length(public.my_spectator_activity()->'items')=0);
select public.write_spectator_follow('remove',p_follow=>(select id from qa_53b_scope where target_kind='player'));
insert into qa_53b values('Unavailable player removable without label',jsonb_array_length(public.my_spectator_follows())=1);
reset role;
update public.events set spectator_published=false,spectator_published_at=null where id=pg_temp.s53b(201);
set local role authenticated;
insert into qa_53b values('Parent withdrawal masks stored event',exists(select 1 from jsonb_array_elements(public.my_spectator_follows()) x where x->>'kind'='event' and x->>'label' is null and x->>'target_id' is null));
select public.write_spectator_follow('remove',p_follow=>(select id from qa_53b_scope where target_kind='event'));
select public.write_spectator_follow('remove',p_follow=>(select id from qa_53b_scope where target_kind='event'));
insert into qa_53b values('Remove idempotent and other account did not delete owner follow',jsonb_array_length(public.my_spectator_follows())=0);
reset role;
-- Cap exact 100, repeated add does not consume another slot.
insert into public.events(id,organization_id,name,state,starts_at,status,spectator_published,spectator_published_at)
 select pg_temp.s53b(1000+n),pg_temp.s53b(11),'Public Cap '||n,'SC',now(),'scheduled',true,now() from generate_series(1,101)n;
set local role authenticated;
do $$begin
 for n in 1..100 loop perform public.write_spectator_follow('add','event',pg_temp.s53b(1000+n));end loop;
 perform public.write_spectator_follow('add','event',pg_temp.s53b(1001));
 insert into qa_53b values('Exact cap and duplicate at cap',jsonb_array_length(public.my_spectator_follows())=100);
 begin perform public.write_spectator_follow('add','event',pg_temp.s53b(1101));insert into qa_53b values('Cap plus one denied',false);exception when invalid_parameter_value then insert into qa_53b values('Cap plus one denied',true);end;
end$$;
reset role;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from qa_53b;
do $$begin if exists(select 1 from qa_53b where not passed) then raise exception '5.3B failed: %',(select string_agg(name,', ') from qa_53b where not passed);end if;end$$;
rollback;
