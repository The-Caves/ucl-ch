-- Milestone 5.4A: conditional transport for the existing public read models.
-- A version is a content validator, NOT an authorization capability. Always
-- perform the original scoped, visibility-checked read before comparing it.
-- No triggers, persisted cache, table grants, write paths or private RPCs change.
create function public.public_spectator_revalidate(
 p_endpoint text,p_parameters jsonb,p_known_version text
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare required text[]; snapshot jsonb; parameter text; value jsonb;
begin
 if p_known_version is null or p_known_version !~ '^[0-9a-f]{64}$'
  or p_parameters is null or jsonb_typeof(p_parameters)<>'object'
  or octet_length(p_parameters::text)>2048 then
  raise exception 'Invalid public snapshot validator' using errcode='22023';
 end if;
 -- Deliberately static dispatch. No dynamic SQL, arbitrary function calls,
 -- defaults for omitted fields, or ignored extras that could alias a scope.
 case p_endpoint
  when 'public_spectator_events_filtered' then required:=array['p_search','p_state','p_status','p_from','p_through','p_format','p_offset'];
  when 'public_spectator_event_scoreboard' then required:=array['p_event','p_status','p_format','p_offset'];
  when 'public_spectator_event' then required:=array['p_event','p_offset'];
  when 'public_spectator_tournament' then required:=array['p_event','p_tournament','p_offset'];
  when 'public_spectator_match' then required:=array['p_event','p_tournament','p_match'];
  when 'public_spectator_standings' then required:=array['p_event','p_tournament','p_offset'];
  when 'public_spectator_player_tracking' then required:=array['p_player','p_status','p_offset'];
  when 'public_spectator_bracket' then required:=array['p_event','p_tournament'];
  else raise exception 'Invalid public snapshot endpoint' using errcode='22023';
 end case;
 if not (p_parameters ?& required)
  or (select count(*) from jsonb_object_keys(p_parameters))<>cardinality(required) then
  raise exception 'Invalid public snapshot parameters' using errcode='22023';
 end if;
 foreach parameter in array required loop
  value:=p_parameters->parameter;
  if parameter='p_offset' then
   if jsonb_typeof(value)<>'number' or (value #>> '{}') !~ '^[0-9]{1,5}$' then
    raise exception 'Invalid public snapshot offset' using errcode='22023';
   end if;
  elsif parameter in ('p_event','p_tournament','p_match','p_player') then
   if jsonb_typeof(value)<>'string' or (value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid public snapshot scope' using errcode='22023';
   end if;
  elsif jsonb_typeof(value) not in ('string','null') then
   raise exception 'Invalid public snapshot filter' using errcode='22023';
  end if;
 end loop;
 -- Each original endpoint independently validates filters, pagination,
 -- publication inheritance, role-independent visibility and current privacy.
 -- The live projection also covers non-score changes (e.g. hidden profiles).
 case p_endpoint
  when 'public_spectator_events_filtered' then
   snapshot:=public.public_spectator_events_filtered(
    p_parameters->>'p_search',p_parameters->>'p_state',p_parameters->>'p_status',
    (p_parameters->>'p_from')::date,(p_parameters->>'p_through')::date,
    p_parameters->>'p_format',(p_parameters->>'p_offset')::integer);
  when 'public_spectator_event_scoreboard' then
   snapshot:=public.public_spectator_event_scoreboard(
    (p_parameters->>'p_event')::uuid,p_parameters->>'p_status',
    p_parameters->>'p_format',(p_parameters->>'p_offset')::integer);
  when 'public_spectator_event' then
   snapshot:=public.public_spectator_event((p_parameters->>'p_event')::uuid,(p_parameters->>'p_offset')::integer);
  when 'public_spectator_tournament' then
   snapshot:=public.public_spectator_tournament((p_parameters->>'p_event')::uuid,(p_parameters->>'p_tournament')::uuid,(p_parameters->>'p_offset')::integer);
  when 'public_spectator_match' then
   snapshot:=public.public_spectator_match((p_parameters->>'p_event')::uuid,(p_parameters->>'p_tournament')::uuid,(p_parameters->>'p_match')::uuid);
  when 'public_spectator_standings' then
   snapshot:=public.public_spectator_standings((p_parameters->>'p_event')::uuid,(p_parameters->>'p_tournament')::uuid,(p_parameters->>'p_offset')::integer);
  when 'public_spectator_player_tracking' then
   snapshot:=public.public_spectator_player_tracking((p_parameters->>'p_player')::uuid,p_parameters->>'p_status',(p_parameters->>'p_offset')::integer);
  when 'public_spectator_bracket' then
   snapshot:=public.public_spectator_bracket((p_parameters->>'p_event')::uuid,(p_parameters->>'p_tournament')::uuid);
 end case;
 -- A compact response proves only that this current, authorized projection
 -- has identical content. observed_at is fresh; all errors propagate unchanged.
 if snapshot->>'version'=p_known_version then
  return jsonb_build_object('schema_version',1,'version',snapshot->'version',
   'observed_at',snapshot->'observed_at','unchanged',true);
 end if;
 return snapshot;
end $$;
revoke all on function public.public_spectator_revalidate(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.public_spectator_revalidate(text,jsonb,text) to anon,authenticated;
comment on function public.public_spectator_revalidate(text,jsonb,text) is
 'Conditional public snapshot: re-read current authorized projection before comparing version. No private endpoints or cached authorization.';
