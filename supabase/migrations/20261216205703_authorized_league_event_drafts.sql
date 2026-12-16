-- UCL draft event command: no direct client writes, no publication/scoring.
-- Both active organization management membership and a current league appointment
-- are required. A national director may create local drafts nationwide;
-- state/local directors may create only within their appointed state.
create function app_private.create_league_event_draft(
  p_organization_id uuid,
  p_name text,
  p_venue text,
  p_city text,
  p_state_code text,
  p_starts_at timestamptz
) returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  event_id uuid;
begin
  if actor is null then
    raise exception 'Sign in to create a draft event' using errcode='42501';
  end if;
  if p_state_code is null or p_state_code not in
    ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI',
     'ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT',
     'NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD',
     'TN','TX','UT','VT','VA','WA','WV','WI','WY') then
    raise exception 'Select a valid state code' using errcode='22023';
  end if;
  -- Lock the actual grants to serialize with concurrent suspensions/revocations.
  -- No platform admin override: even admins require both grants for this command.
  perform 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=actor
      and m.status='active' and m.role in ('owner','director') for share;
  if not found then
    raise exception 'Active organization manager access is required' using errcode='42501';
  end if;
  perform 1 from app_private.director_appointments d
    where d.user_id=actor and d.revoked_at is null
      and (d.role='national' or (d.role in ('state','local') and d.state_code=p_state_code))
    limit 1 for share;
  if not found then
    raise exception 'An active league director appointment for this state is required' using errcode='42501';
  end if;
  if p_name is null or char_length(trim(p_name)) not between 2 and 120
    or p_venue is null or char_length(trim(p_venue)) not between 1 and 160
    or p_city is null or char_length(trim(p_city)) not between 1 and 100
    or p_starts_at is null or not isfinite(p_starts_at) then
    raise exception 'Provide an event name, venue, city and valid start time' using errcode='22023';
  end if;

  insert into public.events(organization_id,name,venue,city,state,starts_at,event_tier,status)
    values (p_organization_id,trim(p_name),trim(p_venue),trim(p_city),p_state_code,p_starts_at,'local','draft')
    returning id into event_id;
  insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
    values (actor,'league_event_draft_created',p_organization_id,
      jsonb_build_object('event_id',event_id,'state_code',p_state_code));
  return event_id;
end $$;
revoke all on function app_private.create_league_event_draft(uuid,text,text,text,text,timestamptz)
  from public,anon,authenticated;
grant execute on function app_private.create_league_event_draft(uuid,text,text,text,text,timestamptz)
  to authenticated;

create function public.create_league_event_draft(
  p_organization_id uuid,
  p_name text,
  p_venue text,
  p_city text,
  p_state_code text,
  p_starts_at timestamptz
) returns uuid language sql volatile security invoker set search_path = ''
as $$
  select app_private.create_league_event_draft(p_organization_id,p_name,p_venue,p_city,p_state_code,p_starts_at)
$$;
revoke all on function public.create_league_event_draft(uuid,text,text,text,text,timestamptz)
  from public,anon,authenticated;
grant execute on function public.create_league_event_draft(uuid,text,text,text,text,timestamptz)
  to authenticated;
