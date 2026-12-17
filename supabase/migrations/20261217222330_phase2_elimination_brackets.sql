-- Persistent, versioned connected elimination graph, no simulated results or board assignments.
alter table public.matches
  add column bracket_side text check(bracket_side in ('W','L','F')),
  add column bracket_round integer check(bracket_round>0),
  add column bracket_slot integer check(bracket_slot>=0),
  add column conditional_reset boolean not null default false,
  add column bracket_resolution text check(bracket_resolution in ('bye','empty','reset_not_needed')),
  add column bye_winner_entry_id uuid,
  add constraint matches_bracket_coordinates check (
    (bracket_side is null and bracket_round is null and bracket_slot is null and not conditional_reset and bracket_resolution is null and bye_winner_entry_id is null)
    or (bracket_side is not null and bracket_round is not null and bracket_slot is not null
      and (not conditional_reset or (bracket_side='F' and bracket_round=2))
      and (bracket_resolution is null or status='void')
      and ((bracket_resolution='bye') is true)=(bye_winner_entry_id is not null))
  ),
  add constraint matches_scope_identity_unique unique(organization_id,event_id,tournament_id,id),
  add constraint matches_bye_winner_fk foreign key(organization_id,event_id,tournament_id,bye_winner_entry_id)
    references public.tournament_entries(organization_id,event_id,tournament_id,id),
  add constraint matches_bye_winner_side check(bye_winner_entry_id is null or
    ((bye_winner_entry_id=a_entry_id and b_entry_id is null) or (bye_winner_entry_id=b_entry_id and a_entry_id is null)));
create unique index matches_bracket_position_idx on public.matches(organization_id,event_id,tournament_id,bracket_side,bracket_round,bracket_slot)
  where bracket_side is not null;
create index matches_bye_winner_idx on public.matches(organization_id,event_id,tournament_id,bye_winner_entry_id) where bye_winner_entry_id is not null;

create table app_private.tournament_brackets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,
  seed_plan_id uuid not null references app_private.tournament_seed_plans(id),
  algorithm_version text not null check(algorithm_version='ucl-sibling-crossover-v1'),
  competitor_count int not null check(competitor_count between 2 and 128),
  field_size int not null check(field_size in (2,4,8,16,32,64,128) and field_size>=competitor_count),
  elimination text not null check(elimination in ('single','double')),
  match_count int not null check(match_count between 1 and 255),
  generated_by uuid not null references public.profiles(id),
  generated_at timestamptz not null default now(),
  foreign key(organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
  unique(organization_id,event_id,tournament_id)
);
alter table app_private.tournament_brackets enable row level security;
revoke all on app_private.tournament_brackets from public,anon,authenticated;
create index tournament_brackets_seed_plan_idx on app_private.tournament_brackets(seed_plan_id);
create index tournament_brackets_actor_idx on app_private.tournament_brackets(generated_by);

-- Each target slot has exactly one source, and each outcome can feed at most one target slot.
create table app_private.bracket_match_sources (
  organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,
  target_match_id uuid not null,target_slot text not null check(target_slot in ('a','b')),
  source_match_id uuid not null,source_outcome text not null check(source_outcome in ('winner','loser')),
  primary key(organization_id,event_id,tournament_id,target_match_id,target_slot),
  unique(organization_id,event_id,tournament_id,source_match_id,source_outcome),
  foreign key(organization_id,event_id,tournament_id,target_match_id) references public.matches(organization_id,event_id,tournament_id,id),
  foreign key(organization_id,event_id,tournament_id,source_match_id) references public.matches(organization_id,event_id,tournament_id,id),
  check(target_match_id<>source_match_id)
);
alter table app_private.bracket_match_sources enable row level security;
revoke all on app_private.bracket_match_sources from public,anon,authenticated;

