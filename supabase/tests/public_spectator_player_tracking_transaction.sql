-- Rollback-only hosted-shaped fixtures; run exclusively on disposable CI.
begin;
create temporary table qa_53a(name text primary key,passed boolean not null);
grant select,insert on qa_53a to anon,authenticated;
create function pg_temp.s53(n int) returns uuid language sql immutable as $$
 select ('f0c53000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values
 (pg_temp.s53(1),'spectator-53a-owner@example.invalid','{"display_name":"Public QA Entrant"}',now()),
 (pg_temp.s53(2),'spectator-53a-hidden@example.invalid','{"display_name":"Confidential QA Entrant"}',now());
update public.profiles set discoverable=(id=pg_temp.s53(1)),state='NC',city='Private QA City' where id in (pg_temp.s53(1),pg_temp.s53(2));
insert into public.organizations(id,name,created_by) values
 (pg_temp.s53(10),'53A Org',pg_temp.s53(1)),(pg_temp.s53(11),'53A Other',pg_temp.s53(2));
insert into public.events(id,organization_id,name,state,starts_at,time_zone,status,spectator_published,spectator_published_at) values
 (pg_temp.s53(201),pg_temp.s53(10),'53A Local Date','NC','2026-12-19T02:00:00Z','America/New_York','scheduled',true,now()),
 (pg_temp.s53(202),pg_temp.s53(11),'53A UTC Date','SC','2026-12-19T02:00:00Z','UTC','scheduled',true,now()),
 (pg_temp.s53(203),pg_temp.s53(10),'53A Hidden Parent','NC','2026-12-19T02:00:00Z','America/New_York','scheduled',false,null),
 (pg_temp.s53(204),pg_temp.s53(10),'53A Hidden Format','NC','2026-12-19T04:00:00Z','America/New_York','scheduled',true,now());
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,status,spectator_published,spectator_published_at) values
 (pg_temp.s53(301),pg_temp.s53(10),pg_temp.s53(201),'Public Singles','singles','single','live',true,now()),
 (pg_temp.s53(302),pg_temp.s53(10),pg_temp.s53(201),'Public Doubles','fixed_doubles','single','ready',true,now()),
 (pg_temp.s53(303),pg_temp.s53(10),pg_temp.s53(201),'Confidential Sibling','blind_draw_doubles','single','ready',false,null),
 (pg_temp.s53(304),pg_temp.s53(11),pg_temp.s53(202),'Other Event Doubles','fixed_doubles','single','ready',true,now()),
 (pg_temp.s53(305),pg_temp.s53(10),pg_temp.s53(203),'Hidden Parent Doubles','fixed_doubles','single','ready',true,now()),
 (pg_temp.s53(306),pg_temp.s53(10),pg_temp.s53(204),'Hidden Format Doubles','fixed_doubles','single','ready',false,null);
insert into public.event_participants(id,organization_id,event_id,profile_id,display_name) values
 (pg_temp.s53(401),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(1),'Private Raw Name A'),
 (pg_temp.s53(402),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(2),'Private Raw Name B');
insert into public.tournament_entries(id,organization_id,event_id,tournament_id,display_name,status)
 select pg_temp.s53(500+n),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(t),'Private Entry '||n,'checked_in'
 from (values (1,301),(2,301),(3,302),(4,302),(5,303),(6,303))v(n,t);
insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
 select pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(t),pg_temp.s53(500+n),pg_temp.s53(401+(n+1)%2),1
 from (values (1,301),(2,301),(3,302),(4,302),(5,303),(6,303))v(n,t);
insert into public.event_boards(id,organization_id,event_id,board_number,label) values(pg_temp.s53(600),pg_temp.s53(10),pg_temp.s53(201),1,'Public Board 1');
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,board_id)
 values(pg_temp.s53(701),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),1,pg_temp.s53(501),pg_temp.s53(502),'live',pg_temp.s53(600)),
 (pg_temp.s53(702),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(302),1,pg_temp.s53(503),pg_temp.s53(504),'ready',null),
 (pg_temp.s53(703),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(303),1,pg_temp.s53(505),pg_temp.s53(506),'ready',null);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,a_score,b_score,forfeit_winner_entry_id)
 values(pg_temp.s53(704),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),2,pg_temp.s53(501),pg_temp.s53(502),'final',12,0,pg_temp.s53(502));
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status)
 select pg_temp.s53(800+n),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(302),n+1,pg_temp.s53(503),pg_temp.s53(504),'ready' from generate_series(1,30)n;
