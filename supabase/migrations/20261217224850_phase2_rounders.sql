-- Rounders: stage-scoped team membership and one authoritative ledger for every match.
alter table public.tournaments drop constraint tournaments_pairing_method_check,
 add constraint tournaments_pairing_method_check check(pairing_method in ('random','top_bottom','top_middle','top_bottom_random','top_top'));
alter table public.tournament_entries add column rounder_round int not null default 0 check(rounder_round between 0 and 20),
 add constraint entry_rounder_unseeded check(rounder_round=0 or seed is null),
 add unique(organization_id,event_id,tournament_id,id,rounder_round);
alter table public.entry_members add column rounder_round int not null default 0 check(rounder_round between 0 and 20),
 add constraint entry_members_stage_fk foreign key(organization_id,event_id,tournament_id,entry_id,rounder_round)
 references public.tournament_entries(organization_id,event_id,tournament_id,id,rounder_round);
drop index public.entry_members_one_active_entry_idx;
create unique index entry_members_one_active_entry_idx on public.entry_members(organization_id,event_id,tournament_id,rounder_round,participant_id) where active;
alter table public.matches add column rounder_round int not null default 0 check(rounder_round between 0 and 20),
 add constraint rounder_match_no_bracket check(rounder_round=0 or bracket_side is null),
 add constraint match_rounder_a_fk foreign key(organization_id,event_id,tournament_id,a_entry_id,rounder_round)
 references public.tournament_entries(organization_id,event_id,tournament_id,id,rounder_round),
 add constraint match_rounder_b_fk foreign key(organization_id,event_id,tournament_id,b_entry_id,rounder_round)
 references public.tournament_entries(organization_id,event_id,tournament_id,id,rounder_round);
create index matches_rounder_wave_idx on public.matches(organization_id,event_id,tournament_id,rounder_round,status);
create table app_private.tournament_rounders (
 organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,
 ranking text not null check(ranking in ('ppr','record')),
 elimination_team_size smallint not null check(elimination_team_size in(1,2)),
 pairing_method text not null check(pairing_method in('random','top_bottom','top_middle','top_bottom_random','top_top')),
 player_count int not null check(player_count between 4 and 256),
 round_count int not null check(round_count between 1 and 20),
 created_by uuid not null references public.profiles(id),created_at timestamptz not null default now(),
 standings_locked jsonb,locked_at timestamptz,
 primary key(organization_id,event_id,tournament_id),
 foreign key(organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
 check((standings_locked is null)=(locked_at is null))
);
create table app_private.rounder_sitouts (
 organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,
 rounder_round int not null check(rounder_round between 1 and 20),participant_id uuid not null,
 primary key(organization_id,event_id,tournament_id,rounder_round,participant_id),
 foreign key(organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
 foreign key(organization_id,event_id,participant_id) references public.event_participants(organization_id,event_id,id)
);
alter table app_private.tournament_rounders enable row level security;
alter table app_private.rounder_sitouts enable row level security;
revoke all on app_private.tournament_rounders,app_private.rounder_sitouts from public,anon,authenticated;

-- Rank using final games only. Wins are team results; PPR uses the actual named thrower.
create function app_private.rounder_standings(e public.events,t public.tournaments,ranking text)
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
  from public.match_rounds x join public.matches m on m.organization_id=x.organization_id and m.event_id=x.event_id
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
revoke all on function app_private.rounder_standings(public.events,public.tournaments,text) from public,anon,authenticated;

-- Internal helper: team identity is round-specific; never creates fake player identities.
create function app_private.create_stage_entry(e public.events,t public.tournaments,players uuid[],r int,s int)
returns uuid language plpgsql volatile security invoker set search_path='' as $$
declare entry uuid; names text; n int;
begin
 select string_agg(p.display_name,' / ' order by x.ord),count(*) into names,n
 from unnest(players) with ordinality x(id,ord) join public.event_participants p
 on p.organization_id=e.organization_id and p.event_id=e.id and p.id=x.id;
 if n<>cardinality(players) or n not between 1 and 2 then raise exception 'Invalid stage entry' using errcode='22023';end if;
 insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status,seed,rounder_round)
 values(e.organization_id,e.id,t.id,left(names,160),'checked_in',s,r) returning id into entry;
 insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot,rounder_round)
 select e.organization_id,e.id,t.id,entry,x.id,x.ord,r from unnest(players) with ordinality x(id,ord);
 return entry;
end $$;
revoke all on function app_private.create_stage_entry(public.events,public.tournaments,uuid[],int,int) from public,anon,authenticated;

