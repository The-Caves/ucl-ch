-- Milestone 5.1. A new, independently opted-in public read surface. Existing
-- code-based private shares, player discovery, registration and scoring stay
-- unchanged. Every existing/new record is private by default.
alter table public.events add column spectator_published boolean not null default false,
 add column spectator_published_at timestamptz,
 add column spectator_publication_version bigint not null default 0 check(spectator_publication_version>=0),
 add column spectator_updated_at timestamptz,
 add constraint events_spectator_opt_in check(spectator_published=(spectator_published_at is not null));
alter table public.tournaments add column spectator_published boolean not null default false,
 add column spectator_published_at timestamptz,
 add column spectator_publication_version bigint not null default 0 check(spectator_publication_version>=0),
 add column spectator_updated_at timestamptz,
 add constraint tournaments_spectator_opt_in check(spectator_published=(spectator_published_at is not null));
alter table public.matches add column spectator_updated_at timestamptz;

-- Explicit partial indexes; no existing grant or RLS policy is changed.
create index events_spectator_page_idx on public.events(starts_at,id)
 where spectator_published and status in ('scheduled','live','completed');
create index events_spectator_state_page_idx on public.events(state,starts_at,id)
 where spectator_published and status in ('scheduled','live','completed');
create index tournaments_spectator_page_idx on public.tournaments(organization_id,event_id,id)
 where spectator_published and status in ('registration','ready','live','completed');

-- Stamp only relevant same-row changes: no additional lock or hot aggregate
-- row in the score transaction. Existing historical rows are not backfilled.
-- Timestamp denotes the server write time of the committed row, not physical
-- commit-clock time. A public read never emits private revisions/timestamps.
create function app_private.stamp_spectator_event()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status not in ('scheduled','live','completed') then
  if new.spectator_published then new.spectator_publication_version:=new.spectator_publication_version+1; end if;
  new.spectator_published:=false; new.spectator_published_at:=null;
 end if;
 if row(new.name,new.venue,new.city,new.state,new.starts_at,new.ends_at,new.time_zone,new.event_tier,new.status,new.spectator_published,new.spectator_published_at)
 is distinct from row(old.name,old.venue,old.city,old.state,old.starts_at,old.ends_at,old.time_zone,old.event_tier,old.status,old.spectator_published,old.spectator_published_at)
 then new.spectator_updated_at:=clock_timestamp(); end if;
 return new;
end $$;
create function app_private.stamp_spectator_tournament()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status not in ('registration','ready','live','completed') then
  if new.spectator_published then new.spectator_publication_version:=new.spectator_publication_version+1; end if;
  new.spectator_published:=false; new.spectator_published_at:=null;
 end if;
 if row(new.name,new.format,new.elimination,new.starts_at,new.ends_at,new.status,new.spectator_published,new.spectator_published_at)
 is distinct from row(old.name,old.format,old.elimination,old.starts_at,old.ends_at,old.status,old.spectator_published,old.spectator_published_at)
 then new.spectator_updated_at:=clock_timestamp(); end if;
 return new;
end $$;
create function app_private.stamp_spectator_match()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then new.spectator_updated_at:=clock_timestamp();
 elsif row(new.version,new.status,new.a_score,new.b_score,new.a_entry_id,new.b_entry_id,new.board_id,new.bracket_side,new.bracket_round,new.bracket_slot,new.bracket_resolution,new.bye_winner_entry_id,new.forfeit_winner_entry_id,new.retired_by_repair)
 is distinct from row(old.version,old.status,old.a_score,old.b_score,old.a_entry_id,old.b_entry_id,old.board_id,old.bracket_side,old.bracket_round,old.bracket_slot,old.bracket_resolution,old.bye_winner_entry_id,old.forfeit_winner_entry_id,old.retired_by_repair)
 then new.spectator_updated_at:=clock_timestamp(); end if;
 return new;
end $$;
revoke all on function app_private.stamp_spectator_event(),app_private.stamp_spectator_tournament(),app_private.stamp_spectator_match() from public,anon,authenticated;
create trigger ucl_spectator_event_stamp before update on public.events for each row execute function app_private.stamp_spectator_event();
create trigger ucl_spectator_tournament_stamp before update on public.tournaments for each row execute function app_private.stamp_spectator_tournament();
create trigger ucl_spectator_match_stamp before insert or update on public.matches for each row execute function app_private.stamp_spectator_match();

