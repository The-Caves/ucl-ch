-- Rollback-only actual registration RPCs, including every launch-size boundary.
begin;
create temporary table capacity_qa(name text primary key,passed boolean not null);
grant insert,select on capacity_qa to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c43000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  'ucl-capacity-fixture-'||n||'@example.invalid',jsonb_build_object('display_name','Capacity Fixture '||n),now()
from generate_series(1,259)n;
update public.profiles set discoverable=false where id::text like 'f0c43000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
 ('f0c43000-0000-4001-8000-000000000001','Capacity QA Organization','f0c43000-0000-4000-8000-000000000001');
insert into app_private.director_appointments(user_id,role) values
 ('f0c43000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
 ('f0c43000-0000-4001-8000-000000000002','f0c43000-0000-4001-8000-000000000001','Capacity QA Event','NC','local',now()+interval '1 day','scheduled');
set local role authenticated;
set local request.jwt.claim.sub='f0c43000-0000-4000-8000-000000000001';
do $$
declare
 e uuid:='f0c43000-0000-4001-8000-000000000002'; t uuid; fmt text; cap int; size int; n int;
 a uuid; b uuid; first_id uuid; fields jsonb; result jsonb;
begin
 for fmt,size,cap in values ('singles',null::int,128),('fixed_doubles',null,128),
  ('blind_draw_doubles',null,256),('singles_swap',1,128),('doubles_swap',2,256),
  ('singles_swap',2,256),('doubles_swap',1,128)
 loop
  t:=gen_random_uuid();
  fields:=jsonb_build_object('name','QA '||fmt,'format',fmt,'elimination','double');
  if size is not null then fields:=fields||jsonb_build_object('qualification_rounds',4,
    'pairing_method','top_bottom','seeding_method','qualification','rounders_elimination_team_size',size); end if;
  begin
   perform public.competition_write('create_tournament',e,t,null,fields||jsonb_build_object('entry_capacity',cap+1));
   insert into capacity_qa values(fmt||coalesce(size::text,'')||' rejects oversized setup',false);
  exception when invalid_parameter_value then insert into capacity_qa values(fmt||coalesce(size::text,'')||' rejects oversized setup',true); end;
  -- Accept a blank cap and resolve it to the safe hard maximum.
  perform public.competition_write('create_tournament',e,t,null,fields);
  for n in 1..cap loop
   if fmt='fixed_doubles' then
    a:=('f0c43000-0000-4000-8000-'||lpad((2*n)::text,12,'0'))::uuid;
    b:=('f0c43000-0000-4000-8000-'||lpad((2*n+1)::text,12,'0'))::uuid;
    result:=public.competition_team_registration_write(e,t,'register',a,b,null);
   else
    a:=('f0c43000-0000-4000-8000-'||lpad((n+1)::text,12,'0'))::uuid;
    result:=public.competition_registration_write(e,t,'register',a);
   end if;
   if n=1 then first_id:=coalesce((result->>'entry_id')::uuid,(result->>'participant_id')::uuid);
      if fmt='singles' then first_id:=(result->>'participant_id')::uuid; end if;
   end if;
   if not (result->>'changed')::boolean then raise exception 'Unexpected duplicate in fixture';end if;
  end loop;
  insert into capacity_qa values(fmt||coalesce(size::text,'')||' reaches exact limit',result->>'status'='registered');
  if fmt='fixed_doubles' then
   result:=public.competition_team_registration_write(e,t,'register',
    'f0c43000-0000-4000-8000-000000000002','f0c43000-0000-4000-8000-000000000003',null);
  else
   result:=public.competition_registration_write(e,t,'register','f0c43000-0000-4000-8000-000000000002');
  end if;
  insert into capacity_qa values(fmt||coalesce(size::text,'')||' exact retry at cap',not (result->>'changed')::boolean);
  a:=('f0c43000-0000-4000-8000-'||lpad((case when fmt='fixed_doubles' then 2*cap+2 else cap+2 end)::text,12,'0'))::uuid;
  b:='f0c43000-0000-4000-8000-000000000259';
  begin
   if fmt='fixed_doubles' then perform public.competition_team_registration_write(e,t,'register',a,b,null);
   else perform public.competition_registration_write(e,t,'register',a);end if;
   insert into capacity_qa values(fmt||coalesce(size::text,'')||' denies overflow RPC',false);
  exception when invalid_parameter_value then insert into capacity_qa values(fmt||coalesce(size::text,'')||' denies overflow RPC',true);end;
  if fmt='fixed_doubles' then
   perform public.competition_team_registration_write(e,t,'withdraw',null,null,first_id);
   result:=public.competition_team_registration_write(e,t,'register',a,b,null);
  else
   perform public.competition_registration_write(e,t,'withdraw',first_id);
   result:=public.competition_registration_write(e,t,'register',a);
  end if;
  insert into capacity_qa values(fmt||coalesce(size::text,'')||' released slot can be filled',result->>'status'='registered');
  if size is not null then
   begin
    perform public.competition_rounders_start(e,t,'ppr',3-size,'top_bottom');
    insert into capacity_qa values(fmt||size::text||' rejects changed elimination size',false);
   exception when invalid_parameter_value then insert into capacity_qa values(fmt||size::text||' rejects changed elimination size',sqlerrm='Elimination team size is fixed by tournament setup');end;
  end if;
 end loop;
end $$;
reset role;
do $$
begin
 begin
  insert into public.tournaments(organization_id,event_id,name,format,elimination,entry_capacity)
  values('f0c43000-0000-4001-8000-000000000001','f0c43000-0000-4001-8000-000000000002','Oversized QA','singles','double',129);
  insert into capacity_qa values('Table constraint rejects oversized setup',false);
 exception when check_violation then insert into capacity_qa values('Table constraint rejects oversized setup',true);end;
end $$;
select count(*) as checks,count(*) filter(where passed) as passed,array_agg(name) filter(where not passed) as failed from capacity_qa;
do $$ begin
 if exists(select 1 from capacity_qa where passed is distinct from true) or not exists(select 1 from capacity_qa) then
  raise exception 'Database regression failed: %',(select string_agg(name,', ') from capacity_qa where passed is distinct from true);
 end if;
end $$;
rollback;
