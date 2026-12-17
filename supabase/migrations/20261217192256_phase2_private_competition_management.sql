-- Additive private competition setup. No public discovery, registration, match creation,
-- payment processing, or scoring is enabled by these commands.
alter table public.events
  add column description text not null default '' check (char_length(description)<=2000),
  add column venue_address text not null default '' check (char_length(venue_address)<=240),
  add column postal_code text not null default '' check (char_length(postal_code)<=12),
  add column time_zone text not null default 'UTC' check (time_zone in ('UTC','America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','America/Adak','Pacific/Honolulu','America/Indiana/Indianapolis')),
  add column ends_at timestamptz,
  add column registration_opens_at timestamptz,
  add column registration_closes_at timestamptz,
  add column participant_capacity integer check (participant_capacity between 2 and 10000),
  add column revision bigint not null default 0 check (revision>=0),
  add constraint events_setup_dates check (
    (ends_at is null or (isfinite(ends_at) and ends_at>starts_at))
    and (registration_opens_at is null or (isfinite(registration_opens_at) and registration_opens_at<=starts_at))
    and (registration_closes_at is null or (isfinite(registration_closes_at) and registration_closes_at<=starts_at))
    and (registration_opens_at is null or registration_closes_at is null or registration_opens_at<=registration_closes_at)
  );
alter table public.tournaments
  add column description text not null default '' check (char_length(description)<=1000),
  add column entry_capacity integer check (entry_capacity between 2 and 10000),
  add column entry_fee_cents integer not null default 0 check (entry_fee_cents between 0 and 1000000),
  add column seeding_method text not null default 'random' check (seeding_method in ('random','manual','csr','ppr','qualification')),
  add column qualification_rounds integer check (qualification_rounds between 1 and 20),
  add column pairing_method text check (pairing_method in ('random','top_bottom','top_middle','top_bottom_random')),
  add column revision bigint not null default 0 check (revision>=0),
  add constraint tournaments_swap_setup check (
    format in ('singles_swap','doubles_swap') or
    (qualification_rounds is null and pairing_method is null and seeding_method<>'qualification')
  );
create index competition_audit_event_idx on app_private.authorization_audit ((details->>'event_id'),occurred_at desc,id desc)
  where action like 'competition_%' or action='league_event_draft_created';

-- Write permissions are deliberately stricter than supervisory read permissions.
create function app_private.can_manage_competition(p_organization uuid,p_state text)
returns boolean language sql stable security definer set search_path=''
as $$
  select app_private.confirmed_workspace_actor() and not app_private.is_platform_admin()
    and exists(select 1 from public.organization_memberships m
      where m.organization_id=p_organization and m.user_id=(select auth.uid())
        and m.status='active' and m.role in ('owner','director'))
    and exists(select 1 from app_private.director_appointments d
      where d.user_id=(select auth.uid()) and d.revoked_at is null
        and (d.role='national' or (d.role in ('state','local') and d.state_code=p_state)))
$$;
revoke all on function app_private.can_manage_competition(uuid,text) from public,anon,authenticated;

-- Recheck and lock the actual grants when writing. Lock the event before child
-- changes, so scheduling/cancellation and tournament editing cannot interleave.
create function app_private.lock_competition_grants(p_organization uuid,p_state text,p_tier text)
returns void language plpgsql volatile security definer set search_path=''
as $$
begin
  if not app_private.confirmed_workspace_actor() or app_private.is_platform_admin() then
    raise exception 'A confirmed director account is required' using errcode='42501';
  end if;
  perform 1 from public.organization_memberships m
    where m.organization_id=p_organization and m.user_id=(select auth.uid())
      and m.status='active' and m.role in ('owner','director') for share;
  if not found then raise exception 'Organization manager access required' using errcode='42501'; end if;
  perform 1 from app_private.director_appointments d
    where d.user_id=(select auth.uid()) and d.revoked_at is null
      and (d.role='national' or (d.state_code=p_state and
        ((d.role='state' and p_tier in ('local','regional','state','open')) or
        (d.role='local' and p_tier='local'))))
    limit 1 for share;
  if not found then raise exception 'Director jurisdiction or event level is not authorized' using errcode='42501'; end if;
end $$;
revoke all on function app_private.lock_competition_grants(uuid,text,text) from public,anon,authenticated;

