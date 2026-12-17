-- Versioned, operator-controlled reconciliation of the affected candidate rating suffix only.
alter table app_private.rating_candidate_jobs add column replay_order bigint;
create table app_private.rating_candidate_replays (
 id bigint generated always as identity primary key,reason text not null check(char_length(btrim(reason)) between 3 and 1000),
 first_publication_order bigint,job_count int not null,history_count int not null,created_at timestamptz not null default now()
);
alter table app_private.rating_candidate_replays enable row level security;
revoke all on app_private.rating_candidate_replays from public,anon,authenticated;
create table app_private.rating_candidate_replay_archive (
 replay_id bigint not null references app_private.rating_candidate_replays(id),
 job_id bigint not null references app_private.rating_candidate_jobs(id),
 job_before jsonb not null,history_before jsonb not null,
 primary key(replay_id,job_id)
);
-- Retain superseded match calculations as rows instead of deleting historical evidence.
alter table app_private.rating_candidate_history add column history_id bigint generated always as identity;
alter table app_private.rating_candidate_history add column superseded_by_replay bigint references app_private.rating_candidate_replays(id);
alter table app_private.rating_candidate_history drop constraint rating_candidate_history_pkey;
alter table app_private.rating_candidate_history add primary key(history_id);
create unique index rating_candidate_history_active_match_idx on app_private.rating_candidate_history(job_id,match_id,profile_id) where superseded_by_replay is null;
create index rating_candidate_history_superseded_idx on app_private.rating_candidate_history(superseded_by_replay);
create index rating_candidate_replay_archive_job_idx on app_private.rating_candidate_replay_archive(job_id);
alter table app_private.rating_candidate_replay_archive enable row level security;
revoke all on app_private.rating_candidate_replay_archive from public,anon,authenticated;
create function app_private.prepare_rating_candidate_replay(p_reason text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare cutoff bigint; selected_jobs bigint[]; jobs int; history int; rid bigint; affected_profiles uuid[];
begin
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Reconciliation reason required' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(936126001::bigint) then return jsonb_build_object('status','busy');end if;
 select min(publication_order) into cutoff from app_private.rating_candidate_jobs where status='stale';
 select array_agg(id order by publication_order nulls last,id) into selected_jobs from app_private.rating_candidate_jobs
 where status in('stale','failed') or (cutoff is not null and publication_order>=cutoff);
 jobs:=coalesce(cardinality(selected_jobs),0);
 if jobs=0 then return jsonb_build_object('status','idle');end if;
 if jobs>100 then raise exception 'Replay exceeds staging bound; use an approved production reconciliation plan' using errcode='22023';end if;
 perform 1 from app_private.rating_candidate_jobs where id=any(selected_jobs) order by id for update;
 if exists(select 1 from app_private.rating_candidate_jobs j join public.tournaments t on t.id=j.tournament_id
  where j.id=any(selected_jobs) and t.status<>'completed') then
  raise exception 'Wait for affected tournaments to complete before replay' using errcode='22023';end if;
 select count(*) into history from app_private.rating_candidate_history where job_id=any(selected_jobs) and superseded_by_replay is null;
 if history>50000 then raise exception 'Replay exceeds staging history bound' using errcode='22023';end if;
 select array_agg(distinct profile_id) into affected_profiles from app_private.rating_candidate_history where job_id=any(selected_jobs) and superseded_by_replay is null;
 insert into app_private.rating_candidate_replays(reason,first_publication_order,job_count,history_count)
 values(btrim(p_reason),cutoff,jobs,history) returning id into rid;
 insert into app_private.rating_candidate_replay_archive(replay_id,job_id,job_before,history_before)
 select rid,j.id,to_jsonb(j),coalesce((select jsonb_agg(to_jsonb(h) order by h.match_number,h.profile_id) from app_private.rating_candidate_history h where h.job_id=j.id and h.superseded_by_replay is null),'[]')
 from app_private.rating_candidate_jobs j where j.id=any(selected_jobs);
 -- Keep all original historical rows. Mark their superseding replay and reset only derived current state.
 update app_private.rating_candidate_history set superseded_by_replay=rid where job_id=any(selected_jobs) and superseded_by_replay is null;
 update app_private.rating_candidate_current set csr=1500,completed_games=0,recorded_rounds=0,bag_points=0 where profile_id=any(affected_profiles);
 insert into app_private.rating_candidate_current(profile_id,discipline,csr,completed_games,recorded_rounds,bag_points,last_job_id)
 select h.profile_id,h.discipline,(array_agg(h.after_csr order by j.publication_order desc,h.match_number desc))[1],
 count(*)::int,sum(h.scored_rounds),sum(h.own_bag_points),(array_agg(h.job_id order by j.publication_order desc,h.match_number desc))[1]
 from app_private.rating_candidate_history h join app_private.rating_candidate_jobs j on j.id=h.job_id
 where h.profile_id=any(affected_profiles) and h.superseded_by_replay is null group by h.profile_id,h.discipline
 on conflict(profile_id,discipline) do update set csr=excluded.csr,completed_games=excluded.completed_games,recorded_rounds=excluded.recorded_rounds,bag_points=excluded.bag_points,last_job_id=excluded.last_job_id;
 -- Preserve the affected publication order ahead of newer pending jobs.
 update app_private.rating_candidate_jobs j set status='pending',attempts=0,last_error=null,
 replay_order=coalesce(j.replay_order,j.publication_order,9223372036854775807::bigint),publication_order=null,processed_at=null,rated_matches=null,skipped_matches=null
 where id=any(selected_jobs);
 return jsonb_build_object('status','queued','replay_id',rid,'jobs',jobs,'archived_history',history);
end $$;
revoke all on function app_private.prepare_rating_candidate_replay(text) from public,anon,authenticated,service_role;

create or replace function app_private.process_rating_candidate()
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare j app_private.rating_candidate_jobs;m public.matches;row_stats record;n int; rated int:=0; skipped int:=0;disc text; valid_count int; expected_count int; msg text;
begin
 if not pg_try_advisory_xact_lock(936126001::bigint) then return jsonb_build_object('status','busy');end if;
 if exists(select 1 from app_private.rating_candidate_jobs where status in('stale','failed')) then
  return jsonb_build_object('status','reconciliation_required');end if;
 select * into j from app_private.rating_candidate_jobs where status='pending' order by replay_order nulls last,id limit 1 for update;
 if not found then return jsonb_build_object('status','idle');end if;
 if not exists(select 1 from public.tournaments t where t.organization_id=j.organization_id and t.event_id=j.event_id and t.id=j.tournament_id and t.status='completed') then
  update app_private.rating_candidate_jobs set status='stale' where id=j.id;
  return jsonb_build_object('status','reconciliation_required');end if;
 begin
  for m in select * from public.matches where organization_id=j.organization_id and event_id=j.event_id and tournament_id=j.tournament_id and status='final' order by match_number,id loop
   if m.forfeit_winner_entry_id is not null then skipped:=skipped+1;continue;end if;
   select min(f.discipline),count(*)::int into disc,n from app_private.match_player_facts f
    where f.organization_id=j.organization_id and f.event_id=j.event_id and f.tournament_id=j.tournament_id and f.match_id=m.id and f.match_version=m.version;
   expected_count:=case disc when 'singles' then 2 when 'doubles' then 4 else 0 end;
   if n<>expected_count or expected_count=0 then skipped:=skipped+1;continue;end if;
   -- Reject unbalanced/solo/unknown players and any non-attributed or unpaired throwing end.
   select count(*) into valid_count from (
    select f.profile_id from app_private.match_player_facts f join public.entry_members em on em.organization_id=f.organization_id and em.event_id=f.event_id
      and em.tournament_id=f.tournament_id and em.participant_id=f.participant_id and em.entry_id in(m.a_entry_id,m.b_entry_id)
    where f.organization_id=j.organization_id and f.event_id=j.event_id and f.tournament_id=j.tournament_id and f.match_id=m.id
     and f.match_version=m.version and f.discipline=disc and f.scored_rounds>0 and f.profile_id is not null
    group by f.profile_id having count(*)=1
   ) q;
   if valid_count<>expected_count then skipped:=skipped+1;continue;end if;
   -- One snapshot of pre-match ratings for all participants; no teammate update affects another player's expectation.
   for row_stats in
    with roster as (
     select f.profile_id,f.participant_id,f.won,f.scored_rounds,f.bag_points,em.entry_id,coalesce(c.csr,1500) csr
     from app_private.match_player_facts f join public.entry_members em on em.organization_id=f.organization_id and em.event_id=f.event_id and em.tournament_id=f.tournament_id
      and em.participant_id=f.participant_id and em.entry_id in(m.a_entry_id,m.b_entry_id)
     left join app_private.rating_candidate_current c on c.profile_id=f.profile_id and c.discipline=disc
     where f.organization_id=j.organization_id and f.event_id=j.event_id and f.tournament_id=j.tournament_id and f.match_id=m.id and f.match_version=m.version
    ), end_rounds as (
     select z.pid,z.opp,count(*)::int throws,sum(z.own_pts)::int own_pts,sum(z.opp_pts)::int opp_pts
     from app_private.effective_match_rounds x cross join lateral(values
      (x.a_thrower_id,x.b_thrower_id,3*x.a_in+x.a_on,3*x.b_in+x.b_on),
      (x.b_thrower_id,x.a_thrower_id,3*x.b_in+x.b_on,3*x.a_in+x.a_on))z(pid,opp,own_pts,opp_pts)
     where x.organization_id=j.organization_id and x.event_id=j.event_id and x.tournament_id=j.tournament_id and x.match_id=m.id group by z.pid,z.opp
    ), teams as (
     select entry_id,avg(csr) rating,count(*)::int members from roster group by entry_id
    ), input as (
     select r.*,o.profile_id opponent_profile_id,o.csr opponent_csr,z.throws,z.opp_pts,ta.rating team_rating,tb.rating other_rating,
     min(z.throws) over() minimum_throws,count(*) over() rows_n
     from roster r join end_rounds z on z.pid=r.participant_id and z.throws=r.scored_rounds and z.own_pts=r.bag_points
     join roster o on o.participant_id=z.opp and o.entry_id<>r.entry_id
     join teams ta on ta.entry_id=r.entry_id and ta.members=expected_count/2
     join teams tb on tb.entry_id=o.entry_id and tb.members=expected_count/2
    )
    select i.*,d.* from input i cross join lateral app_private.csr_candidate_delta(disc,i.won,i.csr,i.opponent_csr,i.team_rating,i.other_rating,i.bag_points,i.opp_pts,i.throws,i.minimum_throws) d
     where i.rows_n=expected_count order by i.profile_id
   loop
    insert into app_private.rating_candidate_history(job_id,match_id,match_version,match_number,profile_id,discipline,won,opponent_profile_id,scored_rounds,
     own_bag_points,opponent_bag_points,before_csr,after_csr,team_expected,individual_expected,individual_observed,team_confidence,individual_confidence,team_delta,individual_delta)
    values(j.id,m.id,m.version,m.match_number,row_stats.profile_id,disc,row_stats.won,row_stats.opponent_profile_id,row_stats.throws,
     row_stats.bag_points,row_stats.opp_pts,row_stats.csr,row_stats.csr+row_stats.team_delta+row_stats.individual_delta,row_stats.team_expected,row_stats.individual_expected,row_stats.individual_observed,
     row_stats.team_confidence,row_stats.individual_confidence,row_stats.team_delta,row_stats.individual_delta);
    insert into app_private.rating_candidate_current(profile_id,discipline,csr,completed_games,recorded_rounds,bag_points,last_job_id)
     values(row_stats.profile_id,disc,row_stats.csr+row_stats.team_delta+row_stats.individual_delta,1,row_stats.throws,row_stats.bag_points,j.id)
    on conflict(profile_id,discipline) do update set csr=excluded.csr,completed_games=app_private.rating_candidate_current.completed_games+1,
     recorded_rounds=app_private.rating_candidate_current.recorded_rounds+excluded.recorded_rounds,
     bag_points=app_private.rating_candidate_current.bag_points+excluded.bag_points,last_job_id=excluded.last_job_id;
   end loop;
   if exists(select 1 from app_private.rating_candidate_history h where h.job_id=j.id and h.match_id=m.id and h.superseded_by_replay is null) then rated:=rated+1;else skipped:=skipped+1;end if;
  end loop;
  update app_private.rating_candidate_jobs set status='complete',processed_at=clock_timestamp(),publication_order=nextval('app_private.rating_candidate_publication_seq'::regclass),rated_matches=rated,skipped_matches=skipped,last_error=null where id=j.id;
  return jsonb_build_object('status','complete','job_id',j.id,'rated_matches',rated,'skipped_matches',skipped);
 exception when others then
  get stacked diagnostics msg=message_text;
  update app_private.rating_candidate_jobs set attempts=attempts+1,last_error=left(msg,500),status=case when attempts>=2 then 'failed' else 'pending' end where id=j.id;
  return jsonb_build_object('status','retry_required','job_id',j.id);
 end;
end $$;
create or replace function app_private.my_rating_candidate_history()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not app_private.confirmed_workspace_actor() then raise exception 'Confirmed player account required' using errcode='42501';end if;
 if exists(select 1 from app_private.rating_candidate_jobs where (status in('stale','failed') or (status='pending' and replay_order is not null))) then
  return jsonb_build_object('status','reconciliation_required','ratings','[]'::jsonb,'tournaments','[]'::jsonb);end if;
 return jsonb_build_object('status','candidate','algorithm','candidate-v1','ratings',coalesce((
  select jsonb_agg(jsonb_build_object('discipline',c.discipline,'csr',round(c.csr,0),'games',c.completed_games,'provisional',c.completed_games<10,
   'ppr',round(c.bag_points::numeric/nullif(c.recorded_rounds,0),3)) order by c.discipline)
  from app_private.rating_candidate_current c where c.profile_id=(select auth.uid()) and c.completed_games>0),'[]'::jsonb),
 'tournaments',coalesce((select jsonb_agg(to_jsonb(q) order by q.publication_order desc) from (
  select h.job_id,j.publication_order,h.discipline,t.name tournament_name,e.name event_name,j.processed_at,
   round((array_agg(h.before_csr order by h.match_number))[1],0) before_csr,
   round((array_agg(h.after_csr order by h.match_number desc))[1],0) after_csr,
   round(sum(h.team_delta),4) team_delta,round(sum(h.individual_delta),4) individual_delta,
   count(*) games,count(*) filter(where h.won) wins
  from app_private.rating_candidate_history h join app_private.rating_candidate_jobs j on j.id=h.job_id
  join public.tournaments t on t.id=j.tournament_id join public.events e on e.id=j.event_id
  where h.profile_id=(select auth.uid()) and j.status='complete' and h.superseded_by_replay is null
  group by h.job_id,j.publication_order,h.discipline,t.name,e.name,j.processed_at order by j.publication_order desc,h.discipline limit 20)q),'[]'::jsonb),
 'matches',coalesce((select jsonb_agg(to_jsonb(q) order by q.publication_order desc,q.match_number desc) from (
  select h.job_id,j.publication_order,h.match_number,h.discipline,h.won,h.scored_rounds,round(h.own_bag_points::numeric/h.scored_rounds,3) ppr,
   round(h.opponent_bag_points::numeric/h.scored_rounds,3) opponent_ppr,
   h.before_csr,h.after_csr,h.team_delta,h.individual_delta
  from app_private.rating_candidate_history h join app_private.rating_candidate_jobs j on j.id=h.job_id
  where h.profile_id=(select auth.uid()) and j.status='complete' and h.superseded_by_replay is null order by j.publication_order desc,h.match_number desc limit 40)q),'[]'::jsonb));
end $$;
create or replace function app_private.competition_rounders_read(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments; cfg app_private.tournament_rounders; matches jsonb; rounds jsonb;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
 if not found or t.format not in('singles_swap','doubles_swap') then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into cfg from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
 if not found then return jsonb_build_object('started',false,'tournament',to_jsonb(t),'event_name',e.name);end if;
 select coalesce(jsonb_agg(jsonb_build_object('round',r,'matches',total,'final',finished) order by r),'[]') into rounds
 from (select rounder_round r,count(*) total,count(*) filter(where status='final') finished from public.matches
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round>0 group by rounder_round)x;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'match_number',m.match_number,'round',m.rounder_round,'status',m.status,
 'a',a.display_name,'b',b.display_name,'score_a',m.a_score,'score_b',m.b_score,'forfeit_winner',case when m.forfeit_winner_entry_id=m.a_entry_id then 'a' when m.forfeit_winner_entry_id=m.b_entry_id then 'b' end) order by m.match_number),'[]') into matches
 from public.matches m join public.tournament_entries a on a.id=m.a_entry_id join public.tournament_entries b on b.id=m.b_entry_id
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round>0;
 return jsonb_build_object('started',true,'tournament',to_jsonb(t),'event_name',e.name,'ranking',cfg.ranking,'team_size',cfg.elimination_team_size,
 'pairing',cfg.pairing_method,'locked',cfg.locked_at is not null,'standings',coalesce(cfg.standings_locked,app_private.rounder_standings(e,t,cfg.ranking)),
 'rounds',rounds,'matches',matches);
end $$;
