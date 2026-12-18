-- Rollback-only QA of draw and swap player intake. No existing records are modified.
begin;
create temporary table pool_qa(name text primary key, passed boolean not null);
grant select,insert on pool_qa to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c25000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  'ucl-pool-qa-'||n||'@example.invalid',jsonb_build_object('display_name','Pool QA '||n),now()
from generate_series(1,7) n;
update public.profiles set display_name='Pool QA '||right(id::text,1),discoverable=false
  where id::text like 'f0c25000-0000-4000-8000-%';
update auth.users set email_confirmed_at=null where id='f0c25000-0000-4000-8000-000000000007';
insert into public.organizations(id,name,created_by) values
 ('f0c25000-0000-4000-8000-000000000101','Pool QA Organization','f0c25000-0000-4000-8000-000000000001'),
 ('f0c25000-0000-4000-8000-000000000102','Pool QA Other Organization','f0c25000-0000-4000-8000-000000000007');
insert into app_private.director_appointments(user_id,role)
 values('f0c25000-0000-4000-8000-000000000001','national');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status,participant_capacity) values
 ('f0c25000-0000-4000-8000-000000000201','f0c25000-0000-4000-8000-000000000101','Pool QA Event','NC','local',now()+interval '1 day','scheduled',4),
 ('f0c25000-0000-4000-8000-000000000202','f0c25000-0000-4000-8000-000000000102','Pool QA Other Event','SC','local',now()+interval '1 day','scheduled',3),
 ('f0c25000-0000-4000-8000-000000000203','f0c25000-0000-4000-8000-000000000101','Pool QA Formed Event','NC','local',now()+interval '1 day','scheduled',3);
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,entry_capacity,
 qualification_rounds,pairing_method,csr_min,frozen,registration_opens_at)
