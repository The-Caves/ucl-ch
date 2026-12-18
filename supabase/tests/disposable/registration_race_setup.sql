-- Intentionally committed only into a fresh, disposable local Supabase stack.
-- Independent connections need to see the same committed registrations.
begin;
do $$ begin
 if not exists(select 1 from ucl_disposable_ci.marker where purpose='fresh-local-integration-database')
 or exists(select 1 from public.events) or exists(select 1 from auth.users) then
  raise exception 'Registration race requires a pristine disposable database';
 end if;
end $$;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c46000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'ucl-race-fixture-'||n||'@example.invalid',jsonb_build_object('display_name','Race Fixture '||n),now()
 from generate_series(1,260)n;
-- The shared partner in the player-vs-player race must be discoverable.
update public.profiles set discoverable=true where id='f0c46000-0000-4000-8000-000000000006';
insert into public.organizations(id,name,created_by)
 values('f0c46000-0000-4001-8000-000000000001','Race Fixture Org','f0c46000-0000-4000-8000-000000000001');
insert into public.organization_memberships(organization_id,user_id,role)
 values('f0c46000-0000-4001-8000-000000000001','f0c46000-0000-4000-8000-000000000002','director');
insert into app_private.director_appointments(user_id,role,state_code)
 values('f0c46000-0000-4000-8000-000000000001','local','NC'),
 ('f0c46000-0000-4000-8000-000000000002','local','NC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
 values('f0c46000-0000-4001-8000-000000000002','f0c46000-0000-4001-8000-000000000001','Race Fixture Event','NC','local',now()+interval '1 day','scheduled');
set local role authenticated;
set local request.jwt.claim.sub='f0c46000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c46000-0000-4001-8000-000000000002'; t uuid; n int; a uuid; b uuid; fmt text; capacity int; explicit_capacity int; fields jsonb; idx int;
begin
 for idx,fmt,capacity,explicit_capacity in values(3,'singles',128,null::int),(4,'fixed_doubles',128,null),(5,'blind_draw_doubles',256,null),(6,'singles',2,2),(7,'singles',2,2),(8,'singles',2,2),(9,'fixed_doubles',3,3),(10,'singles',3,3)
 loop
  t:=('f0c46000-0000-4001-8000-'||lpad(idx::text,12,'0'))::uuid;
  fields:=jsonb_build_object('name','Race Fixture '||idx,'format',fmt,'elimination','double','entry_capacity',explicit_capacity);
  perform public.competition_write('create_tournament',e,t,null,fields);
  for n in 1..(case when idx in (9,10) then 0 else capacity-1 end) loop
   if fmt='fixed_doubles' then
    a:=('f0c46000-0000-4000-8000-'||lpad((2*n+1)::text,12,'0'))::uuid;
    b:=('f0c46000-0000-4000-8000-'||lpad((2*n+2)::text,12,'0'))::uuid;
    perform public.competition_team_registration_write(e,t,'register',a,b,null);
   else
    a:=('f0c46000-0000-4000-8000-'||lpad((n+2)::text,12,'0'))::uuid;
    perform public.competition_registration_write(e,t,'register',a);
   end if;
  end loop;
  if idx in (7,8,9,10) then perform public.set_player_registration(e,t,case when idx in (9,10) then 0 else 1 end,true); end if;
 end loop;
end $$;
commit;