create function app_private.competition_rounders_start(p_event uuid,p_tournament uuid,p_ranking text,p_team_size int,p_pairing text)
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
revoke all on function app_private.competition_rounders_start(uuid,uuid,text,int,text) from public,anon,authenticated;
grant execute on function app_private.competition_rounders_start(uuid,uuid,text,int,text) to authenticated;
create function public.competition_rounders_start(p_event uuid,p_tournament uuid,p_ranking text,p_team_size int,p_pairing text)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_rounders_start(p_event,p_tournament,p_ranking,p_team_size,p_pairing)$$;
revoke all on function public.competition_rounders_start(uuid,uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.competition_rounders_start(uuid,uuid,text,int,text) to authenticated;

-- An independent helper permits only the next wave to be made ready.
create function app_private.advance_rounder_wave(e public.events,t public.tournaments)
returns int language plpgsql volatile security invoker set search_path='' as $$
declare r int; ct int;
begin
 select min(rounder_round) into r from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id
  and rounder_round>0 and status not in('final','void');
 if r is null then return 0;end if;
 update public.matches set status='ready',version=version+1 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id
  and rounder_round=r and status='pending';
 get diagnostics ct=row_count;return ct;
end $$;
revoke all on function app_private.advance_rounder_wave(public.events,public.tournaments) from public,anon,authenticated;

-- Ranked pairing returns real participant ranks, with one optional solo seat.
create function app_private.rounder_pairs(n int,method text,team_size int)
returns table(rank_a int,rank_b int) language plpgsql volatile security invoker set search_path='' as $$
declare i int;h int;arr int[];right_arr int[];
begin
 if n not between 4 and 256 or team_size not in(1,2) or method not in('random','top_bottom','top_middle','top_bottom_random','top_top') then
 raise exception 'Invalid pairing configuration' using errcode='22023';end if;
 if team_size=1 then for i in 1..n loop rank_a:=i;rank_b:=null;return next;end loop;return;end if;
 h:=(n+1)/2;
 if method in ('random','top_top') then
  select array_agg(x order by case when method='random' then random() else x::numeric end) into arr from generate_series(1,n)x;
  for i in 1..h loop rank_a:=arr[2*i-1];rank_b:=arr[2*i];return next;end loop;
 else
  select array_agg(x order by case when method='top_bottom' then -x::numeric when method='top_middle' then x::numeric else random() end)
  into right_arr from generate_series(h+1,n)x;
  for i in 1..h loop rank_a:=i;rank_b:=right_arr[i];return next;end loop;
 end if;
end $$;
revoke all on function app_private.rounder_pairs(int,text,int) from public,anon,authenticated;

-- The earlier bracket writer now also accepts a locked rounder-derived seed plan.
alter table app_private.tournament_seed_plans drop constraint tournament_seed_plans_seeding_method_check,
 add constraint tournament_seed_plans_seeding_method_check check(seeding_method in('random','csr','ppr','manual','qualification'));
create or replace function app_private.competition_generate_bracket(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events;t public.tournaments;plan app_private.tournament_seed_plans;generated app_private.tournament_brackets;
  n int;field int:=2; nodes int; id_new uuid; base_number int;
begin
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into generated from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  if found then return jsonb_build_object('id',generated.id,'match_count',generated.match_count,'changed',false);end if;
  if e.status<>'scheduled' or t.status<>'ready' or t.frozen or t.format not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap') then
    raise exception 'Lock seeds in a scheduled, unfrozen elimination tournament first' using errcode='22023';end if;
  select * into plan from app_private.tournament_seed_plans where organization_id=e.organization_id and event_id=e.id
    and tournament_id=t.id and locked_at is not null;
  if not found then raise exception 'Locked seed plan required' using errcode='22023';end if;
  if t.format in ('singles_swap','doubles_swap') and not exists(select 1 from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and locked_at is not null) then raise exception 'Finish rounders and lock standings first' using errcode='22023';end if;
  if exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0) then
    raise exception 'Existing matches prevent bracket generation' using errcode='22023';end if;
  select count(*) into n from public.tournament_entries where organization_id=e.organization_id and event_id=e.id
    and tournament_id=t.id and rounder_round=0 and status<>'withdrawn';
  if n not between 2 and 128 or n<>jsonb_array_length(plan.seed_entries) or exists(select 1 from public.tournament_entries
      where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round=0 and status<>'withdrawn'
        and (status<>'checked_in' or seed is null or seed not between 1 and n)) then
    raise exception 'Checked-in, contiguous locked seeds are required' using errcode='22023';end if;
  while field<n loop field:=field*2;end loop;
  select coalesce(max(match_number),0) into base_number from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  -- All nodes are created first. Match numbering follows the preferred upper/lower waves,
  -- which is also topological for the sibling crossover graph.
  insert into public.matches(organization_id,event_id,tournament_id,match_number,bracket_side,bracket_round,bracket_slot,conditional_reset,a_entry_id,b_entry_id)
  select e.organization_id,e.id,t.id,
    base_number+row_number() over(order by case when g.side='W' then case when g.round_no=1 then 0 else g.round_no*3-4 end
      when g.side='L' then case when g.round_no%2=0 then (g.round_no/2)*3 else ((g.round_no-1)/2)*3+1 end
      else 100+g.round_no end,g.slot_no)::int,
    g.side,g.round_no,g.slot_no,g.reset_match,a.id,b.id
  from app_private.elimination_graph(field,t.elimination) g
  left join public.tournament_entries a on a.organization_id=e.organization_id and a.event_id=e.id and a.tournament_id=t.id and a.seed=g.seed_a and a.status='checked_in'
  left join public.tournament_entries b on b.organization_id=e.organization_id and b.event_id=e.id and b.tournament_id=t.id and b.seed=g.seed_b and b.status='checked_in';
  get diagnostics nodes=row_count;
  insert into app_private.bracket_match_sources(organization_id,event_id,tournament_id,target_match_id,target_slot,source_match_id,source_outcome)
  select e.organization_id,e.id,t.id,target.id,d.slot,origin.id,d.outcome
    from app_private.elimination_graph(field,t.elimination) g
    join public.matches target on target.organization_id=e.organization_id and target.event_id=e.id and target.tournament_id=t.id
      and target.bracket_side=g.side and target.bracket_round=g.round_no and target.bracket_slot=g.slot_no
    cross join lateral (values ('a',g.source_a,g.outcome_a),('b',g.source_b,g.outcome_b)) d(slot,key,outcome)
    join public.matches origin on origin.organization_id=e.organization_id and origin.event_id=e.id and origin.tournament_id=t.id
      and origin.bracket_side||origin.bracket_round||'-'||origin.bracket_slot=d.key;
  perform app_private.resolve_elimination_slots(e,t);
  insert into app_private.tournament_brackets(organization_id,event_id,tournament_id,seed_plan_id,algorithm_version,
    competitor_count,field_size,elimination,match_count,generated_by)
  values(e.organization_id,e.id,t.id,plan.id,'ucl-sibling-crossover-v1',n,field,t.elimination,nodes,(select auth.uid()))
  returning id into id_new;
  update public.tournaments set revision=revision+1 where id=t.id;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_bracket_generated',e.organization_id,jsonb_build_object('event_id',e.id,
      'tournament_id',t.id,'plan_id',plan.id,'bracket_id',id_new,'field_size',field,'competitor_count',n,'match_count',nodes,'algorithm','ucl-sibling-crossover-v1'));
  return jsonb_build_object('id',id_new,'match_count',nodes,'changed',true);
