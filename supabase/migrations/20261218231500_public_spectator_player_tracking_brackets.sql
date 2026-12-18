-- Milestone 5.3A. Additive public reads only; leave the existing directory,
-- player-match endpoint, scoring, registration and publication writes intact.
-- A requested player must be currently discoverable. Determine their side
-- from scoped entry membership, never names or a viewer-supplied identity.
create function app_private.public_spectator_player_tracking(p_player uuid,p_status text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare off integer:=app_private.spectator_offset(p_offset); label jsonb; items jsonb; more boolean;
begin
 if p_status is not null and p_status not in ('live','upcoming','final') then
  raise exception 'Invalid public player match status' using errcode='22023';
 end if;
 label:=app_private.spectator_profile(p_player);
 if label is null then raise exception 'Public player unavailable' using errcode='42501';end if;
 with candidates as (
  select m.id,m.match_number,m.status,e.starts_at,
   case when bool_or(m.a_entry_id=em.entry_id) is true and bool_or(m.b_entry_id=em.entry_id) is not true then 'a'
        when bool_or(m.b_entry_id=em.entry_id) is true and bool_or(m.a_entry_id=em.entry_id) is not true then 'b' end as player_side,
   case when m.status='live' then 0 when m.status in ('ready','pending') then 1 else 2 end as group_order,
   case when m.status in ('final','void') then coalesce(m.spectator_updated_at,m.created_at) end as result_at
  from public.event_participants ep join public.entry_members em
   on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id and em.active
  join public.events e on e.organization_id=em.organization_id and e.id=em.event_id
   and e.spectator_published and e.status in ('scheduled','live','completed')
  join public.tournaments t on t.organization_id=em.organization_id and t.event_id=em.event_id and t.id=em.tournament_id
   and t.spectator_published and t.status in ('ready','live','completed')
  join public.matches m on m.organization_id=em.organization_id and m.event_id=em.event_id and m.tournament_id=em.tournament_id
   and (m.a_entry_id=em.entry_id or m.b_entry_id=em.entry_id)
  where ep.profile_id=p_player and m.retired_by_repair is null
   and (m.status in ('live','ready','final') or (m.status='pending' and m.bracket_side is not null)
    or (m.status='void' and m.bracket_resolution='bye'))
   and (p_status is null or (p_status='live' and m.status='live')
    or (p_status='upcoming' and m.status in ('ready','pending'))
    or (p_status='final' and (m.status='final' or (m.status='void' and m.bracket_resolution='bye'))))
  group by m.id,m.match_number,m.status,e.starts_at,m.spectator_updated_at,m.created_at
 ), page as materialized (
  select * from candidates order by group_order,result_at desc nulls last,starts_at desc,match_number,id limit 26 offset off
 ), visible as (select * from page order by group_order,result_at desc nulls last,starts_at desc,match_number,id limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('event',app_private.spectator_event_row(e),'tournament',app_private.spectator_tournament_row(e,t),
   'match',app_private.spectator_match_row(e,t,m),'player_side',v.player_side)
    order by v.group_order,v.result_at desc nulls last,v.starts_at desc,v.match_number,v.id),'[]'::jsonb),
   (select count(*)>25 from page) into items,more from visible v
 join public.matches m on m.id=v.id join public.events e on e.organization_id=m.organization_id and e.id=m.event_id
 join public.tournaments t on t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id;
 -- Echo only the already-public directory identifier of the requested player;
 -- neither teammate nor opponent profile identifiers are included.
 return app_private.spectator_envelope(jsonb_build_object('player',label||jsonb_build_object('id',p_player),
  'items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;
revoke all on function app_private.public_spectator_player_tracking(uuid,text,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_player_tracking(uuid,text,integer) to anon,authenticated;
create function public.public_spectator_player_tracking(p_player uuid,p_status text default null,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 select app_private.public_spectator_player_tracking(p_player,p_status,p_offset)
$$;
revoke all on function public.public_spectator_player_tracking(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_player_tracking(uuid,text,integer) to anon,authenticated;

-- A complete elimination graph is bounded by the existing 128-entry launch
-- limit: at most 255 nodes including a conditional reset. Fail closed if an
-- unexpected legacy graph exceeds this limit, rather than silently truncating
-- championship or loser paths. Qualification matches are not graph nodes.
create function app_private.public_spectator_bracket(p_event uuid,p_tournament uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments;items jsonb;
begin
 select * into e from public.events where id=p_event and spectator_published and status in ('scheduled','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament
  and spectator_published and status in ('registration','ready','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 with graph as materialized (
  select m as row_data,m.match_number,m.id from public.matches m
   where t.status in ('ready','live','completed') and m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id
    and m.bracket_side is not null and m.retired_by_repair is null
   order by m.match_number,m.id limit 256
 )
 select coalesce(jsonb_agg(app_private.spectator_match_row(e,t,g.row_data) order by g.match_number,g.id),'[]'::jsonb)
 into items from graph g;
 if jsonb_array_length(items)>255 then raise exception 'Public bracket exceeds graph limit' using errcode='22023';end if;
 return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),
  'tournament',app_private.spectator_tournament_row(e,t),'items',items));
end $$;
revoke all on function app_private.public_spectator_bracket(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.public_spectator_bracket(uuid,uuid) to anon,authenticated;
create function public.public_spectator_bracket(p_event uuid,p_tournament uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select app_private.public_spectator_bracket(p_event,p_tournament)
$$;
revoke all on function public.public_spectator_bracket(uuid,uuid) from public,anon,authenticated;
grant execute on function public.public_spectator_bracket(uuid,uuid) to anon,authenticated;
