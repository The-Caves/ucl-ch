-- Rollback-only UCL database role/RLS regression, using fictional identities.
begin;
create temporary table privacy_qa(name text primary key, passed boolean not null);
grant select,insert on privacy_qa to anon,authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c41000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'ucl-privacy-fixture-'||n||'@example.invalid',
 jsonb_build_object('display_name','Privacy Fixture '||n),now()
from generate_series(1,8)n;
update public.profiles set
 display_name='Privacy Fixture '||right(id::text,1),
 city=case right(id::text,1) when '2' then 'Fictional NC City' when '3' then 'Fictional SC City' else 'Fictional Hidden City' end,
 state=case right(id::text,1) when '3' then 'SC' when '4' then 'SC' else 'NC' end,
 discoverable=right(id::text,1) in ('2','3')
where id::text like 'f0c41000-0000-4000-8000-%';
insert into public.organizations(id,name,created_by) values
 ('f0c41000-0000-4000-8000-000000000101','Privacy Fixture NC','f0c41000-0000-4000-8000-000000000001'),
 ('f0c41000-0000-4000-8000-000000000102','Privacy Fixture SC','f0c41000-0000-4000-8000-000000000004');
insert into app_private.director_appointments(user_id,role,state_code) values
 ('f0c41000-0000-4000-8000-000000000001','local','NC'),
 ('f0c41000-0000-4000-8000-000000000004','local','SC');
