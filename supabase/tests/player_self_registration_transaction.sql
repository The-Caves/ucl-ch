-- Rollback-only acceptance coverage for player entry, exact partner notices,
-- existing director paths and tenant/role boundaries. Never hosted fixture data.
begin;
create temp table player_reg_qa(name text primary key,passed boolean not null);
grant select,insert on player_reg_qa to authenticated,anon;
create function pg_temp.qa_id(n int) returns uuid language sql immutable
as $$ select ('f0c47000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
grant execute on function pg_temp.qa_id(int) to authenticated,anon;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,banned_until)
select pg_temp.qa_id(n),'ucl-player-entry-qa-'||n||'@example.invalid',
       jsonb_build_object('display_name','Entry QA '||n),case when n=9 then null else now() end,
       case when n=8 then now()+interval '1 day' else null end
from generate_series(1,11)n;
update public.profiles p set display_name='Entry QA '||n,discoverable=n not in (2,4),state='NC'
 from generate_series(1,11)n where p.id=pg_temp.qa_id(n);
insert into app_private.platform_admins(user_id) values(pg_temp.qa_id(11));
insert into public.organizations(id,name,created_by) values
 (pg_temp.qa_id(101),'Registration QA',pg_temp.qa_id(1)),
 (pg_temp.qa_id(102),'Unrelated private organization',pg_temp.qa_id(10));