insert into qa_53a values
 ('New wrapper is invoker and raw profile/competition access remains denied',
   not (select prosecdef from pg_proc where oid='public.public_spectator_player_tracking(uuid,text,integer)'::regprocedure)
   and not has_table_privilege('anon','public.profiles','select') and not has_table_privilege('anon','public.matches','select'));
set local role anon;
do $$declare r jsonb;r2 jsonb;p uuid:=pg_temp.s53(1);
begin
 r:=public.public_spectator_player_tracking(p);
 r2:=public.public_spectator_player_tracking(p,p_offset=>25);
 insert into qa_53a values
 ('Exact public player scope and page bound',r->'player'->>'id'=p::text and r->'player'->>'name'='Public QA Entrant' and jsonb_array_length(r->'items')=25 and r->>'next_offset'='25'),
 ('Disjoint bounded second page',jsonb_array_length(r2->'items')=8 and r2->>'next_offset' is null and not exists(select 1 from jsonb_array_elements(r->'items') x join jsonb_array_elements(r2->'items') y on x->'match'->>'id'=y->'match'->>'id')),
 ('Only authorized parent and child matches',not exists(select 1 from jsonb_array_elements((r->'items')||(r2->'items')) x where x->'event'->>'id'<>pg_temp.s53(201)::text or (x->'tournament'->>'id')::uuid not in(pg_temp.s53(301),pg_temp.s53(302)))),
 ('Correct side, current board, live prioritized',r->'items'->0->>'player_side'='a' and r->'items'->0->'match'->>'id'=pg_temp.s53(701)::text and r->'items'->0->'match'->>'board'='Public Board 1'),
 ('Other player identity masked with no private account or raw details',r::text like '%Private Player%' and r::text not like '%Confidential QA Entrant%' and r::text not like '%Private QA City%' and r::text not like '%Private Raw Name%' and r::text not like '%'||pg_temp.s53(2)::text||'%');
 r:=public.public_spectator_player_tracking(p,'upcoming');
 insert into qa_53a values ('Status applied before paging',jsonb_array_length(r->'items')=25 and r->>'next_offset'='25' and not exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'status'<>'ready'));
 r:=public.public_spectator_player_tracking(p,'final');
 insert into qa_53a values ('Recorded score and explicit authoritative opposing forfeit winner',jsonb_array_length(r->'items')=1 and r->'items'->0->'match'->>'result_type'='forfeit' and r->'items'->0->'match'->>'score_a'='12' and r->'items'->0->'match'->>'winner_entry_id'=pg_temp.s53(502)::text);
 begin perform public.public_spectator_player_tracking(pg_temp.s53(2));insert into qa_53a values('Non-discoverable player denied',false);exception when insufficient_privilege then insert into qa_53a values('Non-discoverable player denied',true);end;
 begin perform public.public_spectator_player_tracking(pg_temp.s53(999));insert into qa_53a values('Unknown player denied',false);exception when insufficient_privilege then insert into qa_53a values('Unknown player denied',true);end;
 begin perform public.public_spectator_player_tracking(p,'bogus');insert into qa_53a values('Invalid status denied',false);exception when invalid_parameter_value then insert into qa_53a values('Invalid status denied',true);end;
 begin perform public.public_spectator_player_tracking(p,p_offset=>10001);insert into qa_53a values('Excessive offset denied',false);exception when invalid_parameter_value then insert into qa_53a values('Excessive offset denied',true);end;
end$$;
reset role;
-- Equal display names must never be used to identify a player or their side.
update public.profiles set discoverable=true,display_name='Public QA Entrant' where id=pg_temp.s53(2);
set local role anon;
insert into qa_53a values ('Duplicate names still identify B via server membership',
 public.public_spectator_player_tracking(pg_temp.s53(2),'live')->'items'->0->>'player_side'='b');
reset role;
update public.profiles set discoverable=false where id=pg_temp.s53(2);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,bracket_side,bracket_round,bracket_slot,bracket_resolution,bye_winner_entry_id)
 values(pg_temp.s53(705),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),3,pg_temp.s53(501),null,'void','W',1,1,'bye',pg_temp.s53(501)),
 (pg_temp.s53(706),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),4,null,null,'void','W',1,2,'empty',null),
 (pg_temp.s53(707),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),5,null,null,'pending','W',2,1,null,null);
insert into public.matches(id,organization_id,event_id,tournament_id,match_number,a_entry_id,b_entry_id,status,a_score,b_score)
 values(pg_temp.s53(708),pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),6,pg_temp.s53(501),pg_temp.s53(502),'final',21,7);
