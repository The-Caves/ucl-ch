-- Immutable response receipts and correction overlays; no client can modify original round ledger.
create table app_private.scoring_receipts (
 request_id uuid primary key references public.match_rounds(request_id),response jsonb not null,created_at timestamptz not null default now()
);
alter table app_private.scoring_receipts enable row level security;
revoke all on app_private.scoring_receipts from public,anon,authenticated;
create table app_private.round_corrections (
 id bigint generated always as identity primary key,
 organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,match_id uuid not null,round_number int not null,
 a_thrower_id uuid not null,b_thrower_id uuid not null,a_in smallint not null,a_on smallint not null,b_in smallint not null,b_on smallint not null,
 actor uuid not null references public.profiles(id),reason text not null check(char_length(btrim(reason)) between 3 and 1000),
 created_at timestamptz not null default now(),
 foreign key(organization_id,event_id,tournament_id,match_id,round_number)
 references public.match_rounds(organization_id,event_id,tournament_id,match_id,round_number),
 check(a_in between 0 and 4 and a_on between 0 and 4 and a_in+a_on<=4),
 check(b_in between 0 and 4 and b_on between 0 and 4 and b_in+b_on<=4)
);
create index round_corrections_latest on app_private.round_corrections(organization_id,event_id,tournament_id,match_id,round_number,id desc);
alter table app_private.round_corrections enable row level security;
revoke all on app_private.round_corrections from public,anon,authenticated;
create view app_private.effective_match_rounds with(security_invoker=true) as
 select x.organization_id,x.event_id,x.tournament_id,x.match_id,x.round_number,x.request_id,x.a_entry_id,x.b_entry_id,
 coalesce(c.a_thrower_id,x.a_thrower_id) a_thrower_id,coalesce(c.b_thrower_id,x.b_thrower_id) b_thrower_id,
 coalesce(c.a_in,x.a_in) a_in,coalesce(c.a_on,x.a_on) a_on,coalesce(c.b_in,x.b_in) b_in,coalesce(c.b_on,x.b_on) b_on,
 greatest(0,3*coalesce(c.a_in,x.a_in)+coalesce(c.a_on,x.a_on)-3*coalesce(c.b_in,x.b_in)-coalesce(c.b_on,x.b_on)) a_points,
 greatest(0,3*coalesce(c.b_in,x.b_in)+coalesce(c.b_on,x.b_on)-3*coalesce(c.a_in,x.a_in)-coalesce(c.a_on,x.a_on)) b_points,
 c.id correction_id,x.recorded_at,x.recorded_by,x.recorded_by_board_session
 from public.match_rounds x left join lateral(select * from app_private.round_corrections c
 where c.organization_id=x.organization_id and c.event_id=x.event_id and c.tournament_id=x.tournament_id and c.match_id=x.match_id and c.round_number=x.round_number
 order by c.id desc limit 1)c on true;
revoke all on app_private.effective_match_rounds from public,anon,authenticated;