-- The event must be explicitly public and the child separately opted in.
-- Do not reuse organization.public_listing, registration opt-in, code shares
-- or private operational status (private siblings must not influence public status).
-- Event withdrawal clears child opt-ins atomically. Republish starts with no
-- children, including after any earlier lifecycle change. Existing share codes
-- are independent private capabilities and are NOT revoked by publication.
create function app_private.set_spectator_publication(p_event uuid,p_event_revision bigint,p_event_publication_version bigint,p_tournament uuid,p_tournament_revision bigint,p_tournament_publication_version bigint,p_published boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e public.events;t public.tournaments; old_flag boolean; children integer:=0;
begin
 select * into e from public.events where id=p_event for update;
 if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
 perform app_private.lock_competition_grants(e.organization_id,e.state,e.event_tier);
 if p_published is null or p_event_revision is null or p_event_publication_version is null then raise exception 'Publication requires a reviewed state' using errcode='22023';end if;
 if e.revision<>p_event_revision or e.spectator_publication_version<>p_event_publication_version then raise exception 'Publication settings changed. Refresh and review.' using errcode='40001';end if;
 if p_tournament is not null then
  select * into t from public.tournaments where organization_id=e.organization_id and event_id=e.id and id=p_tournament for update;
  if not found then raise exception 'Competition unavailable' using errcode='42501';end if;
  if p_tournament_revision is null or p_tournament_publication_version is null or t.revision<>p_tournament_revision or t.spectator_publication_version<>p_tournament_publication_version then raise exception 'Publication settings changed. Refresh and review.' using errcode='40001';end if;
  if p_published and (not e.spectator_published or e.status not in ('scheduled','live','completed') or t.status not in ('registration','ready','live','completed')) then
   raise exception 'Publish an eligible event before publishing a non-draft tournament' using errcode='22023';
  end if;
  old_flag:=t.spectator_published;
  if old_flag=p_published then return jsonb_build_object('changed',false,'published',p_published,'event_id',e.id,'tournament_id',t.id);end if;
  update public.tournaments set spectator_published=p_published,spectator_published_at=case when p_published then clock_timestamp() end,spectator_publication_version=spectator_publication_version+1
   where organization_id=e.organization_id and event_id=e.id and id=t.id;
 else
  if p_tournament_revision is not null or p_tournament_publication_version is not null then raise exception 'Invalid publication scope' using errcode='22023';end if;
  if p_published and e.status not in ('scheduled','live','completed') then raise exception 'Schedule the event before publishing' using errcode='22023';end if;
  old_flag:=e.spectator_published;
  if old_flag=p_published then return jsonb_build_object('changed',false,'published',p_published,'event_id',e.id,'tournament_id',null);end if;
  update public.events set spectator_published=p_published,spectator_published_at=case when p_published then clock_timestamp() end,spectator_publication_version=spectator_publication_version+1 where id=e.id;
  update public.tournaments set spectator_published=false,spectator_published_at=null,spectator_publication_version=spectator_publication_version+1
   where organization_id=e.organization_id and event_id=e.id and spectator_published;
  get diagnostics children=row_count;
 end if;
 insert into app_private.authorization_audit(actor_user_id,action,organization_id,details)
 values((select auth.uid()),'competition_spectator_publication',e.organization_id,
  jsonb_build_object('event_id',e.id,'tournament_id',p_tournament,'before',old_flag,'after',p_published,'withdrawn_children',children));
 return jsonb_build_object('changed',true,'published',p_published,'event_id',e.id,'tournament_id',p_tournament,'withdrawn_children',children);
end $$;
revoke all on function app_private.set_spectator_publication(uuid,bigint,bigint,uuid,bigint,bigint,boolean) from public,anon,authenticated;
grant execute on function app_private.set_spectator_publication(uuid,bigint,bigint,uuid,bigint,bigint,boolean) to authenticated;
create function public.set_spectator_publication(p_event uuid,p_event_revision bigint,p_event_publication_version bigint,p_tournament uuid,p_tournament_revision bigint,p_tournament_publication_version bigint,p_published boolean)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select app_private.set_spectator_publication(p_event,p_event_revision,p_event_publication_version,p_tournament,p_tournament_revision,p_tournament_publication_version,p_published)
$$;
revoke all on function public.set_spectator_publication(uuid,bigint,bigint,uuid,bigint,bigint,boolean) from public,anon,authenticated;
grant execute on function public.set_spectator_publication(uuid,bigint,bigint,uuid,bigint,bigint,boolean) to authenticated;

-- Internal, invoker-only allowlist helpers. None is executable by clients.
-- Explicitly exclude guests, hidden, banned, unconfirmed, anon and admin
-- profiles rather than trusting raw guest/entry/participant display strings.
create function app_private.spectator_profile(p_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('name',p.display_name,'state',p.state)
 from public.profiles p join auth.users u on u.id=p.id
 where p.id=p_id and p.discoverable and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=now())
  and not exists(select 1 from app_private.platform_admins a where a.user_id=p.id and a.disabled_at is null)
$$;
create function app_private.spectator_event_status(e public.events)
returns text language sql stable security invoker set search_path='' as $$
 select case when e.status='scheduled' and exists(select 1 from public.tournaments t
  where t.organization_id=e.organization_id and t.event_id=e.id and t.spectator_published and t.status in ('live','completed'))
  then 'live' else e.status end
$$;
create function app_private.spectator_event_row(e public.events)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',e.id,'name',e.name,'city',e.city,'state',e.state,'venue',e.venue,
  'starts_at',e.starts_at,'ends_at',e.ends_at,'time_zone',e.time_zone,'tier',e.event_tier,
  'status',app_private.spectator_event_status(e),'published_at',e.spectator_published_at,'updated_at',e.spectator_updated_at)