end $$;

-- The standings and team seeds are locked atomically with elimination generation.
create function app_private.competition_rounders_finish(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments; cfg app_private.tournament_rounders; stats jsonb; n int;
 pair record; players uuid[]; entry uuid; seed int:=0; entries jsonb:='[]'; plan uuid; result jsonb;
begin
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 select * into cfg from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id for update;
 if not found then raise exception 'Rounders have not started' using errcode='22023';end if;
 if cfg.locked_at is not null then
  if not exists(select 1 from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id) then
   raise exception 'Locked rounder bracket unavailable' using errcode='22023';end if;
  return jsonb_build_object('changed',false,'status','generated');
 end if;
 if e.status<>'scheduled' or t.status not in('ready','live') or t.frozen or exists(select 1 from public.matches
 where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and rounder_round>0 and status<>'final') then
  raise exception 'Complete every rounder match before generating elimination' using errcode='22023';end if;
 stats:=app_private.rounder_standings(e,t,cfg.ranking);n:=jsonb_array_length(stats);
 if n<>cfg.player_count or exists(select 1 from jsonb_array_elements(stats) x where (x->>'games')::int<1
 or (cfg.ranking='ppr' and x->>'ppr' is null)) then raise exception 'Each player needs complete verified rounder standings' using errcode='22023';end if;
 for pair in select * from app_private.rounder_pairs(n,cfg.pairing_method,cfg.elimination_team_size)
 order by (rank_a+coalesce(rank_b,rank_a))::numeric/2,least(rank_a,coalesce(rank_b,rank_a)) loop
  players:=array[(stats->(pair.rank_a-1)->>'participant_id')::uuid];
  if pair.rank_b is not null then players:=array_append(players,(stats->(pair.rank_b-1)->>'participant_id')::uuid);end if;
  seed:=seed+1;entry:=app_private.create_stage_entry(e,t,players,0,seed);
  entries:=entries||jsonb_build_array(jsonb_build_object('seed',seed,'entry_id',entry,
   'display_name',(select display_name from public.tournament_entries where id=entry),
   'members',to_jsonb(players),'solo',cfg.elimination_team_size=2 and cardinality(players)=1));
 end loop;
 insert into app_private.tournament_seed_plans(organization_id,event_id,tournament_id,tournament_revision,seeding_method,source_roster,seed_entries,prepared_by,locked_by,locked_at)
 values(e.organization_id,e.id,t.id,t.revision,'qualification',stats,entries,(select auth.uid()),(select auth.uid()),now()) returning id into plan;
 update app_private.tournament_rounders set standings_locked=stats,locked_at=now() where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
 update public.tournaments set status='ready',revision=revision+1 where id=t.id;
 result:=app_private.competition_generate_bracket(e.id,t.id);
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_rounders_completed',e.organization_id,jsonb_build_object('event_id',e.id,'tournament_id',t.id,'seed_plan_id',plan,'entries',seed));
 return result||jsonb_build_object('status','generated');
end $$;
revoke all on function app_private.competition_rounders_finish(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_rounders_finish(uuid,uuid) to authenticated;
create function public.competition_rounders_finish(p_event uuid,p_tournament uuid)
returns jsonb language sql volatile security invoker set search_path='' as $$select app_private.competition_rounders_finish(p_event,p_tournament)$$;
revoke all on function public.competition_rounders_finish(uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_rounders_finish(uuid,uuid) to authenticated;

create function app_private.competition_rounders_read(p_event uuid,p_tournament uuid)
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
 'a',a.display_name,'b',b.display_name,'score_a',m.a_score,'score_b',m.b_score) order by m.match_number),'[]') into matches
 from public.matches m join public.tournament_entries a on a.id=m.a_entry_id join public.tournament_entries b on b.id=m.b_entry_id
 where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.rounder_round>0;
 return jsonb_build_object('started',true,'tournament',to_jsonb(t),'event_name',e.name,'ranking',cfg.ranking,'team_size',cfg.elimination_team_size,
 'pairing',cfg.pairing_method,'locked',cfg.locked_at is not null,'standings',coalesce(cfg.standings_locked,app_private.rounder_standings(e,t,cfg.ranking)),
 'rounds',rounds,'matches',matches);
