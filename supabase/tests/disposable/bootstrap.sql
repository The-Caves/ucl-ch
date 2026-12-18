-- Local disposable Supabase only. Mirror the managed RLS guard when the local
-- distribution does not supply it, so the first historical migration can replay.
do $$ begin
 if current_setting('server_version_num')::int / 10000 <> 17 or
    to_regclass('public.events') is not null or
    exists(select 1 from auth.users) then
   raise exception 'Expected a fresh disposable PostgreSQL 17 Supabase database';
 end if;
 if to_regprocedure('public.rls_auto_enable()') is null then
  execute $ddl$
   create function public.rls_auto_enable() returns event_trigger
   language plpgsql security definer set search_path='pg_catalog' as $func$
   declare cmd record; tbl name;
   begin
    for cmd in select * from pg_event_trigger_ddl_commands()
     where command_tag in ('CREATE TABLE','CREATE TABLE AS','SELECT INTO')
       and object_type in ('table','partitioned table')
    loop
     if cmd.schema_name='public' then
      select relname into tbl from pg_class where oid=cmd.objid;
      execute format('alter table if exists %I.%I enable row level security',cmd.schema_name,tbl);
     end if;
    end loop;
   end $func$
  $ddl$;
 end if;
 if not exists(select 1 from pg_event_trigger where evtfoid='public.rls_auto_enable()'::regprocedure and evtenabled<>'D') then
  execute 'create event trigger ucl_ci_ensure_rls on ddl_command_end when tag in (''CREATE TABLE'',''CREATE TABLE AS'',''SELECT INTO'') execute function public.rls_auto_enable()';
 end if;
end $$;
create schema ucl_disposable_ci;
revoke all on schema ucl_disposable_ci from public,anon,authenticated;
create table ucl_disposable_ci.marker (purpose text primary key);
insert into ucl_disposable_ci.marker values ('fresh-local-integration-database');
