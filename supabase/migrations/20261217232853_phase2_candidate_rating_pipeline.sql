-- Candidate-only CSR v1. No client writes or official player_rating_snapshots publication.
-- Queue one completed tournament; job order and per-match numbers give an auditable rating sequence.
create sequence app_private.rating_candidate_publication_seq;
revoke all on sequence app_private.rating_candidate_publication_seq from public,anon,authenticated;
create table app_private.rating_candidate_jobs (
 id bigint generated always as identity primary key,
 organization_id uuid not null,event_id uuid not null,tournament_id uuid not null unique,
 tournament_revision bigint not null,queued_at timestamptz not null default now(),
 status text not null default 'pending' check(status in('pending','complete','stale','failed')),
 processed_at timestamptz,publication_order bigint unique,attempts integer not null default 0,
 last_error text, rated_matches int, skipped_matches int,
 foreign key(organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id)
);
create index rating_candidate_jobs_status_idx on app_private.rating_candidate_jobs(status,id);
alter table app_private.rating_candidate_jobs enable row level security;
revoke all on app_private.rating_candidate_jobs from public,anon,authenticated;
create table app_private.rating_candidate_current (
 profile_id uuid not null references public.profiles(id),
 discipline text not null check(discipline in('singles','doubles')),
 csr numeric(12,4) not null, completed_games integer not null check(completed_games>=0),
 recorded_rounds bigint not null check(recorded_rounds>=0),bag_points bigint not null check(bag_points>=0),
 last_job_id bigint not null references app_private.rating_candidate_jobs(id),
 primary key(profile_id,discipline)
);
create index rating_candidate_current_job_idx on app_private.rating_candidate_current(last_job_id);
alter table app_private.rating_candidate_current enable row level security;
revoke all on app_private.rating_candidate_current from public,anon,authenticated;
create table app_private.rating_candidate_history (
 job_id bigint not null references app_private.rating_candidate_jobs(id),
 match_id uuid not null references public.matches(id),match_version bigint not null,match_number int not null,
 profile_id uuid not null references public.profiles(id),
 discipline text not null check(discipline in('singles','doubles')),
 won boolean not null,opponent_profile_id uuid not null references public.profiles(id),
 scored_rounds int not null check(scored_rounds>0),own_bag_points int not null,opponent_bag_points int not null,
 before_csr numeric(12,4) not null,after_csr numeric(12,4) not null,
 team_expected numeric(10,6) not null,individual_expected numeric(10,6) not null,
 individual_observed numeric(10,6) not null,team_confidence numeric(10,6) not null,individual_confidence numeric(10,6) not null,
 team_delta numeric(10,4) not null,individual_delta numeric(10,4) not null,
 algorithm_version text not null default 'candidate-v1',
 primary key(job_id,match_id,profile_id),
 check(after_csr=before_csr+team_delta+individual_delta)
);
create index rating_candidate_history_match_idx on app_private.rating_candidate_history(match_id);
create index rating_candidate_history_profile_idx on app_private.rating_candidate_history(profile_id,job_id desc,match_number desc);
create index rating_candidate_history_opp_idx on app_private.rating_candidate_history(opponent_profile_id);
alter table app_private.rating_candidate_history enable row level security;
revoke all on app_private.rating_candidate_history from public,anon,authenticated;
comment on table app_private.rating_candidate_history is 'Private candidate-only append-only match calculations; never official ratings or registration eligibility.';

-- Elo expectation with bounded exponent. All decisions use unrounded intermediate values.
create function app_private.csr_expected(own numeric,opponent numeric)
returns numeric language sql immutable strict security invoker set search_path='' as $$
 select 1::numeric/(1+power(10::numeric,greatest(-6::numeric,least(6::numeric,(opponent-own)/400))))