insert into app_private.director_appointments(user_id,role,state_code) values
 (pg_temp.qa_id(1),'local','NC'),(pg_temp.qa_id(10),'local','SC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status) values
 (pg_temp.qa_id(201),pg_temp.qa_id(101),'Player Entry QA','NC','local',now()+interval '1 day','scheduled'),
 (pg_temp.qa_id(202),pg_temp.qa_id(102),'Unrelated event','SC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,round_limit,entry_capacity,rounders_elimination_team_size,qualification_rounds,pairing_method,seeding_method,csr_min,registration_opens_at)
select pg_temp.qa_id(n),pg_temp.qa_id(case when n=309 then 102 else 101 end),pg_temp.qa_id(case when n=309 then 202 else 201 end),
 'Entry QA '||n,fmt,'single',4,cap,tm,case when tm is not null then 4 end,case when tm is not null then 'top_bottom' end,
 case when tm is not null then 'qualification' else 'manual' end,case when n=307 then 500 end,
 case when n=306 then now()+interval '1 hour' end
from (values (301,'singles',2,null::smallint),(302,'fixed_doubles',2,null::smallint),
 (303,'blind_draw_doubles',3,null::smallint),(304,'singles_swap',4,1::smallint),
 (305,'doubles_swap',4,2::smallint),(306,'singles',2,null::smallint),
 (307,'singles',2,null::smallint),(308,'singles',2,null::smallint),(309,'singles',2,null::smallint)) v(n,fmt,cap,tm);

insert into player_reg_qa values
 ('Default disabled for every historic/new tournament',not exists(select 1 from public.tournaments where id in(select pg_temp.qa_id(n) from generate_series(301,309)n) and player_registration_enabled)),
 ('No execute on individual core',not has_function_privilege('authenticated','app_private.individual_registration_core(uuid,uuid,text,uuid,boolean)','execute')),
 ('No execute on team core',not has_function_privilege('authenticated','app_private.team_registration_core(uuid,uuid,text,uuid,uuid,uuid,boolean)','execute')),
 ('No execute on pool core',not has_function_privilege('authenticated','app_private.pool_registration_core(public.events,public.tournaments,text,uuid,boolean)','execute')),
 ('No direct authenticated notices access',not has_table_privilege('authenticated','app_private.registration_notices','select')),
 ('No direct anonymous notices access',not has_table_privilege('anon','app_private.registration_notices','select'));

set local role anon;
do $$ begin
 begin perform public.player_registration_options(); insert into player_reg_qa values('Anonymous discovery denied',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Anonymous discovery denied',true); end;
 begin perform public.player_register(pg_temp.qa_id(201),pg_temp.qa_id(301),null::text); insert into player_reg_qa values('Anonymous registration denied',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Anonymous registration denied',true); end;
end $$;
reset role;

set local role authenticated;
do $$
declare e uuid:=pg_temp.qa_id(201); res jsonb; tokens jsonb; n int; notice uuid; before_read text;
begin
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(2)::text,true);
 insert into player_reg_qa values('Disabled registration absent from discovery',jsonb_array_length(public.player_registration_options())=0);
 begin perform public.player_register(e,pg_temp.qa_id(301),null::text); insert into player_reg_qa values('Disabled registration denied',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Disabled registration denied',true); end;
 begin perform public.set_player_registration(e,pg_temp.qa_id(301),0,true); insert into player_reg_qa values('Player cannot enable registration',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Player cannot enable registration',true); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(10)::text,true);
 begin perform public.set_player_registration(e,pg_temp.qa_id(301),0,true); insert into player_reg_qa values('Unrelated director cannot enable',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Unrelated director cannot enable',true); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(1)::text,true);
 for n in 301..307 loop
  res:=public.set_player_registration(e,pg_temp.qa_id(n),0,true);
  insert into player_reg_qa values('Director opt-in '||n,(res->>'player_registration_enabled')::boolean and (res->>'revision')::int=1);
 end loop;
 begin perform public.set_player_registration(e,pg_temp.qa_id(301),0,false); insert into player_reg_qa values('Stale director revision refused',false);
 exception when serialization_failure then insert into player_reg_qa values('Stale director revision refused',true); end;
 res:=public.set_player_registration(e,pg_temp.qa_id(301),1,true);
 insert into player_reg_qa values('Repeat opt-in is idempotent',(res->>'revision')::int=1);
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(2)::text,true);
 res:=public.player_registration_options();
 select jsonb_object_agg(v->>'tournament_id',v->>'configuration_token') into tokens from jsonb_array_elements(res) v;
 insert into player_reg_qa values('Only six open opted-in tournaments visible',jsonb_array_length(res)=6 and not exists(select 1 from jsonb_array_elements(res) v where v->>'event_id'<>e::text));
 insert into player_reg_qa values('No roster or private profile projection',not exists(select 1 from jsonb_array_elements(res) v where v ?| array['participants','email','city','organization_id','venue_id','profiles']));
 insert into player_reg_qa values('Literal bounded search',jsonb_array_length(public.player_registration_options('Entry QA 302'))=1 and jsonb_array_length(public.player_registration_options('%'))=0);
 begin perform public.player_register(pg_temp.qa_id(202),pg_temp.qa_id(301),(tokens->>(pg_temp.qa_id(301))::text)); insert into player_reg_qa values('Mismatched event and tournament denied',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Mismatched event and tournament denied',true); end;
 begin perform public.player_register(e,pg_temp.qa_id(306),null::text); insert into player_reg_qa values('Future registration window denied',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Future registration window denied',sqlerrm='The registration window is closed'); end;
 begin perform public.player_register(e,pg_temp.qa_id(307),(tokens->>(pg_temp.qa_id(307))::text)); insert into player_reg_qa values('Unrated player cannot bypass eligibility',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Unrated player cannot bypass eligibility',sqlerrm like 'Player does not meet%'); end;
 begin perform public.player_register(e,pg_temp.qa_id(301),(tokens->>(pg_temp.qa_id(301))::text),pg_temp.qa_id(3)); insert into player_reg_qa values('Singles cannot register another identity',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Singles cannot register another identity',true); end;
 for n in 301..305 loop
  if n<>302 then
   res:=public.player_register(e,pg_temp.qa_id(n),(tokens->>(pg_temp.qa_id(n))::text));
   insert into player_reg_qa values('Own registration accepted format '||n,(res->>'changed')::boolean and res->>'status'='registered');
   res:=public.player_register(e,pg_temp.qa_id(n),(tokens->>(pg_temp.qa_id(n))::text));
   insert into player_reg_qa values('Own registration idempotent format '||n,not (res->>'changed')::boolean);
  end if;
 end loop;
 insert into player_reg_qa values('Own registration status in discovery',exists(select 1 from jsonb_array_elements(public.player_registration_options()) v where v->>'tournament_id'=pg_temp.qa_id(301)::text and (v->>'already_registered')::boolean));
 begin perform public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text)); insert into player_reg_qa values('Doubles requires a partner',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Doubles requires a partner',true); end;
 begin perform public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(2)); insert into player_reg_qa values('Cannot partner self',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Cannot partner self',true); end;
 for n in 4..9 loop
  if n in (4,8,9) then
   begin perform public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(n)); insert into player_reg_qa values('Unavailable partner rejected '||n,false);
   exception when insufficient_privilege then insert into player_reg_qa values('Unavailable partner rejected '||n,true); end;
  end if;
 end loop;
 res:=public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(3));
 insert into player_reg_qa values('One player registers both team members',(res->>'changed')::boolean and res->>'status'='registered');
 res:=public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(3));
 insert into player_reg_qa values('Doubles duplicate request does not create a second registration',not (res->>'changed')::boolean);
 insert into player_reg_qa values('Actor has no partner notice',jsonb_array_length(public.my_registration_notices())=0);
 insert into player_reg_qa values('Actor sees only five own registrations',jsonb_array_length(public.my_player_registrations())=5);
 insert into player_reg_qa values('Own doubles partner is visible',exists(select 1 from jsonb_array_elements(public.my_player_registrations()) v where v->>'tournament_id'=pg_temp.qa_id(302)::text and v->>'partner_name'='Entry QA 3'));
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(3)::text,true);
 res:=public.my_registration_notices(); notice:=(res->0->>'id')::uuid;
 insert into player_reg_qa values('Partner receives exactly one unread notice',jsonb_array_length(res)=1 and res->0->>'actor_name'='Entry QA 2' and res->0->>'read_at' is null and notice is not null);
 res:=public.read_registration_notice(notice); before_read:=res->>'read_at';
 res:=public.read_registration_notice(notice);
 insert into player_reg_qa values('Recipient can mark notice read idempotently',before_read is not null and res->>'read_at'=before_read);
 res:=public.player_register(e,pg_temp.qa_id(301),(tokens->>(pg_temp.qa_id(301))::text));
 insert into player_reg_qa values('Second singles player reaches exact cap',(res->>'changed')::boolean);
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(5)::text,true);
 insert into player_reg_qa values('Unrelated player cannot read notices',jsonb_array_length(public.my_registration_notices())=0);
 insert into player_reg_qa values('Unrelated player cannot read other registrations',jsonb_array_length(public.my_player_registrations())=0);
 begin perform public.read_registration_notice(notice); insert into player_reg_qa values('Unrelated player cannot mark notice',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Unrelated player cannot mark notice',true); end;
 begin perform public.player_register(e,pg_temp.qa_id(301),(tokens->>(pg_temp.qa_id(301))::text)); insert into player_reg_qa values('Self registration cannot exceed singles capacity',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Self registration cannot exceed singles capacity',sqlerrm='Tournament capacity reached'); end;
 begin perform public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(3)); insert into player_reg_qa values('Partner already on team refused',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Partner already on team refused',sqlerrm like 'One or both players are already registered%'); end;
 res:=public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(6));
 insert into player_reg_qa values('Second team reaches exact team cap',(res->>'changed')::boolean);
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(7)::text,true);
 begin perform public.player_register(e,pg_temp.qa_id(302),(tokens->>(pg_temp.qa_id(302))::text),pg_temp.qa_id(1)); insert into player_reg_qa values('Self registration cannot exceed team capacity',false);
 exception when invalid_parameter_value then insert into player_reg_qa values('Self registration cannot exceed team capacity',sqlerrm='Team capacity reached'); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(8)::text,true);
 begin perform public.player_registration_options(); insert into player_reg_qa values('Banned actor denied',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Banned actor denied',true); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(9)::text,true);
 begin perform public.player_register(e,pg_temp.qa_id(303),(tokens->>(pg_temp.qa_id(303))::text)); insert into player_reg_qa values('Unconfirmed actor denied',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Unconfirmed actor denied',true); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(11)::text,true);
 begin perform public.player_registration_options(); insert into player_reg_qa values('Administrator cannot register as player',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Administrator cannot register as player',true); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(1)::text,true);
 res:=public.set_player_registration(e,pg_temp.qa_id(303),2,false);
 insert into player_reg_qa values('Director can disable after initial player entry',not (res->>'player_registration_enabled')::boolean);
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(5)::text,true);
 begin perform public.player_register(e,pg_temp.qa_id(303),(tokens->>(pg_temp.qa_id(303))::text)); insert into player_reg_qa values('Disabled after registration denies new player',false);
 exception when insufficient_privilege then insert into player_reg_qa values('Disabled after registration denies new player',true); end;
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(2)::text,true);
 insert into player_reg_qa values('Own registration remains visible after opt-out',exists(select 1 from jsonb_array_elements(public.my_player_registrations()) v where v->>'tournament_id'=pg_temp.qa_id(303)::text));
 perform set_config('request.jwt.claim.sub',pg_temp.qa_id(1)::text,true);
 res:=public.competition_registration_write(e,pg_temp.qa_id(308),'register',pg_temp.qa_id(4));
 insert into player_reg_qa values('Existing director path still registers private players without opt-in',(res->>'changed')::boolean);
end $$;
reset role;
insert into player_reg_qa values
 ('Two team notices exactly', (select count(*) from app_private.registration_notices where event_id=pg_temp.qa_id(201))=2),
 ('Two fixed doubles teams exactly',(select count(*) from public.tournament_entries where tournament_id=pg_temp.qa_id(302) and status='registered')=2),
 ('Four exact fixed doubles members',(select count(*) from public.entry_members where tournament_id=pg_temp.qa_id(302) and active)=4),
 ('No side-effect from failed restricted registration',(select count(*) from public.tournament_entries where tournament_id=pg_temp.qa_id(307))=0),
 ('No private hidden tournament entries from self-registration',(select count(*) from public.tournament_entries where tournament_id=pg_temp.qa_id(309))=0);
select count(*) as checks,count(*) filter(where passed) as passed,coalesce(jsonb_agg(name) filter(where not passed),'[]') as failures from player_reg_qa;
do $$ begin if exists(select 1 from player_reg_qa where not passed) then raise exception 'Player self-registration regression failed'; end if;end $$;
rollback;
