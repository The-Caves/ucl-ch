-- Real database rollback regression for private notification authorization,
-- transaction coalescing, revocation and existing score receipt behavior.
begin;
create temporary table qa(name text primary key, passed boolean not null);
create temporary table st(k text primary key,v jsonb);
grant select,insert on qa to anon,authenticated;
grant select,insert,update on st to anon,authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c30000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-signal-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Signal QA '||n),now()
from generate_series(1,4)n;
update public.profiles set display_name='Signal QA '||right(id::text,2) where id::text like 'f0c30000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
('f0c30000-0000-4000-8000-000000000101','Signal QA Org','f0c30000-0000-4000-8000-000000000001'),
('f0c30000-0000-4000-8000-000000000102','Other Signal QA Org','f0c30000-0000-4000-8000-000000000004');
insert into app_private.director_appointments(user_id,role,state_code) values
('f0c30000-0000-4000-8000-000000000001','local','NC'),
('f0c30000-0000-4000-8000-000000000004','local','SC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
('f0c30000-0000-4000-8000-000000000201','f0c30000-0000-4000-8000-000000000101','Signal QA Event','NC','local',now()+interval '1 day','scheduled'),
('f0c30000-0000-4000-8000-000000000202','f0c30000-0000-4000-8000-000000000102','Other Signal QA Event','SC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
values('f0c30000-0000-4000-8000-000000000301','f0c30000-0000-4000-8000-000000000101','f0c30000-0000-4000-8000-000000000201','QA Singles','singles','double','manual',2);
set local role authenticated;
set local request.jwt.claim.sub='f0c30000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c30000-0000-4000-8000-000000000201';t uuid:='f0c30000-0000-4000-8000-000000000301';r jsonb;b uuid;m jsonb;
begin
 for i in 2..3 loop
  r:=public.competition_registration_write(e,t,'register',('f0c30000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
 perform public.competition_generate_bracket(e,t);
 b:=(public.competition_board_command(e,'add',null,null,null,'Signal Board')->>'id')::uuid;
 insert into st values('board',to_jsonb(b));
 r:=public.competition_board_command(e,'pair',b);insert into st values('pair',r->'pairing_code');
 m:=public.competition_board_floor(e)->'ready'->0;
 perform public.competition_board_command(e,'assign',b,(m->>'id')::uuid,(m->>'version')::bigint);
 r:=public.competition_spectator_share(e,false);insert into st values('share',r->'share_code');
 insert into qa values('Director authorized for own event',app_private.can_receive_live_signal('ucl-event:'||e));
 insert into qa values('Director denied other organization',not app_private.can_receive_live_signal('ucl-event:f0c30000-0000-4000-8000-000000000202'));
 insert into qa values('Malformed topic denied',not app_private.can_receive_live_signal('ucl-event:garbage'));
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare r jsonb; key uuid; share uuid; board_topic text; share_topic text;code uuid;
begin
 select (v#>>'{}')::uuid into code from st where k='pair';
 select (v#>>'{}')::uuid into share from st where k='share';
 r:=public.competition_tablet_pair(code);key:=(r->>'session_key')::uuid;insert into st values('session',to_jsonb(key));
 board_topic:=public.competition_live_topic('tablet',key);
 share_topic:=public.competition_live_topic('spectator',share);
 insert into st values('tablet_topic',to_jsonb(board_topic)),('share_topic',to_jsonb(share_topic));
 insert into qa values('Opaque distinct notification topics',board_topic ~ '^ucl-cap:[0-9a-f]{64}$' and share_topic ~ '^ucl-cap:[0-9a-f]{64}$' and board_topic<>share_topic and position(key::text in board_topic)=0 and position(share::text in share_topic)=0);
 insert into qa values('Anonymous tablet capability authorized',app_private.can_receive_live_signal(board_topic));
 insert into qa values('Anonymous spectator capability authorized',app_private.can_receive_live_signal(share_topic));
 insert into qa values('Anonymous event topic denied',not app_private.can_receive_live_signal('ucl-event:f0c30000-0000-4000-8000-000000000201'));
 insert into qa values('Unknown capability denied',not app_private.can_receive_live_signal('ucl-cap:'||repeat('0',64)));
 begin
  perform public.competition_live_topic('tablet',share);
  insert into qa values('Spectator key cannot obtain tablet topic',false);
 exception when insufficient_privilege then insert into qa values('Spectator key cannot obtain tablet topic',true);end;
 begin
  perform public.competition_live_topic('spectator',key);
  insert into qa values('Tablet key cannot obtain spectator topic',false);
 exception when insufficient_privilege then insert into qa values('Tablet key cannot obtain spectator topic',true);end;
end $$;
reset role;
-- Reset only the synthetic event's per-transaction coalescing marker, because
-- setup is inside the same rollback-only transaction as the actual assertions.
update app_private.live_event_notification_state set last_transaction=-1 where event_id='f0c30000-0000-4000-8000-000000000201';
insert into st values('partition_ready',to_jsonb(exists(select 1 from pg_inherits where inhparent='realtime.messages'::regclass)));
insert into st values('event_signals_before',to_jsonb((select count(*) from realtime.messages where topic='ucl-event:f0c30000-0000-4000-8000-000000000201' and event='changed')));
set local role anon;
do $$
declare r jsonb;m jsonb;a uuid;b uuid;key uuid; request uuid:=gen_random_uuid(); ver bigint;mid uuid;
begin
 select (v#>>'{}')::uuid into key from st where k='session';
 m:=public.competition_tablet_read(key)->'match';mid:=(m->>'id')::uuid;ver:=(m->>'version')::bigint;
 a:=(m->'a_members'->0->>'id')::uuid;b:=(m->'b_members'->0->>'id')::uuid;
 r:=public.competition_tablet_round(key,mid,request,ver,1,a,b,4,0,0,0);
 insert into st values('match_id',to_jsonb(mid)),('receipt',r);
 r:=public.competition_tablet_round(key,mid,request,ver,1,a,b,4,0,0,0);
 insert into qa values('Lost acknowledgement returns original receipt',not(r->>'changed')::boolean and r->'match'->>'score_a'='12');
 begin
  perform public.competition_tablet_round(key,mid,gen_random_uuid(),ver,1,a,b,3,0,0,0);
  insert into qa values('Competing stale request cannot duplicate round',false);
 exception when serialization_failure then insert into qa values('Competing stale request cannot duplicate round',true);end;
 m:=public.competition_tablet_read(key)->'match';
 r:=public.competition_tablet_round(key,mid,gen_random_uuid(),(m->>'version')::bigint,2,a,b,4,0,0,0);
 insert into qa values('Final score and release preserved',r->'match'->>'status'='final' and public.competition_tablet_read(key)->'match'='null'::jsonb);
end $$;
reset role;
insert into qa values('Transaction notification marker is current',(select last_transaction=txid_current() from app_private.live_event_notification_state where event_id='f0c30000-0000-4000-8000-000000000201'));
insert into qa values('Fanout plan includes only two active device capabilities',
 (select count(*)=2 and bool_and(x in ((select v#>>'{}' from st where k='tablet_topic'),(select v#>>'{}' from st where k='share_topic'))) from app_private.live_event_topics('f0c30000-0000-4000-8000-000000000201') x));
insert into qa values('Realtime policy does not authorize client sends',
 not exists(select 1 from pg_policies where schemaname='realtime' and tablename='messages' and cmd in('INSERT','ALL')));
do $$begin
 if (select (v#>>'{}')::boolean from st where k='partition_ready') then
insert into qa values('One director signal across multiple score changes in transaction',
(select count(*) from realtime.messages where topic='ucl-event:f0c30000-0000-4000-8000-000000000201' and event='changed') =
(select (v#>>'{}')::bigint+1 from st where k='event_signals_before'));
insert into qa values('One scoped tablet invalidation',(select count(*)=1 from realtime.messages where event='changed' and topic=(select v#>>'{}' from st where k='tablet_topic')));
insert into qa values('One scoped spectator invalidation',(select count(*)=1 from realtime.messages where event='changed' and topic=(select v#>>'{}' from st where k='share_topic')));
insert into qa values('Signals contain no competition records or credentials',
not exists(select 1 from realtime.messages where event='changed' and topic in('ucl-event:f0c30000-0000-4000-8000-000000000201',(select v#>>'{}' from st where k='tablet_topic'),(select v#>>'{}' from st where k='share_topic')) and (private is distinct from true or payload-'id'<>'{}'::jsonb)));
 end if;
end $$;
insert into qa values('Exactly two committed ledger rounds',(select count(*)=2 from public.match_rounds where match_id=(select (v#>>'{}')::uuid from st where k='match_id')));
set local role anon;
do $$
declare topic_name text;
begin
 if not (select (v#>>'{}')::boolean from st where k='partition_ready') then return; end if;
 select v#>>'{}' into topic_name from st where k='tablet_topic';
 perform set_config('realtime.topic',topic_name,true);
 insert into qa values('Actual Realtime RLS allows own capability',(select count(*)=1 from realtime.messages where topic=topic_name and event='changed'));
 insert into qa values('Actual Realtime RLS hides other topics',not exists(select 1 from realtime.messages where topic<>topic_name));
 begin
  insert into realtime.messages(topic,event,payload,private,extension) values(topic_name,'changed','{}',true,'broadcast');
  insert into qa values('Anonymous cannot forge notifications',false);
 exception when insufficient_privilege then insert into qa values('Anonymous cannot forge notifications',true);end;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c30000-0000-4000-8000-000000000004';
do $$
begin
 perform set_config('realtime.topic','ucl-event:f0c30000-0000-4000-8000-000000000201',true);
 if (select (v#>>'{}')::boolean from st where k='partition_ready') then
  insert into qa values('Other director cannot receive event notification',(select count(*)=0 from realtime.messages where topic=realtime.topic()));
 end if;
end $$;
set local request.jwt.claim.sub='f0c30000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c30000-0000-4000-8000-000000000201';board uuid;r jsonb;
begin
 perform set_config('realtime.topic','ucl-event:'||e,true);
 if (select (v#>>'{}')::boolean from st where k='partition_ready') then
  insert into qa values('Director can receive own event notification',(select count(*)>0 from realtime.messages where topic=realtime.topic()));
 end if;
 select (v#>>'{}')::uuid into board from st where k='board';
 perform public.competition_board_command(e,'revoke',board);
 r:=public.competition_spectator_share(e,false);
 insert into st values('rotated_share',r->'share_code');
end $$;
reset role;
set local role anon;
do $$
declare old_topic text;new_topic text;
begin
 select v#>>'{}' into old_topic from st where k='tablet_topic';
 insert into qa values('Revoked tablet channel denied immediately',not app_private.can_receive_live_signal(old_topic));
 select v#>>'{}' into old_topic from st where k='share_topic';
 insert into qa values('Rotated spectator channel denied',not app_private.can_receive_live_signal(old_topic));
 new_topic:=public.competition_live_topic('spectator',(select (v#>>'{}')::uuid from st where k='rotated_share'));
 insert into qa values('Rotation creates distinct authorized topic',new_topic<>old_topic and app_private.can_receive_live_signal(new_topic));
 perform set_config('realtime.topic',old_topic,true);
 if (select (v#>>'{}')::boolean from st where k='partition_ready') then
  insert into qa values('Revoked topic RLS no longer readable',(select count(*)=0 from realtime.messages where topic=old_topic));
 end if;
end $$;
reset role;
-- New invalidations select only current capabilities, not cached socket grants.
update app_private.live_event_notification_state set last_transaction=-1 where event_id='f0c30000-0000-4000-8000-000000000201';
select app_private.notify_live_event('f0c30000-0000-4000-8000-000000000201');
insert into qa values('Current fanout excludes revoked tablet and old share',
 (select count(*)=1 and bool_and(x=app_private.live_capability_topic(app_private.board_token_digest((select (v#>>'{}')::uuid from st where k='rotated_share')))) from app_private.live_event_topics('f0c30000-0000-4000-8000-000000000201') x));
do $$begin
 if (select (v#>>'{}')::boolean from st where k='partition_ready') then
insert into qa values('Old tablet and rotated share receive no further fanout',
(select count(*)=2 from realtime.messages where event='changed' and topic in((select v#>>'{}' from st where k='tablet_topic'),(select v#>>'{}' from st where k='share_topic'))));
insert into qa values('Current share receives notification',(select count(*)=1 from realtime.messages where event='changed' and topic=app_private.live_capability_topic(app_private.board_token_digest((select (v#>>'{}')::uuid from st where k='rotated_share')))));
 end if;
end $$;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed,
 (select (v#>>'{}')::boolean from st where k='partition_ready') realtime_partition_ready from qa;
do $$begin if exists(select 1 from qa where not passed) then raise exception 'Phase 3 live signal checks failed: %',(select string_agg(name,', ') from qa where not passed);end if;end$$;
rollback;