-- Verified per-match statistics; private staging facts, never promoted to league ratings by a demo score.
create table app_private.match_player_facts (
 organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,match_id uuid not null,
 participant_id uuid not null,profile_id uuid references public.profiles(id),discipline text not null check(discipline in('singles','doubles')),
 won boolean not null,scored_rounds int not null check(scored_rounds>=0),bag_points int not null check(bag_points>=0),
 bags_in int not null check(bags_in>=0),bags_on int not null check(bags_on>=0),
 match_version bigint not null,updated_at timestamptz not null default now(),
 primary key(organization_id,event_id,tournament_id,match_id,participant_id),
 foreign key(organization_id,event_id,tournament_id,match_id) references public.matches(organization_id,event_id,tournament_id,id),
 foreign key(organization_id,event_id,participant_id) references public.event_participants(organization_id,event_id,id)
);
create index match_player_facts_profile_idx on app_private.match_player_facts(profile_id,discipline);
alter table app_private.match_player_facts enable row level security;
revoke all on app_private.match_player_facts from public,anon,authenticated;
create function app_private.project_match_player_facts()
returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
 if new.status<>'final' or not exists(select 1 from app_private.effective_match_rounds x where x.organization_id=new.organization_id and x.event_id=new.event_id and x.tournament_id=new.tournament_id and x.match_id=new.id) then return new;end if;
 insert into app_private.match_player_facts(organization_id,event_id,tournament_id,match_id,participant_id,profile_id,discipline,won,scored_rounds,bag_points,bags_in,bags_on,match_version)
 select new.organization_id,new.event_id,new.tournament_id,new.id,em.participant_id,ep.profile_id,
 case when new.rounder_round>0 then case when t.format='singles_swap' then 'singles' else 'doubles' end
 when t.format in('singles_swap','doubles_swap') then case when cfg.elimination_team_size=1 then 'singles' else 'doubles' end
 when t.format='singles' then 'singles' else 'doubles' end,
 (new.a_score>new.b_score)=(em.entry_id=new.a_entry_id),coalesce(s.scored_rounds,0),coalesce(s.bag_points,0),coalesce(s.bags_in,0),coalesce(s.bags_on,0),new.version
 from public.entry_members em join public.event_participants ep on ep.organization_id=em.organization_id and ep.event_id=em.event_id and ep.id=em.participant_id
 join public.tournaments t on t.organization_id=em.organization_id and t.event_id=em.event_id and t.id=em.tournament_id
 left join app_private.tournament_rounders cfg on cfg.organization_id=t.organization_id and cfg.event_id=t.event_id and cfg.tournament_id=t.id
 left join lateral(select count(*)::int scored_rounds,sum(z.points)::int bag_points,sum(z.ins)::int bags_in,sum(z.ons)::int bags_on
 from app_private.effective_match_rounds x cross join lateral(values(x.a_thrower_id,3*x.a_in+x.a_on,x.a_in,x.a_on),(x.b_thrower_id,3*x.b_in+x.b_on,x.b_in,x.b_on))z(pid,points,ins,ons)
 where x.organization_id=new.organization_id and x.event_id=new.event_id and x.tournament_id=new.tournament_id and x.match_id=new.id and z.pid=em.participant_id)s on true
 where em.organization_id=new.organization_id and em.event_id=new.event_id and em.tournament_id=new.tournament_id and em.entry_id in(new.a_entry_id,new.b_entry_id)
 on conflict(organization_id,event_id,tournament_id,match_id,participant_id) do update
 set won=excluded.won,scored_rounds=excluded.scored_rounds,bag_points=excluded.bag_points,bags_in=excluded.bags_in,bags_on=excluded.bags_on,
 match_version=excluded.match_version,updated_at=now();
 return new;
end $$;
revoke all on function app_private.project_match_player_facts() from public,anon,authenticated;
create trigger match_player_facts_after_final after update of status,a_score,b_score,version on public.matches
 for each row when (new.status='final') execute function app_private.project_match_player_facts();

create function app_private.my_staging_competition_stats()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not app_private.confirmed_workspace_actor() then raise exception 'Confirmed player account required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x) order by discipline),'[]') from (
 select discipline,count(*) games,count(*) filter(where won) wins,count(*) filter(where not won) losses,
 sum(scored_rounds) recorded_rounds,round(sum(bag_points)::numeric/nullif(sum(scored_rounds),0),3) ppr,sum(bags_in) bags_in,sum(bags_on) bags_on
 from app_private.match_player_facts where profile_id=(select auth.uid()) group by discipline)x);
