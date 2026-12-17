-- Competition setup pages: reusable organization-scoped locations and audited configuration.
create table public.venues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (char_length(trim(name)) between 1 and 160),
  street_address text not null check (char_length(trim(street_address)) between 3 and 200),
  city text not null check (char_length(trim(city)) between 1 and 100),
  state text not null check (state ~ '^[A-Z]{2}$'),
  postal_code text not null check (postal_code ~ '^[0-9]{5}(-[0-9]{4})?$'),
  time_zone text not null check (time_zone in ('UTC','America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','America/Adak','Pacific/Honolulu','America/Indiana/Indianapolis')),
  created_at timestamptz not null default now(),
  unique (organization_id,id),
  unique (organization_id,name,street_address,city,state,postal_code,time_zone)
);
alter table public.venues enable row level security;
revoke all on public.venues from public,anon,authenticated;
alter table public.events
  add column venue_id uuid,
  add column door_fee_cents integer check (door_fee_cents between 0 and 1000000),
  add constraint events_saved_venue_fk foreign key (organization_id,venue_id) references public.venues(organization_id,id);
create index events_venue_idx on public.events(organization_id,venue_id);
alter table public.tournaments
  add column entry_fee_enabled boolean not null default false,
  add column csr_min integer check (csr_min>=0),
  add column csr_max integer check (csr_max>=0),
  add column ppr_min numeric(4,2) check (ppr_min between 0 and 12),
  add column ppr_max numeric(4,2) check (ppr_max between 0 and 12),
  add column starts_at timestamptz check (isfinite(starts_at)),
  add column ends_at timestamptz check (isfinite(ends_at)),
  add column registration_opens_at timestamptz check (isfinite(registration_opens_at)),
  add column registration_closes_at timestamptz check (isfinite(registration_closes_at)),
  add constraint tournament_rating_limits check ((csr_min is null or csr_max is null or csr_min<=csr_max) and (ppr_min is null or ppr_max is null or ppr_min<=ppr_max)),
  add constraint tournament_time_order check ((starts_at is null or ends_at is null or ends_at>starts_at) and
    (registration_opens_at is null or registration_closes_at is null or registration_opens_at<=registration_closes_at));
update public.tournaments set entry_fee_enabled=true where entry_fee_cents>0;
alter table public.tournaments add constraint tournament_fee_visibility check (entry_fee_enabled or entry_fee_cents=0);
create index tournament_entries_roster_idx on public.tournament_entries(tournament_id,display_name,id);
create index event_participants_roster_idx on public.event_participants(event_id,display_name,id);

create or replace function app_private.competition_write(p_command text,p_event uuid,p_tournament uuid,p_expected_revision bigint,p_fields jsonb)
returns uuid language plpgsql volatile security definer set search_path=''
as $$
declare
  e public.events; t public.tournaments; v public.venues;
  selected_venue uuid; door_fee integer; entry_fee boolean;
  org uuid; jurisdiction text; tier text; zone text;
  before_row jsonb; after_row jsonb; reason text;
  start_time timestamptz; end_time timestamptz; opens_time timestamptz; closes_time timestamptz;
  name_value text; format_value text; elimination_value text;