$$;
revoke all on function app_private.csr_expected(numeric,numeric) from public,anon,authenticated;
create function app_private.csr_candidate_delta(discipline text,won boolean,own numeric,opponent numeric,team numeric,other_team numeric,
 own_points int,opp_points int,throws int,min_throws int)
returns table(team_expected numeric,individual_expected numeric,individual_observed numeric,team_confidence numeric,individual_confidence numeric,team_delta numeric,individual_delta numeric)
language sql immutable strict security invoker set search_path='' as $$
 with x as (select app_private.csr_expected(team,other_team) te,app_private.csr_expected(own,opponent) ie,
 greatest(0::numeric,least(1::numeric,0.5+(own_points-opp_points)::numeric/(4*greatest(throws,1)))) io,
 case when discipline='singles' then 1::numeric else least(1::numeric,min_throws/3::numeric) end tc,
 case when discipline='singles' then 0::numeric else least(1::numeric,throws/3::numeric) end ic,
 case when discipline='singles' then 1::numeric else 0.25::numeric end tw)
 select te,ie,io,tc,ic,round(32*tw*tc*(won::int-te),4),round(32*(1-tw)*ic*(io-ie),4) from x
$$;
revoke all on function app_private.csr_candidate_delta(text,boolean,numeric,numeric,numeric,numeric,int,int,int,int) from public,anon,authenticated;

create function app_private.enqueue_rating_candidate()
returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
 if new.status='completed' and old.status is distinct from new.status then
  insert into app_private.rating_candidate_jobs(organization_id,event_id,tournament_id,tournament_revision)
  values(new.organization_id,new.event_id,new.id,new.revision)
  on conflict(tournament_id) do update set status=case when app_private.rating_candidate_jobs.status='complete' then 'stale' else app_private.rating_candidate_jobs.status end;
 elsif old.status='completed' and new.status is distinct from old.status then
  update app_private.rating_candidate_jobs set status='stale' where tournament_id=new.id;
 end if;
 return new;
end $$;
revoke all on function app_private.enqueue_rating_candidate() from public,anon,authenticated;
create trigger tournament_candidate_enqueue after update of status on public.tournaments
 for each row execute function app_private.enqueue_rating_candidate();
-- A result revision after publication may affect other subsequent ratings. Do not serve a
-- stale candidate chain or continue calculating from it; require a supervised replay.
create function app_private.invalidate_rating_candidate()
returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
 if old.status='final' and new.version is distinct from old.version then
  update app_private.rating_candidate_jobs set status='stale'
  where tournament_id=new.tournament_id and status='complete';
 end if;
 return new;
end $$;
revoke all on function app_private.invalidate_rating_candidate() from public,anon,authenticated;
create trigger rating_candidate_invalidate after update of version on public.matches
 for each row when(old.status='final') execute function app_private.invalidate_rating_candidate();
-- Backfill already completed tournaments without modifying their results. None exist in current staging.
insert into app_private.rating_candidate_jobs(organization_id,event_id,tournament_id,tournament_revision)
select organization_id,event_id,id,revision from public.tournaments where status='completed' order by created_at,id
on conflict(tournament_id) do nothing;

-- Single private worker. One queued tournament per call, atomic commit; a failed attempt rolls
-- back every partial history/current update. No access for anon/authenticated/service_role.
create function app_private.process_rating_candidate()
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare j app_private.rating_candidate_jobs;m public.matches;row_stats record;n int; rated int:=0; skipped int:=0;disc text; valid_count int; expected_count int; msg text;
begin
 if not pg_try_advisory_xact_lock(936126001::bigint) then return jsonb_build_object('status','busy');end if;
 if exists(select 1 from app_private.rating_candidate_jobs where status in('stale','failed')) then
  return jsonb_build_object('status','reconciliation_required');end if;
 select * into j from app_private.rating_candidate_jobs where status='pending' order by id limit 1 for update;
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
   if exists(select 1 from app_private.rating_candidate_history h where h.job_id=j.id and h.match_id=m.id) then rated:=rated+1;else skipped:=skipped+1;end if;
  end loop;
  update app_private.rating_candidate_jobs set status='complete',processed_at=clock_timestamp(),publication_order=nextval('app_private.rating_candidate_publication_seq'::regclass),rated_matches=rated,skipped_matches=skipped,last_error=null where id=j.id;
  return jsonb_build_object('status','complete','job_id',j.id,'rated_matches',rated,'skipped_matches',skipped);
 exception when others then
  get stacked diagnostics msg=message_text;
  update app_private.rating_candidate_jobs set attempts=attempts+1,last_error=left(msg,500),status=case when attempts>=2 then 'failed' else 'pending' end where id=j.id;
  return jsonb_build_object('status','retry_required','job_id',j.id);
 end;
