-- Rollback-only actual database regression for mixed-child event lifecycle.
begin;
create temporary table status_qa(name text primary key,passed boolean not null);
grant select,insert on status_qa to authenticated;
insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
select ('f0c42000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'ucl-status-fixture-'||n||'@example.invalid',jsonb_build_object('display_name','Status Fixture '||n),now()
from generate_series(1,5)n;
insert into public.organizations(id,name,created_by) values
 ('f0c42000-0000-4000-8000-000000000101','Status Fixture Org','f0c42000-0000-4000-8000-000000000001');
insert into app_private.director_appointments(user_id,role,state_code) values('f0c42000-0000-4000-8000-000000000001','local','NC');
insert into public.events(id,organization_id,name,state,event_tier,starts_at,status)
values('f0c42000-0000-4000-8000-000000000201','f0c42000-0000-4000-8000-000000000101','Status Fixture Event','NC','local',now()+interval '1 day','scheduled');
insert into public.tournaments(id,organization_id,event_id,name,format,elimination,seeding_method,round_limit)
select ('f0c42000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'f0c42000-0000-4000-8000-000000000101','f0c42000-0000-4000-8000-000000000201','Status Fixture '||n,'singles','single','manual',1
from generate_series(301,302)n;
set local role authenticated;
set local request.jwt.claim.sub='f0c42000-0000-4000-8000-000000000001';
do $$
declare e uuid:='f0c42000-0000-4000-8000-000000000201';
 t1 uuid:='f0c42000-0000-4000-8000-000000000301';t2 uuid:='f0c42000-0000-4000-8000-000000000302';
 r jsonb;m jsonb;board uuid;rev bigint; t uuid; i int;
begin
 r:=public.director_operations('competition','scheduled','','newest',0,null);
 insert into status_qa values('Initially scheduled and not live',r->'counts'->>'scheduled'='1' and r->'counts'->>'live'='0' and r->'events'->0->>'status'='scheduled');
 for i in 2..3 loop
  r:=public.competition_registration_write(e,t1,'register',('f0c42000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
  perform public.competition_registration_write(e,t1,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t1,'prepare',null);perform public.competition_seed_write(e,t1,'lock',(r->>'id')::uuid);
 perform public.competition_generate_bracket(e,t1);
 r:=public.competition_event_detail(e,0);
 insert into status_qa values('Unplayed ready bracket does not mark event live',r->'event'->>'operational_status'='scheduled');
 board:=(public.competition_board_command(e,'add',null,null,null,'Status QA Board')->>'id')::uuid;
 m:=public.competition_board_floor(e)->'ready'->0;
 perform public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);
 r:=public.competition_event_detail(e,0);
 rev:=(r->'event'->>'revision')::bigint;
 insert into status_qa values
 ('Actual assignment derives live without mutating stored parent',r->'event'->>'status'='scheduled' and r->'event'->>'operational_status'='live'),
 ('Board floor uses same derived operational status',public.competition_board_floor(e)->>'operational_status'='live'),
 ('Tournament detail keeps lifecycle and operational status distinct',public.competition_record(e,t2,false,null,0,'')->'event'->>'status'='scheduled' and public.competition_record(e,t2,false,null,0,'')->'event'->>'operational_status'='live'),
 ('Close unavailable with live and draft children',r->>'can_close'='false');
 r:=public.director_operations('competition','live','','newest',0,null);
 insert into status_qa values('Dashboard count and filter agree on live',r->'counts'->>'live'='1' and r->'counts'->>'scheduled'='0' and r->'events'->0->>'status'='live' and r->'events'->0->>'lifecycle_status'='scheduled');
 r:=public.director_operations('competition','scheduled','','newest',0,null);
 insert into status_qa values('Live event excluded from upcoming filter',jsonb_array_length(r->'events')=0);
 -- The sibling can still register, check in, seed and generate while t1 is live.
 for i in 4..5 loop
  r:=public.competition_registration_write(e,t2,'register',('f0c42000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);
  perform public.competition_registration_write(e,t2,'check_in',(r->>'participant_id')::uuid);
 end loop;
 r:=public.competition_seed_write(e,t2,'prepare',null);perform public.competition_seed_write(e,t2,'lock',(r->>'id')::uuid);
 perform public.competition_generate_bracket(e,t2);
 insert into status_qa values('Sibling registration, check-in and seed remain available',public.competition_record(e,t2,false,null,0,'')->'tournament'->>'status'='ready');
 begin
  perform public.competition_event_lifecycle(e,rev,'close','Premature QA close');
  insert into status_qa values('Premature close rejected',false);
 exception when invalid_parameter_value then insert into status_qa values('Premature close rejected',true); end;
 m:=public.competition_board_floor(e)->'boards'->0->'match';
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,
 (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
 r:=public.competition_event_detail(e,0);
 insert into status_qa values('Event remains operationally live after first child finishes',r->'event'->>'operational_status'='live' and r->>'can_close'='false');
 m:=public.competition_board_floor(e)->'ready'->0;
 perform public.competition_board_command(e,'assign',board,(m->>'id')::uuid,(m->>'version')::bigint);
 m:=public.competition_board_floor(e)->'boards'->0->'match';
 m:=public.competition_director_round(e,(m->>'id')::uuid,gen_random_uuid(),(m->>'version')::bigint,1,
 (m->'a_members'->0->>'id')::uuid,(m->'b_members'->0->>'id')::uuid,4,0,0,0)->'match';
 r:=public.competition_event_detail(e,0);
 insert into status_qa values('All children complete, event awaits explicit close',r->>'can_close'='true' and r->'event'->>'operational_status'='live');
 r:=public.competition_event_lifecycle(e,(r->'event'->>'revision')::bigint,'close','All QA tournaments complete');
 insert into status_qa values('Explicit close changes operational status to completed',public.competition_event_detail(e,0)->'event'->>'operational_status'='completed');
 r:=public.director_operations('competition','completed','','newest',0,null);
 insert into status_qa values('Completed count and filter agree',r->'counts'->>'completed'='1' and r->'counts'->>'live'='0' and r->'events'->0->>'status'='completed');
 r:=public.competition_event_lifecycle(e,(public.competition_event_detail(e,0)->'event'->>'revision')::bigint,'reopen','QA correction access');
 insert into status_qa values('Correction reopen remains live but registration locked',public.competition_event_detail(e,0)->'event'->>'status'='live');
 begin
  perform public.competition_registration_write(e,t2,'register','f0c42000-0000-4000-8000-000000000001');
  insert into status_qa values('Reopen cannot permit new registration',false);
 exception when invalid_parameter_value then insert into status_qa values('Reopen cannot permit new registration',true); end;
end $$;
reset role;
select count(*) checks,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]'::jsonb) failures from status_qa;
do $$ begin if exists(select 1 from status_qa where not passed) then raise exception 'Operational status regression failed'; end if; end $$;
rollback;