begin
  if not app_private.confirmed_workspace_actor() or app_private.is_platform_admin() then
    raise exception 'A confirmed director account is required' using errcode='42501';
  end if;
  if p_command is null or p_command not in ('create_event','edit_event','schedule_event','cancel_event',
      'create_tournament','edit_tournament','cancel_tournament')
      or (p_command in ('create_event','edit_event','schedule_event','cancel_event') and p_tournament is not null)
      or p_event is null or p_fields is null or jsonb_typeof(p_fields)<>'object' or octet_length(p_fields::text)>16000 then
    raise exception 'Invalid competition request' using errcode='22023';
  end if;
  if p_command='create_event' then
    org := (p_fields->>'organization_id')::uuid;
    jurisdiction := p_fields->>'state';
    tier := p_fields->>'event_tier';
    if jurisdiction is null or jurisdiction not in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY') then
      raise exception 'Select a valid state' using errcode='22023';
    end if;
    perform app_private.lock_competition_grants(org,jurisdiction,tier);
    if p_expected_revision is not null then raise exception 'Invalid create revision' using errcode='22023'; end if;
  else
    select * into e from public.events where id=p_event for update;
    if not found then raise exception 'Event unavailable' using errcode='42501'; end if;
    org := e.organization_id; jurisdiction := e.state; tier := e.event_tier;
    perform app_private.lock_competition_grants(org,jurisdiction,tier);
    if p_command='edit_event' then
      tier:=p_fields->>'event_tier';
      perform app_private.lock_competition_grants(org,jurisdiction,tier);
    end if;
    if p_command in ('edit_event','schedule_event','cancel_event') and e.revision is distinct from p_expected_revision then
      raise exception 'Event changed. Refresh before saving.' using errcode='40001';
    end if;
  end if;

  if p_command in ('create_event','edit_event') then
    if p_command='edit_event' and (e.status not in ('draft','scheduled')
      or exists(select 1 from public.tournament_entries where event_id=e.id)
      or exists(select 1 from public.matches where event_id=e.id)) then
      raise exception 'Only draft or scheduled events can be edited' using errcode='22023';
    end if;
    -- New UI sends venue_id even for a manually entered venue. Legacy callers
    -- may omit it; their incomplete historical locations are not promoted.
    if p_fields ? 'venue_id' then
      selected_venue:=nullif(p_fields->>'venue_id','')::uuid;
      if selected_venue is not null then
        select * into v from public.venues where id=selected_venue
          and organization_id=org and state=jurisdiction;
        if not found then raise exception 'Venue does not belong to this organization and state' using errcode='42501'; end if;
        p_fields:=p_fields||jsonb_build_object('venue',v.name,'venue_address',v.street_address,
          'city',v.city,'postal_code',v.postal_code,'time_zone',v.time_zone);
      else
        if char_length(trim(coalesce(p_fields->>'venue_address',''))) not between 3 and 200
          or trim(coalesce(p_fields->>'postal_code','')) !~ '^[0-9]{5}(-[0-9]{4})?$' then
          raise exception 'Enter a complete street address and valid US ZIP code' using errcode='22023';
        end if;
        if coalesce((p_fields->>'save_venue')::boolean,false) then
          insert into public.venues(organization_id,name,street_address,city,state,postal_code,time_zone)
            values(org,trim(p_fields->>'venue'),trim(p_fields->>'venue_address'),trim(p_fields->>'city'),
              jurisdiction,trim(p_fields->>'postal_code'),p_fields->>'time_zone')
          on conflict (organization_id,name,street_address,city,state,postal_code,time_zone)
            do update set name=excluded.name returning id into selected_venue;
        end if;
      end if;
    elsif p_command='edit_event' then
      selected_venue:=e.venue_id;
      if selected_venue is not null and (p_fields->>'venue',p_fields->>'venue_address',p_fields->>'city',p_fields->>'postal_code',p_fields->>'time_zone')
        is distinct from (e.venue,e.venue_address,e.city,e.postal_code,e.time_zone) then
        selected_venue:=null;
      end if;
    end if;
    door_fee:=case when p_fields ? 'door_fee_cents' then nullif(p_fields->>'door_fee_cents','')::integer else e.door_fee_cents end;
    zone:=p_fields->>'time_zone';
    if zone is null or zone not in ('UTC','America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','America/Adak','Pacific/Honolulu','America/Indiana/Indianapolis') then
      raise exception 'Select a supported venue time zone' using errcode='22023';
    end if;
    if tier is null or tier not in ('local','regional','state','open','national') then
      raise exception 'Select an event level' using errcode='22023';
    end if;
    name_value:=trim(p_fields->>'name');
    if char_length(coalesce(name_value,'')) not between 2 and 120
      or char_length(trim(coalesce(p_fields->>'venue',''))) not between 1 and 160
      or char_length(trim(coalesce(p_fields->>'city',''))) not between 1 and 100 then
      raise exception 'Event name, venue and city are required' using errcode='22023';
    end if;
    -- Venue wall-clock dates are converted centrally, not in the director's device zone.
    start_time:=(p_fields->>'starts_local')::timestamp at time zone zone;
    end_time:=nullif(p_fields->>'ends_local','')::timestamp at time zone zone;
    opens_time:=nullif(p_fields->>'registration_opens_local','')::timestamp at time zone zone;
    closes_time:=nullif(p_fields->>'registration_closes_local','')::timestamp at time zone zone;
    if start_time is null or not isfinite(start_time)
       or (start_time at time zone zone)<>(p_fields->>'starts_local')::timestamp
       or (end_time is not null and (end_time at time zone zone)<>(p_fields->>'ends_local')::timestamp)
       or (opens_time is not null and (opens_time at time zone zone)<>(p_fields->>'registration_opens_local')::timestamp)
       or (closes_time is not null and (closes_time at time zone zone)<>(p_fields->>'registration_closes_local')::timestamp) then
      raise exception 'Choose valid venue-local dates (including daylight saving time)' using errcode='22023';
    end if;
    if p_command='create_event' then
      insert into public.events(id,organization_id,name,venue,city,state,starts_at,event_tier,description,venue_address,postal_code,time_zone,
        ends_at,registration_opens_at,registration_closes_at,participant_capacity,venue_id,door_fee_cents)
      values(p_event,org,name_value,trim(p_fields->>'venue'),trim(p_fields->>'city'),jurisdiction,start_time,tier,
        coalesce(p_fields->>'description',''),coalesce(p_fields->>'venue_address',''),coalesce(p_fields->>'postal_code',''),zone,
        end_time,opens_time,closes_time,nullif(p_fields->>'participant_capacity','')::integer,selected_venue,door_fee)
      returning * into e;
    else
      before_row:=to_jsonb(e);
      update public.events set name=name_value,venue=trim(p_fields->>'venue'),city=trim(p_fields->>'city'),
        starts_at=start_time,event_tier=tier,description=coalesce(p_fields->>'description',''),
        venue_address=coalesce(p_fields->>'venue_address',''),postal_code=coalesce(p_fields->>'postal_code',''),time_zone=zone,
        ends_at=end_time,registration_opens_at=opens_time,registration_closes_at=closes_time,
        venue_id=selected_venue,door_fee_cents=door_fee,participant_capacity=nullif(p_fields->>'participant_capacity','')::integer,revision=revision+1
      where id=p_event returning * into e;
    end if;
    if exists(select 1 from public.tournaments x where x.event_id=e.id and x.status<>'cancelled'
      and (x.starts_at<e.starts_at or x.ends_at<=coalesce(x.starts_at,e.starts_at)
        or (e.ends_at is not null and (x.starts_at>e.ends_at or x.ends_at>e.ends_at))
        or x.registration_opens_at>coalesce(x.starts_at,e.starts_at)
        or x.registration_closes_at>coalesce(x.starts_at,e.starts_at))) then
      raise exception 'Event dates conflict with a tournament schedule' using errcode='22023';
    end if;
    after_row:=to_jsonb(e);
  elsif p_command='schedule_event' then
    if e.status<>'draft' or not exists(select 1 from public.tournaments where event_id=e.id and status='draft') then
      raise exception 'A draft event requires at least one draft tournament before scheduling' using errcode='22023';
    end if;
    before_row:=to_jsonb(e);
    update public.events set status='scheduled',revision=revision+1 where id=p_event returning * into e;
    after_row:=to_jsonb(e);
  elsif p_command='cancel_event' then
    reason:=trim(coalesce(p_fields->>'reason',''));
    if e.status not in ('draft','scheduled') or char_length(reason) not between 3 and 1000
      or exists(select 1 from public.tournaments where event_id=e.id and status not in ('draft','cancelled'))
      or exists(select 1 from public.tournament_entries where event_id=e.id)
      or exists(select 1 from public.matches where event_id=e.id) then
      raise exception 'Cancellation requires a reason and an unstarted event without registrations' using errcode='22023';
    end if;
    -- Each child transition has its own audit before cancellation.
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
      select (select auth.uid()),'competition_cancel_tournament',org,jsonb_build_object('event_id',e.id,
        'tournament_id',x.id,'reason',reason,'before',to_jsonb(x),'after',to_jsonb(x)||jsonb_build_object('status','cancelled','revision',x.revision+1))
        from public.tournaments x where event_id=e.id and status='draft';
    update public.tournaments set status='cancelled',revision=revision+1 where event_id=e.id and status='draft';
    before_row:=to_jsonb(e);
    update public.events set status='cancelled',revision=revision+1 where id=p_event returning * into e;
    after_row:=to_jsonb(e);
  else
    if e.status not in ('draft','scheduled') or p_tournament is null then
      raise exception 'Event must be draft or scheduled to configure tournaments' using errcode='22023';
    end if;
    if p_command<>'create_tournament' then
      select * into t from public.tournaments where id=p_tournament and event_id=e.id for update;
      if not found then raise exception 'Tournament unavailable' using errcode='42501'; end if;
      if t.status<>'draft' or t.revision is distinct from p_expected_revision then
        raise exception 'Tournament is no longer editable or changed. Refresh first.' using errcode='40001';
      end if;
      if exists(select 1 from public.tournament_entries where tournament_id=t.id and event_id=e.id)
        or exists(select 1 from public.matches where tournament_id=t.id and event_id=e.id) then
        raise exception 'Tournament already has registrations or matches' using errcode='22023';
      end if;
      before_row:=to_jsonb(t);
    elsif p_expected_revision is not null then raise exception 'Invalid create revision' using errcode='22023';
    end if;
    if p_command='cancel_tournament' then
      reason:=trim(coalesce(p_fields->>'reason',''));
      if char_length(reason) not between 3 and 1000 then raise exception 'Cancellation reason required' using errcode='22023'; end if;
      update public.tournaments set status='cancelled',revision=revision+1 where id=p_tournament returning * into t;
    else
      name_value:=trim(p_fields->>'name'); format_value:=p_fields->>'format'; elimination_value:=p_fields->>'elimination';
      if format_value is null or format_value not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap')
        or elimination_value is null or elimination_value not in ('single','double')
        or char_length(coalesce(name_value,'')) not between 2 and 120 then
        raise exception 'Choose a valid tournament name, format and bracket' using errcode='22023';
      end if;
      if format_value in ('singles_swap','doubles_swap') and
        (nullif(p_fields->>'qualification_rounds','') is null or nullif(p_fields->>'pairing_method','') is null) then
        raise exception 'Swap formats require qualification rounds and pairing method' using errcode='22023';
      end if;
      entry_fee:=coalesce((p_fields->>'entry_fee_enabled')::boolean,
        coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0)>0);
      zone:=e.time_zone;
      start_time:=nullif(p_fields->>'starts_local','')::timestamp at time zone zone;
      end_time:=nullif(p_fields->>'ends_local','')::timestamp at time zone zone;
      opens_time:=nullif(p_fields->>'registration_opens_local','')::timestamp at time zone zone;
      closes_time:=nullif(p_fields->>'registration_closes_local','')::timestamp at time zone zone;
      if (start_time is not null and start_time<e.starts_at)
         or (e.ends_at is not null and (start_time>e.ends_at or end_time>e.ends_at))
         or (end_time is not null and end_time<=coalesce(start_time,e.starts_at))
         or opens_time>coalesce(start_time,e.starts_at)
         or closes_time>coalesce(start_time,e.starts_at)
         or opens_time>closes_time
         or (start_time is not null and (start_time at time zone zone)<>(p_fields->>'starts_local')::timestamp)
         or (end_time is not null and (end_time at time zone zone)<>(p_fields->>'ends_local')::timestamp)
         or (opens_time is not null and (opens_time at time zone zone)<>(p_fields->>'registration_opens_local')::timestamp)
         or (closes_time is not null and (closes_time at time zone zone)<>(p_fields->>'registration_closes_local')::timestamp) then
        raise exception 'Tournament dates must fit the event schedule and registration must close before start' using errcode='22023';
      end if;
      if p_command='create_tournament' then
        insert into public.tournaments(id,organization_id,event_id,name,format,elimination,description,entry_capacity,entry_fee_cents,
           seeding_method,qualification_rounds,pairing_method,round_limit,entry_fee_enabled,csr_min,csr_max,ppr_min,ppr_max,starts_at,ends_at,registration_opens_at,registration_closes_at)
        values(p_tournament,org,e.id,name_value,format_value,elimination_value,coalesce(p_fields->>'description',''),
          nullif(p_fields->>'entry_capacity','')::integer,case when entry_fee then coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0) else 0 end,
          coalesce(p_fields->>'seeding_method','random'),nullif(p_fields->>'qualification_rounds','')::integer,
          nullif(p_fields->>'pairing_method',''),nullif(p_fields->>'round_limit','')::integer,
          entry_fee,nullif(p_fields->>'csr_min','')::integer,nullif(p_fields->>'csr_max','')::integer,
          nullif(p_fields->>'ppr_min','')::numeric,nullif(p_fields->>'ppr_max','')::numeric,
          start_time,end_time,opens_time,closes_time) returning * into t;
      else
        update public.tournaments set name=name_value,format=format_value,elimination=elimination_value,
          description=coalesce(p_fields->>'description',''),entry_capacity=nullif(p_fields->>'entry_capacity','')::integer,
          entry_fee_cents=case when entry_fee then coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0) else 0 end,
          entry_fee_enabled=entry_fee,csr_min=nullif(p_fields->>'csr_min','')::integer,csr_max=nullif(p_fields->>'csr_max','')::integer,
          ppr_min=nullif(p_fields->>'ppr_min','')::numeric,ppr_max=nullif(p_fields->>'ppr_max','')::numeric,
          starts_at=start_time,ends_at=end_time,registration_opens_at=opens_time,registration_closes_at=closes_time,
          seeding_method=coalesce(p_fields->>'seeding_method','random'),
          qualification_rounds=nullif(p_fields->>'qualification_rounds','')::integer,pairing_method=nullif(p_fields->>'pairing_method',''),
          round_limit=nullif(p_fields->>'round_limit','')::integer,revision=revision+1
        where id=p_tournament returning * into t;
      end if;
    end if;
    after_row:=to_jsonb(t);
  end if;

  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values((select auth.uid()),'competition_'||p_command,org,jsonb_build_object('event_id',p_event,'tournament_id',p_tournament,
      'reason',reason,'before',before_row,'after',after_row));
  -- Keep director ownership attribution compatible with the existing oversight query.
  if p_command='create_event' then
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
      values((select auth.uid()),'league_event_draft_created',org,jsonb_build_object('event_id',p_event,'state_code',jurisdiction));
  end if;
  return coalesce(p_tournament,p_event);
