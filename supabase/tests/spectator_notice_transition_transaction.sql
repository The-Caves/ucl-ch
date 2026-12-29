-- PR #73 re-review: exercise actual director APIs (not manufactured status
-- changes) and distinct authenticated spectator/director identities. Roll back.
begin;
create temporary table notice_transition_qa(name text primary key,passed boolean not null);
grant select,insert on notice_transition_qa to authenticated;
create function pg_temp.nt_id(n int) returns uuid language sql immutable as $$
 select ('f0c53b01-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
-- A scalar subquery deliberately fails if multiple follow paths emit more than
-- one current notice for the match. No LIMIT that could hide a duplicate.
create function pg_temp.nt_notice(p_match uuid) returns jsonb language sql stable as $$
 select (select x from jsonb_array_elements(public.my_spectator_activity()->'items') x
  where x->>'object_id'=p_match::text and x->>'kind'='match')
$$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select pg_temp.nt_id(n),'ucl-notice-transition-'||n||'@example.invalid',
 jsonb_build_object('display_name','Transition QA '||n),now() from generate_series(1,4)n;
update public.profiles set state='NC',discoverable=true where id in(pg_temp.nt_id(3),pg_temp.nt_id(4));
insert into public.organizations(id,name,created_by) values(pg_temp.nt_id(101),'Transition QA Org',pg_temp.nt_id(1));
insert into app_private.director_appointments(user_id,role,state_code) values(pg_temp.nt_id(1),'local','NC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
 values(pg_temp.nt_id(201),pg_temp.nt_id(101),'Transition QA Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
 values(pg_temp.nt_id(301),pg_temp.nt_id(101),pg_temp.nt_id(201),'Transition QA Singles','singles','single','random',2);
set local role authenticated;
set local request.jwt.claim.sub='f0c53b01-0000-4000-8000-000000000001';
do $$
declare
 e uuid:=pg_temp.nt_id(201);t uuid:=pg_temp.nt_id(301);director_actor uuid:=pg_temp.nt_id(1);spectator_actor uuid:=pg_temp.nt_id(2);
 erv public.events;trv public.tournaments;r jsonb;m jsonb;n jsonb;first_live jsonb;first_ready jsonb;second_live jsonb;second_ready jsonb;third_live jsonb;
 board_a uuid;board_b uuid;mid uuid;keys text[];stale text; snapshot_before jsonb; snapshot_after jsonb; params jsonb;
begin
 -- Real tournament launch and public opt-in, under a legitimate director.
 for i in 3..4 loop
  r:=public.competition_registration_write(e,t,'register',pg_temp.nt_id(i));
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);
 perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
 perform public.competition_generate_bracket(e,t);
 select * into strict erv from public.events where id=e;
 perform public.set_spectator_publication(e,erv.revision,erv.spectator_publication_version,null,null,null,true);
 select * into strict erv from public.events where id=e;
 select * into strict trv from public.tournaments where id=t;
 perform public.set_spectator_publication(e,erv.revision,erv.spectator_publication_version,t,trv.revision,trv.spectator_publication_version,true);
 board_a:=(public.competition_board_command(e,'add',null,null,null,'Transition Board A')->>'id')::uuid;
 board_b:=(public.competition_board_command(e,'add',null,null,null,'Transition Board B')->>'id')::uuid;
 m:=public.competition_board_floor(e)->'ready'->0;mid:=(m->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 perform public.write_spectator_follow('add','player',pg_temp.nt_id(3));
 perform public.write_spectator_follow('add','event',e);
 insert into notice_transition_qa values('No notices for pre-follow ready transition',pg_temp.nt_notice(mid) is null);
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_board_command(e,'assign',board_a,mid,(m->>'version')::bigint)->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 first_live:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('First assignment is one unread live notice across both follow paths',
  first_live->>'status'='live' and first_live->>'read'='false' and first_live->'match'->>'board'='Transition Board A');
 perform public.read_spectator_notice(mid,first_live->>'key');
 n:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('Repeated polling preserves key, transition time and read state',
  n->>'key'=first_live->>'key' and n->>'at'=first_live->>'at' and n->>'read'='true' and pg_temp.nt_notice(mid)=n);
 params:=jsonb_build_object('p_event',e,'p_tournament',t,'p_match',mid);
 snapshot_before:=public.public_spectator_match(e,t,mid);
 insert into notice_transition_qa values('Actual assigned match conditional confirmation is compact',
  public.public_spectator_revalidate('public_spectator_match',params,snapshot_before->>'version')->>'unchanged'='true');
 -- Actual non-final scored round: key remains stable even though match version,
 -- scoreboard and authoritative score change.
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_director_round(e,mid,gen_random_uuid(),(m->>'version')::bigint,1,
  (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 n:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('Scoring preserves first live key and receipt with updated score',
  n->>'status'='live' and n->>'key'=first_live->>'key' and n->>'at'=first_live->>'at' and n->>'read'='true' and n->'match'->>'score_a'='12');
 snapshot_after:=public.public_spectator_revalidate('public_spectator_match',params,snapshot_before->>'version');
 insert into notice_transition_qa values('Actual scored round invalidates public validator with authoritative score',
  snapshot_after=public.public_spectator_match(e,t,mid) and snapshot_after->>'version'<>snapshot_before->>'version' and snapshot_after->'match'->>'score_a'='12');
 snapshot_before:=snapshot_after;
 -- Actual atomic board move preserves status and therefore notice identity.
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_move_board(e,board_a,board_b,mid,(m->>'version')::bigint,'Transition identity regression')->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 n:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('Atomic board move keeps identity and read state but updates board',
  n->>'status'='live' and n->>'key'=first_live->>'key' and n->>'at'=first_live->>'at' and n->>'read'='true' and n->'match'->>'board'='Transition Board B' and n->'match'->>'score_a'='12');
 snapshot_after:=public.public_spectator_revalidate('public_spectator_match',params,snapshot_before->>'version');
 insert into notice_transition_qa values('Actual same-status board move invalidates public validator without altering score',
  snapshot_after=public.public_spectator_match(e,t,mid) and snapshot_after->>'version'<>snapshot_before->>'version' and snapshot_after->'match'->>'board'='Transition Board B' and snapshot_after->'match'->>'score_a'='12');
 -- Release is a genuine transition, unlike the atomic move.
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_board_command(e,'release',board_b,mid,(m->>'version')::bigint)->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 first_ready:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('Release replaces live with distinct unread ready and retains score',
  first_ready->>'status'='ready' and first_ready->>'key'<>first_live->>'key' and first_ready->>'read'='false' and first_ready->'match'->'board'='null'::jsonb and first_ready->'match'->>'score_a'='12');
 begin perform public.read_spectator_notice(mid,first_live->>'key');insert into notice_transition_qa values('Superseded live key rejected while ready',false);
 exception when insufficient_privilege then insert into notice_transition_qa values('Superseded live key rejected while ready',true);end;
 perform public.read_spectator_notice(mid,first_ready->>'key');
 insert into notice_transition_qa values('First ready receipt saved',pg_temp.nt_notice(mid)->>'read'='true');
 -- Return to live. Old status-only implementation fails this assertion and
 -- would also accept the first live key as if it were the new notice.
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_board_command(e,'assign',board_a,mid,(m->>'version')::bigint)->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 second_live:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('Reassignment starts a fresh unread live transition',
  second_live->>'status'='live' and second_live->>'key'<>first_live->>'key' and second_live->>'key'<>first_ready->>'key'
  and second_live->>'read'='false' and second_live->'match'->>'board'='Transition Board A' and second_live->'match'->>'score_a'='12');
 begin perform public.read_spectator_notice(mid,first_live->>'key');insert into notice_transition_qa values('Prior live key rejected after returning to live',false);
 exception when insufficient_privilege then insert into notice_transition_qa values('Prior live key rejected after returning to live',true);end;
 begin perform public.read_spectator_notice(mid,first_ready->>'key');insert into notice_transition_qa values('Superseded ready key rejected while live',false);
 exception when insufficient_privilege then insert into notice_transition_qa values('Superseded ready key rejected while live',true);end;
 insert into notice_transition_qa values('Rejected stale receipts do not mark new live transition read',pg_temp.nt_notice(mid)->>'read'='false');
 perform public.read_spectator_notice(mid,second_live->>'key');
 insert into notice_transition_qa values('Second live receipt saved independently',pg_temp.nt_notice(mid)->>'read'='true');
 -- Repeat the cycle, including a return to the previously read ready status.
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_board_command(e,'release',board_a,mid,(m->>'version')::bigint)->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 second_ready:=pg_temp.nt_notice(mid);
 insert into notice_transition_qa values('Second release starts a fresh unread ready transition',
  second_ready->>'status'='ready' and second_ready->>'key'<>first_ready->>'key' and second_ready->>'read'='false');
 begin perform public.read_spectator_notice(mid,first_ready->>'key');insert into notice_transition_qa values('Prior ready key rejected after returning to ready',false);
 exception when insufficient_privilege then insert into notice_transition_qa values('Prior ready key rejected after returning to ready',true);end;
 perform public.read_spectator_notice(mid,second_ready->>'key');
 perform set_config('request.jwt.claim.sub',director_actor::text,true);
 m:=public.competition_board_command(e,'assign',board_b,mid,(m->>'version')::bigint)->'match';
 perform set_config('request.jwt.claim.sub',spectator_actor::text,true);
 third_live:=pg_temp.nt_notice(mid);
 keys:=array[first_live->>'key',first_ready->>'key',second_live->>'key',second_ready->>'key',third_live->>'key'];
 insert into notice_transition_qa values('Five real transitions have five non-null distinct keys and third live is unread',
  (select count(distinct k)=5 from unnest(keys) k) and third_live->>'status'='live' and third_live->>'read'='false' and third_live->'match'->>'board'='Transition Board B');
 foreach stale in array keys[1:4] loop
  begin perform public.read_spectator_notice(mid,stale);raise exception 'Superseded transition unexpectedly accepted: %',stale;
  exception when insufficient_privilege then null;end;
 end loop;
 insert into notice_transition_qa values('All four superseded keys rejected and latest still unread',pg_temp.nt_notice(mid)->>'read'='false');
 perform public.read_spectator_notice(mid,third_live->>'key');
 perform public.read_spectator_notice(mid,third_live->>'key');
 insert into notice_transition_qa values('Latest receipt is idempotent and remains read on polling',
  pg_temp.nt_notice(mid)->>'key'=third_live->>'key' and pg_temp.nt_notice(mid)->>'read'='true' and pg_temp.nt_notice(mid)->>'at'=third_live->>'at');
 -- The two follow paths use the same key, not separate receipt identities.
 perform public.write_spectator_follow('mute',p_follow=>(select (x->>'id')::uuid
  from jsonb_array_elements(public.my_spectator_follows()) x where x->>'kind'='event'));
 insert into notice_transition_qa values('Player-only path preserves the deduplicated transition key and receipt',
  pg_temp.nt_notice(mid)->>'key'=third_live->>'key' and pg_temp.nt_notice(mid)->>'read'='true');
end $$;
reset role;
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from notice_transition_qa;
do $$begin if exists(select 1 from notice_transition_qa where not passed) then raise exception 'Notification transition regression failed: %',(select string_agg(name,', ') from notice_transition_qa where not passed);end if;end$$;
rollback;
