-- Milestone 3: private, commit-bound invalidations only. No scores, credentials,
-- player identities, or match metadata travel over a websocket.
create function app_private.live_capability_topic(digest bytea)
returns text language sql immutable strict security invoker set search_path='' as $$
 select 'ucl-cap:'||encode(sha256(convert_to('ucl-realtime-v1','UTF8')||digest),'hex')
$$;
revoke all on function app_private.live_capability_topic(bytea) from public,anon,authenticated;
create index live_board_topic_idx on app_private.board_sessions(app_private.live_capability_topic(session_digest))
 where revoked_at is null and session_digest is not null;
create index live_share_topic_idx on app_private.spectator_shares(app_private.live_capability_topic(share_digest));

-- Channel membership itself is a read-only notification capability. It is
-- domain-separated from the scoring/share key and unavailable in normal reads.
create function app_private.competition_live_topic(p_kind text,p_token uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare d bytea; s app_private.board_sessions;
begin
 if p_kind='tablet' then
  s:=app_private.active_board_session(p_token);
  return app_private.live_capability_topic(s.session_digest);
 elsif p_kind='spectator' then
  select x.share_digest into d from app_private.spectator_shares x join public.events e
   on e.organization_id=x.organization_id and e.id=x.event_id
   where x.share_digest=app_private.board_token_digest(p_token) and x.expires_at>now() and e.status in('scheduled','live','completed');
  if not found then raise exception 'Invalid or expired spectator access' using errcode='42501';end if;
  return app_private.live_capability_topic(d);
 else raise exception 'Invalid live device kind' using errcode='22023';end if;
end $$;
revoke all on function app_private.competition_live_topic(text,uuid) from public,anon,authenticated;
grant execute on function app_private.competition_live_topic(text,uuid) to anon,authenticated;
create function public.competition_live_topic(p_kind text,p_token uuid)
returns text language sql stable security invoker set search_path='' as $$select app_private.competition_live_topic(p_kind,p_token)$$;
revoke all on function public.competition_live_topic(text,uuid) from public,anon,authenticated;
grant execute on function public.competition_live_topic(text,uuid) to anon,authenticated;

-- RLS uses the same manager scope as the board floor; capability topics require
-- current validity. No INSERT or presence policy is granted to clients.
create function app_private.can_receive_live_signal(p_topic text)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if p_topic ~ '^ucl-event:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  return exists(select 1 from public.events e where e.id=substring(p_topic from 11)::uuid
   and app_private.can_manage_competition(e.organization_id,e.state));
 elsif p_topic ~ '^ucl-cap:[0-9a-f]{64}$' then
  return exists(select 1 from app_private.board_sessions s join public.events e on e.organization_id=s.organization_id and e.id=s.event_id
    join public.event_boards b on b.organization_id=s.organization_id and b.event_id=s.event_id and b.id=s.board_id
    where app_private.live_capability_topic(s.session_digest)=p_topic and s.session_digest is not null
     and s.revoked_at is null and s.expires_at>now() and b.enabled and e.status in('scheduled','live'))
   or exists(select 1 from app_private.spectator_shares s join public.events e on e.organization_id=s.organization_id and e.id=s.event_id
    where app_private.live_capability_topic(s.share_digest)=p_topic and s.expires_at>now() and e.status in('scheduled','live','completed'));
 end if;
 return false;
end $$;
revoke all on function app_private.can_receive_live_signal(text) from public,anon,authenticated;
grant execute on function app_private.can_receive_live_signal(text) to anon,authenticated;
create policy ucl_receive_private_invalidations on realtime.messages for select to anon,authenticated
 using(extension='broadcast' and topic=(select realtime.topic()) and app_private.can_receive_live_signal((select realtime.topic())));

-- One signal per affected event per transaction, even for 255 bracket nodes.
-- This private coordination row is not a public feed or a persistent event log.
create table app_private.live_event_notification_state(
 event_id uuid primary key references public.events(id) on delete cascade,
 last_transaction bigint not null
);
alter table app_private.live_event_notification_state enable row level security;
revoke all on app_private.live_event_notification_state from public,anon,authenticated;

-- Enumerate only currently authorized device capabilities for this venue. This
-- private function is not client-callable and returns no scoring credentials.
create function app_private.live_event_topics(p_event uuid)
returns setof text language sql stable security invoker set search_path='' as $$
  select app_private.live_capability_topic(s.session_digest) from app_private.board_sessions s
  join public.event_boards b on b.organization_id=s.organization_id and b.event_id=s.event_id and b.id=s.board_id
  join public.events e on e.organization_id=s.organization_id and e.id=s.event_id
  where s.event_id=p_event and s.session_digest is not null and s.revoked_at is null and s.expires_at>now()
  and b.enabled and e.status in('scheduled','live')
  union all
  select app_private.live_capability_topic(s.share_digest) from app_private.spectator_shares s join public.events e on e.organization_id=s.organization_id and e.id=s.event_id
  where s.event_id=p_event and s.expires_at>now() and e.status in('scheduled','live','completed')
$$;
revoke all on function app_private.live_event_topics(uuid) from public,anon,authenticated;

create function app_private.notify_live_event(p_event uuid)
returns void language plpgsql volatile security definer set search_path='' as $$
declare topic text;
begin
 insert into app_private.live_event_notification_state(event_id,last_transaction) values(p_event,txid_current())
 on conflict(event_id) do update set last_transaction=excluded.last_transaction
 where app_private.live_event_notification_state.last_transaction<>excluded.last_transaction;
 if not found then return;end if;
 perform realtime.send('{}'::jsonb,'changed','ucl-event:'||p_event::text,true);
 -- Private venue fanout only. Revoked capabilities are no longer targeted.
 for topic in select app_private.live_event_topics(p_event) loop
  perform realtime.send('{}'::jsonb,'changed',topic,true);
 end loop;
exception when others then
 -- A transient Realtime outage must not prevent committed venue scoring.
 -- Roll back only this function's notification subtransaction; bounded polling
 -- remains the source of truth. Do not log credentials, topics or row contents.
 raise warning 'UCL live invalidation failed; polling remains available';
end $$;
revoke all on function app_private.notify_live_event(uuid) from public,anon,authenticated;

create function app_private.notify_live_event_row()
returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
 if tg_table_name='events' then
  perform app_private.notify_live_event(new.id);
 else
  perform app_private.notify_live_event(new.event_id);
 end if;
 return new;
end $$;
revoke all on function app_private.notify_live_event_row() from public,anon,authenticated;
create trigger ucl_events_live_signal after update on public.events for each row execute function app_private.notify_live_event_row();
create trigger ucl_tournaments_live_signal after insert or update on public.tournaments for each row execute function app_private.notify_live_event_row();
create trigger ucl_matches_live_signal after insert or update on public.matches for each row execute function app_private.notify_live_event_row();
create trigger ucl_boards_live_signal after insert or update on public.event_boards for each row execute function app_private.notify_live_event_row();
-- Pair and revoke are infrequent; routine heartbeat writes use fallback polling,
-- not a venue-wide fanout. No trigger on the independent correction/receipt logs:
-- their transactions also update the affected match.
create trigger ucl_board_pair_live_signal after insert or update of claimed_at,revoked_at,expires_at on app_private.board_sessions
 for each row execute function app_private.notify_live_event_row();
