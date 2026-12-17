-- Trusted staging operator only. Run AFTER admin QA provisioning succeeds.
-- Refuse missing or conflicting identities; never select by user-editable metadata.
-- Verify the project ID in the Supabase connector before running this file.
begin;
do $seed$
declare
  national_id uuid;
  owner_id uuid;
begin
  select u.id into strict national_id
  from auth.users u join public.profiles p on p.id = u.id
  where u.email = 'ucl-qa-phase1-national@example.invalid'
    and u.email_confirmed_at is not null
    and u.raw_app_meta_data ->> 'ucl_qa_fixture' = 'phase1-v1'
    and u.raw_app_meta_data ->> 'ucl_qa_slot' = 'national'
    and not p.discoverable;

  -- Phase 1 staging has exactly one confirmed, active platform administrator.
  select a.user_id into strict owner_id
  from app_private.platform_admins a
  join auth.users u on u.id = a.user_id
  where a.disabled_at is null and u.email_confirmed_at is not null;
  if national_id = owner_id or exists (
    select 1 from app_private.platform_admins where user_id = national_id
  ) then
    raise exception 'National QA must be a separate non-admin identity';
  end if;
  if exists (
    select 1 from app_private.director_appointments where user_id = national_id
  ) then
    raise exception 'QA national appointment already exists; inspect before retrying';
  end if;

  insert into app_private.director_appointments(user_id,role,granted_by)
    values (national_id,'national',owner_id);
  update public.profiles set account_kind = 'director' where id = national_id;
  insert into app_private.authorization_audit(actor_user_id,action,target_user_id,details)
    values(owner_id,'qa_national_director_appointed',national_id,
      jsonb_build_object('role','national','fixture','phase1-v1'));
end;
$seed$;
commit;