end $$;
revoke all on function app_private.my_staging_competition_stats() from public,anon,authenticated;
grant execute on function app_private.my_staging_competition_stats() to authenticated;
create function public.my_staging_competition_stats()
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.my_staging_competition_stats()$$;
revoke all on function public.my_staging_competition_stats() from public,anon,authenticated;
grant execute on function public.my_staging_competition_stats() to authenticated;
create or replace function app_private.rounder_standings(e public.events,t public.tournaments,ranking text)
returns jsonb language sql stable security invoker set search_path='' as $$
 with roster as (
  select r.participant_id,ep.display_name from app_private.tournament_player_registrations r
  join public.event_participants ep on ep.organization_id=r.organization_id and ep.event_id=r.event_id and ep.id=r.participant_id
  where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status='checked_in'
 ), games as (
  select em.participant_id,count(*)::int games,count(*) filter(where (m.a_score>m.b_score)=(em.entry_id=m.a_entry_id))::int wins,
   sum(case when em.entry_id=m.a_entry_id then m.a_score-m.b_score else m.b_score-m.a_score end)::int diff
  from public.matches m join public.entry_members em on em.organization_id=m.organization_id and em.event_id=m.event_id
   and em.tournament_id=m.tournament_id and em.entry_id in(m.a_entry_id,m.b_entry_id)
  where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round>0 and m.status='final'
  group by em.participant_id
 ), thrown as (
  select p.participant_id,count(*)::int throws,sum(p.points)::int points
  from app_private.effective_match_rounds x join public.matches m on m.organization_id=x.organization_id and m.event_id=x.event_id
   and m.tournament_id=x.tournament_id and m.id=x.match_id
  cross join lateral(values(x.a_thrower_id,3*x.a_in+x.a_on),(x.b_thrower_id,3*x.b_in+x.b_on))p(participant_id,points)
  where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and m.rounder_round>0 and m.status='final'
  group by p.participant_id
 ), metrics as (
  select r.*,coalesce(g.games,0) games,coalesce(g.wins,0) wins,coalesce(g.games-g.wins,0) losses,coalesce(g.diff,0) point_diff,
   g.wins::numeric/nullif(g.games,0) win_pct, g.diff::numeric/nullif(g.games,0) diff_per_game,
   coalesce(th.throws,0) scored_rounds, th.points::numeric/nullif(th.throws,0) ppr,
   (select count(*) from app_private.rounder_sitouts s where s.organization_id=e.organization_id and s.event_id=e.id
    and s.tournament_id=t.id and s.participant_id=r.participant_id) sitouts
  from roster r left join games g using(participant_id) left join thrown th using(participant_id)
 ), ranked as (
  select *,row_number() over(order by case when ranking='record' then win_pct else ppr end desc nulls last,
   case when ranking='record' then ppr else win_pct end desc nulls last,diff_per_game desc nulls last,participant_id) rank
  from metrics
 ) select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('ppr',round(r.ppr,3),'win_pct',round(r.win_pct,4)) order by rank),'[]'::jsonb) from ranked r