$$;
create function app_private.spectator_tournament_row(e public.events,t public.tournaments)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',t.id,'event_id',e.id,'name',t.name,'format',t.format,'elimination',t.elimination,
  'status',t.status,'starts_at',coalesce(t.starts_at,e.starts_at),'ends_at',coalesce(t.ends_at,e.ends_at),
  'published_at',t.spectator_published_at,'updated_at',greatest(e.spectator_updated_at,t.spectator_updated_at))
$$;
create function app_private.spectator_entry(m public.matches,p_entry uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select case when p_entry is null then null else jsonb_build_object('id',p_entry,'players',coalesce((
  select jsonb_agg(coalesce(app_private.spectator_profile(ep.profile_id),jsonb_build_object('name','Private Player','state',null)) order by em.slot)
  from public.entry_members em join public.event_participants ep
   on ep.organization_id=em.organization_id and ep.event_id=em.event_id and ep.id=em.participant_id
  where em.organization_id=m.organization_id and em.event_id=m.event_id and em.tournament_id=m.tournament_id
   and em.entry_id=p_entry and em.active
 ),'[]'::jsonb)) end
$$;
create function app_private.spectator_match_row(e public.events,t public.tournaments,m public.matches)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',m.id,'event_id',e.id,'tournament_id',t.id,'match_number',m.match_number,
  'status',m.status,'rounder_round',m.rounder_round,'bracket_side',m.bracket_side,'bracket_round',m.bracket_round,
  'bracket_slot',m.bracket_slot,'conditional_reset',m.conditional_reset,'resolution',m.bracket_resolution,
  'a',app_private.spectator_entry(m,m.a_entry_id),'b',app_private.spectator_entry(m,m.b_entry_id),
  'score_a',m.a_score,'score_b',m.b_score,'score_version',m.version,
  -- Resolution describes bracket topology; result_type explains the outcome.
  -- Keep the recorded score even when the explicitly forfeited winner trails.
  'result_type',case when m.status='final' and m.forfeit_winner_entry_id is not null then 'forfeit'
   when m.bracket_resolution='bye' then 'bye' when m.status='final' then 'played' end,
  'winner_entry_id',case when m.status='final' then coalesce(m.forfeit_winner_entry_id,case when m.a_score>m.b_score then m.a_entry_id else m.b_entry_id end) when m.bracket_resolution='bye' then m.bye_winner_entry_id end,
  'board',(select b.label from public.event_boards b where b.organization_id=m.organization_id and b.event_id=m.event_id and b.id=m.board_id and b.enabled and m.status='live'),
  'sources',coalesce((select jsonb_agg(jsonb_build_object('slot',s.target_slot,'match_id',s.source_match_id,'outcome',s.source_outcome) order by s.target_slot)
   from app_private.bracket_match_sources s join public.matches sm on sm.organization_id=s.organization_id and sm.event_id=s.event_id
    and sm.tournament_id=s.tournament_id and sm.id=s.source_match_id and sm.retired_by_repair is null
   where s.organization_id=m.organization_id and s.event_id=m.event_id and s.tournament_id=m.tournament_id and s.target_match_id=m.id),'[]'::jsonb),
  'updated_at',greatest(e.spectator_updated_at,t.spectator_updated_at,m.spectator_updated_at,m.created_at, m.last_assigned_at))