update public.event_boards set enabled=false where id=pg_temp.s53(600);

set local role anon;
do $$declare r jsonb;p uuid:=pg_temp.s53(1);
begin
 r:=public.public_spectator_player_tracking(p,'final');
 insert into qa_53a values
 ('Finals and official bye, excluding ordinary void',jsonb_array_length(r->'items')=3
   and exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'id'=pg_temp.s53(705)::text and x->'match'->>'result_type'='bye' and x->>'player_side'='a')
   and exists(select 1 from jsonb_array_elements(r->'items') x where x->'match'->>'id'=pg_temp.s53(708)::text and x->'match'->>'winner_entry_id'=pg_temp.s53(501)::text)),
 ('Disabled board masked',public.public_spectator_player_tracking(p,'live')->'items'->0->'match'->>'board' is null);
end$$;
reset role;
-- Exact persisted topology only, including empty and bye nodes, with no
-- private identity or qualification/unbracketed matches in the graph.
update public.matches set bracket_side='W',bracket_round=1,bracket_slot=0 where id=pg_temp.s53(704);
insert into app_private.bracket_match_sources(organization_id,event_id,tournament_id,target_match_id,target_slot,source_match_id,source_outcome)
 values(pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(301),pg_temp.s53(707),'a',pg_temp.s53(705),'winner');
set local role anon;
do $$declare r jsonb;
begin
 r:=public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(301));
 insert into qa_53a values
 ('Graph contains only scoped bracket positions',jsonb_array_length(r->'items')=4 and not exists(select 1 from jsonb_array_elements(r->'items') x where x->>'bracket_side' is null or x->>'tournament_id'<>pg_temp.s53(301)::text)),
 ('Persisted source edge and official bye preserved',exists(select 1 from jsonb_array_elements(r->'items') x where x->>'id'=pg_temp.s53(707)::text and x->'sources'->0->>'match_id'=pg_temp.s53(705)::text and x->'sources'->0->>'outcome'='winner') and exists(select 1 from jsonb_array_elements(r->'items') x where x->>'id'=pg_temp.s53(705)::text and x->>'result_type'='bye')),
 ('Graph forfeit winner and private masking',r::text like '%Private Player%' and r::text not like '%Confidential QA Entrant%' and r::text not like '%Private QA City%' and exists(select 1 from jsonb_array_elements(r->'items') x where x->>'id'=pg_temp.s53(704)::text and x->>'winner_entry_id'=pg_temp.s53(502)::text and x->>'result_type'='forfeit'));
 begin perform public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(303));insert into qa_53a values('Unpublished sibling graph denied',false);exception when insufficient_privilege then insert into qa_53a values('Unpublished sibling graph denied',true);end;
 begin perform public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(304));insert into qa_53a values('Cross-tenant graph denied',false);exception when insufficient_privilege then insert into qa_53a values('Cross-tenant graph denied',true);end;
end$$;
reset role;
-- Exercise the real maximum generated double-elimination topology without
-- changing bracket algorithms or historical results.
insert into public.matches(organization_id,event_id,tournament_id,match_number,bracket_side,bracket_round,bracket_slot,conditional_reset)
 select pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(302),1000+row_number() over(order by side,round_no,slot_no),side,round_no,slot_no,reset_match from app_private.elimination_graph(128,'double');
insert into app_private.bracket_match_sources(organization_id,event_id,tournament_id,target_match_id,target_slot,source_match_id,source_outcome)
 select target.organization_id,target.event_id,target.tournament_id,target.id,d.slot,origin.id,d.outcome
 from app_private.elimination_graph(128,'double') g
 join public.matches target on target.organization_id=pg_temp.s53(10) and target.event_id=pg_temp.s53(201) and target.tournament_id=pg_temp.s53(302) and target.bracket_side=g.side and target.bracket_round=g.round_no and target.bracket_slot=g.slot_no
 cross join lateral (values ('a',g.source_a,g.outcome_a),('b',g.source_b,g.outcome_b)) d(slot,key,outcome)
 join public.matches origin on origin.organization_id=target.organization_id and origin.event_id=target.event_id and origin.tournament_id=target.tournament_id and origin.bracket_side||origin.bracket_round||'-'||origin.bracket_slot=d.key;
