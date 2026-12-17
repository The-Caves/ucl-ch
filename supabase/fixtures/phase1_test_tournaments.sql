-- Trusted staging operator only. Seed private fixtures under currently approved
-- QA directors; do not grant or modify director appointments. No publication or scores.
-- Verify the project ID in the Supabase connector before running this file.
begin;
do $seed$
declare
  jurisdiction text;
  qa_director uuid;
  owner_id uuid;
  organization uuid;
  event_uuid uuid;
  city_name text;
  owner_slot text;
  player_count integer;
begin
  select a.user_id into strict owner_id
  from app_private.platform_admins a join auth.users u on u.id=a.user_id
  where a.disabled_at is null and u.email_confirmed_at is not null;

  foreach jurisdiction in array array['NC','SC'] loop
    owner_slot := case jurisdiction when 'NC' then 'national' else 'state-sc' end;
    city_name := case jurisdiction when 'NC' then 'Raleigh' else 'Columbia' end;
    select u.id into strict qa_director
    from auth.users u join public.profiles p on p.id=u.id
    join app_private.director_appointments d on d.user_id=u.id
    where u.email = 'ucl-qa-phase1-' || owner_slot || '@example.invalid'
      and u.raw_app_meta_data ->> 'ucl_qa_fixture' = 'phase1-v1'
      and u.raw_app_meta_data ->> 'ucl_qa_slot' = owner_slot
      and u.email_confirmed_at is not null and not p.discoverable
      and (u.banned_until is null or u.banned_until <= now())
      and ((jurisdiction='NC' and d.role='national')
        or (jurisdiction='SC' and d.role='state' and d.state_code=jurisdiction))
      and d.revoked_at is null;

    if exists (select 1 from public.organizations where name='QA Phase 1 ' || jurisdiction)
    then raise exception 'QA organization already exists; inspect before retrying';
    end if;

    insert into public.organizations(name, created_by, public_listing)
      values ('QA Phase 1 ' || jurisdiction, qa_director, false) returning id into organization;
    -- Transaction-only actor context exercises the same authorization and event
    -- attribution path as a signed-in director. The operator seeds draft children.
    perform set_config('request.jwt.claim.sub',qa_director::text,true);
    select public.create_league_event_draft(
      organization,'QA Phase 1 Tournament Night ' || jurisdiction,
      'QA Venue',city_name,jurisdiction,now() + interval '14 days'
    ) into event_uuid;
    perform set_config('request.jwt.claim.sub','',true);
    insert into public.tournaments(organization_id,event_id,name,format,elimination,status)
    values
      (organization,event_uuid,'QA Singles','singles','double','draft'),
      (organization,event_uuid,'QA Fixed Doubles','fixed_doubles','double','draft'),
      (organization,event_uuid,'QA Blind Draw','blind_draw_doubles','double','draft'),
      (organization,event_uuid,'QA Singles Swap','singles_swap','double','draft'),
      (organization,event_uuid,'QA Doubles Swap','doubles_swap','double','draft');

    -- Use genuine Auth/profile IDs. Synthetic profiles are still private, and
    -- participant rosters are visible only to the managing organization.
    insert into public.event_participants(organization_id,event_id,profile_id,display_name)
      select organization,event_uuid,p.id,p.display_name
      from public.profiles p join auth.users u on u.id=p.id
      where u.raw_app_meta_data ->> 'ucl_qa_fixture' = 'phase1-v1'
        and u.raw_app_meta_data ->> 'ucl_qa_slot' ~ '^player-(0[1-9]|[12][0-9]|3[012])$'
        and u.email='ucl-qa-phase1-' || (u.raw_app_meta_data ->> 'ucl_qa_slot') || '@example.invalid'
        and u.email_confirmed_at is not null and p.state=jurisdiction
        and p.account_kind='player' and not p.discoverable;
    get diagnostics player_count = row_count;
    if player_count <> 16 then raise exception 'Expected 16 confirmed QA players in each state'; end if;

    insert into public.event_boards(organization_id,event_id,board_number,label)
      select organization,event_uuid,n,'Board ' || n from generate_series(1,4) n;
    insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
      values (owner_id,'qa_private_event_fixture_seeded',organization,
        jsonb_build_object('event_id',event_uuid,'state_code',jurisdiction,'fixture','phase1-v1',
          'seeded_by','trusted staging operator','director_user_id',qa_director));
  end loop;
end;
$seed$;
commit;
