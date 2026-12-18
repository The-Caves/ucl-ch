-- Run against the disposable database or UCL staging after foundation migrations.
-- Each row must pass. This read-only catalog test is NOT a real JWT test.
begin;
create temporary table foundation_qa as
with expected(name) as (
  values ('events'),('tournaments'),('event_participants'),('tournament_entries'),
  ('entry_members'),('event_boards'),('matches'),('match_rounds')
), tables as (
  select e.name,c.oid,c.relrowsecurity from expected e
  left join pg_namespace n on n.nspname='public'
  left join pg_class c on c.relnamespace=n.oid and c.relname=e.name and c.relkind='r'
), checks as (
  select name || ': RLS' as test, coalesce(relrowsecurity,false) as passed from tables
  union all
  select name || ': no anonymous access', coalesce(not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),false) from tables
  union all
  select name || ': authenticated read only', coalesce(has_table_privilege('authenticated',oid,'SELECT') and not has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),false) from tables
  union all
  select name || ': manager policy only', (
    select count(*)=1 and bool_and(cmd='SELECT' and roles=array['authenticated']::name[] and qual like '%is_org_manager(organization_id)%')
    from pg_policies where schemaname='public' and tablename=name
  ) from tables
  union all
  select 'round ledger: server append only',
    has_table_privilege('service_role','public.match_rounds','INSERT') and
    not has_table_privilege('service_role','public.match_rounds','UPDATE,DELETE,TRUNCATE')
  union all
  select 'round ledger: request id unique', exists (
    select 1 from pg_constraint where conrelid='public.match_rounds'::regclass
      and contype='u' and pg_get_constraintdef(oid)='UNIQUE (request_id)'
  )
  union all
  select 'round ledger: composite match/thrower foreign keys', (
    select count(*)=3 from pg_constraint where conrelid='public.match_rounds'::regclass and contype='f'
      and cardinality(conkey)>=5
  )
  union all
  select 'round ledger: both points fields generated', (
    select count(*)=2 from pg_attribute where attrelid='public.match_rounds'::regclass
      and attname in ('a_points','b_points') and attgenerated='s'
  )
  union all
  select 'boards: one occupied live board per event', exists (
    select 1 from pg_index i join pg_class c on c.oid=i.indexrelid
    where c.relname='matches_one_live_per_board_idx' and i.indisunique and i.indpred is not null
  )
  union all
  select 'auth: self access RPC invoker and authenticated only', exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='get_my_access'
      and not p.prosecdef and not has_function_privilege('anon',p.oid,'EXECUTE')
      and has_function_privilege('authenticated',p.oid,'EXECUTE')
  )
  union all
  select 'auth: org role assignments cannot be written by clients',
    not has_table_privilege('authenticated','public.organization_memberships','INSERT,UPDATE,DELETE,TRUNCATE')
    and not has_table_privilege('anon','public.organization_memberships','INSERT,UPDATE,DELETE,TRUNCATE')
)
select * from checks;
select count(*) as total_checks, count(*) filter(where passed is true) as passed,
       coalesce(jsonb_agg(test) filter(where passed is distinct from true),'[]'::jsonb) as failed
from foundation_qa;

do $$ begin
 if exists(select 1 from foundation_qa where passed is distinct from true) or not exists(select 1 from foundation_qa) then
  raise exception 'Foundation catalog regression failed: %',(select string_agg(test,', ') from foundation_qa where passed is distinct from true);
 end if;
end $$;
rollback;
