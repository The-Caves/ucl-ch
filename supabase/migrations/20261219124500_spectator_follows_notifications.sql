-- 5.3B: private preferences and current confirmed activity, no per-spectator
-- scoring fanout. No historical backfill, rating, scoring or publication changes.
create table app_private.spectator_follows (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 target_kind text not null check(target_kind in ('player','event')),
 target_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 notifications_since timestamptz default clock_timestamp(),
 unique(owner_id,target_kind,target_id)
);
create table app_private.spectator_notice_reads (
 owner_id uuid not null references auth.users(id) on delete cascade,
 notice_key text not null check(notice_key ~ '^[0-9a-f]{64}$'),
 read_at timestamptz not null default clock_timestamp(),
 primary key(owner_id,notice_key)
);
alter table app_private.spectator_follows enable row level security;
alter table app_private.spectator_notice_reads enable row level security;
revoke all on app_private.spectator_follows,app_private.spectator_notice_reads from public,anon,authenticated;

-- Same-row transition identity and time, not spectator_updated_at (which
-- changes with each score). A fresh UUID distinguishes repeated visits to
-- the same status, even at identical clock times. No additional hot rows,
-- no scoring fanout, no backfill of pre-migration competition history.
alter table public.events add column spectator_activity_at timestamptz,
 add column spectator_activity_id uuid;
alter table public.matches add column spectator_activity_at timestamptz,
 add column spectator_activity_id uuid;
create function app_private.stamp_spectator_activity()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.spectator_activity_at:=clock_timestamp();
  new.spectator_activity_id:=gen_random_uuid();
 elsif new.status is distinct from old.status then
  new.spectator_activity_at:=clock_timestamp();
  new.spectator_activity_id:=gen_random_uuid();
 else
  new.spectator_activity_at:=old.spectator_activity_at;
  new.spectator_activity_id:=old.spectator_activity_id;
 end if;
 return new;
end $$;
revoke all on function app_private.stamp_spectator_activity() from public,anon,authenticated;
create trigger ucl_spectator_activity_event before insert or update on public.events
 for each row execute function app_private.stamp_spectator_activity();
create trigger ucl_spectator_activity_match before insert or update on public.matches
 for each row execute function app_private.stamp_spectator_activity();
create index matches_spectator_activity_event_idx on public.matches(organization_id,event_id,spectator_activity_at desc,id)
 where spectator_activity_at is not null and status in ('ready','live','final') and retired_by_repair is null;

create function app_private.spectator_follower()
returns uuid language plpgsql stable security invoker set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from auth.users u where u.id=actor
  and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=now())) then
  raise exception 'Sign in with a confirmed account' using errcode='42501';
 end if;
 return actor;
end $$;

-- The only label source is the current public projection. Hidden follows
-- are removable by opaque follow ID without returning their target identity.
create function app_private.spectator_follow_label(p_kind text,p_target uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select case when p_kind='player' then app_private.spectator_profile(p_target)
 when p_kind='event' then (select jsonb_build_object('name',e.name,'state',e.state,
 'status',app_private.spectator_event_status(e)) from public.events e where e.id=p_target
 and e.spectator_published and e.status in ('scheduled','live','completed')) end
$$;
create function app_private.my_spectator_follows()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.spectator_follower(); rows jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'kind',f.target_kind,
  'target_id',case when v.label is not null then f.target_id end,'label',v.label,
  'notifications',f.notifications_since is not null) order by f.created_at desc,f.id),'[]'::jsonb)
 into rows from app_private.spectator_follows f
 cross join lateral (select app_private.spectator_follow_label(f.target_kind,f.target_id) label) v
 where f.owner_id=actor;
 return rows;
end $$;

