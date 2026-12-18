-- Keep event lifecycle status unchanged: a scheduled event may host live,
-- completed and still-registering children at the same time. The operational
-- status is an authoritative read model, not an event-state transition.
create function app_private.event_operational_status(e public.events)
returns text language sql stable security invoker set search_path=''
as $$
  select case
    when e.status='scheduled' and (
      exists(select 1 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id
        and t.status in ('live','completed'))
      or exists(select 1 from public.matches m where m.organization_id=e.organization_id and m.event_id=e.id and m.status='live')
    ) then 'live'
    else e.status
  end
$$;
revoke all on function app_private.event_operational_status(public.events) from public,anon,authenticated;

-- The same authoritative close gate is used by the detail read and the locked
-- transition. A paginated tournament list cannot decide whether close is safe.
create function app_private.event_close_ready(e public.events)
returns boolean language sql stable security invoker set search_path=''
as $$
  select e.status in ('scheduled','live')
    and exists(select 1 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status='completed')
    and not exists(select 1 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status not in('completed','cancelled'))
    and not exists(select 1 from app_private.competition_repair_cases r where r.organization_id=e.organization_id and r.event_id=e.id and r.status='pending')
    and not exists(select 1 from public.matches m where m.organization_id=e.organization_id and m.event_id=e.id and m.status in('ready','live','pending'))
$$;
revoke all on function app_private.event_close_ready(public.events) from public,anon,authenticated;


create or replace function app_private.director_operations(p_section text,p_status text,p_search text,p_sort text,p_offset integer,p_director uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  actor uuid := (select auth.uid());
  search text := lower(left(coalesce(p_search,''),80));
  off integer := least(100000,greatest(0,coalesce(p_offset,0)));
  result jsonb;
  subject uuid;
  identity_row jsonb;
begin
  if not app_private.confirmed_workspace_actor() or not exists (
     select 1 from app_private.director_appointments where user_id=actor and revoked_at is null
  ) or app_private.is_platform_admin() then
    raise exception 'Director access required' using errcode='42501';
  end if;
  if p_section not in ('overview','approvals','directory','competition','profile') then
    raise exception 'Invalid section' using errcode='22023';
  end if;
  if p_section='profile' then
    select d.user_id,jsonb_build_object('id',d.id,'display_name',p.display_name,'city',case when app_private.can_read_player_city(p.id,p.state) then p.city end,'state',p.state,
      'role',d.role,'state_code',d.state_code,'granted_at',d.granted_at)
    into subject,identity_row
    from app_private.director_appointments d join public.profiles p on p.id=d.user_id
    join auth.users u on u.id=d.user_id
    where d.id=p_director and d.revoked_at is null and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=now())
      and app_private.can_view_director(d.user_id,d.role,d.state_code);
    if subject is null then raise exception 'Director profile unavailable' using errcode='42501'; end if;
  end if;
  with visible_directors as (
    select d.id,d.role,d.state_code,p.display_name,case when app_private.can_read_player_city(p.id,p.state) then p.city end as city,p.state,d.granted_at
    from app_private.director_appointments d join public.profiles p on p.id=d.user_id
    join auth.users u on u.id=d.user_id
    where d.revoked_at is null and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=now())
      and app_private.can_view_director(d.user_id,d.role,d.state_code)
  ), visible_approvals as (
    select a.id,a.requested_role,a.state_code,a.status,a.created_at,a.reviewed_at,
      p.display_name as applicant_name, reviewer.display_name as reviewer_name
    from public.director_applications a join public.profiles p on p.id=a.applicant_user_id
    left join public.profiles reviewer on reviewer.id=a.reviewed_by
    where a.applicant_user_id<>actor and app_private.can_review_director_request(a.requested_role,a.state_code)
  ), visible_events as (
    select e.id,e.name,e.venue,e.city,e.state,e.starts_at,e.time_zone,e.event_tier,app_private.event_operational_status(e) as status,e.status as lifecycle_status,o.name as organization,
      exists(select 1 from public.organization_memberships m where m.organization_id=e.organization_id
        and m.user_id=actor and m.status='active' and m.role in ('owner','director')) as managed
    from public.events e join public.organizations o on o.id=e.organization_id
    where exists(select 1 from app_private.director_appointments d where d.user_id=actor and d.revoked_at is null
      and (d.role='national' or (d.state_code=e.state and (d.role='state' or exists(
        select 1 from public.organization_memberships m where m.organization_id=e.organization_id
         and m.user_id=actor and m.status='active' and m.role in ('owner','director'))))))
    and (subject is null or exists(select 1 from app_private.authorization_audit audit
      where audit.actor_user_id=subject and audit.action='league_event_draft_created'
        and audit.organization_id=e.organization_id and audit.details->>'event_id'=e.id::text))
  ), director_page as (
    select * from visible_directors where (p_section='overview' or p_status='all' or role=p_status)
      and (p_section<>'directory' or strpos(lower(concat_ws(' ',display_name,city,state_code,state)),search)>0)
    order by case role when 'national' then 0 when 'state' then 1 else 2 end,display_name,id
    limit 25 offset case when p_section='directory' then off else 0 end
  ), approval_page as (
    select * from visible_approvals where (case when p_section='overview' then status='pending'
      else p_status='all' or status=p_status end)
      and (p_section<>'approvals' or strpos(lower(concat_ws(' ',applicant_name,state_code,requested_role,reviewer_name)),search)>0)
    order by case when p_sort='oldest' then created_at end asc,
      case when p_sort='reviewed' then reviewed_at end desc nulls last,created_at desc,id
    limit 25 offset case when p_section='approvals' then off else 0 end
  ), event_page as (
    select * from visible_events where (p_section='overview' or p_status='all' or (p_status='managed' and managed) or status=p_status)
      and (p_section not in ('competition','profile') or strpos(lower(concat_ws(' ',name,venue,city,state,organization)),search)>0)
    order by case status when 'live' then 0 when 'scheduled' then 1 else 2 end, starts_at desc,id
    limit 25 offset case when p_section in ('competition','profile') then off else 0 end
  )
  select jsonb_build_object(
    'counts',jsonb_build_object(
      'directors',(select count(*) from visible_directors),
      'pending',(select count(*) from visible_approvals where status='pending'),
      'approved',(select count(*) from visible_approvals where status='approved'),
      'rejected',(select count(*) from visible_approvals where status='rejected'),
      'events',(select count(*) from visible_events),
      'live',(select count(*) from visible_events where status='live'),
      'drafts',(select count(*) from visible_events where status='draft'),
      'managed',(select count(*) from visible_events where managed),
      'scheduled',(select count(*) from visible_events where status='scheduled'),
      'completed',(select count(*) from visible_events where status='completed')),
    'profile',identity_row,
    'directors',coalesce((select jsonb_agg(to_jsonb(d)) from director_page d),'[]'::jsonb),
    'applications',coalesce((select jsonb_agg(to_jsonb(a)) from approval_page a),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object(
      'tournament_count',(select count(*) from public.tournaments t where t.event_id=e.id),
      'participant_count',(select count(*) from public.event_participants p where p.event_id=e.id),
      'participants',case when p_section='profile' then coalesce((select jsonb_agg(to_jsonb(p)) from (select display_name from public.event_participants where event_id=e.id order by display_name,id limit 10) p),'[]'::jsonb) else '[]'::jsonb end,
      'tournaments',coalesce((select jsonb_agg(to_jsonb(t)) from (
        select name,format,status from public.tournaments where event_id=e.id order by created_at,id limit 10
      ) t),'[]'::jsonb)
    )) from event_page e),'[]'::jsonb)
  ) into result;
  return result;
