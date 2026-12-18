-- Milestone 5.2B: additive anonymous read endpoints only. The approved 5.1
-- projections, publication writes, legacy directory and all RLS remain intact.
-- Apply after independent review, before deploying the 5.2B client.
create index events_spectator_local_day_idx on public.events(((starts_at at time zone time_zone)::date),starts_at,id)
 where spectator_published and status in ('scheduled','live','completed');
create index tournaments_spectator_event_format_idx on public.tournaments(organization_id,event_id,format)
 where spectator_published and status in ('registration','ready','live','completed');
create index matches_spectator_event_status_idx on public.matches(organization_id,event_id,status,tournament_id,match_number,id)
 where retired_by_repair is null;

-- Date bounds describe the venue-local start day, inclusive. Apply EVERY
-- filter before the bounded page; a private or cancelled child never satisfies
-- a format filter. No unbounded count, nationwide client scans or raw rows.
create function app_private.public_spectator_events_filtered(p_search text,p_state text,p_status text,p_from date,p_through date,p_format text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare off integer:=app_private.spectator_offset(p_offset); term text:=lower(btrim(coalesce(p_search,''))); items jsonb; more boolean;
begin
 if char_length(term)>80 or (p_state is not null and p_state !~ '^[A-Z]{2}$')
  or (p_status is not null and p_status not in ('scheduled','live','completed'))
  or (p_format is not null and p_format not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap'))
  or (p_from is not null and (not isfinite(p_from) or p_from<date '0001-01-01' or p_from>date '9999-12-31'))
  or (p_through is not null and (not isfinite(p_through) or p_through<date '0001-01-01' or p_through>date '9999-12-31'))
  or (p_from is not null and p_through is not null and p_from>p_through)
 then raise exception 'Invalid spectator filters' using errcode='22023';end if;
 with page as materialized (
  select e as row_data,e.starts_at,e.id from public.events e
  where e.spectator_published and e.status in ('scheduled','live','completed')
   and (p_state is null or e.state=p_state)
   and (p_status is null or app_private.spectator_event_status(e)=p_status)
   and (term='' or strpos(lower(e.name),term)>0 or strpos(lower(coalesce(e.city,'')),term)>0 or strpos(lower(coalesce(e.state,'')),term)>0 or strpos(lower(coalesce(e.venue,'')),term)>0)
   and (p_from is null or (e.starts_at at time zone e.time_zone)::date>=p_from)
   and (p_through is null or (e.starts_at at time zone e.time_zone)::date<=p_through)
   and (p_format is null or exists(
    select 1 from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id
     and t.spectator_published and t.status in ('registration','ready','live','completed') and t.format=p_format))
  order by e.starts_at,e.id limit 26 offset off
 ), visible as (select * from page order by starts_at,id limit 25)
 select coalesce(jsonb_agg(app_private.spectator_event_row(v.row_data) order by v.starts_at,v.id),'[]'::jsonb),(select count(*)>25 from page)
 into items,more from visible v;
 return app_private.spectator_envelope(jsonb_build_object('items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;

-- This is a single event-scoped query, not a fan-out into tournament RPCs.
-- Board assignments are included only by the existing safe match projection.
-- Live, ready/pending and final/bye groups are server-filtered before paging.
-- Ordinary void/cancelled/retired matches are not upcoming or official results.
create function app_private.public_spectator_event_scoreboard(p_event uuid,p_status text,p_format text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events; off integer:=app_private.spectator_offset(p_offset);items jsonb;more boolean;
begin
 if (p_status is not null and p_status not in ('live','upcoming','final'))
  or (p_format is not null and p_format not in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap'))
 then raise exception 'Invalid spectator scoreboard filters' using errcode='22023';end if;
 select * into e from public.events where id=p_event and spectator_published and status in ('scheduled','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 with page as materialized (
  select t as tournament_data,m as match_data,
   case when m.status='live' then 0 when m.status in ('ready','pending') then 1 else 2 end as group_order,
   case when m.status in ('final','void') then coalesce(m.spectator_updated_at,m.created_at) end as result_at,
   t.id as tournament_id,m.match_number,m.id
  from public.tournaments t join public.matches m on m.organization_id=t.organization_id and m.event_id=t.event_id and m.tournament_id=t.id
  where t.organization_id=e.organization_id and t.event_id=e.id and t.spectator_published and t.status in ('ready','live','completed')
   and (p_format is null or t.format=p_format)
   and m.retired_by_repair is null
   and (m.status in ('live','ready','final') or (m.status='pending' and m.bracket_side is not null) or (m.status='void' and m.bracket_resolution='bye'))
   and (p_status is null or (p_status='live' and m.status='live') or (p_status='upcoming' and m.status in ('ready','pending'))
     or (p_status='final' and (m.status='final' or (m.status='void' and m.bracket_resolution='bye'))))
  order by group_order,result_at desc nulls last,tournament_id,match_number,m.id limit 26 offset off
 ), visible as (select * from page order by group_order,result_at desc nulls last,tournament_id,match_number,id limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('tournament',app_private.spectator_tournament_row(e,v.tournament_data),
  'match',app_private.spectator_match_row(e,v.tournament_data,v.match_data))
  order by v.group_order,v.result_at desc nulls last,v.tournament_id,v.match_number,v.id),'[]'::jsonb),(select count(*)>25 from page)
 into items,more from visible v;
 return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),'items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;

-- Explicit grants only on new, bounded read functions. No private helper or
-- base table privilege expansion; publication checks authorize anonymous reads.
revoke all on function app_private.public_spectator_events_filtered(text,text,text,date,date,text,integer),app_private.public_spectator_event_scoreboard(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_events_filtered(text,text,text,date,date,text,integer),app_private.public_spectator_event_scoreboard(uuid,text,text,integer) to anon,authenticated;
create function public.public_spectator_events_filtered(p_search text default '',p_state text default null,p_status text default null,p_from date default null,p_through date default null,p_format text default null,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 select app_private.public_spectator_events_filtered(p_search,p_state,p_status,p_from,p_through,p_format,p_offset)
$$;
create function public.public_spectator_event_scoreboard(p_event uuid,p_status text default null,p_format text default null,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 select app_private.public_spectator_event_scoreboard(p_event,p_status,p_format,p_offset)
$$;
revoke all on function public.public_spectator_events_filtered(text,text,text,date,date,text,integer),public.public_spectator_event_scoreboard(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_events_filtered(text,text,text,date,date,text,integer),public.public_spectator_event_scoreboard(uuid,text,text,integer) to anon,authenticated;