set local role anon;
do $$declare r jsonb;
begin
 r:=public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(302));
 insert into qa_53a values ('Complete 128-entry double-elimination graph incl reset',jsonb_array_length(r->'items')=255 and exists(select 1 from jsonb_array_elements(r->'items') x where x->>'conditional_reset'='true') and exists(select 1 from jsonb_array_elements(r->'items') x cross join lateral jsonb_array_elements(x->'sources') src where src->>'outcome'='loser'));
end$$;
reset role;
-- 5.4A: verify conditional transport against all eight original projections,
-- including the actual 255-node graph above. Fixtures are rollback-only.
create temporary table qa_54a_inputs(endpoint text primary key, parameters jsonb not null, snapshot jsonb not null);
create temporary table qa_54a_measure(endpoint text, mode text, elapsed_ms numeric, bytes integer, compact boolean);
grant select,insert on qa_54a_inputs,qa_54a_measure to anon,authenticated;
insert into qa_53a values ('Conditional wrapper is invoker and not granted to PUBLIC',
 not (select prosecdef from pg_proc where oid='public.public_spectator_revalidate(text,jsonb,text)'::regprocedure)
 and not exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid='public.public_spectator_revalidate(text,jsonb,text)'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE')
 and has_function_privilege('anon','public.public_spectator_revalidate(text,jsonb,text)','execute')
 and has_function_privilege('authenticated','public.public_spectator_revalidate(text,jsonb,text)','execute'));
set local role anon;
do $$declare e uuid:=pg_temp.s53(201); t uuid:=pg_temp.s53(301); b uuid:=pg_temp.s53(302); p uuid:=pg_temp.s53(1); m uuid:=pg_temp.s53(704);
 i record; r jsonb; marker jsonb; started timestamptz;
begin
 insert into qa_54a_inputs values
 ('public_spectator_events_filtered',jsonb_build_object('p_search','53A','p_state','NC','p_status',null,'p_from',null,'p_through',null,'p_format',null,'p_offset',0),public.public_spectator_events_filtered('53A','NC')),
 ('public_spectator_event_scoreboard',jsonb_build_object('p_event',e,'p_status',null,'p_format',null,'p_offset',0),public.public_spectator_event_scoreboard(e)),
 ('public_spectator_event',jsonb_build_object('p_event',e,'p_offset',0),public.public_spectator_event(e)),
 ('public_spectator_tournament',jsonb_build_object('p_event',e,'p_tournament',t,'p_offset',0),public.public_spectator_tournament(e,t)),
 ('public_spectator_match',jsonb_build_object('p_event',e,'p_tournament',t,'p_match',m),public.public_spectator_match(e,t,m)),
 ('public_spectator_standings',jsonb_build_object('p_event',e,'p_tournament',t,'p_offset',0),public.public_spectator_standings(e,t)),
 ('public_spectator_player_tracking',jsonb_build_object('p_player',p,'p_status',null,'p_offset',0),public.public_spectator_player_tracking(p)),
 ('public_spectator_bracket',jsonb_build_object('p_event',e,'p_tournament',b),public.public_spectator_bracket(e,b));
 for i in select * from qa_54a_inputs loop
  r:=public.public_spectator_revalidate(i.endpoint,i.parameters,repeat('0',64));
  marker:=public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');
  insert into qa_53a values
   ('Conditional exact full projection: '||i.endpoint,r=i.snapshot),
   ('Conditional compact exact marker: '||i.endpoint,marker=jsonb_build_object('schema_version',1,'version',i.snapshot->'version','observed_at',i.snapshot->'observed_at','unchanged',true) and octet_length(marker::text)<octet_length(r::text));
  -- Same projection and fixed fixture, alternating full/compact requests.
  -- Measure JSONB text size and database elapsed time, not wire or hosted latency.
  for n in 1..20 loop
   started:=clock_timestamp();r:=public.public_spectator_revalidate(i.endpoint,i.parameters,repeat('0',64));
   insert into qa_54a_measure values(i.endpoint,'full',extract(epoch from clock_timestamp()-started)*1000,octet_length(r::text),coalesce(r->>'unchanged','false')='true');
   started:=clock_timestamp();r:=public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');
   insert into qa_54a_measure values(i.endpoint,'conditional',extract(epoch from clock_timestamp()-started)*1000,octet_length(r::text),coalesce(r->>'unchanged','false')='true');
  end loop;
 end loop;
 insert into qa_53a values ('Conditional benchmark all 160 unchanged samples compact and all 160 full samples full',
  (select count(*)=160 from qa_54a_measure where mode='conditional' and compact) and (select count(*)=160 from qa_54a_measure where mode='full' and not compact));
 select * into i from qa_54a_inputs where endpoint='public_spectator_player_tracking';
 r:=public.public_spectator_revalidate(i.endpoint,i.parameters||'{"p_offset":25}'::jsonb,i.snapshot->>'version');
 insert into qa_53a values ('Other page cannot reuse former page validator',r ? 'items' and r->>'version'<>i.snapshot->>'version');
 -- Invalid endpoint/shape/filter/offset are rejected rather than dispatched.
 for i in select * from (values
   ('my_spectator_activity','{}'::jsonb,repeat('0',64)),
   ('set_spectator_publication','{}'::jsonb,repeat('0',64)),
   ('public_spectator_match;select 1','{}'::jsonb,repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event',e,'p_offset',0),'bad'),
   ('public_spectator_event','[]'::jsonb,repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event',e),repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event',e,'p_offset',0,'extra',true),repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event',e,'p_offset',-1),repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event',e,'p_offset',0.5),repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event',e,'p_offset',10001),repeat('0',64)),
   ('public_spectator_player_tracking',jsonb_build_object('p_player',p,'p_status','bad','p_offset',0),repeat('0',64)),
   ('public_spectator_event',jsonb_build_object('p_event','not-a-uuid','p_offset',0),repeat('0',64))
 ) v(endpoint,parameters,version) loop
  begin perform public.public_spectator_revalidate(i.endpoint,i.parameters,i.version);
   insert into qa_53a values('Invalid conditional input '||i.endpoint||' '||i.parameters::text||' '||left(i.version,3),false);
  exception when invalid_parameter_value then
   insert into qa_53a values('Invalid conditional input '||i.endpoint||' '||i.parameters::text||' '||left(i.version,3),true);
  end;
 end loop;
 select * into i from qa_54a_inputs where endpoint='public_spectator_bracket';
 begin perform public.public_spectator_revalidate(i.endpoint,i.parameters||jsonb_build_object('p_tournament',pg_temp.s53(304)),i.snapshot->>'version');
  insert into qa_53a values('Conditional cross tenant denied',false);
 exception when insufficient_privilege then insert into qa_53a values('Conditional cross tenant denied',true);end;
 begin perform public.public_spectator_revalidate(i.endpoint,i.parameters||jsonb_build_object('p_tournament',pg_temp.s53(303)),i.snapshot->>'version');
  insert into qa_53a values('Conditional hidden child denied',false);
 exception when insufficient_privilege then insert into qa_53a values('Conditional hidden child denied',true);end;
