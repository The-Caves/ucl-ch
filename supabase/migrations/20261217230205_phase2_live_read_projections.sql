create or replace function app_private.competition_board_floor(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events; boards jsonb; ready jsonb; ready_count int;recent jsonb;
begin
 select * into e from public.events where id=p_event;
 if not found or not app_private.can_manage_competition(e.organization_id,e.state) then raise exception 'Event unavailable' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'label',b.label,'number',b.board_number,'enabled',b.enabled,
 'pairing_pending',s.claimed_at is null and s.pairing_expires_at>now(),'paired',s.claimed_at is not null and s.expires_at>now(),
 'last_seen_at',s.last_seen_at,'battery_percent',s.battery_percent,'charging',s.charging,'battery_supported',s.battery_supported,
 'match',case when m.id is not null then app_private.live_match_snapshot(m) end) order by b.board_number),'[]') into boards
 from public.event_boards b left join app_private.board_sessions s on s.organization_id=b.organization_id and s.event_id=b.event_id and s.board_id=b.id and s.revoked_at is null
 left join public.matches m on m.organization_id=b.organization_id and m.event_id=b.event_id and m.board_id=b.id
 where b.organization_id=e.organization_id and b.event_id=e.id;
 select count(*) into ready_count from public.matches m join public.tournaments t on t.id=m.tournament_id
 where m.organization_id=e.organization_id and m.event_id=e.id and m.status='ready' and not m.frozen and not t.frozen;
 select coalesce(jsonb_agg(x.snapshot),'[]') into ready from (select app_private.live_match_snapshot(m) snapshot from public.matches m
 join public.tournaments t on t.id=m.tournament_id where m.organization_id=e.organization_id and m.event_id=e.id and m.status='ready'
 and not m.frozen and not t.frozen order by m.rounder_round,m.match_number,m.tournament_id limit 256)x;
 select coalesce(jsonb_agg(x.snapshot),'[]') into recent from (
 select app_private.live_match_snapshot(m) snapshot from public.matches m
 join lateral(select max(r.recorded_at) last_at from public.match_rounds r where r.organization_id=m.organization_id and r.event_id=m.event_id and r.tournament_id=m.tournament_id and r.match_id=m.id) z on z.last_at is not null
 where m.organization_id=e.organization_id and m.event_id=e.id and m.status='final' order by z.last_at desc limit 20)x;
 return jsonb_build_object('recent',recent,'event_name',e.name,'event_status',e.status,'boards',boards,'ready',ready,'ready_count',ready_count);
end $$;
-- Player registrations are one tournament each, regardless of rounder team rotations.
create or replace function app_private.player_competition_summary()
returns jsonb language sql stable security definer set search_path='' as $$
 with own as (
  select ep.organization_id,ep.event_id,r.tournament_id,r.status registration_status from public.event_participants ep
  join app_private.tournament_player_registrations r on r.organization_id=ep.organization_id and r.event_id=ep.event_id and r.participant_id=ep.id
  where ep.profile_id=(select auth.uid())
  union all
  (select distinct on (em.organization_id,em.event_id,em.tournament_id) em.organization_id,em.event_id,em.tournament_id,te.status
  from public.event_participants ep join public.entry_members em on em.organization_id=ep.organization_id and em.event_id=ep.event_id and em.participant_id=ep.id
  join public.tournament_entries te on te.organization_id=em.organization_id and te.event_id=em.event_id and te.tournament_id=em.tournament_id and te.id=em.entry_id
  join public.tournaments t on t.organization_id=em.organization_id and t.event_id=em.event_id and t.id=em.tournament_id
  where ep.profile_id=(select auth.uid()) and em.rounder_round=0 and t.format in('singles','fixed_doubles')
  order by em.organization_id,em.event_id,em.tournament_id,em.active desc,te.created_at desc)
 ) select coalesce(jsonb_agg(to_jsonb(r)),'[]') from (
 select e.name event_name,e.starts_at,e.city,e.state,t.name tournament_name,t.status,own.registration_status
 from own join public.tournaments t on t.organization_id=own.organization_id and t.event_id=own.event_id and t.id=own.tournament_id
 join public.events e on e.organization_id=t.organization_id and e.id=t.event_id
 where app_private.confirmed_workspace_actor() and not app_private.is_platform_admin() and e.status<>'draft' and t.status<>'draft'
 order by e.starts_at desc,t.id limit 25)r
$$;
