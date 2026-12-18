-- Milestone 5.2B: real row scopes and pagination, using rollback-only fixtures.
begin;
create temporary table qa_52b(name text primary key,passed boolean not null);
grant select,insert on qa_52b to anon,authenticated;
create function pg_temp.s52(n int) returns uuid language sql immutable as $$
 select ('f0c52000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values
 (pg_temp.s52(1),'spectator-52b-owner@example.invalid','{"display_name":"Public QA Entrant"}',now()),
 (pg_temp.s52(2),'spectator-52b-hidden@example.invalid','{"display_name":"Confidential QA Entrant"}',now());
update public.profiles set discoverable=(id=pg_temp.s52(1)),state='NC',city='Private QA City' where id in (pg_temp.s52(1),pg_temp.s52(2));
insert into public.organizations(id,name,created_by) values
 (pg_temp.s52(10),'52B Org',pg_temp.s52(1)),(pg_temp.s52(11),'52B Other',pg_temp.s52(2));
-- 26 older nonmatching rows force date/format filtering BEFORE pagination.
insert into public.events(id,organization_id,name,state,starts_at,time_zone,status,spectator_published,spectator_published_at)
 select pg_temp.s52(100+n),pg_temp.s52(10),'52B Earlier '||n,'NC','2026-12-01T12:00:00Z'::timestamptz+make_interval(hours=>n),'America/New_York','scheduled',true,now()
 from generate_series(1,26)n;
insert into public.events(id,organization_id,name,state,starts_at,time_zone,status,spectator_published,spectator_published_at) values
 (pg_temp.s52(201),pg_temp.s52(10),'52B Local Date','NC','2026-12-19T02:00:00Z','America/New_York','scheduled',true,now()),
 (pg_temp.s52(202),pg_temp.s52(11),'52B UTC Date','SC','2026-12-19T02:00:00Z','UTC','scheduled',true,now()),
 (pg_temp.s52(203),pg_temp.s52(10),'52B Hidden Parent','NC','2026-12-19T02:00:00Z','America/New_York','scheduled',false,null),
 (pg_temp.s52(204),pg_temp.s52(10),'52B Hidden Format','NC','2026-12-19T04:00:00Z','America/New_York','scheduled',true,now());
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,status,spectator_published,spectator_published_at) values
 (pg_temp.s52(301),pg_temp.s52(10),pg_temp.s52(201),'Public Singles','singles','single','live',true,now()),
 (pg_temp.s52(302),pg_temp.s52(10),pg_temp.s52(201),'Public Doubles','fixed_doubles','single','ready',true,now()),
 (pg_temp.s52(303),pg_temp.s52(10),pg_temp.s52(201),'Confidential Sibling','blind_draw_doubles','single','ready',false,null),
 (pg_temp.s52(304),pg_temp.s52(11),pg_temp.s52(202),'Other Event Doubles','fixed_doubles','single','ready',true,now()),
 (pg_temp.s52(305),pg_temp.s52(10),pg_temp.s52(203),'Hidden Parent Doubles','fixed_doubles','single','ready',true,now()),
 (pg_temp.s52(306),pg_temp.s52(10),pg_temp.s52(204),'Hidden Format Doubles','fixed_doubles','single','ready',false,null);
insert into public.event_participants(id,organization_id,event_id,profile_id,display_name) values
 (pg_temp.s52(401),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(1),'Private Raw Name A'),
 (pg_temp.s52(402),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(2),'Private Raw Name B');
insert into public.tournament_entries(id,organization_id,event_id,tournament_id,display_name,status)
 select pg_temp.s52(500+n),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(t),'Private Entry '||n,'checked_in'
 from (values (1,301),(2,301),(3,302),(4,302),(5,303),(6,303))v(n,t);
insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
 select pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(t),pg_temp.s52(500+n),pg_temp.s52(401+(n+1)%2),1
 from (values (1,301),(2,301),(3,302),(4,302),(5,303),(6,303))v(n,t);