end $$;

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
    select d.user_id,jsonb_build_object('id',d.id,'display_name',p.display_name,'city',p.city,'state',p.state,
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
    select d.id,d.role,d.state_code,p.display_name,p.city,p.state,d.granted_at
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
    select e.id,e.name,e.venue,e.city,e.state,e.starts_at,e.time_zone,e.event_tier,e.status,o.name as organization,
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

-- Bounded venue search; never return venues outside the caller's active organization / state.
create function app_private.competition_venues(p_organization uuid,p_search text)
returns jsonb language sql stable security definer set search_path=''
as $$
  select coalesce(jsonb_agg(to_jsonb(v)),'[]'::jsonb) from (
    select id,organization_id,name,street_address,city,state,postal_code,time_zone
    from public.venues v where organization_id=p_organization
      and app_private.can_manage_competition(v.organization_id,v.state)
      and strpos(lower(concat_ws(' ',name,street_address,city,state,postal_code)),lower(left(coalesce(p_search,''),80)))>0
    order by name,id limit 50
  ) v
$$;
revoke all on function app_private.competition_venues(uuid,text) from public,anon,authenticated;
grant execute on function app_private.competition_venues(uuid,text) to authenticated;
create function public.competition_venues(p_organization uuid,p_search text)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.competition_venues(p_organization,p_search) $$;
revoke all on function public.competition_venues(uuid,text) from public,anon,authenticated;
grant execute on function public.competition_venues(uuid,text) to authenticated;

-- One authorized read per tournament or roster route. Participant records
-- expose only display identity, never private account contact details.
create function app_private.competition_record(p_event uuid,p_tournament uuid,p_roster boolean,p_participant uuid,p_offset integer,p_search text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events; t public.tournaments; result jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Event unavailable' using errcode='42501';
  end if;
  if p_tournament is not null then
    select * into t from public.tournaments where id=p_tournament and event_id=e.id;
    if not found then raise exception 'Tournament unavailable' using errcode='42501'; end if;
  end if;
  if p_participant is not null and not p_roster then raise exception 'Invalid route' using errcode='22023'; end if;
  with roster as (
    select ep.id,ep.display_name,ep.profile_id is not null as has_profile,
      case when ep.profile_id is not null then p.city end as city,
      case when ep.profile_id is not null then p.state end as state,
      te.display_name as entry_name,te.status,te.seed
    from public.event_participants ep
    left join public.profiles p on p.id=ep.profile_id
    left join public.entry_members em on em.event_id=ep.event_id and em.organization_id=ep.organization_id
      and em.participant_id=ep.id and em.tournament_id=p_tournament
    left join public.tournament_entries te on te.id=em.entry_id and te.event_id=ep.event_id
      and te.organization_id=ep.organization_id and te.tournament_id=p_tournament
    where ep.event_id=e.id and (p_tournament is null or te.id is not null)
      and (p_participant is null or ep.id=p_participant)
      and strpos(lower(concat_ws(' ',ep.display_name,te.display_name)),lower(left(coalesce(p_search,''),80)))>0
  )
  select jsonb_build_object('event',to_jsonb(e),'tournament',case when p_tournament is not null then to_jsonb(t) end,
    'board_count',(select count(*) from public.event_boards where event_id=e.id),
    'entry_count',(select count(*) from public.tournament_entries where tournament_id=p_tournament and status<>'withdrawn'),
    'roster_count',case when p_roster then (select count(*) from roster) else 0 end,
    'roster',case when p_roster then coalesce((select jsonb_agg(to_jsonb(r)) from (
      select * from roster order by display_name,id limit 25 offset least(100000,greatest(0,coalesce(p_offset,0)))
    ) r),'[]'::jsonb) else '[]'::jsonb end) into result;
  return result;
end $$;
revoke all on function app_private.competition_record(uuid,uuid,boolean,uuid,integer,text) from public,anon,authenticated;
grant execute on function app_private.competition_record(uuid,uuid,boolean,uuid,integer,text) to authenticated;
create function public.competition_record(p_event uuid,p_tournament uuid,p_roster boolean,p_participant uuid,p_offset integer,p_search text)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.competition_record(p_event,p_tournament,p_roster,p_participant,p_offset,p_search) $$;
revoke all on function public.competition_record(uuid,uuid,boolean,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.competition_record(uuid,uuid,boolean,uuid,integer,text) to authenticated;