$$;
-- Version hashes are scoped to the returned safe content, not private revision
-- counters. A response is not a cached authorization grant. Never serve stale
-- data on authorization failure; no public CDN cache until 5.4 review.
create function app_private.spectator_envelope(p_payload jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
 select p_payload||jsonb_build_object('schema_version',1,'version',encode(sha256(convert_to(p_payload::text,'UTF8')),'hex'),'observed_at',statement_timestamp())
$$;
create function app_private.spectator_offset(p_offset integer)
returns integer language plpgsql immutable security invoker set search_path='' as $$
begin
 if p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Invalid spectator page offset' using errcode='22023';end if;
 return p_offset;
end $$;
revoke all on function app_private.spectator_profile(uuid),app_private.spectator_event_status(public.events),app_private.spectator_event_row(public.events),app_private.spectator_tournament_row(public.events,public.tournaments),app_private.spectator_entry(public.matches,uuid),app_private.spectator_match_row(public.events,public.tournaments,public.matches),app_private.spectator_envelope(jsonb),app_private.spectator_offset(integer) from public,anon,authenticated;

-- Discovery: fixed 25+1 rows, literal search, explicit state and status.
create function app_private.public_spectator_events(p_search text,p_state text,p_status text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare off integer:=app_private.spectator_offset(p_offset); term text:=lower(btrim(coalesce(p_search,''))); items jsonb; more boolean;
begin
 if char_length(term)>80 or (p_state is not null and p_state !~ '^[A-Z]{2}$')
  or (p_status is not null and p_status not in ('scheduled','live','completed')) then raise exception 'Invalid spectator search' using errcode='22023';end if;
 with page as materialized (
  select e as row_data,e.starts_at,e.id from public.events e where e.spectator_published and e.status in ('scheduled','live','completed')
   and (p_state is null or e.state=p_state) and (p_status is null or app_private.spectator_event_status(e)=p_status)
   and (term='' or strpos(lower(e.name),term)>0 or strpos(lower(coalesce(e.city,'')),term)>0 or strpos(lower(coalesce(e.state,'')),term)>0 or strpos(lower(coalesce(e.venue,'')),term)>0)
   order by e.starts_at,e.id limit 26 offset off
 ), visible as (select * from page order by starts_at,id limit 25)
 select coalesce(jsonb_agg(app_private.spectator_event_row(v.row_data) order by v.starts_at,v.id),'[]'::jsonb),(select count(*)>25 from page)
 into items,more from visible v;
 return app_private.spectator_envelope(jsonb_build_object('items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;

create function app_private.public_spectator_event(p_event uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events; off integer:=app_private.spectator_offset(p_offset);items jsonb;more boolean;
begin
 select * into e from public.events where id=p_event and spectator_published and status in ('scheduled','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 with page as materialized (
  select t as row_data,t.id from public.tournaments t where t.organization_id=e.organization_id and t.event_id=e.id and t.spectator_published and t.status in ('registration','ready','live','completed')
  order by t.id limit 26 offset off
 ), visible as (select * from page order by id limit 25)
 select coalesce(jsonb_agg(app_private.spectator_tournament_row(e,v.row_data) order by v.id),'[]'::jsonb),(select count(*)>25 from page)
 into items,more from visible v;
 return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),'items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;

-- Bounded tournament graph and score pages. Retired repair nodes never appear.
-- Pending/void bracket nodes retain legitimate bye/reset topology, not raw
-- roster/registration information. No match read is possible by a lone UUID.
create function app_private.public_spectator_tournament(p_event uuid,p_tournament uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments;off integer:=app_private.spectator_offset(p_offset);items jsonb;more boolean;
begin
 select * into e from public.events where id=p_event and spectator_published and status in ('scheduled','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where id=p_tournament and organization_id=e.organization_id and event_id=e.id
  and spectator_published and status in ('registration','ready','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 with page as materialized (select m as row_data,m.match_number,m.id from public.matches m where t.status in ('ready','live','completed') and m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.retired_by_repair is null
  and (m.status in ('ready','live','final') or m.bracket_side is not null)
  order by m.match_number,m.id limit 65 offset off),
 visible as (select * from page order by match_number,id limit 64)
 select coalesce(jsonb_agg(app_private.spectator_match_row(e,t,v.row_data) order by v.match_number,v.id),'[]'::jsonb),(select count(*)>64 from page)
 into items,more from visible v;
 return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),'tournament',app_private.spectator_tournament_row(e,t),'items',items,'next_offset',case when more and off+64<=10000 then off+64 end));
end $$;

create function app_private.public_spectator_match(p_event uuid,p_tournament uuid,p_match uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments;m public.matches;
begin
 select * into e from public.events where id=p_event and spectator_published and status in ('scheduled','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where id=p_tournament and organization_id=e.organization_id and event_id=e.id
  and spectator_published and status in ('ready','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 select * into m from public.matches where id=p_match and organization_id=e.organization_id and event_id=e.id and tournament_id=t.id
  and retired_by_repair is null and (status in ('ready','live','final') or bracket_side is not null);
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),'tournament',app_private.spectator_tournament_row(e,t),'match',app_private.spectator_match_row(e,t,m)));
end $$;

-- Existing official rounder standings projection, never raw participant IDs,
-- profile IDs, guest labels, bag statistics, rating data or private roster fields.
-- For elimination the authoritative bracket outcomes are in the graph; no new
-- placement/rating calculation is introduced.
create function app_private.public_spectator_standings(p_event uuid,p_tournament uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;t public.tournaments;off integer:=app_private.spectator_offset(p_offset); cfg app_private.tournament_rounders; rows jsonb;items jsonb;more boolean;
begin
 select * into e from public.events where id=p_event and spectator_published and status in ('scheduled','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 select * into t from public.tournaments where id=p_tournament and organization_id=e.organization_id and event_id=e.id and spectator_published and status in ('ready','live','completed');
 if not found then raise exception 'Public competition unavailable' using errcode='42501';end if;
 select * into cfg from app_private.tournament_rounders where organization_id=e.organization_id and event_id=e.id and tournament_id=t.id;
 if not found then return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),'tournament',app_private.spectator_tournament_row(e,t),'items','[]'::jsonb,'next_offset',null,'kind','elimination'));end if;
 -- Match the director endpoint: the approved locked ranking is authoritative.
 -- COALESCE short-circuits the live calculation when a snapshot exists.
 -- Never expose the stored player labels/IDs; resolve current visibility below.
 rows:=coalesce(cfg.standings_locked,app_private.rounder_standings(e,t,cfg.ranking));
 with page as materialized (select x from jsonb_array_elements(rows) x order by (x->>'rank')::int limit 26 offset off),
 visible as (select x from page order by (x->>'rank')::int limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('rank',x->'rank','games',x->'games','wins',x->'wins','losses',x->'losses',
  'player',coalesce(app_private.spectator_profile(ep.profile_id),jsonb_build_object('name','Private Player','state',null))) order by (x->>'rank')::int),'[]'::jsonb),
  (select count(*)>25 from page) into items,more from visible v
 left join public.event_participants ep on ep.organization_id=e.organization_id and ep.event_id=e.id and ep.id=(v.x->>'participant_id')::uuid;
 return app_private.spectator_envelope(jsonb_build_object('event',app_private.spectator_event_row(e),'tournament',app_private.spectator_tournament_row(e,t),'kind','rounders','locked',cfg.locked_at is not null,'items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;

-- Only the existing public-directory ID may be used as lookup input. Response
-- has no account IDs; hidden/unknown identities have identical denial behavior.
-- Find through event-scoped active membership and recheck both publication gates.
create function app_private.public_spectator_player_matches(p_player uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare off integer:=app_private.spectator_offset(p_offset); label jsonb;items jsonb;more boolean;
begin
 label:=app_private.spectator_profile(p_player);
 if label is null then raise exception 'Public player unavailable' using errcode='42501';end if;
 with candidates as (
  select distinct m.id,m.match_number,m.status,e.starts_at
  from public.event_participants ep join public.entry_members em
   on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id and em.active
  join public.events e on e.organization_id=em.organization_id and e.id=em.event_id and e.spectator_published and e.status in ('scheduled','live','completed')
  join public.tournaments t on t.organization_id=em.organization_id and t.event_id=em.event_id and t.id=em.tournament_id
   and t.spectator_published and t.status in ('ready','live','completed')
  join public.matches m on m.organization_id=em.organization_id and m.event_id=em.event_id and m.tournament_id=em.tournament_id
   and (m.a_entry_id=em.entry_id or m.b_entry_id=em.entry_id)
  where ep.profile_id=p_player and m.retired_by_repair is null and m.status in ('ready','live','final')
 ), page as materialized (
  select * from candidates order by case status when 'live' then 0 when 'ready' then 1 else 2 end,starts_at desc,match_number,id limit 26 offset off
 ), visible as (select * from page order by case status when 'live' then 0 when 'ready' then 1 else 2 end,starts_at desc,match_number,id limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('event',app_private.spectator_event_row(e),'tournament',app_private.spectator_tournament_row(e,t),
   'match',app_private.spectator_match_row(e,t,m)) order by case v.status when 'live' then 0 when 'ready' then 1 else 2 end,v.starts_at desc,v.match_number,v.id),'[]'::jsonb),
   (select count(*)>25 from page) into items,more from visible v
 join public.matches m on m.id=v.id join public.events e on e.organization_id=m.organization_id and e.id=m.event_id
 join public.tournaments t on t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id;
 return app_private.spectator_envelope(jsonb_build_object('player',label,'items',items,'next_offset',case when more and off+25<=10000 then off+25 end));
end $$;

-- Only scoped endpoints are callable. Explicit wrappers follow the established
-- non-exposed private-definer / public security-invoker pattern. No base-table
-- or helper grants, no Realtime access and no service key on the client.
revoke all on function app_private.public_spectator_events(text,text,text,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_events(text,text,text,integer) to anon,authenticated;
create function public.public_spectator_events(p_search text default '',p_state text default null,p_status text default null,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$ select app_private.public_spectator_events(p_search,p_state,p_status,p_offset) $$;
revoke all on function public.public_spectator_events(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_events(text,text,text,integer) to anon,authenticated;
revoke all on function app_private.public_spectator_event(uuid,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_event(uuid,integer) to anon,authenticated;
create function public.public_spectator_event(p_event uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$ select app_private.public_spectator_event(p_event,p_offset) $$;
revoke all on function public.public_spectator_event(uuid,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_event(uuid,integer) to anon,authenticated;
revoke all on function app_private.public_spectator_tournament(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_tournament(uuid,uuid,integer) to anon,authenticated;
create function public.public_spectator_tournament(p_event uuid,p_tournament uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$ select app_private.public_spectator_tournament(p_event,p_tournament,p_offset) $$;
revoke all on function public.public_spectator_tournament(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_tournament(uuid,uuid,integer) to anon,authenticated;
revoke all on function app_private.public_spectator_match(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.public_spectator_match(uuid,uuid,uuid) to anon,authenticated;
create function public.public_spectator_match(p_event uuid,p_tournament uuid,p_match uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select app_private.public_spectator_match(p_event,p_tournament,p_match) $$;
revoke all on function public.public_spectator_match(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.public_spectator_match(uuid,uuid,uuid) to anon,authenticated;
revoke all on function app_private.public_spectator_standings(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_standings(uuid,uuid,integer) to anon,authenticated;
create function public.public_spectator_standings(p_event uuid,p_tournament uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$ select app_private.public_spectator_standings(p_event,p_tournament,p_offset) $$;
revoke all on function public.public_spectator_standings(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_standings(uuid,uuid,integer) to anon,authenticated;
revoke all on function app_private.public_spectator_player_matches(uuid,integer) from public,anon,authenticated;
grant execute on function app_private.public_spectator_player_matches(uuid,integer) to anon,authenticated;
create function public.public_spectator_player_matches(p_player uuid,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$ select app_private.public_spectator_player_matches(p_player,p_offset) $$;
revoke all on function public.public_spectator_player_matches(uuid,integer) from public,anon,authenticated;
grant execute on function public.public_spectator_player_matches(uuid,integer) to anon,authenticated;