insert into public.event_boards(id,organization_id,event_id,board_number,label) values(pg_temp.s52(600),pg_temp.s52(10),pg_temp.s52(201),1,'Public Board 1');
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,board_id)
 values(pg_temp.s52(701),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(301),1,pg_temp.s52(501),pg_temp.s52(502),'live',pg_temp.s52(600)),
 (pg_temp.s52(702),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(302),1,pg_temp.s52(503),pg_temp.s52(504),'ready',null),
 (pg_temp.s52(703),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(303),1,pg_temp.s52(505),pg_temp.s52(506),'ready',null);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,a_score,b_score,forfeit_winner_entry_id)
 values(pg_temp.s52(704),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(301),2,pg_temp.s52(501),pg_temp.s52(502),'final',12,0,pg_temp.s52(502));
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 select pg_temp.s52(800+n),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(302),n+1,pg_temp.s52(503),pg_temp.s52(504),'ready' from generate_series(1,30)n;
insert into qa_52b values
 ('No public raw event/match grants',not has_table_privilege('anon','public.events','select') and not has_table_privilege('anon','public.matches','select')),
 ('No new publication grant',not has_function_privilege('anon','public.set_spectator_publication(uuid,bigint,bigint,uuid,bigint,bigint,boolean)','execute')),
 ('Public wrappers remain invoker',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('public_spectator_events_filtered','public_spectator_event_scoreboard') and p.prosecdef));
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare r jsonb; r2 jsonb; e uuid:=pg_temp.s52(201);
begin
 r:=public.public_spectator_events_filtered('52B');
 insert into qa_52b values('Unfiltered directory first page bounded',jsonb_array_length(r->'items')=25 and r->>'next_offset'='25');
 r2:=public.public_spectator_events_filtered('52B',p_offset=>25);
 insert into qa_52b values('Unfiltered directory second page disjoint',jsonb_array_length(r2->'items')=4 and not exists(select 1 from jsonb_array_elements(r->'items') a join jsonb_array_elements(r2->'items') b on a->>'id'=b->>'id'));
 r:=public.public_spectator_events_filtered('52B',p_from=>'2026-12-18',p_through=>'2026-12-18',p_format=>'fixed_doubles');
 insert into qa_52b values('Venue-local exact date and format applied before page',jsonb_array_length(r->'items')=1 and (r->'items'->0->>'id')::uuid=e and r->>'next_offset' is null);
 r:=public.public_spectator_events_filtered('52B',p_from=>'2026-12-19',p_through=>'2026-12-19',p_format=>'fixed_doubles');
 insert into qa_52b values('Same UTC instant belongs to other venue-local day',jsonb_array_length(r->'items')=1 and (r->'items'->0->>'id')::uuid=pg_temp.s52(202));
 r:=public.public_spectator_events_filtered('52B',p_format=>'blind_draw_doubles');
 insert into qa_52b values('Private child cannot satisfy format search',jsonb_array_length(r->'items')=0);
 r:=public.public_spectator_events_filtered('52B',p_state=>'NC',p_status=>'live',p_format=>'fixed_doubles');
 insert into qa_52b values('Combined state status and format filter',jsonb_array_length(r->'items')=1 and (r->'items'->0->>'id')::uuid=e);
 r:=public.public_spectator_events_filtered('52B',p_from=>'2026-12-19');
 insert into qa_52b values('Open-ended start filtering',jsonb_array_length(r->'items')=1);
 r:=public.public_spectator_events_filtered('%52B%');
 insert into qa_52b values('Search wildcards are literal',jsonb_array_length(r->'items')=0);
 r:=public.public_spectator_event_scoreboard(e);
 insert into qa_52b values
 ('Event scoreboard bounded first page',jsonb_array_length(r->'items')=25 and r->>'next_offset'='25'),
 ('Live match prioritized with authoritative board',r->'items'->0->'match'->>'status'='live' and r->'items'->0->'match'->>'board'='Public Board 1'),
 ('No private sibling or other tenant rows',not exists(select 1 from jsonb_array_elements(r->'items') x where (x->'tournament'->>'id')::uuid not in(pg_temp.s52(301),pg_temp.s52(302)) or (x->'match'->>'event_id')::uuid<>e)),
 ('Current masked identity and no private data',r::text like '%Public QA Entrant%' and r::text like '%Private Player%' and r::text not like '%Confidential QA Entrant%' and r::text not like '%Private Raw Name%' and r::text not like '%Private QA City%');
 r2:=public.public_spectator_event_scoreboard(e,p_offset=>25);
 insert into qa_52b values('Scoreboard next page bounded disjoint and final result',jsonb_array_length(r2->'items')=8 and r2->>'next_offset' is null and not exists(select 1 from jsonb_array_elements(r->'items') a join jsonb_array_elements(r2->'items') b on a->'match'->>'id'=b->'match'->>'id'));
 r:=public.public_spectator_event_scoreboard(e,p_status=>'final');
 insert into qa_52b values('Final filter preserves trailing-score forfeit',jsonb_array_length(r->'items')=1 and r->'items'->0->'match'->>'result_type'='forfeit' and r->'items'->0->'match'->>'score_a'='12' and r->'items'->0->'match'->>'winner_entry_id'=pg_temp.s52(502)::text);
 r:=public.public_spectator_event_scoreboard(e,p_status=>'upcoming',p_format=>'fixed_doubles');
 insert into qa_52b values('Combined scoreboard filter before pagination',jsonb_array_length(r->'items')=25 and r->>'next_offset'='25' and not exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'status'<>'ready' or x->'tournament'->>'format'<>'fixed_doubles'));
 r:=public.public_spectator_event_scoreboard(e,p_status=>'live',p_format=>'fixed_doubles');
 insert into qa_52b values('Empty combined filter no other matches',jsonb_array_length(r->'items')=0 and r->>'next_offset' is null);
 begin perform public.public_spectator_event_scoreboard(pg_temp.s52(203));insert into qa_52b values('Hidden parent denied',false);exception when insufficient_privilege then insert into qa_52b values('Hidden parent denied',true);end;
 begin perform public.public_spectator_event_scoreboard(pg_temp.s52(999));insert into qa_52b values('Unknown event denied',false);exception when insufficient_privilege then insert into qa_52b values('Unknown event denied',true);end;
 begin perform public.public_spectator_events_filtered(p_from=>'2026-12-19',p_through=>'2026-12-18');insert into qa_52b values('Reversed date rejected',false);exception when invalid_parameter_value then insert into qa_52b values('Reversed date rejected',true);end;
 begin perform public.public_spectator_events_filtered(p_from=>'infinity');insert into qa_52b values('Infinite date rejected',false);exception when invalid_parameter_value then insert into qa_52b values('Infinite date rejected',true);end;
 begin perform public.public_spectator_events_filtered(p_format=>'bogus');insert into qa_52b values('Invalid directory format rejected',false);exception when invalid_parameter_value then insert into qa_52b values('Invalid directory format rejected',true);end;
 begin perform public.public_spectator_event_scoreboard(e,p_status=>'bogus');insert into qa_52b values('Invalid scoreboard status rejected',false);exception when invalid_parameter_value then insert into qa_52b values('Invalid scoreboard status rejected',true);end;
 begin perform public.public_spectator_event_scoreboard(e,p_offset=>10001);insert into qa_52b values('Excessive offset rejected',false);exception when invalid_parameter_value then insert into qa_52b values('Excessive offset rejected',true);end;
