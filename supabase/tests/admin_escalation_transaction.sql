-- Rollback-only fixtures; do not create persistent login accounts.
begin;
create temporary table admin_queue_fixture as
select gen_random_uuid() as applicant, gen_random_uuid() as reviewer,
       gen_random_uuid() as application, gen_random_uuid() as administrator,
       (select code from unnest(array['NC','SC','AK','HI','AL','AZ','AR','CA','CO','CT','DE','FL','GA','IA','ID','IL','IN','KS','KY','LA','MA','MD','ME','MI','MN','MO','MS','MT','ND','NE','NH','NJ','NM','NV','NY','OH','OK','OR','PA','RI','SD','TN','TX','UT','VA','VT','WA','WI','WV','WY']) as code
        where not exists(select 1 from app_private.director_appointments d where d.role='state' and d.state_code=code and d.revoked_at is null) limit 1) as state_code;
grant select on admin_queue_fixture to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select applicant, applicant::text || '@example.invalid', '{"display_name":"Queue QA applicant"}'::jsonb,now() from admin_queue_fixture
union all
select reviewer, reviewer::text || '@example.invalid', '{"display_name":"Queue QA reviewer"}'::jsonb,now() from admin_queue_fixture
union all
select administrator, administrator::text || '@example.invalid', '{"display_name":"Queue QA administrator"}'::jsonb,now() from admin_queue_fixture;
insert into app_private.platform_admins(user_id) select administrator from admin_queue_fixture;
insert into public.director_applications(id,applicant_user_id,requested_role,state_code,statement)
select application,applicant,'local',state_code,'QA rollback-only routing application' from admin_queue_fixture;
-- A synthetic confirmed administrator and grant both roll back. No existing account is used.
select set_config('request.jwt.claim.sub',(select administrator::text from admin_queue_fixture),true);
set local role authenticated;
do $$ begin
  if not (public.get_platform_admin_overview()->'escalations' @> jsonb_build_array(jsonb_build_object('id',(select application from admin_queue_fixture)))) then
    raise exception 'Unroutable local application missing';
  end if;
end $$;
reset role;
insert into app_private.director_appointments(user_id,role,state_code)
select reviewer,'state',state_code from admin_queue_fixture;
set local role authenticated;
do $$ begin
  if public.get_platform_admin_overview()->'escalations' @> jsonb_build_array(jsonb_build_object('id',(select application from admin_queue_fixture))) then
    raise exception 'Routed local application must not escalate';
  end if;
end $$;
reset role;
update app_private.director_appointments set revoked_at=now() where user_id=(select reviewer from admin_queue_fixture);
set local role authenticated;
do $$ begin
  if not (public.get_platform_admin_overview()->'escalations' @> jsonb_build_array(jsonb_build_object('id',(select application from admin_queue_fixture)))) then
    raise exception 'Revoked reviewer must not prevent escalation';
  end if;
end $$;
select set_config('request.jwt.claim.sub',(select applicant::text from admin_queue_fixture),true);
do $$ begin
  perform public.get_platform_admin_overview();
  raise exception 'Non-admin access unexpectedly allowed';
exception when insufficient_privilege then null;
end $$;
reset role;
select '4 escalation and access assertions passed' as result;
rollback;