$$;
create or replace function app_private.competition_rounders_start(p_event uuid,p_tournament uuid,p_ranking text,p_team_size int,p_pairing text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments; existing app_private.tournament_rounders; roster uuid[]; active_ids uuid[]; ring uuid[];
 n int; group_size int; remainder_n int; count_active int; r int;i int;j int;k int; shift int; a uuid;b uuid;
 teams uuid[]; seq int:=0; rounds int; player uuid;idx int;
begin
 if p_ranking not in('ppr','record') or p_ranking is null or p_team_size not in(1,2) or p_team_size is null
 or p_pairing not in('random','top_bottom','top_middle','top_bottom_random','top_top') or p_pairing is null
 then raise exception 'Invalid rounders configuration' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into existing from app_private.tournament_rounders g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id;
 if found then
  if (existing.ranking,existing.elimination_team_size,existing.pairing_method) is distinct from (p_ranking,p_team_size::smallint,p_pairing) then
   raise exception 'Rounder configuration is already locked' using errcode='22023';end if;
  return jsonb_build_object('changed',false,'status','started');
 end if;
 if t.format not in('singles_swap','doubles_swap') or t.status<>'registration' or t.qualification_rounds is null then
  raise exception 'Check in the swap roster and configure rounders first' using errcode='22023';end if;
 perform app_private.assert_private_registration(e,t);
 if t.format='doubles_swap' and p_ranking='ppr' and t.round_limit=1 then raise exception 'PPR-ranked doubles rounders need at least two rounds per game so both partners can throw' using errcode='22023';end if;
 if exists(select 1 from app_private.tournament_player_registrations where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='registered') then
  raise exception 'Check in or withdraw every active player' using errcode='22023';end if;
 select array_agg(participant_id order by random()) into roster from app_private.tournament_player_registrations
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status='checked_in';
 n:=coalesce(cardinality(roster),0); rounds:=t.qualification_rounds;
 group_size:=case when t.format='singles_swap' then 2 else 4 end;
 remainder_n:=n%group_size; count_active:=n-remainder_n;
 if n<4 or n>128*p_team_size or (count_active*rounds<n) then
  raise exception 'Use 4–128 elimination entries and enough rounders for every player to play' using errcode='22023';end if;
 insert into app_private.tournament_rounders(organization_id,event_id,tournament_id,ranking,elimination_team_size,pairing_method,player_count,round_count,created_by)
 values(e.organization_id,e.id,t.id,p_ranking,p_team_size,p_pairing,n,rounds,(select auth.uid()));
 for r in 1..rounds loop
  -- Rotating consecutive sit-outs guarantees the difference in games played is at most one.
  shift:=((r-1)*remainder_n)%n;
  active_ids:=array[]::uuid[];
  for i in 0..n-1 loop
   player:=roster[(shift+i)%n+1];
   if i<remainder_n then
    insert into app_private.rounder_sitouts values(e.organization_id,e.id,t.id,r,player);
   else active_ids:=array_append(active_ids,player);end if;
  end loop;
  -- Circle rotation changes opponents/partners; with no sit-outs each pair is unique
  -- until the round-robin cycle is exhausted. Doubles opponents are randomly paired.
  ring:=active_ids[2:count_active];k:=(r-1)%(count_active-1);
  if k>0 then ring:=ring[count_active-k:count_active-1]||ring[1:count_active-1-k];end if;
  active_ids:=array[active_ids[1]]||ring;teams:=array[]::uuid[];
  if group_size=2 then
   for i in 1..count_active/2 loop
    a:=app_private.create_stage_entry(e,t,array[active_ids[i]],r,null);
    b:=app_private.create_stage_entry(e,t,array[active_ids[count_active+1-i]],r,null);seq:=seq+1;
    insert into public.matches(organization_id,event_id,tournament_id,match_number,status,a_entry_id,b_entry_id,rounder_round)
    values(e.organization_id,e.id,t.id,seq,case when r=1 then 'ready' else 'pending' end,a,b,r);
   end loop;
  else
   for i in 1..count_active/2 loop
    a:=app_private.create_stage_entry(e,t,array[active_ids[i],active_ids[count_active+1-i]],r,null);
    teams:=array_append(teams,a);
   end loop;
   select array_agg(x order by random()) into teams from unnest(teams) x;
   for i in 1..cardinality(teams)/2 loop
    seq:=seq+1;
    insert into public.matches(organization_id,event_id,tournament_id,match_number,status,a_entry_id,b_entry_id,rounder_round)
    values(e.organization_id,e.id,t.id,seq,case when r=1 then 'ready' else 'pending' end,teams[2*i-1],teams[2*i],r);
   end loop;
  end if;
 end loop;
 update public.tournaments set status='ready',seeding_method='qualification',pairing_method=p_pairing,revision=revision+1 where id=t.id;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_rounders_started',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,
 'rank_by',p_ranking,'team_size',p_team_size,'pairing',p_pairing,'players',n,'matches',seq));
 return jsonb_build_object('changed',true,'status','started','match_count',seq);