-- Same symmetric seed placement as the browser prototype: 1/8,4/5,2/7,3/6 for eight.
create function app_private.bracket_seed_positions(n int)
returns int[] language plpgsql immutable security invoker set search_path=''
as $$
declare positions int[]:=array[1,2]; expanded int[]; x int; complement int;
begin
  if n not in (2,4,8,16,32,64,128) then raise exception 'Invalid bracket size' using errcode='22023'; end if;
  while cardinality(positions)<n loop
    complement:=cardinality(positions)*2+1; expanded:=array[]::int[];
    foreach x in array positions loop expanded:=expanded||array[x,complement-x]; end loop;
    positions:=expanded;
  end loop;
  return positions;
end $$;
revoke all on function app_private.bracket_seed_positions(int) from public,anon,authenticated;

-- Pure match DAG; labels are positions, not IDs. First-round losers are grouped in pairs.
-- Subsequent upper losers cross into the adjacent sibling group (i XOR 1) when possible.
-- Inductively the prior lower survivor's possible initial seeds lie in a disjoint upper subtree.
create function app_private.elimination_graph(n int,format text)
returns table(node_key text,side text,round_no int,slot_no int,
  source_a text,outcome_a text,source_b text,outcome_b text,seed_a int,seed_b int,reset_match boolean)
language plpgsql immutable security invoker set search_path=''
as $$
declare k int:=0; sz int:=n; r int; i int; j int; ct int; cross_slot int; positions int[];
begin
  if n not in (2,4,8,16,32,64,128) or format not in ('single','double') then
    raise exception 'Invalid elimination field' using errcode='22023';
  end if;
  positions:=app_private.bracket_seed_positions(n);
  while sz>1 loop sz:=sz/2;k:=k+1;end loop;
  for r in 1..k loop
    ct:=n/(1<<r);
    for i in 0..ct-1 loop
      node_key:='W'||r||'-'||i; side:='W'; round_no:=r; slot_no:=i; reset_match:=false;
      if r=1 then
        source_a:=null;source_b:=null;outcome_a:=null;outcome_b:=null;
        seed_a:=positions[2*i+1];seed_b:=positions[2*i+2];
      else
        source_a:='W'||(r-1)||'-'||(2*i);source_b:='W'||(r-1)||'-'||(2*i+1);
        outcome_a:='winner';outcome_b:='winner';seed_a:=null;seed_b:=null;
      end if;
      return next;
    end loop;
  end loop;
  if format='single' then return;end if;
  if k>=2 then
    for j in 1..2*k-2 loop
      ct:=n/(1<<(((j+1)/2)+1));
      for i in 0..ct-1 loop
        node_key:='L'||j||'-'||i;side:='L';round_no:=j;slot_no:=i;seed_a:=null;seed_b:=null;reset_match:=false;
        if j=1 then
          source_a:='W1-'||(2*i);source_b:='W1-'||(2*i+1);outcome_a:='loser';outcome_b:='loser';
        elsif j%2=0 then
          cross_slot:=case when ct>1 then i # 1 else i end;
          source_a:='L'||(j-1)||'-'||i;outcome_a:='winner';
          source_b:='W'||(j/2+1)||'-'||cross_slot;outcome_b:='loser';
        else
          source_a:='L'||(j-1)||'-'||(2*i);source_b:='L'||(j-1)||'-'||(2*i+1);
          outcome_a:='winner';outcome_b:='winner';
        end if;
        return next;
      end loop;
    end loop;
  end if;
  node_key:='F1-0';side:='F';round_no:=1;slot_no:=0;reset_match:=false;seed_a:=null;seed_b:=null;
  source_a:='W'||k||'-0';outcome_a:='winner';
  source_b:=case when k=1 then 'W1-0' else 'L'||(2*k-2)||'-0' end;
  outcome_b:=case when k=1 then 'loser' else 'winner' end;
  return next;
  node_key:='F2-0';round_no:=2;reset_match:=true;source_a:='F1-0';outcome_a:='loser';source_b:='F1-0';outcome_b:='winner';
  return next;
end $$;
revoke all on function app_private.elimination_graph(int,text) from public,anon,authenticated;

