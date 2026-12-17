-- Manual seeding reorders a reviewed seed plan, never accepts new team members from a client.
alter table app_private.tournament_seed_plans drop constraint tournament_seed_plans_seeding_method_check;
alter table app_private.tournament_seed_plans add constraint tournament_seed_plans_seeding_method_check
  check(seeding_method in ('random','csr','ppr','manual'));

create or replace function app_private.competition_seed_write(p_event uuid,p_tournament uuid,p_command text,p_plan uuid)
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
  if t.format not in ('singles','fixed_doubles','blind_draw_doubles') or t.seeding_method not in ('random','csr','ppr','manual') then
    raise exception 'This preparation supports random, CSR, PPR or manual seeds for singles, fixed doubles and blind draw only' using errcode='22023';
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
        select *,row_number() over(order by case when t.seeding_method in ('csr','ppr') then metric end desc nulls last,case when t.seeding_method='manual' then display_name end,case when t.seeding_method<>'manual' then random() end,pair_id) as seed
        from paired
      )
      select jsonb_agg(jsonb_build_object('entry_id',null,'members',members,
        'display_name',display_name,'solo',jsonb_array_length(members)=1,'seed',seed) order by seed) into entries from seeded;
    else
      with seeded as (
        select r,row_number() over(order by case when t.seeding_method in ('csr','ppr') then (r->>'metric')::numeric end desc nulls last,case when t.seeding_method='manual' then r->>'display_name' end,case when t.seeding_method<>'manual' then random() end,r->>'entry_id') seed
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

-- Reorder by the old seed positions, in desired new-seed order. Membership is immutable.
create function app_private.competition_seed_reorder(p_event uuid,p_tournament uuid,p_plan uuid,p_order integer[])
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare e public.events; t public.tournaments; plan app_private.tournament_seed_plans;
  roster jsonb; entries jsonb; n int; id_new uuid;
begin
  if p_plan is null or p_order is null or cardinality(p_order) not between 2 and 128 or array_ndims(p_order)<>1 then
    raise exception 'Submit a complete manual seed order' using errcode='22023';
  end if;
  select * into e from public.events where id=p_event for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501'; end if;
  if t.format not in ('singles','fixed_doubles','blind_draw_doubles') or t.seeding_method<>'manual' or t.status<>'registration' then
    raise exception 'Manual seeding requires a checked-in, unlocked elimination tournament' using errcode='22023';
  end if;
  perform app_private.assert_private_registration(e,t);
  select * into plan from app_private.tournament_seed_plans
    where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id order by revision desc limit 1 for update;
  roster:=app_private.seed_source_roster(e,t);
  if plan.id is distinct from p_plan or plan.locked_at is not null or plan.tournament_revision<>t.revision
     or plan.seeding_method<>'manual' or plan.source_roster is distinct from roster then
    raise exception 'Manual seed preview is stale. Prepare a new plan.' using errcode='40001';
  end if;
  n:=jsonb_array_length(plan.seed_entries);
  if cardinality(p_order)<>n or (select array_agg(i order by i) from unnest(p_order) i)
     is distinct from (select array_agg(i order by i) from generate_series(1,n) i) then
    raise exception 'Use every seed exactly once, from 1 through the number of entries' using errcode='22023';
  end if;
  select jsonb_agg((plan.seed_entries->(ord.old_seed-1))||jsonb_build_object('seed',ord.new_seed) order by ord.new_seed)
  into entries from unnest(p_order) with ordinality ord(old_seed,new_seed);
  if entries=plan.seed_entries then
    return jsonb_build_object('id',plan.id,'status','prepared','changed',false);
  end if;
  insert into app_private.tournament_seed_plans(organization_id,event_id,tournament_id,tournament_revision,seeding_method,
    source_roster,seed_entries,prepared_by)
  values(e.organization_id,e.id,t.id,t.revision,'manual',roster,entries,(select auth.uid())) returning id into id_new;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
  values((select auth.uid()),'competition_seeds_reordered',e.organization_id,
    jsonb_build_object('event_id',e.id,'tournament_id',t.id,'previous_plan_id',plan.id,'plan_id',id_new,'order',to_jsonb(p_order)));
  return jsonb_build_object('id',id_new,'status','prepared','changed',true);
end $$;
revoke all on function app_private.competition_seed_reorder(uuid,uuid,uuid,integer[]) from public,anon,authenticated;
grant execute on function app_private.competition_seed_reorder(uuid,uuid,uuid,integer[]) to authenticated;
create function public.competition_seed_reorder(p_event uuid,p_tournament uuid,p_plan uuid,p_order integer[])
returns jsonb language sql volatile security invoker set search_path=''
as $$ select app_private.competition_seed_reorder(p_event,p_tournament,p_plan,p_order) $$;
revoke all on function public.competition_seed_reorder(uuid,uuid,uuid,integer[]) from public,anon,authenticated;
grant execute on function public.competition_seed_reorder(uuid,uuid,uuid,integer[]) to authenticated;