end $$;
create or replace function app_private.live_match_snapshot(m public.matches)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',m.id,'tournament_id',m.tournament_id,'tournament_name',t.name,'match_number',m.match_number,
 'rounder_round',m.rounder_round,'side',m.bracket_side,'bracket_round',m.bracket_round,'version',m.version,'status',m.status,
 'frozen',m.frozen or t.frozen,'next_round',m.next_round,'round_limit',t.round_limit,'score_a',m.a_score,'score_b',m.b_score,
 'a',a.display_name,'b',b.display_name,
 'a_members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id=m.a_entry_id),'[]'),
 'b_members',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by em.slot)
 from public.entry_members em join public.event_participants p on p.organization_id=em.organization_id and p.event_id=em.event_id and p.id=em.participant_id
 where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id and em.entry_id=m.b_entry_id),'[]'),
 'rounds',coalesce((select jsonb_agg(to_jsonb(r) order by r.round_number) from (
 select round_number,a_in,a_on,b_in,b_on,a_points,b_points,a_thrower_id,b_thrower_id,correction_id
 from app_private.effective_match_rounds x where x.organization_id=m.organization_id and x.event_id=m.event_id and x.tournament_id=m.tournament_id and x.match_id=m.id
 order by round_number desc limit 12)r),'[]'))
 from public.tournaments t
 left join public.tournament_entries a on a.id=m.a_entry_id left join public.tournament_entries b on b.id=m.b_entry_id
 where t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id