end $$;

create or replace function app_private.competition_event_detail(p_event uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events; result jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Event is not available to manage' using errcode='42501';
  end if;
  select jsonb_build_object('event',to_jsonb(e)||jsonb_build_object('operational_status',app_private.event_operational_status(e)),'can_close',app_private.event_close_ready(e),
    'tournament_count',(select count(*) from public.tournaments t where t.event_id=e.id),
    'board_count',(select count(*) from public.event_boards b where b.event_id=e.id),
    'participant_count',(select count(*) from public.event_participants p where p.event_id=e.id),
    'tournaments',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select * from public.tournaments where event_id=e.id order by created_at,id
      limit 25 offset least(100000,greatest(0,coalesce(p_offset,0)))
    ) t),'[]'::jsonb),
    'audit',coalesce((select jsonb_agg(to_jsonb(a)) from (
      select audit.action,audit.occurred_at,p.display_name as actor,
        audit.details->>'reason' as reason,audit.details->>'tournament_id' as tournament_id
      from app_private.authorization_audit audit left join public.profiles p on p.id=audit.actor_user_id
      where audit.details->>'event_id'=e.id::text
        and (audit.action like 'competition_%' or audit.action='league_event_draft_created')
      order by audit.occurred_at desc,audit.id desc limit 20
    ) a),'[]'::jsonb)) into result;
  return result;
end $$;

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

  result:=jsonb_build_object('event',to_jsonb(e)||jsonb_build_object('operational_status',app_private.event_operational_status(e)),'tournament',case when p_tournament is not null then to_jsonb(t) end,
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
        select ep.id,ep.display_name,ep.profile_id is not null as has_profile,case when app_private.can_read_player_city(pr.id,pr.state,e.organization_id) then pr.city end as city,pr.state,r.status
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
          'city',case when app_private.can_read_player_city(pr.id,pr.state,e.organization_id) then pr.city end,'state',pr.state) order by m.slot)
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
        case when app_private.can_read_player_city(pr.id,pr.state,e.organization_id) then pr.city end as city,pr.state,x.display_name as entry_name,x.status,x.seed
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