-- Resolve pending slots from authoritative terminal scores or bye markers. No score fabrication.
-- Future scoring transactions call this helper after finalizing a match while holding parent locks.
-- It never rewrites a ready, live or final match; official corrections require a separate workflow.
create function app_private.resolve_elimination_slots(e public.events,t public.tournaments)
returns integer language plpgsql volatile security invoker set search_path=''
as $$
declare m public.matches; src record; a uuid; b uuid; a_done boolean; b_done boolean; resolved uuid;
  new_status text; resolution text; changed int:=0; skip_reset boolean;
begin
  for m in select * from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id
     and bracket_side is not null and status='pending' order by match_number for update loop
    a:=m.a_entry_id;b:=m.b_entry_id;a_done:=true;b_done:=true;skip_reset:=false;
    for src in select d.target_slot,d.source_outcome,x.status,x.a_entry_id,x.b_entry_id,x.a_score,x.b_score,x.bye_winner_entry_id
      from app_private.bracket_match_sources d join public.matches x on x.organization_id=d.organization_id
      and x.event_id=d.event_id and x.tournament_id=d.tournament_id and x.id=d.source_match_id
      where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id and d.target_match_id=m.id
    loop
      resolved:=null;
      if src.status='final' then
        if src.source_outcome='winner' then resolved:=case when src.a_score>src.b_score then src.a_entry_id else src.b_entry_id end;
        else resolved:=case when src.a_score>src.b_score then src.b_entry_id else src.a_entry_id end;end if;
      elsif src.status='void' and src.source_outcome='winner' then resolved:=src.bye_winner_entry_id;end if;
      if src.target_slot='a' then a:=resolved;a_done:=src.status in ('final','void');
      else b:=resolved;b_done:=src.status in ('final','void');end if;
      if m.conditional_reset and (src.status='void' or (src.status='final' and src.a_score>src.b_score)) then skip_reset:=true;end if;
    end loop;
    new_status:='pending';resolution:=null;resolved:=null;
    if a_done and b_done then
      if skip_reset then a:=null;b:=null;new_status:='void';resolution:='reset_not_needed';
      elsif a is not null and b is not null then new_status:='ready';
      elsif a is not null or b is not null then new_status:='void';resolution:='bye';resolved:=coalesce(a,b);
      else new_status:='void';resolution:='empty';end if;
    end if;
    if (m.a_entry_id,m.b_entry_id,m.status,m.bracket_resolution,m.bye_winner_entry_id)
      is distinct from (a,b,new_status,resolution,resolved) then
      update public.matches set a_entry_id=a,b_entry_id=b,status=new_status,bracket_resolution=resolution,
        bye_winner_entry_id=resolved,version=version+1
        where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and id=m.id;
      changed:=changed+1;
    end if;
  end loop;
  return changed;
end $$;
revoke all on function app_private.resolve_elimination_slots(public.events,public.tournaments) from public,anon,authenticated;