select ('f0c25000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,e.organization_id,e.id,
 'Pool QA '||n,case n when 302 then 'singles_swap' when 303 then 'doubles_swap' else 'blind_draw_doubles' end,
 'double',case n when 301 then 3 else 10 end,
 case when n in (302,303) then 4 end,case when n in (302,303) then 'top_bottom' end,
 case when n=304 then 1400 end,n=305,case when n=306 then now()+interval '1 hour' end
from generate_series(301,308) n join public.events e on e.id=
 case when n=307 then 'f0c25000-0000-4000-8000-000000000202'::uuid when n=308 then 'f0c25000-0000-4000-8000-000000000203'::uuid else 'f0c25000-0000-4000-8000-000000000201'::uuid end;
-- A formed-entry fixture represents a tournament which has already passed intake.
insert into public.tournament_entries(organization_id,event_id,tournament_id,display_name)
values('f0c25000-0000-4000-8000-000000000101','f0c25000-0000-4000-8000-000000000203',
 'f0c25000-0000-4000-8000-000000000308','Pool QA Generated Team');
set local role authenticated;
set local request.jwt.claim.sub='f0c25000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c25000-0000-4000-8000-000000000201';
  other_e uuid:='f0c25000-0000-4000-8000-000000000202';
  t uuid:='f0c25000-0000-4000-8000-000000000301';
  s uuid:='f0c25000-0000-4000-8000-000000000302';
  d uuid:='f0c25000-0000-4000-8000-000000000303';
  a uuid:='f0c25000-0000-4000-8000-000000000002';
  b uuid:='f0c25000-0000-4000-8000-000000000003';
  c uuid:='f0c25000-0000-4000-8000-000000000004';
  extra uuid:='f0c25000-0000-4000-8000-000000000005';
  overflow_event uuid:='f0c25000-0000-4000-8000-000000000006';
  unconfirmed uuid:='f0c25000-0000-4000-8000-000000000007';
  pa uuid; pb uuid; pc uuid; pextra uuid; r jsonb; target uuid;
begin
  r:=public.competition_registration_candidates(e,t,'Pool QA');
  insert into pool_qa values('Authorized search includes privately listed and excludes contact/auth fields',
    jsonb_array_length(r)=6 and not exists(select 1 from jsonb_array_elements(r) x
      where x->>'id'=unconfirmed::text or (x-'id'-'display_name'-'username'-'city'-'state')<>'{}'::jsonb));
  r:=public.competition_registration_write(e,t,'register',a); pa:=(r->>'participant_id')::uuid;
  insert into pool_qa values('Blind draw registration is individual',r->>'status'='registered' and (r->>'changed')::boolean and not (r?'entry_id'));
  r:=public.competition_registration_write(e,t,'register',a);
  insert into pool_qa values('Registration retry idempotent',not (r->>'changed')::boolean and r->>'participant_id'=pa::text);
  r:=public.competition_registration_candidates(e,t,'Pool QA');
  insert into pool_qa values('Already active players excluded from candidates',not exists(select 1 from jsonb_array_elements(r) x where x->>'id'=a::text));
  r:=public.competition_registration_write(e,t,'register',b); pb:=(r->>'participant_id')::uuid;
  r:=public.competition_registration_write(e,t,'register',c); pc:=(r->>'participant_id')::uuid;
  begin
    perform public.competition_registration_write(e,t,'register',extra);
    insert into pool_qa values('Tournament capacity counts people',false);
  exception when invalid_parameter_value then insert into pool_qa values('Tournament capacity counts people',sqlerrm='Tournament player capacity reached'); end;
  r:=public.competition_registration_write(e,t,'check_in',pa);
  insert into pool_qa values('Independent check-in',r->>'status'='checked_in' and (r->>'changed')::boolean);
  r:=public.competition_registration_write(e,t,'check_in',pa);
  insert into pool_qa values('Check-in retry idempotent',not (r->>'changed')::boolean);
  r:=public.competition_registration_write(e,t,'withdraw',pb);
  insert into pool_qa values('Withdraw only selected player',r->>'status'='withdrawn');
  r:=public.competition_registration_write(e,t,'withdraw',pb);
  insert into pool_qa values('Withdraw retry idempotent',not (r->>'changed')::boolean);
  begin
    perform public.competition_registration_write(e,t,'check_in',pb);
    insert into pool_qa values('Withdrawn cannot check in',false);
  exception when invalid_parameter_value then insert into pool_qa values('Withdrawn cannot check in',true); end;
  r:=public.competition_registration_write(e,t,'register',extra); pextra:=(r->>'participant_id')::uuid;
  insert into pool_qa values('Withdrawal frees player slot',r->>'status'='registered');
  r:=public.competition_record(e,t,true,null,0,'');
  insert into pool_qa values('Pool roster, counts, no manufactured entries or seeds',
    (r->>'pool_registration_count')::int=3 and (r->>'pool_checked_in_count')::int=1
    and (r->>'entry_count')::int=0 and (r->>'roster_count')::int=4 and r->'tournament'->>'status'='registration'
    and exists(select 1 from jsonb_array_elements(r->'roster') x where x->>'id'=pb::text and x->>'status'='withdrawn')
    and not exists(select 1 from jsonb_array_elements(r->'roster') x where (x-'id'-'display_name'-'has_profile'-'city'-'state'-'status')<>'{}'::jsonb));
  r:=public.competition_record(e,t,true,pa,0,'');
  insert into pool_qa values('Participant route scoped to pool',jsonb_array_length(r->'roster')=1 and r->'roster'->0->>'status'='checked_in');
  r:=public.competition_record(e,t,true,null,0,'Pool QA 3');
  insert into pool_qa values('Roster search includes history',r->>'roster_count'='1' and r->'roster'->0->>'id'=pb::text);
  perform public.competition_registration_write(e,t,'withdraw',pextra);
  r:=public.competition_registration_write(e,t,'register',b);
  insert into pool_qa values('Re-registration preserves event participant identity',r->>'participant_id'=pb::text and r->>'status'='registered');
  r:=public.competition_registration_write(e,s,'register',a);
  insert into pool_qa values('Singles swap individual intake reuses identity',r->>'participant_id'=pa::text and r->>'status'='registered');
  perform public.competition_registration_write(e,s,'check_in',pa);
  r:=public.competition_registration_write(e,d,'register',a);
  insert into pool_qa values('Doubles swap individual intake reuses identity',r->>'participant_id'=pa::text and r->>'status'='registered');
  r:=public.competition_registration_write(e,d,'register',b);
  perform public.competition_registration_write(e,d,'check_in',pb);
  r:=public.competition_record(e,d,true,null,0,'');
  insert into pool_qa values('Doubles swap has players not teams',r->>'pool_registration_count'='2' and r->>'pool_checked_in_count'='1' and r->>'entry_count'='0');
  begin
    perform public.competition_registration_write(e,d,'register',overflow_event);
    insert into pool_qa values('Event capacity across tournaments enforced',false);
  exception when invalid_parameter_value then insert into pool_qa values('Event capacity across tournaments enforced',sqlerrm='Event capacity reached'); end;
  begin
    perform public.competition_registration_write(e,d,'register',unconfirmed);
    insert into pool_qa values('Unconfirmed player cannot register',false);
  exception when insufficient_privilege then insert into pool_qa values('Unconfirmed player cannot register',true); end;
  for target in select ('f0c25000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid from unnest(array[304,305,306]) n loop
    begin
      perform public.competition_registration_write(e,target,'register',a);
      insert into pool_qa values('Locked pool rejects '||right(target::text,3),false);
    exception when invalid_parameter_value then insert into pool_qa values('Locked pool rejects '||right(target::text,3),true); end;
  end loop;
  begin
    perform public.competition_registration_write('f0c25000-0000-4000-8000-000000000203','f0c25000-0000-4000-8000-000000000308','register',a);
    insert into pool_qa values('Already formed teams lock intake',false);
  exception when invalid_parameter_value then insert into pool_qa values('Already formed teams lock intake',true); end;
  begin
    perform public.competition_team_registration_write(e,t,'register',a,b,null);
    insert into pool_qa values('Fixed-team endpoint cannot create pool team',false);
  exception when invalid_parameter_value then insert into pool_qa values('Fixed-team endpoint cannot create pool team',true); end;
  begin
    perform public.competition_registration_write(other_e,'f0c25000-0000-4000-8000-000000000307','register',a);
    insert into pool_qa values('Other organization write denied',false);
  exception when insufficient_privilege then insert into pool_qa values('Other organization write denied',true); end;
  begin
    perform public.competition_record(other_e,'f0c25000-0000-4000-8000-000000000307',true,null,0,'');
    insert into pool_qa values('Other organization roster denied',false);
  exception when insufficient_privilege then insert into pool_qa values('Other organization roster denied',true); end;
  begin
    perform public.competition_write('edit_event',e,null,0,'{"event_tier":"local"}'::jsonb);
    insert into pool_qa values('Pool history locks event edit',false);
  exception when invalid_parameter_value then insert into pool_qa values('Pool history locks event edit',true); end;
  begin
    perform public.competition_write('cancel_tournament',e,t,1,'{"reason":"QA cancellation"}'::jsonb);
    insert into pool_qa values('Pool registrations lock tournament cancellation',false);
  exception when serialization_failure then insert into pool_qa values('Pool registrations lock tournament cancellation',true); end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  begin
    perform public.competition_registration_candidates(e,t,'Pool QA');
    insert into pool_qa values('Player cannot access director lookup',false);
  exception when insufficient_privilege then insert into pool_qa values('Player cannot access director lookup',true); end;
  begin
    perform public.competition_registration_write(e,t,'check_in',pa);
    insert into pool_qa values('Player cannot use director check-in',false);
  exception when insufficient_privilege then insert into pool_qa values('Player cannot use director check-in',true); end;
end $$;
reset role;
insert into pool_qa values('Pool is not exposed directly to client roles',
  not has_table_privilege('authenticated','app_private.tournament_player_registrations','SELECT')
  and not has_table_privilege('anon','app_private.tournament_player_registrations','INSERT')
  and not has_function_privilege('authenticated','app_private.competition_pool_registration_write(public.events,public.tournaments,text,uuid)','EXECUTE'));
insert into pool_qa values('No entries, memberships, seeds or matches generated by intake',
  not exists(select 1 from public.tournament_entries where tournament_id in
  ('f0c25000-0000-4000-8000-000000000301','f0c25000-0000-4000-8000-000000000302','f0c25000-0000-4000-8000-000000000303'))
  and not exists(select 1 from public.matches where event_id='f0c25000-0000-4000-8000-000000000201'));
insert into pool_qa values('Exactly thirteen audited state transitions, no duplicate rows',
  (select count(*) from app_private.authorization_audit where organization_id='f0c25000-0000-4000-8000-000000000101'
    and action like 'competition_pool_registration_%')=13 and
  (select count(*) from app_private.tournament_player_registrations where event_id='f0c25000-0000-4000-8000-000000000201')=7);
select count(*) total_checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') failed from pool_qa;
do $$ begin if exists(select 1 from pool_qa where not passed) then raise exception 'Player pool QA failed'; end if; end $$;
rollback;