-- Explicit commands, not toggle/retry semantics. The account lock prevents
-- simultaneous inserts from exceeding the cap. Unknown/hidden target errors
-- are identical. Removal/mute use opaque IDs and never grant another owner authority.
create function app_private.write_spectator_follow(p_action text,p_kind text,p_target uuid,p_follow uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.spectator_follower(); f app_private.spectator_follows;
begin
 perform pg_advisory_xact_lock(hashtextextended('ucl_spectator_follow:'||actor::text,0));
 if p_action='add' then
  if p_kind is null or p_kind not in ('player','event') or p_target is null or p_follow is not null then
   raise exception 'Invalid follow request' using errcode='22023';end if;
  if app_private.spectator_follow_label(p_kind,p_target) is null then
   raise exception 'Public target unavailable' using errcode='42501';end if;
  select * into f from app_private.spectator_follows where owner_id=actor and target_kind=p_kind and target_id=p_target;
  if not found then
   if (select count(*) from app_private.spectator_follows where owner_id=actor)>=100 then
    raise exception 'Follow limit reached (100)' using errcode='22023';end if;
   insert into app_private.spectator_follows(owner_id,target_kind,target_id) values(actor,p_kind,p_target) returning * into f;
  end if;
 elsif p_action in ('remove','mute','unmute') then
  if p_follow is null or p_kind is not null or p_target is not null then
   raise exception 'Invalid follow request' using errcode='22023';end if;
  select * into f from app_private.spectator_follows where owner_id=actor and id=p_follow;
  if not found then
   if p_action='remove' then return jsonb_build_object('ok',true);end if;
   raise exception 'Follow unavailable' using errcode='42501';end if;
  if p_action='remove' then
   delete from app_private.spectator_follows where owner_id=actor and id=f.id;
  elsif p_action='mute' then
   update app_private.spectator_follows set notifications_since=null where owner_id=actor and id=f.id;
  else
   if app_private.spectator_follow_label(f.target_kind,f.target_id) is null then
    raise exception 'Public target unavailable' using errcode='42501';end if;
   update app_private.spectator_follows set notifications_since=clock_timestamp()
   where owner_id=actor and id=f.id and notifications_since is null;
  end if;
 else raise exception 'Invalid follow request' using errcode='22023';
 end if;
 return jsonb_build_object('ok',true);
end $$;

-- Current-state activity only. The two indexed qualification paths are
-- unioned before projection, so following both player and event yields
-- one notice per current match transition, even in doubles. No historic catch-up,
-- no private/withdrawn scope, no per-round notification.
create function app_private.spectator_activity_candidates(p_actor uuid,p_object uuid default null)
returns table(kind text,object_id uuid,event_id uuid,tournament_id uuid,activity_at timestamptz,activity_status text,notice_key text)
language sql stable security invoker set search_path='' as $$
 with follows as materialized (
  select f.* from app_private.spectator_follows f
  where f.owner_id=p_actor and f.notifications_since is not null
 ), match_ids as (
  select m.id from follows f join public.events e on e.id=f.target_id and f.target_kind='event'
   join public.matches m on m.organization_id=e.organization_id and m.event_id=e.id
  where m.spectator_activity_at>=greatest(f.notifications_since,now()-interval '30 days')
   and m.status in ('ready','live','final') and m.retired_by_repair is null
   and (p_object is null or m.id=p_object)
  union
  select m.id from follows f join public.event_participants ep on ep.profile_id=f.target_id and f.target_kind='player'
   join public.entry_members em on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id and em.active
   join public.matches m on m.organization_id=em.organization_id and m.event_id=em.event_id and m.tournament_id=em.tournament_id
    and (m.a_entry_id=em.entry_id or m.b_entry_id=em.entry_id)
  where app_private.spectator_profile(f.target_id) is not null
   and m.spectator_activity_at>=greatest(f.notifications_since,now()-interval '30 days')
   and m.status in ('ready','live','final') and m.retired_by_repair is null
   and (p_object is null or m.id=p_object)
 ), candidates as (
  select 'match'::text kind,m.id object_id,e.id event_id,t.id tournament_id,m.spectator_activity_at activity_at,m.status activity_status,m.spectator_activity_id transition_id
  from match_ids x join public.matches m on m.id=x.id
   join public.events e on e.organization_id=m.organization_id and e.id=m.event_id
   join public.tournaments t on t.organization_id=m.organization_id and t.event_id=m.event_id and t.id=m.tournament_id
  where e.spectator_published and e.status in ('scheduled','live','completed')
   and t.spectator_published and t.status in ('ready','live','completed')
   and m.spectator_activity_at>=greatest(e.spectator_published_at,t.spectator_published_at)
   and m.a_entry_id is not null and m.b_entry_id is not null
  union all
  select 'event',e.id,e.id,null::uuid,e.spectator_activity_at,e.status,e.spectator_activity_id
  from follows f join public.events e on e.id=f.target_id and f.target_kind='event'
  where e.spectator_published and e.status in ('live','completed')
   and e.spectator_activity_at>=greatest(f.notifications_since,e.spectator_published_at,now()-interval '30 days')
   and (p_object is null or e.id=p_object)
 )
 select c.kind,c.object_id,c.event_id,c.tournament_id,c.activity_at,c.activity_status,
  encode(sha256(convert_to(c.kind||':'||c.object_id::text||':'||c.activity_status||':'||c.transition_id::text,'UTF8')),'hex')
 from candidates c where c.transition_id is not null
$$;

create function app_private.my_spectator_activity(p_before timestamptz,p_before_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.spectator_follower(); rows jsonb; more boolean;
begin
 if (p_before is null)<>(p_before_key is null) or
   (p_before_key is not null and p_before_key !~ '^[0-9a-f]{64}$') then
  raise exception 'Invalid activity cursor' using errcode='22023';end if;
 with page as materialized (
  select * from app_private.spectator_activity_candidates(actor) c
  where p_before is null or (c.activity_at,c.notice_key)<(p_before,p_before_key)
  order by c.activity_at desc,c.notice_key desc limit 26
 ), visible as (select * from page order by activity_at desc,notice_key desc limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('key',v.notice_key,'kind',v.kind,'object_id',v.object_id,
  'at',v.activity_at,'status',v.activity_status,'read',r.notice_key is not null,
  'event',app_private.spectator_event_row(e),
  'tournament',case when t.id is not null then app_private.spectator_tournament_row(e,t) end,
  'match',case when m.id is not null then app_private.spectator_match_row(e,t,m) end)
 order by v.activity_at desc,v.notice_key desc),'[]'::jsonb),(select count(*)>25 from page)
 into rows,more from visible v join public.events e on e.id=v.event_id
 left join public.tournaments t on t.organization_id=e.organization_id and t.event_id=e.id and t.id=v.tournament_id
 left join public.matches m on m.organization_id=e.organization_id and m.event_id=e.id and m.tournament_id=t.id and m.id=v.object_id and v.kind='match'
 left join app_private.spectator_notice_reads r on r.owner_id=actor and r.notice_key=v.notice_key and r.read_at>=now()-interval '30 days';
 return jsonb_build_object('items',rows,'next_cursor',case when more then jsonb_build_object('at',rows->24->>'at','key',rows->24->>'key') end);
end $$;

create function app_private.read_spectator_notice(p_object uuid,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.spectator_follower();
begin
 if p_object is null or p_key is null or p_key !~ '^[0-9a-f]{64}$' then
  raise exception 'Invalid notice' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('ucl_spectator_follow:'||actor::text,0));
 -- Validate only the current eligible transition. A superseded key cannot
 -- mark a later visit to the same status as read.
 if not exists(select 1 from app_private.spectator_activity_candidates(actor,p_object) c where c.notice_key=p_key) then
  raise exception 'Notice unavailable' using errcode='42501';end if;
 insert into app_private.spectator_notice_reads(owner_id,notice_key) values(actor,p_key)
 on conflict(owner_id,notice_key) do update set read_at=excluded.read_at
 where app_private.spectator_notice_reads.read_at<now()-interval '30 days';
 delete from app_private.spectator_notice_reads where owner_id=actor and read_at<now()-interval '30 days';
 -- Hard per-account bound even under intentionally repeated read requests.
 delete from app_private.spectator_notice_reads where owner_id=actor and notice_key in (
  select notice_key from app_private.spectator_notice_reads where owner_id=actor order by read_at desc,notice_key desc offset 2000);
 return jsonb_build_object('ok',true);
end $$;

revoke all on function app_private.spectator_follower(),app_private.spectator_follow_label(text,uuid),
 app_private.spectator_activity_candidates(uuid,uuid),app_private.my_spectator_follows(),
 app_private.write_spectator_follow(text,text,uuid,uuid),app_private.my_spectator_activity(timestamptz,text),
 app_private.read_spectator_notice(uuid,text) from public,anon,authenticated;
grant execute on function app_private.my_spectator_follows(),app_private.write_spectator_follow(text,text,uuid,uuid),
 app_private.my_spectator_activity(timestamptz,text),app_private.read_spectator_notice(uuid,text) to authenticated;

create function public.my_spectator_follows() returns jsonb language sql stable security invoker set search_path='' as $$
 select app_private.my_spectator_follows() $$;
create function public.write_spectator_follow(p_action text,p_kind text default null,p_target uuid default null,p_follow uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select app_private.write_spectator_follow(p_action,p_kind,p_target,p_follow) $$;
create function public.my_spectator_activity(p_before timestamptz default null,p_before_key text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select app_private.my_spectator_activity(p_before,p_before_key) $$;
create function public.read_spectator_notice(p_object uuid,p_key text) returns jsonb language sql security invoker set search_path='' as $$
 select app_private.read_spectator_notice(p_object,p_key) $$;
revoke all on function public.my_spectator_follows(),public.write_spectator_follow(text,text,uuid,uuid),
 public.my_spectator_activity(timestamptz,text),public.read_spectator_notice(uuid,text) from public,anon,authenticated;
grant execute on function public.my_spectator_follows(),public.write_spectator_follow(text,text,uuid,uuid),
 public.my_spectator_activity(timestamptz,text),public.read_spectator_notice(uuid,text) to authenticated;