create function app_private.competition_generate_bracket(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events;t public.tournaments;plan app_private.tournament_seed_plans;generated app_private.tournament_brackets;
  n int;field int:=2; nodes int; id_new uuid;
begin
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into generated from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  if found then return jsonb_build_object('id',generated.id,'match_count',generated.match_count,'changed',false);end if;
  if e.status<>'scheduled' or t.status<>'ready' or t.frozen or t.format not in ('singles','fixed_doubles','blind_draw_doubles') then
    raise exception 'Lock seeds in a scheduled, unfrozen elimination tournament first' using errcode='22023';end if;
  select * into plan from app_private.tournament_seed_plans where organization_id=e.organization_id and event_id=e.id
    and tournament_id=t.id and locked_at is not null;
  if not found then raise exception 'Locked seed plan required' using errcode='22023';end if;
  if exists(select 1 from public.matches where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id) then
    raise exception 'Existing matches prevent bracket generation' using errcode='22023';end if;
  select count(*) into n from public.tournament_entries where organization_id=e.organization_id and event_id=e.id
    and tournament_id=t.id and status<>'withdrawn';
  if n not between 2 and 128 or n<>jsonb_array_length(plan.seed_entries) or exists(select 1 from public.tournament_entries
      where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn'
        and (status<>'checked_in' or seed is null or seed not between 1 and n)) then
    raise exception 'Checked-in, contiguous locked seeds are required' using errcode='22023';end if;
  while field<n loop field:=field*2;end loop;
  -- All nodes are created first. Match numbering follows the preferred upper/lower waves,
  -- which is also topological for the sibling crossover graph.
  insert into public.matches(organization_id,event_id,tournament_id,match_number,bracket_side,bracket_round,bracket_slot,conditional_reset,a_entry_id,b_entry_id)
  select e.organization_id,e.id,t.id,
    row_number() over(order by case when g.side='W' then case when g.round_no=1 then 0 else g.round_no*3-4 end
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
revoke all on function app_private.competition_generate_bracket(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_generate_bracket(uuid,uuid) to authenticated;
create function public.competition_generate_bracket(p_event uuid,p_tournament uuid)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.competition_generate_bracket(p_event,p_tournament) $$;
revoke all on function public.competition_generate_bracket(uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_generate_bracket(uuid,uuid) to authenticated;

-- Manager-specific read; no identity/account fields beyond tournament entry display names.
create function app_private.competition_bracket(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events;t public.tournaments;g app_private.tournament_brackets; rows jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  select * into g from app_private.tournament_brackets where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
  if not found then return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'generated',false,'matches','[]'::jsonb);end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'matchNumber',m.match_number,'side',m.bracket_side,'round',m.bracket_round,
    'slot',m.bracket_slot,'status',m.status,'resolution',m.bracket_resolution,'conditionalReset',m.conditional_reset,
    'a',a.display_name,'b',b.display_name,'scoreA',m.a_score,'scoreB',m.b_score,
    'sourceA',case when sa.id is not null then jsonb_build_object('id',sa.id,'matchNumber',sa.match_number,'outcome',da.source_outcome) end,
    'sourceB',case when sb.id is not null then jsonb_build_object('id',sb.id,'matchNumber',sb.match_number,'outcome',db.source_outcome) end)
    order by m.match_number),'[]'::jsonb) into rows
  from public.matches m
  left join public.tournament_entries a on a.organization_id=m.organization_id and a.event_id=m.event_id and a.tournament_id=m.tournament_id and a.id=m.a_entry_id
  left join public.tournament_entries b on b.organization_id=m.organization_id and b.event_id=m.event_id and b.tournament_id=m.tournament_id and b.id=m.b_entry_id
  left join app_private.bracket_match_sources da on da.organization_id=m.organization_id and da.event_id=m.event_id and da.tournament_id=m.tournament_id and da.target_match_id=m.id and da.target_slot='a'
  left join app_private.bracket_match_sources db on db.organization_id=m.organization_id and db.event_id=m.event_id and db.tournament_id=m.tournament_id and db.target_match_id=m.id and db.target_slot='b'
  left join public.matches sa on sa.organization_id=da.organization_id and sa.event_id=da.event_id and sa.tournament_id=da.tournament_id and sa.id=da.source_match_id
  left join public.matches sb on sb.organization_id=db.organization_id and sb.event_id=db.event_id and sb.tournament_id=db.tournament_id and sb.id=db.source_match_id
  where m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.bracket_side is not null;
  return jsonb_build_object('event_name',e.name,'tournament_name',t.name,'generated',true,'field_size',g.field_size,
    'competitor_count',g.competitor_count,'elimination',g.elimination,'match_count',g.match_count,'algorithm',g.algorithm_version,'matches',rows);
end $$;
revoke all on function app_private.competition_bracket(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_bracket(uuid,uuid) to authenticated;
create function public.competition_bracket(p_event uuid,p_tournament uuid)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.competition_bracket(p_event,p_tournament) $$;
revoke all on function public.competition_bracket(uuid,uuid) from public,anon,authenticated;
grant execute on function public.competition_bracket(uuid,uuid) to authenticated;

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
      and event_id=e.id and tournament_id=p_tournament and status<>'withdrawn'));
  if p_tournament is not null and not p_roster then
    result:=result||jsonb_build_object('bracket_generated',exists(select 1 from app_private.tournament_brackets g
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