$$;
create or replace function app_private.competition_board_command(p_event uuid,p_command text,p_board uuid,p_match uuid,p_version bigint,p_label text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;b public.event_boards;m public.matches;t public.tournaments; n int; token uuid; result jsonb; old_status text;
begin
 if p_command is null or p_command not in('add','assign','release','pair','revoke','freeze','unfreeze') then raise exception 'Invalid board command' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.status not in('scheduled','live') then raise exception 'Schedule this event first' using errcode='22023';end if;
 if p_command='add' then
  select coalesce(max(board_number),0)+1 into n from public.event_boards where organization_id=e.organization_id and event_id=e.id;
  if n>128 then raise exception 'Staging board limit is 128 per event' using errcode='22023';end if;
  insert into public.event_boards(organization_id,event_id,board_number,label)
  values(e.organization_id,e.id,n,coalesce(nullif(trim(p_label),''),'Board '||n)) returning * into b;
  result:=jsonb_build_object('id',b.id,'changed',true);
 else
  select * into b from public.event_boards where organization_id=e.organization_id and event_id=e.id and id=p_board for update;
  if not found or not b.enabled then raise exception 'Board unavailable' using errcode='42501';end if;
  if p_command in('pair','revoke') then
   update app_private.board_sessions set revoked_at=now() where organization_id=e.organization_id and event_id=e.id and board_id=b.id and revoked_at is null;
   if p_command='pair' then
    token:=gen_random_uuid();
    insert into app_private.board_sessions(organization_id,event_id,board_id,pairing_digest,pairing_expires_at,issued_by)
    values(e.organization_id,e.id,b.id,app_private.board_token_digest(token),now()+interval '10 minutes',(select auth.uid()));
    result:=jsonb_build_object('id',b.id,'pairing_code',token,'expires_minutes',10,'changed',true);
   else result:=jsonb_build_object('id',b.id,'changed',true);end if;
  else
   select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
   if not found then raise exception 'Match unavailable' using errcode='42501';end if;
   select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
   if m.version is distinct from p_version then raise exception 'Match changed; refresh before updating' using errcode='40001';end if;
   old_status:=m.status;
   if p_command='assign' then
    if m.status<>'ready' or m.frozen or t.frozen or t.status not in('ready','live') or exists(select 1 from public.matches where event_id=e.id and board_id=b.id) then
     raise exception 'Match/board is not ready or is frozen' using errcode='22023';end if;
    if m.rounder_round>0 and exists(select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
     and x.rounder_round between 1 and m.rounder_round-1 and x.status not in('final','void')) then
     raise exception 'Finish the earlier rounder wave' using errcode='22023';end if;
    if m.bracket_side='W' and m.bracket_round>=3 and t.elimination='double' and exists(
     select 1 from public.matches x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
     and x.bracket_side='L' and x.bracket_round<=2*m.bracket_round-4 and x.status not in('final','void')) then
     raise exception 'Lower bracket must catch up before this upper round' using errcode='22023';end if;
    if exists(select 1 from public.entry_members candidate join public.entry_members occupied
     on occupied.organization_id=candidate.organization_id and occupied.event_id=candidate.event_id and occupied.participant_id=candidate.participant_id
     join public.matches running on running.organization_id=occupied.organization_id and running.event_id=occupied.event_id and running.tournament_id=occupied.tournament_id
       and occupied.entry_id in(running.a_entry_id,running.b_entry_id)
     where candidate.organization_id=e.organization_id and candidate.event_id=e.id and candidate.tournament_id=t.id
       and candidate.entry_id in(m.a_entry_id,m.b_entry_id) and running.status='live') then
     raise exception 'A competitor is already playing another match' using errcode='22023';end if;
    update public.matches set status='live',board_id=b.id,version=version+1 where id=m.id returning * into m;
    update public.tournaments set status='live',revision=revision+1 where id=t.id and status='ready';
   else
    if m.status<>'live' or m.board_id is distinct from b.id then raise exception 'Match is not assigned to this board' using errcode='22023';end if;
    if p_command='release' then
     update public.matches set status='ready',board_id=null,frozen=false,version=version+1 where id=m.id returning * into m;
    else
     update public.matches set frozen=(p_command='freeze'),version=version+1 where id=m.id returning * into m;
    end if;
   end if;
   result:=jsonb_build_object('id',m.id,'match',app_private.live_match_snapshot(m),'changed',true);
  end if;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_board_'||p_command,e.organization_id,jsonb_build_object('event_id',e.id,'board_id',b.id,'match_id',p_match,'previous_status',old_status));
 return result;
end $$;
create or replace function app_private.submit_competition_round(p_event uuid,p_match uuid,p_token uuid,p_request uuid,p_version bigint,p_round int,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;s app_private.board_sessions;prior public.match_rounds;
 actor uuid; a int;b int;finished boolean;lock_id uuid; last_round record;receipt jsonb;
begin
 if p_request is null or p_version is null or p_round is null or p_round not between 1 and 1000 or p_a_thrower is null or p_b_thrower is null
 or p_a_in is null or p_a_on is null or p_b_in is null or p_b_on is null or p_a_in not between 0 and 4 or p_a_on not between 0 and 4
 or p_b_in not between 0 and 4 or p_b_on not between 0 and 4 or p_a_in+p_a_on>4 or p_b_in+p_b_on>4 then
  raise exception 'Enter valid four-bag counts and actual throwers' using errcode='22023';end if;
 if p_token is not null then s:=app_private.active_board_session(p_token);p_event:=s.event_id;end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 if p_token is null then
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);actor:=(select auth.uid());
 else
  s:=app_private.active_board_session(p_token);
  select id into lock_id from app_private.board_sessions where id=s.id and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'Tablet session expired or revoked' using errcode='42501';end if;
 end if;
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 select * into prior from public.match_rounds where request_id=p_request;
 if found then
  if (prior.organization_id,prior.event_id,prior.tournament_id,prior.match_id,prior.recorded_by,prior.recorded_by_board_session,
 prior.round_number,prior.a_thrower_id,prior.b_thrower_id,prior.a_in::int,prior.a_on::int,prior.b_in::int,prior.b_on::int)
 is distinct from (e.organization_id,e.id,t.id,m.id,actor,s.id,p_round,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on) then
  raise exception 'Request already used for different round' using errcode='22023';end if;
  select response into receipt from app_private.scoring_receipts where request_id=p_request;
  if receipt is null then raise exception 'Round already saved; refresh to see its status' using errcode='40001';end if;
  return receipt||jsonb_build_object('changed',false);
 end if;
 if e.status not in('scheduled','live') or m.status<>'live' or t.status<>'live' or m.frozen or t.frozen
 or (p_token is not null and m.board_id is distinct from s.board_id) then
  raise exception 'Match is not live on your board or is frozen' using errcode='42501';end if;
 if m.version<>p_version or m.next_round<>p_round then raise exception 'Round changed; refresh before submitting' using errcode='40001';end if;
 if not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and participant_id=p_a_thrower and active)
 or not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and participant_id=p_b_thrower and active) then
  raise exception 'Choose an actual member of each competing side' using errcode='22023';end if;
 -- In doubles, rotate throwers each round. Solo entries keep their only real player.
 select * into last_round from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=p_round-1;
 if found and ((last_round.a_thrower_id=p_a_thrower and (select count(*) from public.entry_members where entry_id=m.a_entry_id and active)=2)
 or (last_round.b_thrower_id=p_b_thrower and (select count(*) from public.entry_members where entry_id=m.b_entry_id and active)=2)) then
  raise exception 'Doubles partners must alternate throws' using errcode='22023';end if;
 insert into public.match_rounds(organization_id,event_id,tournament_id,match_id,round_number,request_id,a_entry_id,b_entry_id,a_thrower_id,b_thrower_id,
 a_in,a_on,b_in,b_on,recorded_by,recorded_by_board_session)
 values(e.organization_id,e.id,t.id,m.id,p_round,p_request,m.a_entry_id,m.b_entry_id,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on,actor,s.id);
 select coalesce(sum(a_points),0),coalesce(sum(b_points),0) into a,b from app_private.effective_match_rounds
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id;
 finished:=a<>b and (greatest(a,b)>=21 or (t.round_limit is not null and p_round>=t.round_limit));
 update public.matches set a_score=a,b_score=b,next_round=p_round+1,version=version+1,
 status=case when finished then 'final' else 'live' end,board_id=case when finished then null else board_id end
 where id=m.id returning * into m;
 if finished then
  if m.rounder_round>0 then perform app_private.advance_rounder_wave(e,t);
  elsif m.bracket_side is not null then
   perform app_private.resolve_elimination_slots(e,t);
   if not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('pending','ready','live')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;end if;
  end if;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values(actor,case when finished then 'competition_match_finalized' else 'competition_round_saved' end,e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'board_session_id',s.id,'round',p_round,'version',m.version,'score_a',a,'score_b',b));
 receipt:=jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
 insert into app_private.scoring_receipts(request_id,response) values(p_request,receipt);
 return receipt;
