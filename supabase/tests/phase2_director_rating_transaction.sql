-- All data rolls back. Real RPCs, including security checks and exact match attribution.
begin;
create temporary table qa(name text primary key,passed boolean not null);
grant select,insert on qa to authenticated,anon;
create temporary table state(k text primary key,v jsonb);
grant select,insert,update on state to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c29000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'ucl-rating-qa-'||n||'@example.invalid',
jsonb_build_object('display_name','Rating QA '||n),now() from generate_series(1,6)n;
update public.profiles set display_name='Rating QA '||right(id::text,1) where id::text like 'f0c29000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values('f0c29000-0000-4000-8000-000000000101','Rating QA Org','f0c29000-0000-4000-8000-000000000001');
insert into app_private.director_appointments(user_id,role) values('f0c29000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
values('f0c29000-0000-4000-8000-000000000201','f0c29000-0000-4000-8000-000000000101','Rating QA Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
values
('f0c29000-0000-4000-8000-000000000301','f0c29000-0000-4000-8000-000000000101','f0c29000-0000-4000-8000-000000000201','Repair QA','singles','double','manual',1),
('f0c29000-0000-4000-8000-000000000302','f0c29000-0000-4000-8000-000000000101','f0c29000-0000-4000-8000-000000000201','Doubles Rating QA','fixed_doubles','single','manual',6);
set local role authenticated;
set local request.jwt.claim.sub='f0c29000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c29000-0000-4000-8000-000000000201'; t uuid; p uuid; p2 uuid; a uuid;b uuid; ma jsonb;mb jsonb;r jsonb; plan uuid; board uuid; rev bigint; n int; i int;
begin
 for n in 301..302 loop
  t:=('f0c29000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  if n=301 then
   for i in 2..3 loop
    p:=('f0c29000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
    r:=public.competition_registration_write(e,t,'register',p);
    perform public.competition_registration_write(e,t,'check_in',(r->>'participant_id')::uuid);
   end loop;
  else
   for i in 0..1 loop
    p:=('f0c29000-0000-4000-8000-'||lpad((2+2*i)::text,12,'0'))::uuid;
    p2:=('f0c29000-0000-4000-8000-'||lpad((3+2*i)::text,12,'0'))::uuid;
    r:=public.competition_team_registration_write(e,t,'register',p,p2,null);
    perform public.competition_team_registration_write(e,t,'check_in',null,null,(r->>'entry_id')::uuid);
   end loop;
  end if;
  r:=public.competition_seed_write(e,t,'prepare',null);plan:=(r->>'id')::uuid;
  perform public.competition_seed_write(e,t,'lock',plan);
  perform public.competition_generate_bracket(e,t);
 end loop;
 r:=public.competition_board_command(e,'add',null,null,null,'QA Board');board:=(r->>'id')::uuid;
 t:='f0c29000-0000-4000-8000-000000000301';
 select x.snapshot into ma from jsonb_array_elements(public.competition_board_floor(e)->'ready')x(snapshot) where x.snapshot->>'tournament_id'=t::text;
 r:=public.competition_board_command(e,'assign',board,(ma->>'id')::uuid,(ma->>'version')::bigint);ma:=r->'match';
 a:=(ma->'a_members'->0->>'id')::uuid;b:=(ma->'b_members'->0->>'id')::uuid;
 select revision into rev from public.tournaments where id=t;
 r:=public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA pause',null);
 insert into qa values('Freeze active tournament',(r->'result'->>'frozen')::boolean);
 begin
  perform public.competition_director_round(e,(ma->>'id')::uuid,gen_random_uuid(),(ma->>'version')::bigint,1,a,b,4,0,0,0);
  insert into qa values('Frozen tournament blocks score',false);
 exception when insufficient_privilege then insert into qa values('Frozen tournament blocks score',true);end;
 begin
  perform public.competition_director_control(e,t,'resume_tournament',null,rev,'Stale QA resume',null);
  insert into qa values('Stale tournament revision blocked',false);
 exception when serialization_failure then insert into qa values('Stale tournament revision blocked',true);end;
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resume',null);
 ma:=public.competition_board_floor(e)->'boards'->0->'match';
 r:=public.competition_director_round(e,(ma->>'id')::uuid,gen_random_uuid(),(ma->>'version')::bigint,1,a,b,4,0,0,0);ma:=r->'match';
 insert into qa values('Resume permits fresh scoring',ma->>'status'='final' and ma->>'score_a'='12');
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA bracket repair',null);
 r:=public.competition_correct_round(e,(ma->>'id')::uuid,(ma->>'version')::bigint,'QA reverse final',a,b,0,0,4,0);ma:=r->'match';
 insert into qa values('Frozen safe winner correction',ma->>'score_b'='12' and ma->>'status'='final');
 insert into qa values('Winner reversal updates unplayed final slot',
 exists(select 1 from public.matches f join public.matches w on w.id=(ma->>'id')::uuid where f.tournament_id=t and f.bracket_side='F' and f.bracket_round=1 and f.a_entry_id=w.b_entry_id and f.b_entry_id=w.a_entry_id));
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resume after repair',null);
 select x.snapshot into mb from jsonb_array_elements(public.competition_board_floor(e)->'ready')x(snapshot) where x.snapshot->>'tournament_id'=t::text;
 r:=public.competition_board_command(e,'assign',board,(mb->>'id')::uuid,(mb->>'version')::bigint);mb:=r->'match';
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'freeze_tournament',null,rev,'QA verify dependent match guard',null);
 begin
  perform public.competition_correct_round(e,(ma->>'id')::uuid,(ma->>'version')::bigint,'QA prohibited change',a,b,4,0,0,0);
  insert into qa values('Started descendant blocks repair',false);
 exception when invalid_parameter_value then insert into qa values('Started descendant blocks repair',true);end;
 select revision into rev from public.tournaments where id=t;
 perform public.competition_director_control(e,t,'resume_tournament',null,rev,'QA resume',null);
 mb:=public.competition_board_floor(e)->'boards'->0->'match';
 r:=public.competition_director_control(e,t,'forfeit',(mb->>'id')::uuid,(mb->>'version')::bigint,'QA lower-side wins by forfeit','b');
 insert into qa values('Forfeit preserves zero scores',r->'result'->>'forfeit_winner'='b' and r->'result'->>'score_a'='0' and r->'result'->>'score_b'='0');
 insert into qa values('Forfeit releases board',public.competition_board_floor(e)->'boards'->0->'match'='null'::jsonb);
 select x.snapshot into mb from jsonb_array_elements(public.competition_board_floor(e)->'ready')x(snapshot) where x.snapshot->>'tournament_id'=t::text;
 insert into qa values('Lower winner triggers championship reset',mb->>'side'='F' and mb->>'bracket_round'='2');
 perform public.competition_director_control(e,t,'forfeit',(mb->>'id')::uuid,(mb->>'version')::bigint,'QA reset ends','a');
 insert into qa values('Reset forfeit closes tournament',(select status='completed' from public.tournaments where id=t));
 -- Fully scored doubles match: A1 wins own end by +3/round; A2 loses by -6/round,
 -- so team A loses 9–18 despite A1 performing well.
 t:='f0c29000-0000-4000-8000-000000000302';
 select x.snapshot into ma from jsonb_array_elements(public.competition_board_floor(e)->'ready')x(snapshot) where x.snapshot->>'tournament_id'=t::text;
 r:=public.competition_board_command(e,'assign',board,(ma->>'id')::uuid,(ma->>'version')::bigint);ma:=r->'match';
 insert into state values('doubles_members',jsonb_build_object('a1',ma->'a_members'->0->>'id','a2',ma->'a_members'->1->>'id','b1',ma->'b_members'->0->>'id','b2',ma->'b_members'->1->>'id'));
 for i in 1..6 loop
  a:=(ma->'a_members'->((i-1)%2)->>'id')::uuid;b:=(ma->'b_members'->((i-1)%2)->>'id')::uuid;
  r:=public.competition_director_round(e,(ma->>'id')::uuid,gen_random_uuid(),(ma->>'version')::bigint,i,a,b,case when i%2=1 then 3 else 1 end,0,case when i%2=1 then 2 else 3 end,0);
  ma:=r->'match';
 end loop;
 insert into state values('doubles_match',ma);
 insert into qa values('Doubles score matches actual ends',ma->>'status'='final' and ma->>'score_a'='9' and ma->>'score_b'='18');
 insert into qa values('Doubles tournament completed',(select status='completed' from public.tournaments where id=t));
 begin
  perform app_private.process_rating_candidate();
  insert into qa values('Director cannot run internal rating worker',false);
 exception when insufficient_privilege then insert into qa values('Director cannot run internal rating worker',true);end;
 begin
  perform app_private.csr_candidate_delta('doubles',false,1500,1500,1500,1500,27,18,3,3);
  insert into qa values('Candidate math internal only',false);
 exception when insufficient_privilege then insert into qa values('Candidate math internal only',true);end;
end $$;
reset role;
do $$
declare r jsonb; a1 uuid;a2 uuid;b1 uuid;b2 uuid;j bigint; idm uuid;
begin
 insert into qa values('Completion enqueues exactly one job per tournament',(select count(*)=2 from app_private.rating_candidate_jobs where tournament_id::text like 'f0c29000-%'));
 insert into qa values('No history before worker',(select count(*)=0 from app_private.rating_candidate_history));
 for i in 1..2 loop
  r:=app_private.process_rating_candidate();
  if r->>'status'<>'complete' then raise exception 'Candidate job error: %, %',r,(select jsonb_agg(to_jsonb(x)) from app_private.rating_candidate_jobs x);end if;
 end loop;
 r:=app_private.process_rating_candidate();insert into qa values('Worker retry cannot double-count',r->>'status'='idle');
 select ep.profile_id into a1 from public.event_participants ep where ep.id=(select (v->>'a1')::uuid from state where k='doubles_members');
 select ep.profile_id into a2 from public.event_participants ep where ep.id=(select (v->>'a2')::uuid from state where k='doubles_members');
 select ep.profile_id into b1 from public.event_participants ep where ep.id=(select (v->>'b1')::uuid from state where k='doubles_members');
 select ep.profile_id into b2 from public.event_participants ep where ep.id=(select (v->>'b2')::uuid from state where k='doubles_members');
 select (v->>'id')::uuid into idm from state where k='doubles_match';
 insert into qa values('Losing strong teammate gains CSR',(select after_csr=1508 and team_delta=-4 and individual_delta=12 and not won from app_private.rating_candidate_history where match_id=idm and profile_id=a1));
 insert into qa values('Losing weak teammate loses CSR',(select after_csr=1484 and team_delta=-4 and individual_delta=-12 and not won from app_private.rating_candidate_history where match_id=idm and profile_id=a2));
 insert into qa values('Winning strong end gains more',(select after_csr=1516 from app_private.rating_candidate_history where match_id=idm and profile_id=b2));
 insert into qa values('Winning weak end can lose CSR',(select after_csr=1492 from app_private.rating_candidate_history where match_id=idm and profile_id=b1));
 insert into qa values('Equal-rating match conserves rating sum',(select sum(after_csr-before_csr)=0 from app_private.rating_candidate_history where match_id=idm));
 insert into qa values('Doubles own and opponent points verified',(select own_bag_points=27 and opponent_bag_points=18 and scored_rounds=3 from app_private.rating_candidate_history where match_id=idm and profile_id=a1));
 insert into qa values('Forfeits generate no rating history',(select count(*)=0 from app_private.rating_candidate_history h join public.matches m on m.id=h.match_id where m.forfeit_winner_entry_id is not null));
 insert into qa values('Singles and doubles rating current separate',(select count(*)=2 from app_private.rating_candidate_current where discipline='singles') and (select count(*)=4 from app_private.rating_candidate_current where discipline='doubles'));
 insert into qa values('No official eligibility rating written',(select count(*)=0 from app_private.player_rating_snapshots));
 insert into qa values('Every control audited',(select count(*)=9 and bool_and(details ? 'reason' and details ? 'before') from app_private.authorization_audit where organization_id='f0c29000-0000-4000-8000-000000000101' and (action in('competition_freeze_tournament','competition_resume_tournament','competition_forfeit','competition_round_corrected'))));
 insert into qa values('Stronger expected opponent matters',(select team_delta>0 and individual_delta>0 from app_private.csr_candidate_delta('doubles',true,1500,1700,1500,1700,27,18,3,3)));
 insert into qa values('Short end sample reduces movement',(select individual_delta=4 and team_delta=-1.3333 from app_private.csr_candidate_delta('doubles',false,1500,1500,1500,1500,9,6,1,1)));
 insert into state values('owner',to_jsonb(a1));
end $$;
set local role authenticated;
do $$
declare r jsonb; owner_id uuid;
begin
 select (v#>>'{}')::uuid into owner_id from state where k='owner';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 r:=public.my_rating_candidate_history();
 insert into qa values('Owner sees candidate and explanation',r->>'status'='candidate' and exists(select 1 from jsonb_array_elements(r->'ratings') x where x->>'discipline'='doubles' and x->>'csr'='1508' and (x->>'provisional')::boolean));
 insert into qa values('No other players personal rating rows',jsonb_array_length(r->'matches')<=2 and not(r::text like '%profile_id%'));
 begin
  perform public.competition_director_control('f0c29000-0000-4000-8000-000000000201','f0c29000-0000-4000-8000-000000000302','freeze_tournament',null,0,'Not a director',null);
  insert into qa values('Unauthorized controls denied',false);
 exception when insufficient_privilege then insert into qa values('Unauthorized controls denied',true);end;
 perform set_config('request.jwt.claim.sub','f0c29000-0000-4000-8000-000000000006',true);
 r:=public.my_rating_candidate_history();
 insert into qa values('Uninvolved account has no rating data',jsonb_array_length(r->'ratings')=0 and jsonb_array_length(r->'matches')=0);
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c29000-0000-4000-8000-000000000001';
do $$
declare m jsonb;r jsonb;a uuid;b uuid;
begin
 select v into m from state where k='doubles_match';
 a:=(m->'a_members'->1->>'id')::uuid;b:=(m->'b_members'->1->>'id')::uuid;
 r:=public.competition_correct_round('f0c29000-0000-4000-8000-000000000201',(m->>'id')::uuid,(m->>'version')::bigint,'QA corrected bag count',a,b,1,1,3,0);
 insert into qa values('Post-publication correction keeps valid result',r->'match'->>'status'='final' and r->'match'->>'score_b'='17');
end $$;
reset role;
insert into qa values('Correction invalidates versioned candidate chain',exists(select 1 from app_private.rating_candidate_jobs where tournament_id='f0c29000-0000-4000-8000-000000000302' and status='stale'));
insert into qa values('Worker refuses stale-chain publication',app_private.process_rating_candidate()->>'status'='reconciliation_required');
set local role authenticated;
do $$
declare r jsonb;
begin
 perform set_config('request.jwt.claim.sub',(select v#>>'{}' from state where k='owner'),true);
 r:=public.my_rating_candidate_history();
 insert into qa values('Owner never sees stale candidate rating',r->>'status'='reconciliation_required' and jsonb_array_length(r->'ratings')=0);
end $$;
reset role;
do $$
declare r jsonb; owner_a2 uuid; idm uuid; earlier bigint;
begin
 select publication_order into earlier from app_private.rating_candidate_jobs where tournament_id='f0c29000-0000-4000-8000-000000000301';
 r:=app_private.prepare_rating_candidate_replay('QA supervised candidate suffix rebuild');
 insert into qa values('Replay archives only affected suffix',r->>'status'='queued' and r->>'jobs'='1' and r->>'archived_history'='4');
 insert into qa values('Prior singles publication remains intact',(select publication_order=earlier from app_private.rating_candidate_jobs where tournament_id='f0c29000-0000-4000-8000-000000000301'));
 insert into qa values('Prior candidate history archived intact',(select jsonb_array_length(history_before)=4 from app_private.rating_candidate_replay_archive));
 r:=app_private.process_rating_candidate();
 if r->>'status'<>'complete' then raise exception 'Replay worker failed: %',r;end if;
 select ep.profile_id into owner_a2 from public.event_participants ep where ep.id=(select (v->>'a2')::uuid from state where k='doubles_members');
 select (v->>'id')::uuid into idm from state where k='doubles_match';
 insert into qa values('Replay uses corrected actual bag facts',(select own_bag_points=10 from app_private.rating_candidate_history where match_id=idm and profile_id=owner_a2 and superseded_by_replay is null));
 insert into qa values('Superseded match calculations retained',(select count(*)=4 from app_private.rating_candidate_history where match_id=idm and superseded_by_replay is not null));
 insert into qa values('Replay does not double count rating games',(select completed_games=1 from app_private.rating_candidate_current where profile_id=owner_a2 and discipline='doubles'));
 insert into qa values('Replayed candidate chain healthy',not exists(select 1 from app_private.rating_candidate_jobs where status<>'complete'));
end $$;
set local role authenticated;
do $$
declare r jsonb;
begin
 perform set_config('request.jwt.claim.sub',(select v#>>'{}' from state where k='owner'),true);
 r:=public.my_rating_candidate_history();
 insert into qa values('Player sees reconciled candidate history',r->>'status'='candidate' and jsonb_array_length(r->'ratings')>0);
 begin
  perform app_private.prepare_rating_candidate_replay('Unauthorized replay');
  insert into qa values('Player cannot replay private rating chain',false);
 exception when insufficient_privilege then insert into qa values('Player cannot replay private rating chain',true);end;
end $$;
reset role;
select name,passed from qa order by name;
do $$ begin
 if exists(select 1 from qa where passed is distinct from true) or not exists(select 1 from qa) then
  raise exception 'Database regression failed: %',(select string_agg(name,', ') from qa where passed is distinct from true);
 end if;
end $$;
rollback;
