-- Operator-only staging seed. Run ONLY after the test local director has been
-- approved under the normal governance workflow and their UUID is verified.
-- Replace the placeholder UUID with that dedicated QA director's profile ID.
-- This script creates private draft records, does not publish events, and never
-- creates authentication identities or modifies existing competition data.
begin;
do $seed$
declare
  qa_director uuid := '00000000-0000-0000-0000-000000000000';
  organization uuid;
  event_uuid uuid;
begin
  if not exists (
    select 1 from public.profiles p
    join auth.users u on u.id = p.id
    join app_private.director_appointments d on d.user_id = p.id
    where p.id = qa_director and p.display_name like 'QA %'
      and u.email_confirmed_at is not null and d.role = 'local'
      and d.state_code = 'NC' and d.revoked_at is null
  ) then
    raise exception 'A confirmed and approved NC QA local director is required';
  end if;
  if exists (select 1 from public.organizations
             where name = 'QA Phase 1 NC' and created_by = qa_director) then
    raise exception 'Phase 1 fixtures already exist; do not duplicate';
  end if;
  insert into public.organizations(name, created_by, public_listing)
    values ('QA Phase 1 NC', qa_director, false) returning id into organization;
  insert into public.events(organization_id,name,venue,city,state,starts_at,event_tier,status)
    values (organization,'QA Phase 1 Tournament Night','QA Venue','Raleigh','NC',
            now() + interval '14 days','local','draft') returning id into event_uuid;
  insert into public.tournaments(organization_id,event_id,name,format,elimination,status)
    values
      (organization,event_uuid,'QA Singles','singles','double','draft'),
      (organization,event_uuid,'QA Fixed Doubles','fixed_doubles','double','draft'),
      (organization,event_uuid,'QA Blind Draw','blind_draw_doubles','double','draft'),
      (organization,event_uuid,'QA Singles Swap','singles_swap','double','draft'),
      (organization,event_uuid,'QA Doubles Swap','doubles_swap','double','draft');
end;
$seed$;
commit;