end $$;
revoke all on function app_private.process_rating_candidate() from public,anon,authenticated,service_role;

create function app_private.my_rating_candidate_history()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not app_private.confirmed_workspace_actor() then raise exception 'Confirmed player account required' using errcode='42501';end if;
 if exists(select 1 from app_private.rating_candidate_jobs where status in('stale','failed')) then
  return jsonb_build_object('status','reconciliation_required','ratings','[]'::jsonb,'tournaments','[]'::jsonb);end if;
 return jsonb_build_object('status','candidate','algorithm','candidate-v1','ratings',coalesce((
  select jsonb_agg(jsonb_build_object('discipline',c.discipline,'csr',round(c.csr,0),'games',c.completed_games,'provisional',c.completed_games<10,
   'ppr',round(c.bag_points::numeric/nullif(c.recorded_rounds,0),3)) order by c.discipline)
  from app_private.rating_candidate_current c where c.profile_id=(select auth.uid())),'[]'::jsonb),
 'tournaments',coalesce((select jsonb_agg(to_jsonb(q) order by q.publication_order desc) from (
  select h.job_id,j.publication_order,h.discipline,t.name tournament_name,e.name event_name,j.processed_at,
   round((array_agg(h.before_csr order by h.match_number))[1],0) before_csr,
   round((array_agg(h.after_csr order by h.match_number desc))[1],0) after_csr,
   round(sum(h.team_delta),4) team_delta,round(sum(h.individual_delta),4) individual_delta,
   count(*) games,count(*) filter(where h.won) wins
  from app_private.rating_candidate_history h join app_private.rating_candidate_jobs j on j.id=h.job_id
  join public.tournaments t on t.id=j.tournament_id join public.events e on e.id=j.event_id
  where h.profile_id=(select auth.uid()) and j.status='complete'
  group by h.job_id,j.publication_order,h.discipline,t.name,e.name,j.processed_at order by j.publication_order desc,h.discipline limit 20)q),'[]'::jsonb),
 'matches',coalesce((select jsonb_agg(to_jsonb(q) order by q.publication_order desc,q.match_number desc) from (
  select h.job_id,j.publication_order,h.match_number,h.discipline,h.won,h.scored_rounds,round(h.own_bag_points::numeric/h.scored_rounds,3) ppr,
   round(h.opponent_bag_points::numeric/h.scored_rounds,3) opponent_ppr,
   h.before_csr,h.after_csr,h.team_delta,h.individual_delta
  from app_private.rating_candidate_history h join app_private.rating_candidate_jobs j on j.id=h.job_id
  where h.profile_id=(select auth.uid()) and j.status='complete' order by j.publication_order desc,h.match_number desc limit 40)q),'[]'::jsonb));
end $$;
revoke all on function app_private.my_rating_candidate_history() from public,anon,authenticated;
grant execute on function app_private.my_rating_candidate_history() to authenticated;
create function public.my_rating_candidate_history()
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.my_rating_candidate_history()$$;
revoke all on function public.my_rating_candidate_history() from public,anon,authenticated;
grant execute on function public.my_rating_candidate_history() to authenticated;