create or replace function app_private.competition_board_floor(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;boards jsonb;recent jsonb;queue jsonb;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Event unavailable' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'label',b.label,'number',b.board_number,'enabled',b.enabled,
 'pairing_pending',s.claimed_at is null and s.pairing_expires_at>now(),'paired',s.claimed_at is not null and s.expires_at>now(),
 'last_seen_at',s.last_seen_at,'battery_percent',s.battery_percent,'charging',s.charging,'battery_supported',s.battery_supported,
 'match',case when m.id is not null then app_private.live_match_snapshot(m) end) order by b.board_number),'[]') into boards
 from public.event_boards b left join app_private.board_sessions s on s.organization_id=b.organization_id and s.event_id=b.event_id and s.board_id=b.id and s.revoked_at is null
 left join public.matches m on m.organization_id=b.organization_id and m.event_id=b.event_id and m.board_id=b.id
 where b.organization_id=e.organization_id and b.event_id=e.id;
 with q as materialized(select * from app_private.competition_queue_rows(e.organization_id,e.id)),
 q_counts as (select tournament_id,count(*) filter(where hold_code is null) ready_count,count(*) filter(where hold_code is not null) held_count from q group by tournament_id),
 m_counts as (select tournament_id,count(*) filter(where status='live') active_count,
  count(*) filter(where status='pending') pending_count,count(*) filter(where status='final') completed_count,
  max(last_assigned_at) last_dispatch
  from public.matches where organization_id=e.organization_id and event_id=e.id group by tournament_id),
 eligible as (select * from q where hold_code is null order by queue_rank limit 256),
 held as (select * from q where hold_code is not null order by queue_rank limit 128)
 select jsonb_build_object(
 'queue_policy','ucl-event-fair-wave-v1',
 'ready_count',(select count(*) from q where hold_code is null),
 'held_count',(select count(*) from q where hold_code is not null),
 'ready',coalesce((select jsonb_agg(app_private.live_match_snapshot(m)||jsonb_build_object('queue_rank',x.queue_rank,'ready_since',x.ready_at,'resuming',x.resuming) order by x.queue_rank)
  from eligible x join public.matches m on m.organization_id=e.organization_id and m.event_id=e.id and m.id=x.match_id),'[]'),
 'held',coalesce((select jsonb_agg(app_private.live_match_snapshot(m)||jsonb_build_object('hold_code',x.hold_code,'busy_boards',to_jsonb(x.busy_boards),'ready_since',x.ready_at,'resuming',x.resuming) order by x.queue_rank)
  from held x join public.matches m on m.organization_id=e.organization_id and m.event_id=e.id and m.id=x.match_id),'[]'),
 'tournament_queue',coalesce((select jsonb_agg(to_jsonb(x) order by x.name,x.id) from (
  select t.id,t.name,t.status,t.frozen,coalesce(qc.ready_count,0) ready_count,coalesce(qc.held_count,0) held_count,
  coalesce(mc.active_count,0) active_count,coalesce(mc.pending_count,0) pending_count,coalesce(mc.completed_count,0) completed_count,mc.last_dispatch
  from public.tournaments t left join q_counts qc on qc.tournament_id=t.id left join m_counts mc on mc.tournament_id=t.id
  where t.organization_id=e.organization_id and t.event_id=e.id and t.status<>'draft'
  order by t.name,t.id limit 128)x),'[]'),
 'tournament_queue_count',(select count(*) from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.status<>'draft')
 ) into queue;
 select coalesce(jsonb_agg(x.snapshot),'[]') into recent from (
 select app_private.live_match_snapshot(m) snapshot from public.matches m
 join lateral(select max(r.recorded_at) last_at from public.match_rounds r where r.organization_id=m.organization_id and r.event_id=m.event_id and r.tournament_id=m.tournament_id and r.match_id=m.id) z on z.last_at is not null
 where m.organization_id=e.organization_id and m.event_id=e.id and m.status='final' order by z.last_at desc limit 20)x;
 return jsonb_build_object('recent',recent,'event_name',e.name,'event_status',e.status,'operational_status',app_private.event_operational_status(e),'boards',boards)||queue;
end $$;

create or replace function app_private.competition_event_lifecycle(p_event uuid,p_revision bigint,p_command text,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events; before_row jsonb;
begin
 if p_command is null or p_command not in('close','reopen') or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
  raise exception 'Valid event action and reason required' using errcode='22023';end if;
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Event unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if e.revision is distinct from p_revision then raise exception 'Event changed; refresh' using errcode='40001';end if;
 before_row:=jsonb_build_object('status',e.status,'revision',e.revision);
 if p_command='close' then
  if not app_private.event_close_ready(e) then
    raise exception 'Complete or cancel all tournaments and resolve pending repairs before closing' using errcode='22023';end if;
  update public.events set status='completed',revision=revision+1 where id=e.id returning * into e;
  update app_private.board_sessions set revoked_at=now() where organization_id=e.organization_id and event_id=e.id and revoked_at is null;
 else
  if e.status<>'completed' then raise exception 'Only a completed event may be reopened for corrections' using errcode='22023';end if;
  -- Live, not scheduled: never reopen registration or seed edits; child tournaments remain locked.
  update public.events set status='live',revision=revision+1 where id=e.id returning * into e;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details) values((select auth.uid()),'competition_event_'||p_command,e.organization_id,
 jsonb_build_object('event_id',e.id,'reason',btrim(p_reason),'before',before_row,'after',jsonb_build_object('status',e.status,'revision',e.revision)));
 return jsonb_build_object('changed',true,'status',e.status,'revision',e.revision);
end $$;
