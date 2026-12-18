-- Regression for PR #69 re-review. Real director workflows, anonymous
-- projections, and a rollback-only divergence probe for the locked snapshot.
begin;
create temporary table result_qa(name text primary key,passed boolean not null);
grant select,insert on result_qa to anon,authenticated;
create temporary table result_state(k text primary key,v jsonb not null);
grant select,insert,update on result_state to anon,authenticated;
create function pg_temp.r_id(n int) returns uuid language sql immutable as $$
 select ('f0c52000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.publish_result_event(p_event uuid,p_tournament uuid default null)
returns jsonb language plpgsql as $$
declare e public.events;t public.tournaments;
begin
 select * into strict e from public.events where id=p_event;
 if p_tournament is not null then select * into strict t from public.tournaments where id=p_tournament;end if;
 return public.set_spectator_publication(e.id,e.revision,e.spectator_publication_version,
  t.id,t.revision,t.spectator_publication_version,true);
end $$;
-- Compare only public numerical standings fields with the authoritative
-- director response. Player visibility is verified separately at exact ranks.
create function pg_temp.counts_only(rows jsonb) returns jsonb language sql immutable as $$
 select coalesce(jsonb_agg(jsonb_build_object('rank',x->'rank','games',x->'games',
  'wins',x->'wins','losses',x->'losses') order by (x->>'rank')::int),'[]'::jsonb)
 from jsonb_array_elements(rows)x
$$;
-- Independent fixture oracle: use the director's participant/rank association,
-- known canonical names/state, and the fixture's explicitly changed visibility.
create function pg_temp.expected_rows(p_event uuid,rows jsonb,restricted boolean,renamed boolean)
returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(jsonb_build_object('rank',x->'rank','games',x->'games',
  'wins',x->'wins','losses',x->'losses','player',case
   when ep.profile_id=pg_temp.r_id(3) or (restricted and ep.profile_id in(pg_temp.r_id(2),pg_temp.r_id(5)))
    then jsonb_build_object('name','Private Player','state',null)
   else jsonb_build_object('name',case when renamed and ep.profile_id=pg_temp.r_id(4) then 'Current Result QA Four'
    else 'Result QA '||right(ep.profile_id::text,1) end,'state','NC') end)
  order by (x->>'rank')::int),'[]'::jsonb)
 from jsonb_array_elements(rows)x join public.event_participants ep
  on ep.organization_id=pg_temp.r_id(101) and ep.event_id=p_event and ep.id=(x->>'participant_id')::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select pg_temp.r_id(n),'ucl-spectator-result-qa-'||n||'@example.invalid',
 jsonb_build_object('display_name','Result QA '||n),now() from generate_series(1,6)n;
update public.profiles set display_name='Result QA '||right(id::text,1),state='NC',
 city='Private Result City',discoverable=true where id::text like 'f0c52000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values(pg_temp.r_id(101),'Result QA Org',pg_temp.r_id(1));