create function app_private.competition_event_detail(p_event uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare e public.events; result jsonb;
begin
  select * into e from public.events where id=p_event;
  if not found or not app_private.can_manage_competition(e.organization_id,e.state) then
    raise exception 'Event is not available to manage' using errcode='42501';
  end if;
  select jsonb_build_object('event',to_jsonb(e),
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
revoke all on function app_private.competition_event_detail(uuid,integer) from public,anon,authenticated;
grant execute on function app_private.competition_event_detail(uuid,integer) to authenticated;
create function public.competition_event_detail(p_event uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path=''
as $$ select app_private.competition_event_detail(p_event,p_offset) $$;
revoke all on function public.competition_event_detail(uuid,integer) from public,anon,authenticated;
grant execute on function public.competition_event_detail(uuid,integer) to authenticated;

-- Form fields are allowlisted explicitly; status, organization, IDs, and
-- revision are never copied from arbitrary JSON into a row.
create function app_private.competition_write(p_command text,p_event uuid,p_tournament uuid,p_expected_revision bigint,p_fields jsonb)
returns uuid language plpgsql volatile security definer set search_path=''
as $$
declare
  e public.events; t public.tournaments;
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
        ends_at,registration_opens_at,registration_closes_at,participant_capacity)
      values(p_event,org,name_value,trim(p_fields->>'venue'),trim(p_fields->>'city'),jurisdiction,start_time,tier,
        coalesce(p_fields->>'description',''),coalesce(p_fields->>'venue_address',''),coalesce(p_fields->>'postal_code',''),zone,
        end_time,opens_time,closes_time,nullif(p_fields->>'participant_capacity','')::integer)
      returning * into e;
    else
      before_row:=to_jsonb(e);
      update public.events set name=name_value,venue=trim(p_fields->>'venue'),city=trim(p_fields->>'city'),
        starts_at=start_time,event_tier=tier,description=coalesce(p_fields->>'description',''),
        venue_address=coalesce(p_fields->>'venue_address',''),postal_code=coalesce(p_fields->>'postal_code',''),time_zone=zone,
        ends_at=end_time,registration_opens_at=opens_time,registration_closes_at=closes_time,
        participant_capacity=nullif(p_fields->>'participant_capacity','')::integer,revision=revision+1
      where id=p_event returning * into e;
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
      if p_command='create_tournament' then
        insert into public.tournaments(id,organization_id,event_id,name,format,elimination,description,entry_capacity,entry_fee_cents,
           seeding_method,qualification_rounds,pairing_method,round_limit)
        values(p_tournament,org,e.id,name_value,format_value,elimination_value,coalesce(p_fields->>'description',''),
          nullif(p_fields->>'entry_capacity','')::integer,coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0),
          coalesce(p_fields->>'seeding_method','random'),nullif(p_fields->>'qualification_rounds','')::integer,
          nullif(p_fields->>'pairing_method',''),nullif(p_fields->>'round_limit','')::integer) returning * into t;
      else
        update public.tournaments set name=name_value,format=format_value,elimination=elimination_value,
          description=coalesce(p_fields->>'description',''),entry_capacity=nullif(p_fields->>'entry_capacity','')::integer,
          entry_fee_cents=coalesce(nullif(p_fields->>'entry_fee_cents','')::integer,0),seeding_method=coalesce(p_fields->>'seeding_method','random'),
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
revoke all on function app_private.competition_write(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function app_private.competition_write(text,uuid,uuid,bigint,jsonb) to authenticated;
create function public.competition_write(p_command text,p_event uuid,p_tournament uuid,p_expected_revision bigint,p_fields jsonb)
returns uuid language sql volatile security invoker set search_path=''
as $$ select app_private.competition_write(p_command,p_event,p_tournament,p_expected_revision,p_fields) $$;
revoke all on function public.competition_write(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.competition_write(text,uuid,uuid,bigint,jsonb) to authenticated;

-- Route the legacy basic-draft API through the same confirmed-actor and audit rules.
create or replace function app_private.create_league_event_draft(p_organization_id uuid,p_name text,p_venue text,p_city text,p_state_code text,p_starts_at timestamptz)
returns uuid language sql volatile security definer set search_path=''
as $$ select app_private.competition_write('create_event',gen_random_uuid(),null,null,
  jsonb_build_object('organization_id',p_organization_id,'name',p_name,'venue',p_venue,'city',p_city,
  'state',p_state_code,'event_tier','local','time_zone','UTC','starts_local',p_starts_at at time zone 'UTC')) $$;