end $$;
reset role;
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,bracket_side,bracket_round,bracket_slot,bracket_resolution,bye_winner_entry_id)
 values(pg_temp.s52(705),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(301),3,pg_temp.s52(501),null,'void','W',1,1,'bye',pg_temp.s52(501)),
 (pg_temp.s52(706),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(301),4,null,null,'void','W',1,2,'empty',null),
 (pg_temp.s52(707),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(301),5,null,null,'pending','W',2,1,null,null);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,a_score,b_score)
 values(pg_temp.s52(708),pg_temp.s52(10),pg_temp.s52(201),pg_temp.s52(301),6,pg_temp.s52(501),pg_temp.s52(502),'final',21,7);
update public.event_boards set enabled=false where id=pg_temp.s52(600);
set local role anon;
do $$declare r jsonb;e uuid:=pg_temp.s52(201);
begin
 r:=public.public_spectator_event_scoreboard(e,p_status=>'final',p_format=>'singles');
 insert into qa_52b values
 ('Ordinary final preserves score and authoritative winner',exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'id'=pg_temp.s52(708)::text and x->'match'->>'result_type'='played' and x->'match'->>'score_a'='21' and x->'match'->>'winner_entry_id'=pg_temp.s52(501)::text)),
 ('Bye is a final result without fabricated score',exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'id'=pg_temp.s52(705)::text and x->'match'->>'result_type'='bye' and x->'match'->>'score_a'='0' and x->'match'->>'winner_entry_id'=pg_temp.s52(501)::text)),
 ('Ordinary empty void excluded',jsonb_array_length(r->'items')=3 and not exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'id'=pg_temp.s52(706)::text));
 r:=public.public_spectator_event_scoreboard(e,p_status=>'upcoming',p_format=>'singles');
 insert into qa_52b values('Pending bracket node is upcoming',jsonb_array_length(r->'items')=1 and r->'items'->0->'match'->>'id'=pg_temp.s52(707)::text);
 r:=public.public_spectator_event_scoreboard(e,p_status=>'live');
 insert into qa_52b values('Disabled board label masked',jsonb_array_length(r->'items')=1 and r->'items'->0->'match'->>'board' is null);
end$$;
reset role;
update public.tournaments set spectator_published=false,spectator_published_at=null where id=pg_temp.s52(301);
set local role anon;
insert into qa_52b values ('Withdrawn child excluded immediately',not exists(select 1 from jsonb_array_elements(public.public_spectator_event_scoreboard(pg_temp.s52(201))->'items') x where x->'tournament'->>'id'=pg_temp.s52(301)::text));
reset role;
update public.events set spectator_published=false,spectator_published_at=null where id=pg_temp.s52(201);
set local role authenticated;
set local request.jwt.claim.sub='f0c52000-0000-4000-8000-000000000002';
do $$begin
 begin perform public.public_spectator_event_scoreboard(pg_temp.s52(201));insert into qa_52b values('Withdrawn parent denied even authenticated',false);exception when insufficient_privilege then insert into qa_52b values('Withdrawn parent denied even authenticated',true);end;
end$$;
insert into qa_52b values('Withdrawn event excluded from global directory',jsonb_array_length(public.public_spectator_events_filtered('52B Local Date')->'items')=0);
reset role;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from qa_52b;
do $$begin if exists(select 1 from qa_52b where not passed) then raise exception '5.2B failed: %',(select string_agg(name,', ') from qa_52b where not passed);end if;end$$;
rollback;