end $$;
revoke all on function app_private.competition_rounders_read(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_rounders_read(uuid,uuid) to authenticated;
create function public.competition_rounders_read(p_event uuid,p_tournament uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select app_private.competition_rounders_read(p_event,p_tournament)$$;
revoke all on function public.competition_rounders_read(uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_rounders_read(uuid,uuid) to authenticated;
create or replace function app_private.competition_record(p_event uuid,p_tournament uuid,p_roster boolean,p_participant uuid,p_offset integer,p_search text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events; t public.tournaments; result jsonb; term text:=lower(left(coalesce(p_search,''),80));
  page_offset integer:=least(100000,greatest(0,coalesce(p_offset,0))); page_rows jsonb:='[]'::jsonb; total integer:=0;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Event unavailable' using errcode='42501';
  end if;
  if p_tournament is not null then
    select * into t from public.tournaments where id=p_tournament and event_id=e.id and organization_id=e.organization_id;
    if not found then raise exception 'Tournament unavailable' using errcode='42501'; end if;
  end if;
  if p_participant is not null and not p_roster then raise exception 'Invalid route' using errcode='22023'; end if;

  result:=jsonb_build_object('event',to_jsonb(e),'tournament',case when p_tournament is not null then to_jsonb(t) end,
    'board_count',(select count(*) from public.event_boards where organization_id=e.organization_id and event_id=e.id),
    'entry_count',(select count(*) from public.tournament_entries where organization_id=e.organization_id
      and event_id=e.id and tournament_id=p_tournament and rounder_round=0 and status<>'withdrawn'));
  if p_tournament is not null and not p_roster then
    result:=result||jsonb_build_object('rounders_started',exists(select 1 from app_private.tournament_rounders g where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id),'bracket_generated',exists(select 1 from app_private.tournament_brackets g
      where g.organization_id=e.organization_id and g.event_id=e.id and g.tournament_id=t.id));
    result:=result||jsonb_build_object('seed_plan',(
      select jsonb_build_object('id',p.id,'method',p.seeding_method,'entries',p.seed_entries,'locked',p.locked_at is not null)
      from app_private.tournament_seed_plans p
      where p.organization_id=e.organization_id and p.event_id=e.id and p.tournament_id=t.id
      order by p.revision desc limit 1
    ));
  end if;
  if t.format in ('blind_draw_doubles','singles_swap','doubles_swap') then
    result:=result||jsonb_build_object(
      'pool_registration_count',(select count(*) from app_private.tournament_player_registrations r
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status<>'withdrawn'),
      'pool_checked_in_count',(select count(*) from app_private.tournament_player_registrations r
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status='checked_in'));
    if p_roster then
      with matched as (
        select ep.id,ep.display_name,ep.profile_id is not null as has_profile,pr.city,pr.state,r.status
        from app_private.tournament_player_registrations r
        join public.event_participants ep on ep.organization_id=r.organization_id and ep.event_id=r.event_id and ep.id=r.participant_id
        left join public.profiles pr on pr.id=ep.profile_id
        where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id
          and (p_participant is null or ep.id=p_participant)
          and strpos(lower(ep.display_name),term)>0
      )
      select (select count(*) from matched),coalesce(jsonb_agg(to_jsonb(r) order by
        case when r.status='withdrawn' then 1 else 0 end,lower(r.display_name),r.id),'[]'::jsonb)
      into total,page_rows from (
        select * from matched order by case when status='withdrawn' then 1 else 0 end,lower(display_name),id
        limit 25 offset page_offset
      ) r;
    end if;
    return result||jsonb_build_object('roster_count',total,'roster',page_rows);
  end if;
  if p_roster and p_participant is null and t.format='fixed_doubles' then
    with matched as (
      select x.id,x.display_name,x.status,x.seed
      from public.tournament_entries x where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id
        and (strpos(lower(x.display_name),term)>0 or exists(
          select 1 from public.entry_members m join public.event_participants ep
            on ep.organization_id=m.organization_id and ep.event_id=m.event_id and ep.id=m.participant_id
          where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.entry_id=x.id
            and strpos(lower(ep.display_name),term)>0
        ))
    ), paged as (
      select * from matched order by case when status='withdrawn' then 1 else 0 end,lower(display_name),id
      limit 25 offset page_offset
    ), teams as (
      select p.*,coalesce((
        select jsonb_agg(jsonb_build_object('id',ep.id,'display_name',ep.display_name,'has_profile',ep.profile_id is not null,
          'city',pr.city,'state',pr.state) order by m.slot)
        from public.entry_members m join public.event_participants ep
          on ep.organization_id=m.organization_id and ep.event_id=m.event_id and ep.id=m.participant_id
        left join public.profiles pr on pr.id=ep.profile_id
        where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.entry_id=p.id
      ),'[]'::jsonb) members from paged p
    )
    select (select count(*) from matched),coalesce(jsonb_agg(to_jsonb(teams) order by
      case when teams.status='withdrawn' then 1 else 0 end,lower(teams.display_name),teams.id),'[]'::jsonb)
      into total,page_rows from teams;
    return result||jsonb_build_object('team_roster_count',total,'team_roster',page_rows,'roster_count',0,'roster','[]'::jsonb);
  end if;
  if p_roster then
    with roster as (
      select distinct on (ep.id) ep.id,ep.display_name,ep.profile_id is not null as has_profile,
        pr.city,pr.state,x.display_name as entry_name,x.status,x.seed
      from public.event_participants ep left join public.profiles pr on pr.id=ep.profile_id
      left join public.entry_members m on m.organization_id=ep.organization_id and m.event_id=ep.event_id
        and m.participant_id=ep.id and m.tournament_id=p_tournament
      left join public.tournament_entries x on x.organization_id=m.organization_id and x.event_id=m.event_id
        and x.tournament_id=m.tournament_id and x.id=m.entry_id
      where ep.organization_id=e.organization_id and ep.event_id=e.id and (p_tournament is null or x.id is not null)
        and (p_participant is null or ep.id=p_participant)
      order by ep.id,m.active desc nulls last,x.created_at desc nulls last,x.id
    ), matched as (
      select * from roster where strpos(lower(concat_ws(' ',display_name,entry_name)),term)>0
    )
    select (select count(*) from matched),coalesce(jsonb_agg(to_jsonb(r) order by r.display_name,r.id),'[]'::jsonb)
      into total,page_rows from (
        select * from matched order by display_name,id limit 25 offset page_offset
      ) r;
  end if;
  return result||jsonb_build_object('roster_count',total,'roster',page_rows);
end $$;