end$$;
reset role;
select endpoint,mode,count(*) samples, min(bytes) bytes_min,max(bytes) bytes_max,
 round((percentile_cont(0.5) within group(order by elapsed_ms))::numeric,3) p50_ms,
 round((percentile_cont(0.95) within group(order by elapsed_ms))::numeric,3) p95_ms,
 round((percentile_cont(0.99) within group(order by elapsed_ms))::numeric,3) p99_ms
 from qa_54a_measure group by endpoint,mode order by endpoint,mode;
-- Visibility-only mutation must invalidate published projections; a validator
-- cannot preserve an old identity, score or board label.
update public.profiles set discoverable=true,display_name='Confidential QA Entrant' where id=pg_temp.s53(2);
update public.event_boards set enabled=true where id=pg_temp.s53(600);
set local role anon;
do $$declare i record;r jsonb;
begin
 select * into i from qa_54a_inputs where endpoint='public_spectator_match';
 r:=public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');
 insert into qa_53a values ('Changed discoverability invalidates match and preserves authoritative forfeit',r->>'version'<>i.snapshot->>'version' and r::text like '%Confidential QA Entrant%' and r::text not like '%Private QA City%' and r->'match'->>'result_type'='forfeit' and r->'match'->>'score_a'='12' and r->'match'->>'winner_entry_id'=pg_temp.s53(502)::text);
 select * into i from qa_54a_inputs where endpoint='public_spectator_player_tracking';
 r:=public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');
 insert into qa_53a values ('Changed board invalidates tracking',r->>'version'<>i.snapshot->>'version' and r->'items'->0->'match'->>'board'='Public Board 1');
 insert into qa_54a_inputs values('previous_visible_match','{}',public.public_spectator_match(pg_temp.s53(201),pg_temp.s53(301),pg_temp.s53(704)));
