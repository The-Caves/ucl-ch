-- Checked-in seed preparation and confirmation for non-swap elimination formats.
-- Preparation does not create matches, change registration status, or assign boards.
create table app_private.tournament_seed_plans (
  id uuid primary key default gen_random_uuid(),
  revision bigint generated always as identity unique,
  organization_id uuid not null,event_id uuid not null,tournament_id uuid not null,
  tournament_revision bigint not null,
  seeding_method text not null check(seeding_method in ('random','csr','ppr')),
  source_roster jsonb not null check(jsonb_typeof(source_roster)='array'),
  seed_entries jsonb not null check(jsonb_typeof(seed_entries)='array'),
  prepared_by uuid not null references public.profiles(id),
  prepared_at timestamptz not null default now(),
  locked_by uuid references public.profiles(id),
  locked_at timestamptz,
  foreign key (organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
  check ((locked_at is null)=(locked_by is null))
);
alter table app_private.tournament_seed_plans enable row level security;
revoke all on app_private.tournament_seed_plans from public,anon,authenticated;
create index tournament_seed_plans_current_idx on app_private.tournament_seed_plans(organization_id,event_id,tournament_id,revision desc);
create index tournament_seed_plans_prepared_by_idx on app_private.tournament_seed_plans(prepared_by);
create index tournament_seed_plans_locked_by_idx on app_private.tournament_seed_plans(locked_by);
create unique index tournament_seed_plans_one_locked_idx on app_private.tournament_seed_plans(organization_id,event_id,tournament_id) where locked_at is not null;

-- Stable roster fingerprint. Ratings are consulted only for the chosen official rating method;
-- historical eligibility decisions are honored for the reserved spot, independent of later changes.
create function app_private.seed_source_roster(e public.events,t public.tournaments)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare roster jsonb;
begin
  if t.format='blind_draw_doubles' then
    select coalesce(jsonb_agg(jsonb_build_object('entry_id',null,'members',jsonb_build_array(ep.id),
      'display_name',ep.display_name,'status',r.status,'rating_versions',jsonb_build_array(case when t.seeding_method in ('csr','ppr') then s.id end),
      'metric',case when s.completed_games>=10 and t.seeding_method='csr' then s.csr::numeric
                    when s.completed_games>=10 and s.recorded_rounds>0 and t.seeding_method='ppr' then s.ppr end,
      'eligible',not app_private.rating_restricted(t) or exists(select 1 from app_private.registration_rating_decisions d
        where d.organization_id=r.organization_id and d.event_id=r.event_id and d.tournament_id=r.tournament_id and d.participant_id=r.participant_id)
    ) order by ep.id),'[]'::jsonb) into roster
    from app_private.tournament_player_registrations r
    join public.event_participants ep on ep.organization_id=r.organization_id and ep.event_id=r.event_id and ep.id=r.participant_id
    left join lateral app_private.current_player_rating(ep.profile_id,t.format) s on t.seeding_method in ('csr','ppr')
    where r.organization_id=e.organization_id and r.event_id=e.id and r.tournament_id=t.id and r.status<>'withdrawn';
  else
    select coalesce(jsonb_agg(jsonb_build_object('entry_id',entry_id,'members',members,
      'display_name',display_name,'status',status,'rating_versions',rating_versions,'metric',metric,'eligible',eligible)
      order by entry_id),'[]'::jsonb) into roster
    from (
      select x.id entry_id,x.display_name,x.status,
        coalesce(jsonb_agg(ep.id order by m.slot) filter(where ep.id is not null),'[]'::jsonb) members,
        coalesce(jsonb_agg(case when t.seeding_method in ('csr','ppr') then s.id end order by m.slot) filter(where ep.id is not null),'[]'::jsonb) rating_versions,
        case when t.seeding_method='csr' and count(ep.id)=count(s.csr) filter(where s.completed_games>=10)
               then avg(s.csr) filter(where s.completed_games>=10)
             when t.seeding_method='ppr' and count(ep.id)=count(s.ppr) filter(where s.completed_games>=10 and s.recorded_rounds>0)
               then avg(s.ppr) filter(where s.completed_games>=10 and s.recorded_rounds>0) end metric,
        (not app_private.rating_restricted(t) or coalesce(bool_and(exists(select 1 from app_private.registration_rating_decisions d
           where d.organization_id=e.organization_id and d.event_id=e.id and d.tournament_id=t.id and d.participant_id=ep.id)),false)) eligible
      from public.tournament_entries x
      left join public.entry_members m on m.organization_id=x.organization_id and m.event_id=x.event_id and m.tournament_id=x.tournament_id and m.entry_id=x.id and m.active
      left join public.event_participants ep on ep.organization_id=m.organization_id and ep.event_id=m.event_id and ep.id=m.participant_id
      left join lateral app_private.current_player_rating(ep.profile_id,t.format) s on t.seeding_method in ('csr','ppr')
      where x.organization_id=e.organization_id and x.event_id=e.id and x.tournament_id=t.id and x.status<>'withdrawn'
      group by x.id,x.display_name,x.status
    ) entrants;
  end if;
  return roster;
end $$;
revoke all on function app_private.seed_source_roster(public.events,public.tournaments) from public,anon,authenticated;

-- Server generates and persists the random draw; the client cannot submit seed assignments.
create function app_private.competition_seed_write(p_event uuid,p_tournament uuid,p_command text,p_plan uuid)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; plan app_private.tournament_seed_plans;
  roster jsonb; entries jsonb; row jsonb; member jsonb; entry_id uuid; slot_number int;
  n int; max_people int; plan_id uuid;
begin
  if p_command is null or p_command not in ('prepare','lock') or (p_command='prepare' and p_plan is not null)
     or (p_command='lock' and p_plan is null) then
    raise exception 'Invalid seed command' using errcode='22023';
  end if;
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  select * into plan from app_private.tournament_seed_plans
    where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id order by revision desc limit 1 for update;
  if p_command='lock' and plan.id=p_plan and plan.locked_at is not null then
    return jsonb_build_object('id',plan.id,'status','locked','changed',false);
  end if;
  if t.format not in ('singles','fixed_doubles','blind_draw_doubles') or t.seeding_method not in ('random','csr','ppr') then
    raise exception 'This preparation supports random, CSR or PPR seeds for singles, fixed doubles and blind draw only' using errcode='22023';
  end if;
  perform app_private.assert_private_registration(e,t);
  if t.status<>'registration' then raise exception 'Register and check in competitors first' using errcode='22023'; end if;

  -- Prelaunch bounds are intentional for staging. No fabricated ghost player or scores.
  max_people:=case when t.format='blind_draw_doubles' then 256 else 128 end;
  if t.format='blind_draw_doubles' then
    select count(*) into n from app_private.tournament_player_registrations
    where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id and status<>'withdrawn';
    if n<3 or n>max_people then raise exception 'Blind draw requires 3–256 active players (2–128 teams)' using errcode='22023'; end if;
  else
    select count(*) into n from public.tournament_entries where organization_id=e.organization_id and event_id=e.id
      and tournament_id=t.id and status<>'withdrawn';
    if n<2 or n>max_people then raise exception 'Seeding requires 2–128 active entries' using errcode='22023'; end if;
  end if;
  roster:=app_private.seed_source_roster(e,t);
  if jsonb_array_length(roster)<>n or exists(select 1 from jsonb_array_elements(roster) r where r->>'status'<>'checked_in') then
    raise exception 'Check in or withdraw every active competitor before seed preparation' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(roster) r
     where jsonb_array_length(r->'members')<>case when t.format='fixed_doubles' then 2 else 1 end
        or coalesce((r->>'eligible')::boolean,false)=false
        or (t.seeding_method in ('csr','ppr') and (r->>'metric') is null)) then
    raise exception 'A roster member is missing or does not have the required verified rating or eligibility decision' using errcode='22023';
  end if;

  if p_command='prepare' then
    -- Preparing again yields a new auditable draft. The former plan cannot be locked.
    if t.format='blind_draw_doubles' then
      with shuffled as (
        select r,row_number() over(order by random(),r->'members'->>0) as position
          from jsonb_array_elements(roster) r
      ), paired as (
        select (position-1)/2 as pair_id,
          string_agg(left(r->>'display_name',78),' / ' order by position) as display_name,
          jsonb_agg(r->'members'->0 order by position) as members,
          avg((r->>'metric')::numeric) as metric
        from shuffled group by (position-1)/2
      ), seeded as (
        select *,row_number() over(order by case when t.seeding_method in ('csr','ppr') then metric end desc nulls last,random(),pair_id) as seed
        from paired
      )
      select jsonb_agg(jsonb_build_object('entry_id',null,'members',members,
        'display_name',display_name,'solo',jsonb_array_length(members)=1,'seed',seed) order by seed) into entries from seeded;
    else
      with seeded as (
        select r,row_number() over(order by case when t.seeding_method in ('csr','ppr') then (r->>'metric')::numeric end desc nulls last,random(),r->>'entry_id') seed
          from jsonb_array_elements(roster) r
      )
      select jsonb_agg(jsonb_build_object('entry_id',r->'entry_id','members',r->'members',
        'display_name',r->'display_name','solo',false,'seed',seed) order by seed) into entries from seeded;
    end if;
    insert into app_private.tournament_seed_plans(organization_id,event_id,tournament_id,tournament_revision,seeding_method,
      source_roster,seed_entries,prepared_by)
    values(e.organization_id,e.id,t.id,t.revision,t.seeding_method,roster,entries,(select auth.uid())) returning id into plan_id;
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_seeds_prepared',e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'plan_id',plan_id,'method',t.seeding_method,'entry_count',jsonb_array_length(entries)));
    return jsonb_build_object('id',plan_id,'status','prepared','changed',true);
  end if;

  if plan.id is distinct from p_plan or plan.locked_at is not null or plan.tournament_revision<>t.revision
     or plan.seeding_method<>t.seeding_method or plan.source_roster is distinct from roster then
    raise exception 'Seed preview is stale. Prepare a new plan after roster or rating changes.' using errcode='40001';
  end if;
  for row in select value from jsonb_array_elements(plan.seed_entries) loop
    if t.format='blind_draw_doubles' then
      insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name,status,seed)
        values(e.organization_id,e.id,t.id,row->>'display_name','checked_in',(row->>'seed')::int) returning id into entry_id;
      slot_number:=0;
      for member in select value from jsonb_array_elements(row->'members') loop
        slot_number:=slot_number+1;
        insert into public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id,slot)
          values(e.organization_id,e.id,t.id,entry_id,(member#>>'{}')::uuid,slot_number);
      end loop;
    else
      update public.tournament_entries set seed=(row->>'seed')::int where organization_id=e.organization_id
        and event_id=e.id and tournament_id=t.id and id=(row->>'entry_id')::uuid and status='checked_in';
      if not found then raise exception 'Seed entry changed' using errcode='40001'; end if;
    end if;
  end loop;
  update app_private.tournament_seed_plans set locked_at=now(),locked_by=(select auth.uid()) where id=plan.id;
  update public.tournaments set status='ready',revision=revision+1 where id=t.id;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_seeds_locked',e.organization_id,
      jsonb_build_object('event_id',e.id,'tournament_id',t.id,'plan_id',plan.id,'method',t.seeding_method,
      'entry_count',jsonb_array_length(plan.seed_entries)));
  return jsonb_build_object('id',plan.id,'status','locked','changed',true);
end $$;
revoke all on function app_private.competition_seed_write(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_seed_write(uuid,uuid,text,uuid) to authenticated;
create function public.competition_seed_write(p_event uuid,p_tournament uuid,p_command text,p_plan uuid)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.competition_seed_write(p_event,p_tournament,p_command,p_plan) $$;
revoke all on function public.competition_seed_write(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.competition_seed_write(uuid,uuid,text,uuid) to authenticated;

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