insert into app_private.director_appointments(user_id,role,state_code) values(pg_temp.r_id(1),'local','NC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
 (pg_temp.r_id(201),pg_temp.r_id(101),'Result QA Elimination','NC','local',now()+interval '1 day','scheduled'),
 (pg_temp.r_id(202),pg_temp.r_id(101),'Result QA Rounders','NC','local',now()+interval '2 days','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit,qualification_rounds,pairing_method)
values
 (pg_temp.r_id(301),pg_temp.r_id(101),pg_temp.r_id(201),'Result QA Singles','singles','single','random',2,null,null),
 (pg_temp.r_id(302),pg_temp.r_id(101),pg_temp.r_id(202),'Result QA Swap','singles_swap','single','qualification',1,2,'top_bottom_random');
set local role authenticated;
set local request.jwt.claim.sub='f0c52000-0000-4000-8000-000000000001';
do $$
declare e uuid:=pg_temp.r_id(201);t uuid:=pg_temp.r_id(301);r jsonb;m jsonb;before_result jsonb;after_result jsonb;board uuid;mid uuid;
begin
 for i in 2..6 loop
  r:=public.competition_registration_write(e,t,'register',pg_temp.r_id(i));
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t,'prepare',null);
 perform public.competition_seed_write(e,t,'lock',(r->>'id')::uuid);
 perform public.competition_generate_bracket(e,t);
 perform pg_temp.publish_result_event(e);
 perform pg_temp.publish_result_event(e,t);
 -- Five entrants generate real byes. They are not normally played finals.
 select id into strict mid from public.matches where tournament_id=t and bracket_resolution='bye' order by match_number limit 1;
 r:=public.public_spectator_match(e,t,mid)->'match';
 insert into result_qa values('Bye is explicit without a fabricated score',
  r->>'result_type'='bye' and r->>'resolution'='bye' and r->>'status'='void'
  and r->>'score_a'='0' and r->>'score_b'='0' and r->>'board' is null
  and r->>'winner_entry_id'=(select bye_winner_entry_id::text from public.matches where id=mid));
 insert into result_state values('bye',r);
 board:=(public.competition_board_command(e,'add',null,null,null,'Result QA Board')->>'id')::uuid;
 m:=public.competition_board_floor(e)->'ready'->0;mid:=(m->>'id')::uuid;
 before_result:=public.public_spectator_match(e,t,mid);
 insert into result_qa values('Unplayed ready match has no result type or winner',
  before_result->'match'->'result_type'='null'::jsonb and before_result->'match'->'winner_entry_id'='null'::jsonb);
 perform public.competition_director_control(e,t,'forfeit',mid,(m->>'version')::bigint,'Private QA unplayed forfeit reason','a');
 after_result:=public.public_spectator_match(e,t,mid);r:=after_result->'match';
 insert into result_qa values('Pre-scoring forfeit has real winner and 0-0 score',
  r->>'result_type'='forfeit' and r->>'status'='final' and r->>'score_a'='0' and r->>'score_b'='0'
  and r->>'winner_entry_id'=before_result->'match'->'a'->>'id' and r->>'board' is null
  and after_result->>'version'<>before_result->>'version');
 insert into result_state values('unplayed_forfeit',r);
 m:=public.competition_board_floor(e)->'ready'->0;mid:=(m->>'id')::uuid;
 m:=public.competition_board_command(e,'assign',board,mid,(m->>'version')::bigint)->'match';
 m:=public.competition_director_round(e,mid,gen_random_uuid(),(m->>'version')::bigint,1,
  (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
 before_result:=public.public_spectator_match(e,t,mid);
 insert into result_qa values('In-progress scoring is not presented as a completed result',
  before_result->'match'->>'score_a'='12' and before_result->'match'->>'status'='live'
  and before_result->'match'->'result_type'='null'::jsonb and before_result->'match'->'winner_entry_id'='null'::jsonb);
 perform public.competition_director_control(e,t,'forfeit',mid,(m->>'version')::bigint,'Private QA trailing entry forfeit reason','b');
 after_result:=public.public_spectator_match(e,t,mid);r:=after_result->'match';
 insert into result_qa values('Scored forfeit declares trailing entry winner without rewriting scores',
  r->>'status'='final' and r->>'result_type'='forfeit' and r->>'score_a'='12' and r->>'score_b'='0'
  and r->>'winner_entry_id'=before_result->'match'->'b'->>'id' and r->>'board' is null
  and after_result->>'version'<>before_result->>'version');
 insert into result_state values('scored_forfeit',r);
 -- Existing graph advances the declared winner, not the score leader.
 r:=public.public_spectator_tournament(e,t);
 insert into result_qa values('Forfeit winner advances through actual bracket source',
  exists(select 1 from jsonb_array_elements(r->'items') x
   cross join lateral jsonb_array_elements(x->'sources') s
   where s->>'match_id'=mid::text and s->>'outcome'='winner'
    and (case s->>'slot' when 'a' then x->'a'->>'id' when 'b' then x->'b'->>'id' end)
      =before_result->'match'->'b'->>'id'));
 -- Remaining unplayed elimination games finish through the ordinary round RPC.
 for i in 1..2 loop
  m:=public.competition_board_floor(e)->'ready'->0;mid:=(m->>'id')::uuid;
  m:=public.competition_board_command(e,'assign',board,mid,(m->>'version')::bigint)->'match';
  for j in 1..2 loop
   m:=public.competition_director_round(e,mid,gen_random_uuid(),(m->>'version')::bigint,j,
    (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
  end loop;
 end loop;
 r:=public.public_spectator_match(e,t,mid)->'match';
 insert into result_qa values('Ordinary final is played with authoritative winning score',
  r->>'result_type'='played' and r->>'status'='final' and r->>'score_a'='24' and r->>'score_b'='0'
  and r->>'winner_entry_id'=r->'a'->>'id' and (select status='completed' from public.tournaments where id=t));
 insert into result_state values('played',r);
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare e uuid:=pg_temp.r_id(201);t uuid:=pg_temp.r_id(301);page jsonb; r jsonb;wanted jsonb; p jsonb;seen int:=0;
begin
 page:=public.public_spectator_tournament(e,t);
 for wanted in select v from result_state where k in('bye','unplayed_forfeit','scored_forfeit','played') loop
  r:=public.public_spectator_match(e,t,(wanted->>'id')::uuid)->'match';
  insert into result_qa values('Anon match and graph agree for '||(wanted->>'result_type')||' '||(wanted->>'id'),
   r->>'result_type'=wanted->>'result_type' and r->>'winner_entry_id'=wanted->>'winner_entry_id'
   and r->'score_a'=wanted->'score_a' and r->'score_b'=wanted->'score_b'
   and exists(select 1 from jsonb_array_elements(page->'items')x where x=r));
 end loop;
 wanted:=(select v from result_state where k='scored_forfeit');
 for i in 2..6 loop
  p:=public.public_spectator_player_matches(pg_temp.r_id(i));
  if exists(select 1 from jsonb_array_elements(p->'items')x where x->'match'->>'id'=wanted->>'id'
     and x->'match'->>'result_type'='forfeit' and x->'match'->>'winner_entry_id'=wanted->>'winner_entry_id'
     and x->'match'->>'score_a'='12' and x->'match'->>'score_b'='0') then seen:=seen+1;end if;
 end loop;
 insert into result_qa values('Both forfeit participants see same explicit result in player history',seen=2);
 insert into result_qa values('Public match graph has no private forfeit reasons, audit, or raw ledger',
  page::text not like '%Private QA%' and page::text not like '%Private Result City%'
  and page::text not like '%forfeit_winner_entry_id%' and page::text not like '%recorded_by%'
  and page::text not like '%correction_id%' and page::text not like '%participant_id%'
  and page::text not like '%"rounds":%');
end $$;
reset role;
-- Rounders: actual qualification and approved corrections, using the same
-- director endpoint as the UI. The two public projections are read as anon below.
update public.profiles set discoverable=false where id=pg_temp.r_id(3);
set local role authenticated;
set local request.jwt.claim.sub='f0c52000-0000-4000-8000-000000000001';
do $$
declare e uuid:=pg_temp.r_id(202);t uuid:=pg_temp.r_id(302);r jsonb;m jsonb;board uuid;old_stats jsonb;mid uuid;
begin
 for i in 2..5 loop
  r:=public.competition_registration_write(e,t,'register',pg_temp.r_id(i));
  perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
 end loop;
 perform public.competition_rounders_start(e,t,'record',2,'top_bottom_random');
 perform pg_temp.publish_result_event(e);
 perform pg_temp.publish_result_event(e,t);
 board:=(public.competition_board_command(e,'add',null,null,null,'Rounders QA Board')->>'id')::uuid;
 for i in 1..4 loop
  m:=public.competition_board_floor(e)->'ready'->0;mid:=(m->>'id')::uuid;
  m:=public.competition_board_command(e,'assign',board,mid,(m->>'version')::bigint)->'match';
  if i=4 then
   m:=public.competition_director_round(e,mid,gen_random_uuid(),(m->>'version')::bigint,1,
    (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,0,1,0,1)->'match';
   perform public.competition_director_control(e,t,'forfeit',mid,(m->>'version')::bigint,'Private QA qualification forfeit','a');
   insert into result_state values('rounder_forfeit',public.competition_match_history(e,t,mid,0)->'match');
  else
   m:=public.competition_director_round(e,mid,gen_random_uuid(),(m->>'version')::bigint,1,
    (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
  end if;
  if i=1 then insert into result_state values('rounder_root',m);end if;
 end loop;
 old_stats:=public.competition_rounders_read(e,t)->'standings';
 r:=public.public_spectator_standings(e,t);
 insert into result_qa values('Before lock public standings use live director ranking',
  r->>'locked'='false' and jsonb_array_length(r->'items')=4
  and r->'items'=pg_temp.expected_rows(e,old_stats,false,false));
 insert into result_state values('before_lock',r);
 r:=public.competition_rounders_finish(e,t);
 insert into result_qa values('Actual qualification locks and generates bracket',r->>'status'='generated');
 r:=public.competition_rounders_read(e,t);
 insert into result_state values('director_locked',r->'standings');
 insert into result_state values('expected_locked',pg_temp.expected_rows(e,r->'standings',false,false));
 insert into result_qa values('Director confirms qualification locked',r->>'locked'='true');
end $$;
reset role;
-- Record the exact locked rank of each account, not the old saved label.
insert into result_state
select 'rank_'||right(ep.profile_id::text,1),x->'rank'
from app_private.tournament_rounders cfg cross join lateral jsonb_array_elements(cfg.standings_locked)x
join public.event_participants ep on ep.organization_id=cfg.organization_id and ep.event_id=cfg.event_id and ep.id=(x->>'participant_id')::uuid
where cfg.tournament_id=pg_temp.r_id(302);
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare r jsonb;e uuid:=pg_temp.r_id(202);t uuid:=pg_temp.r_id(302);old_stats jsonb;
begin
 r:=public.public_spectator_standings(e,t);
 old_stats:=(select v from result_state where k='director_locked');
 insert into result_qa values('Anonymous locked standings match director snapshot ranks and records',
  r->>'locked'='true' and jsonb_array_length(r->'items')=4 and r->'items'=(select v from result_state where k='expected_locked'));
 insert into result_qa values('Hidden player remains masked at locked rank',
  exists(select 1 from jsonb_array_elements(r->'items')x where x->'rank'=(select v from result_state where k='rank_3')
   and x->'player'=jsonb_build_object('name','Private Player','state',null)) and r::text not like '%Result QA 3%');
 insert into result_qa values('Lock state changes public content version',
  r->>'version'<>(select v->>'version' from result_state where k='before_lock'));
 insert into result_state values('public_locked',r);
end $$;
reset role;
-- A rollback-only divergence probe deliberately changes one live result
-- without invoking the authorized correction path. It must not affect the
-- public locked ranking. A subtransaction rollback restores all rows and
-- trigger side effects even if the test later fails; no fake result persists.
do $$
declare e public.events;t public.tournaments;cfg app_private.tournament_rounders;m uuid;
 live_stats jsonb;observed jsonb;baseline jsonb;differs boolean;matches_lock boolean;
begin
 select * into strict e from public.events where id=pg_temp.r_id(202);
 select * into strict t from public.tournaments where id=pg_temp.r_id(302);
 select * into strict cfg from app_private.tournament_rounders where tournament_id=t.id;
 select (v->>'id')::uuid into strict m from result_state where k='rounder_root';
 select v into strict baseline from result_state where k='public_locked';
 begin
  update public.matches set a_score=0,b_score=12 where id=m;
  live_stats:=app_private.rounder_standings(e,t,cfg.ranking);
  differs:=pg_temp.expected_rows(e.id,live_stats,false,false)<>baseline->'items';
  set local role anon;
  observed:=public.public_spectator_standings(e.id,t.id);
  matches_lock:=observed->>'locked'='true' and observed->'items'=baseline->'items';
  reset role;
  raise exception using errcode='ZX001',message='Rollback test-only divergent score';
 exception when sqlstate 'ZX001' then null;end;
 insert into result_qa values('Divergence probe really changes live calculated records',differs);
 insert into result_qa values('Anonymous public standings prefer locked snapshot despite live divergence',matches_lock);
 insert into result_qa values('Divergence probe rolled back actual match and ledger',
  (select a_score=12 and b_score=0 from public.matches where id=m)
  and (select a_in=4 and b_in=0 from public.match_rounds where match_id=m and round_number=1));
end $$;
-- Locked snapshot contains old names; privacy changes and canonical profile
-- renames must apply at read time, with unchanged rankings and records.
update public.profiles set discoverable=false where id=pg_temp.r_id(2);
update public.profiles set display_name='Current Result QA Four' where id=pg_temp.r_id(4);
update auth.users set banned_until=now()+interval '1 day' where id=pg_temp.r_id(5);
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare r jsonb;
begin
 r:=public.public_spectator_standings(pg_temp.r_id(202),pg_temp.r_id(302));
 insert into result_qa values('Locked privacy revocation masks previously discoverable account at exact rank',
  exists(select 1 from jsonb_array_elements(r->'items')x where x->'rank'=(select v from result_state where k='rank_2')
   and x->'player'=jsonb_build_object('name','Private Player','state',null)) and r::text not like '%Result QA 2%');
 insert into result_qa values('Locked banned account is masked and canonical rename replaces old saved label',
  exists(select 1 from jsonb_array_elements(r->'items')x where x->'rank'=(select v from result_state where k='rank_5')
   and x->'player'=jsonb_build_object('name','Private Player','state',null))
  and exists(select 1 from jsonb_array_elements(r->'items')x where x->'rank'=(select v from result_state where k='rank_4')
   and x->'player'=jsonb_build_object('name','Current Result QA Four','state','NC'))
  and r::text not like '%Result QA 4%' and r::text not like '%Result QA 5%');
 insert into result_qa values('Public locked records are unchanged by privacy settings, but content version changes',
  pg_temp.counts_only(r->'items')=pg_temp.counts_only((select v from result_state where k='director_locked'))
  and r->>'version'<>(select v->>'version' from result_state where k='public_locked'));
 insert into result_state values('locked_privacy',r);
end $$;
reset role;
-- Re-enable the two newly restricted fixture accounts so the next exact
-- per-player comparisons distinguish even equal win/loss distributions.
-- Account 3 stays private throughout; account 4 keeps its new canonical name.
update public.profiles set discoverable=true where id=pg_temp.r_id(2);
update auth.users set banned_until=null where id=pg_temp.r_id(5);
set local role authenticated;
set local request.jwt.claim.sub='f0c52000-0000-4000-8000-000000000001';
do $$
declare e uuid:=pg_temp.r_id(202);t uuid:=pg_temp.r_id(302);root jsonb;f jsonb;r jsonb;round_stats jsonb;rev bigint;before_correction jsonb;
begin
 before_correction:=public.public_spectator_standings(e,t);
 select v into strict root from result_state where k='rounder_root';
 select revision into strict rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'Private QA pause qualifier',null);
 r:=public.competition_correct_recorded_round(e,(root->>'id')::uuid,(root->>'version')::bigint,1,
  'Private QA approved qualification score correction',(root->'a_members'->0->>'id')::uuid,
  (root->'b_members'->0->>'id')::uuid,0,0,4,0);
 insert into result_qa values('Approved real score correction reverses original qualification winner',
  r->'match'->>'score_a'='0' and r->'match'->>'score_b'='12');
 round_stats:=public.competition_rounders_read(e,t)->'standings';
 insert into result_state values('director_corrected_score',round_stats);
 r:=public.public_spectator_standings(e,t);
 insert into result_qa values('Approved score correction updates locked public rank and records',
  r->>'locked'='true' and r->'items'=pg_temp.expected_rows(e,round_stats,false,true)
  and r->'items'<>before_correction->'items'
  and r->>'version'<>before_correction->>'version');
 insert into result_state values('public_corrected_score',r);
 select v into strict f from result_state where k='rounder_forfeit';
 r:=public.competition_correct_rounder_forfeit(e,(f->>'id')::uuid,(f->>'version')::bigint,
  'reverse_winner','Private QA approved qualification forfeit correction');
 insert into result_qa values('Approved forfeit correction reverses declared winner preserving scores',
  r->'match'->>'forfeit_winner'='b' and r->'match'->>'score_a'=f->>'score_a'
  and r->'match'->>'score_b'=f->>'score_b');
 round_stats:=public.competition_rounders_read(e,t)->'standings';
 insert into result_state values('director_corrected_forfeit',round_stats);
 insert into result_state values('expected_corrected_forfeit',pg_temp.expected_rows(e,round_stats,false,true));
end $$;
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare e uuid:=pg_temp.r_id(202);t uuid:=pg_temp.r_id(302);r jsonb;m jsonb;
begin
 r:=public.public_spectator_standings(e,t);
 insert into result_qa values('Anonymous standings use latest approved locked forfeit correction',
  r->>'locked'='true' and r->'items'=(select v from result_state where k='expected_corrected_forfeit')
  and r->'items'<>(select v->'items' from result_state where k='public_corrected_score')
  and r->>'version'<>(select v->>'version' from result_state where k='public_corrected_score'));
 insert into result_state values('public_corrected_forfeit',r);
end $$;
reset role;
-- Repeat the privacy withdrawal on the actual corrected locked snapshot.
update public.profiles set discoverable=false where id=pg_temp.r_id(2);
update auth.users set banned_until=now()+interval '1 day' where id=pg_temp.r_id(5);
insert into result_state values('expected_corrected_private',pg_temp.expected_rows(pg_temp.r_id(202),
 (select v from result_state where k='director_corrected_forfeit'),true,true));
set local role anon;
set local request.jwt.claim.sub='';
do $$
declare e uuid:=pg_temp.r_id(202);t uuid:=pg_temp.r_id(302);r jsonb;m jsonb;
begin
 r:=public.public_spectator_standings(e,t);
 insert into result_qa values('Corrected locked snapshot still masks all restricted players',
  r->'items'=(select v from result_state where k='expected_corrected_private')
  and (select count(*)=3 from jsonb_array_elements(r->'items')x where x->'player'=jsonb_build_object('name','Private Player','state',null))
  and r::text like '%Current Result QA Four%' and r::text not like '%Private QA%'
  and r::text not like '%participant_id%' and r::text not like '%ppr%' and r::text not like '%display_name%');
 m:=public.public_spectator_match(e,t,(select (v->>'id')::uuid from result_state where k='rounder_forfeit'))->'match';
 insert into result_qa values('Corrected public qualification match identifies forfeit and revised winner',
  m->>'result_type'='forfeit' and m->>'winner_entry_id'=m->'b'->>'id'
  and m->>'score_a'=(select v->>'score_a' from result_state where k='rounder_forfeit')
  and m->>'score_b'=(select v->>'score_b' from result_state where k='rounder_forfeit'));
end $$;
reset role;
insert into result_qa values('Approved qualification corrections retain original recorded round',
 (select a_in=4 and b_in=0 from public.match_rounds where match_id=(select (v->>'id')::uuid from result_state where k='rounder_root') and round_number=1));
insert into result_qa values('Existing private qualification correction audit preserved',
 (select count(*)=2 and bool_and(details ? 'before' and details ? 'after')
  from app_private.authorization_audit where organization_id=pg_temp.r_id(101) and action='competition_rounders_recalculated'));
select count(*) assertions,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from result_qa;
do $$ begin if exists(select 1 from result_qa where not passed) then raise exception 'Spectator result QA failed: %',(select jsonb_agg(name) from result_qa where not passed);end if;end $$;
rollback;