end$$;
reset role;
update public.profiles set discoverable=false where id=pg_temp.s53(2);
update public.event_boards set enabled=false where id=pg_temp.s53(600);
set local role anon;
do $$declare i record;r jsonb;v text;
begin
 select snapshot->>'version' into v from qa_54a_inputs where endpoint='previous_visible_match';
 select * into i from qa_54a_inputs where endpoint='public_spectator_match';
 r:=public.public_spectator_revalidate(i.endpoint,i.parameters,v);
 insert into qa_53a values ('Formerly visible identity masked despite prior validator',r->>'version'<>v and r::text like '%Private Player%' and r::text not like '%Confidential QA Entrant%' and r::text not like '%'||pg_temp.s53(2)::text||'%');
end$$;
reset role;
insert into public.matches(organization_id,event_id,tournament_id,match_number,bracket_side,bracket_round,bracket_slot)
 values(pg_temp.s53(10),pg_temp.s53(201),pg_temp.s53(302),2000,'W',8,0);
set local role anon;
do $$begin
 begin perform public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(302));insert into qa_53a values('Oversize graph denied rather than truncated',false);exception when invalid_parameter_value then insert into qa_53a values('Oversize graph denied rather than truncated',true);end;
end$$;
reset role;
delete from public.matches where organization_id=pg_temp.s53(10) and tournament_id=pg_temp.s53(302) and match_number=2000;
update public.tournaments set spectator_published=false,spectator_published_at=null where id=pg_temp.s53(301);
set local role anon;
do $$begin begin perform public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(301));insert into qa_53a values('Withdrawn child graph denied',false);exception when insufficient_privilege then insert into qa_53a values('Withdrawn child graph denied',true);end;end$$;
do $$declare i record;begin
 select * into i from qa_54a_inputs where endpoint='public_spectator_match';
 begin perform public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');insert into qa_53a values('Conditional withdrawn child denied despite validator',false);exception when insufficient_privilege then insert into qa_53a values('Conditional withdrawn child denied despite validator',true);end;
end$$;
insert into qa_53a values ('Child withdrawal removes player matches',jsonb_array_length(public.public_spectator_player_tracking(pg_temp.s53(1),'live')->'items')=0);
reset role;
update public.events set spectator_published=false,spectator_published_at=null where id=pg_temp.s53(201);
set local role authenticated;
set local request.jwt.claim.sub='f0c53000-0000-4000-8000-000000000002';
do $$begin begin perform public.public_spectator_bracket(pg_temp.s53(201),pg_temp.s53(302));insert into qa_53a values('Withdrawn parent graph denied to authenticated',false);exception when insufficient_privilege then insert into qa_53a values('Withdrawn parent graph denied to authenticated',true);end;end$$;
do $$declare i record;r jsonb;begin
 select * into i from qa_54a_inputs where endpoint='public_spectator_bracket';
 begin perform public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');insert into qa_53a values('Conditional withdrawn parent denied to authenticated',false);exception when insufficient_privilege then insert into qa_53a values('Conditional withdrawn parent denied to authenticated',true);end;
 select * into i from qa_54a_inputs where endpoint='public_spectator_events_filtered';
 r:=public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');
 insert into qa_53a values('Directory withdrawal invalidates page',r->>'version'<>i.snapshot->>'version' and not exists(select 1 from jsonb_array_elements(r->'items') x where x->>'id'=pg_temp.s53(201)::text));
end$$;
insert into qa_53a values ('Parent withdrawal removes public matches even when signed in',jsonb_array_length(public.public_spectator_player_tracking(pg_temp.s53(1))->'items')=0);
reset role;
update public.profiles set discoverable=false where id=pg_temp.s53(1);
set local role anon;
do $$begin
 begin perform public.public_spectator_player_tracking(pg_temp.s53(1));insert into qa_53a values('Player withdrawal immediately denied',false);exception when insufficient_privilege then insert into qa_53a values('Player withdrawal immediately denied',true);end;
end$$;
do $$declare i record;begin
 select * into i from qa_54a_inputs where endpoint='public_spectator_player_tracking';
 begin perform public.public_spectator_revalidate(i.endpoint,i.parameters,i.snapshot->>'version');insert into qa_53a values('Conditional player withdrawal denied despite validator',false);exception when insufficient_privilege then insert into qa_53a values('Conditional player withdrawal denied despite validator',true);end;
end$$;
reset role;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from qa_53a;
do $$begin if exists(select 1 from qa_53a where not passed) then raise exception '5.3A failed: %',(select string_agg(name,', ') from qa_53a where not passed);end if;end$$;
rollback;