insert into app_private.platform_admins(user_id) values('f0c41000-0000-4000-8000-000000000005');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
values('f0c41000-0000-4000-8000-000000000201','f0c41000-0000-4000-8000-000000000101','Privacy Fixture Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination)
values('f0c41000-0000-4000-8000-000000000301','f0c41000-0000-4000-8000-000000000101','f0c41000-0000-4000-8000-000000000201','Privacy Fixture Singles','singles','double');
set local role anon;
set local request.jwt.claim.sub='';
insert into privacy_qa values
 ('Anonymous directory lists only discoverable fixture players',(select count(*)=2 from public.public_player_directory('Privacy Fixture'))),
 ('Anonymous state search returns NC player',(select count(*)=1 from public.public_player_directory('NC') where id::text like 'f0c41000-%')),
 ('Anonymous city search does not disclose location',(select count(*)=0 from public.public_player_directory('Fictional NC City'))),
 ('Anonymous public projection has exact safe columns',(select to_jsonb(p) ?& array['id','display_name','state'] and (select count(*) from jsonb_object_keys(to_jsonb(p)))=3 from public.public_player_directory('Privacy Fixture 2') p)),
 ('Anonymous base profile table inaccessible',not has_table_privilege('public.profiles','SELECT')),
 ('Anonymous city column inaccessible',not has_column_privilege('public.profiles','city','SELECT'));
do $$ begin
  perform city from public.profiles limit 1;
  insert into privacy_qa values('Anonymous direct city query denied',false);
exception when insufficient_privilege then insert into privacy_qa values('Anonymous direct city query denied',true); end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000002';
insert into privacy_qa values
 ('Ordinary player can read own city',(select city='Fictional NC City' from public.profiles where id=auth.uid())),
 ('Ordinary player cannot query another public profile city',not exists(select city from public.profiles where id='f0c41000-0000-4000-8000-000000000003')),
 ('Ordinary player can use same restricted directory',(select count(*)=2 from public.public_player_directory('Privacy Fixture'))),
 ('Ordinary player cannot read hidden profile',not exists(select city from public.profiles where id='f0c41000-0000-4000-8000-000000000006'));
update public.profiles set city='Fictional Updated NC City' where id=auth.uid();
insert into privacy_qa values('Ordinary player retains own profile edit',(select city='Fictional Updated NC City' from public.profiles where id=auth.uid()));
do $$ begin
 perform public.competition_registration_candidates('f0c41000-0000-4000-8000-000000000201','f0c41000-0000-4000-8000-000000000301','Privacy Fixture');
 insert into privacy_qa values('Ordinary player cannot use director lookup',false);
exception when insufficient_privilege then insert into privacy_qa values('Ordinary player cannot use director lookup',true); end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c41000-0000-4000-8000-000000000201'; t uuid:='f0c41000-0000-4000-8000-000000000301'; r jsonb; p uuid;
begin
 r:=public.competition_registration_candidates(e,t,'Privacy Fixture');
 insert into privacy_qa values
 ('Authorized NC director finds eligible NC player with city',exists(select 1 from jsonb_array_elements(r) x where x->>'display_name'='Privacy Fixture 2' and x->>'city'='Fictional Updated NC City')),
 ('Authorized director still finds private-profile player',exists(select 1 from jsonb_array_elements(r) x where x->>'display_name'='Privacy Fixture 6')),
 ('Cross-state candidate remains eligible without city',exists(select 1 from jsonb_array_elements(r) x where x->>'display_name'='Privacy Fixture 3' and x->>'state'='SC' and x->>'city' is null)),
 ('Director lookup contains no contact or authentication data',not exists(select 1 from jsonb_array_elements(r) x where x ?| array['email','phone','encrypted_password','raw_user_meta_data']));
 r:=public.competition_registration_write(e,t,'register','f0c41000-0000-4000-8000-000000000003');
 p:=(r->>'participant_id')::uuid;
 r:=public.competition_record(e,t,true,p,0,'');
 insert into privacy_qa values('Cross-state registered player city remains masked',exists(select 1 from jsonb_array_elements(r->'roster') x where x->>'id'=p::text and x->>'state'='SC' and x->>'city' is null));
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000004';
insert into privacy_qa values('Out-of-state director cannot read NC profile directly',not exists(select city from public.profiles where id='f0c41000-0000-4000-8000-000000000002'));
do $$ begin
 perform public.competition_registration_candidates('f0c41000-0000-4000-8000-000000000201','f0c41000-0000-4000-8000-000000000301','Privacy Fixture');
 insert into privacy_qa values('Out-of-scope director cannot use NC event lookup',false);
exception when insufficient_privilege then insert into privacy_qa values('Out-of-scope director cannot use NC event lookup',true); end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000005';
insert into privacy_qa values
 ('Trusted administrator retains authorized profile access',(select city='Fictional Updated NC City' from public.profiles where id='f0c41000-0000-4000-8000-000000000002')),
 ('Administrator public lookup also returns only safe fields',(select (select count(*) from jsonb_object_keys(to_jsonb(p)))=3 from public.public_player_directory('Privacy Fixture 2') p));
reset role;
-- A local application jurisdiction and the applicant profile state can differ.
-- Choose an unoccupied state other than SC so existing staging state appointments
-- remain untouched. This section reuses only rollback-only synthetic identities.
create temporary table privacy_review_state as
select code from unnest(array['NC','AK','AL','AR','AZ','CA','CO','CT','DE','FL','GA','HI','IA','ID','IL','IN','KS','KY','LA','MA','MD','ME','MI','MN','MO','MS','MT','ND','NE','NH','NJ','NM','NV','NY','OH','OK','OR','PA','RI','SD','TN','TX','UT','VA','VT','WA','WI','WV','WY']) code
where not exists(select 1 from app_private.director_appointments d where d.role='state' and d.state_code=code and d.revoked_at is null)
limit 1;
do $$ begin
 if not exists(select 1 from privacy_review_state) then raise exception 'Vacant state jurisdiction required for application privacy test'; end if;
end $$;
grant select on privacy_review_state to authenticated;
update public.profiles set state=(select code from privacy_review_state)
where id='f0c41000-0000-4000-8000-000000000002';
insert into app_private.director_appointments(user_id,role,state_code)
select 'f0c41000-0000-4000-8000-000000000007','state',code from privacy_review_state;
insert into app_private.director_appointments(user_id,role)
values('f0c41000-0000-4000-8000-000000000008','national');
insert into public.director_applications(id,applicant_user_id,requested_role,state_code,statement)
values
 ('f0c41000-0000-4000-8000-000000000401','f0c41000-0000-4000-8000-000000000002','local',(select code from privacy_review_state),'Same-state review'),
 ('f0c41000-0000-4000-8000-000000000402','f0c41000-0000-4000-8000-000000000003','local',(select code from privacy_review_state),'Cross-state profile review'),
 ('f0c41000-0000-4000-8000-000000000403','f0c41000-0000-4000-8000-000000000003','local','SC','Outside reviewer jurisdiction'),
 ('f0c41000-0000-4000-8000-000000000404','f0c41000-0000-4000-8000-000000000003','state',(select code from privacy_review_state),'National review');
set local role authenticated;
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000007';
insert into privacy_qa values
 ('State reviewer sees authorized same-state profile city',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000401')->>'applicant_city'='Fictional Updated NC City'),
 ('State reviewer retains cross-state application and state but not profile city',
   public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') @> '{"applicant_city":null,"applicant_state":"SC","statement":"Cross-state profile review","status":"pending","audit":[]}'::jsonb),
 ('State reviewer cannot read application outside assigned jurisdiction',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000403') is null),
 ('Direct private RPC uses identical city masking',app_private.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') @> '{"applicant_city":null,"applicant_state":"SC"}'::jsonb);
select public.review_director_application('f0c41000-0000-4000-8000-000000000402','rejected','Privacy fixture reviewed within assigned jurisdiction');
insert into privacy_qa values ('Authorized cross-state application decision and audit retained with masked city',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') @> '{"applicant_city":null,"status":"rejected","audit":[{"decision":"rejected"}]}'::jsonb);
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000008';
insert into privacy_qa values
 ('National reviewer sees cross-state profile city for authorized state application',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000404')->>'applicant_city'='Fictional SC City'),
 ('National director does not bypass local application review routing',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') is null);
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000005';
insert into privacy_qa values
 ('Administrator retains authorized applicant city',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402')->>'applicant_city'='Fictional SC City');
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000006';
insert into privacy_qa values
 ('Ordinary authenticated player cannot read application',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') is null),
 ('Ordinary authenticated player cannot bypass wrapper',app_private.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') is null);
set local request.jwt.claim.sub='f0c41000-0000-4000-8000-000000000003';
insert into privacy_qa values
 ('Applicant cannot use reviewer-only detail RPC for their own application',public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402') is null);
reset role;
set local role anon;
set local request.jwt.claim.sub='';
do $$ begin
 perform public.get_director_application_detail('f0c41000-0000-4000-8000-000000000402');
 insert into privacy_qa values('Anonymous application detail execution denied',false);
exception when insufficient_privilege then insert into privacy_qa values('Anonymous application detail execution denied',true);end $$;
reset role;
select count(*) checks,count(*) filter(where passed) passed,
 coalesce(jsonb_agg(name) filter(where not passed),'[]'::jsonb) failures from privacy_qa;
do $$ begin if exists(select 1 from privacy_qa where not passed) then raise exception 'Privacy regression failed'; end if; end $$;
rollback;