end $$;
-- Safe last-round corrections only: preserve original facts, require a reason and version,
-- never change a finalized winner or locked rounder standings.
create function app_private.competition_correct_round(p_event uuid,p_match uuid,p_version bigint,p_reason text,
 p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;last_round record;prev record; a int;b int;finished boolean;
begin
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 or p_a_thrower is null or p_b_thrower is null
 or p_a_in is null or p_a_on is null or p_b_in is null or p_b_on is null or p_a_in not between 0 and 4 or p_a_on not between 0 and 4
 or p_b_in not between 0 and 4 or p_b_on not between 0 and 4 or p_a_in+p_a_on>4 or p_b_in+p_b_on>4 then
 raise exception 'Correction requires valid bag counts, throwers and a reason' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into m from public.matches where organization_id=e.organization_id and event_id=e.id and id=p_match for update;
 if not found then raise exception 'Match unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=m.tournament_id for update;
 if m.version is distinct from p_version then raise exception 'Match changed; refresh' using errcode='40001';end if;
 if e.status not in('scheduled','live') or m.status not in('live','ready','final') or t.frozen or
 (m.rounder_round>0 and exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null)) then
 raise exception 'Correction unavailable after lock or in this match state' using errcode='22023';end if;
 select * into last_round from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=m.next_round-1;
 if not found then raise exception 'No recorded round to correct' using errcode='22023';end if;
 if not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.a_entry_id and participant_id=p_a_thrower and active)
 or not exists(select 1 from public.entry_members where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and entry_id=m.b_entry_id and participant_id=p_b_thrower and active) then raise exception 'Wrong side thrower' using errcode='22023';end if;
 select * into prev from app_private.effective_match_rounds where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and match_id=m.id and round_number=m.next_round-2;
 if found and ((prev.a_thrower_id=p_a_thrower and (select count(*) from public.entry_members where entry_id=m.a_entry_id and active)=2)
 or (prev.b_thrower_id=p_b_thrower and (select count(*) from public.entry_members where entry_id=m.b_entry_id and active)=2)) then
 raise exception 'Doubles partners must alternate throws' using errcode='22023';end if;
 a:=m.a_score-last_round.a_points+greatest(0,3*p_a_in+p_a_on-3*p_b_in-p_b_on);
 b:=m.b_score-last_round.b_points+greatest(0,3*p_b_in+p_b_on-3*p_a_in-p_a_on);
 finished:=a<>b and (greatest(a,b)>=21 or (t.round_limit is not null and last_round.round_number>=t.round_limit));
 if m.status='final' and (not finished or (a>b)<>(m.a_score>m.b_score)) then
 raise exception 'Changing a finalized winner requires supervised bracket correction' using errcode='22023';end if;
 if m.status='ready' and finished then raise exception 'Assign this released match before finalizing a correction' using errcode='22023';end if;
 insert into app_private.round_corrections(organization_id,event_id,tournament_id,match_id,round_number,a_thrower_id,b_thrower_id,a_in,a_on,b_in,b_on,actor,reason)
 values(e.organization_id,e.id,t.id,m.id,last_round.round_number,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on,(select auth.uid()),btrim(p_reason));
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_round_corrected',e.organization_id,
 jsonb_build_object('event_id',e.id,'tournament_id',t.id,'match_id',m.id,'round',last_round.round_number,'reason',btrim(p_reason),
 'before',jsonb_build_object('a_in',last_round.a_in,'a_on',last_round.a_on,'b_in',last_round.b_in,'b_on',last_round.b_on,'a_thrower',last_round.a_thrower_id,'b_thrower',last_round.b_thrower_id),
 'after',jsonb_build_object('a_in',p_a_in,'a_on',p_a_on,'b_in',p_b_in,'b_on',p_b_on,'a_thrower',p_a_thrower,'b_thrower',p_b_thrower),'score_a',a,'score_b',b));
 update public.matches set a_score=a,b_score=b,version=version+1,status=case when finished then 'final' else status end,board_id=case when finished then null else board_id end where id=m.id returning * into m;
 if finished then
  if m.rounder_round>0 then perform app_private.advance_rounder_wave(e,t);
  else
   perform app_private.resolve_elimination_slots(e,t);
   if t.status<>'completed' and not exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status in('pending','ready','live')) then
    update public.tournaments set status='completed',revision=revision+1 where id=t.id;end if;
  end if;
 end if;
 return jsonb_build_object('changed',true,'match',app_private.live_match_snapshot(m));
end $$;
revoke all on function app_private.competition_correct_round(uuid,uuid,bigint,text,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function app_private.competition_correct_round(uuid,uuid,bigint,text,uuid,uuid,int,int,int,int) to authenticated;
create function public.competition_correct_round(p_event uuid,p_match uuid,p_version bigint,p_reason text,p_a_thrower uuid,p_b_thrower uuid,p_a_in int,p_a_on int,p_b_in int,p_b_on int)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_correct_round(p_event,p_match,p_version,p_reason,p_a_thrower,p_b_thrower,p_a_in,p_a_on,p_b_in,p_b_on)$$;
revoke all on function public.competition_correct_round(uuid,uuid,bigint,text,uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function public.competition_correct_round(uuid,uuid,bigint,text,uuid,uuid,int,int,int,int) to authenticated;
