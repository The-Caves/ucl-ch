-- Separate fictional catalog: never substitute preview fixture keys for real competition UUIDs.
create table app_private.preview_favorite_targets (
  kind text not null check (kind in ('player','event','tournament')),
  target_key text not null check (char_length(target_key) between 1 and 160),
  display_name text not null check (char_length(display_name) between 1 and 160),
  primary key (kind, target_key)
);
alter table app_private.preview_favorite_targets enable row level security;
revoke all on app_private.preview_favorite_targets from public, anon, authenticated;

create table public.preview_favorites (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null,
  target_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, target_key),
  foreign key (kind, target_key) references app_private.preview_favorite_targets(kind, target_key) on delete cascade
);
create index preview_favorites_owner_created_idx on public.preview_favorites(user_id, created_at desc);
create index preview_favorites_target_idx on public.preview_favorites(kind, target_key);
alter table public.preview_favorites enable row level security;
revoke all on public.preview_favorites from public, anon, authenticated;
grant select, delete on public.preview_favorites to authenticated;
grant insert (user_id, kind, target_key) on public.preview_favorites to authenticated;
create policy preview_favorites_read_own on public.preview_favorites for select to authenticated
  using ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true');
create policy preview_favorites_add_own on public.preview_favorites for insert to authenticated
  with check ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true');
create policy preview_favorites_remove_own on public.preview_favorites for delete to authenticated
  using ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true');

insert into app_private.preview_favorite_targets(kind,target_key,display_name) values
  ('player', '1', 'Jordan Matthews'),
  ('player', '2', 'Alex Carter'),
  ('player', '3', 'Taylor Brooks'),
  ('player', '4', 'Marcus Reed'),
  ('player', '5', 'Morgan Hayes'),
  ('player', '6', 'Drew Wilson'),
  ('player', '7', 'Sam Rivera'),
  ('player', '8', 'Casey Bennett'),
  ('event', 'ucl-triangle-showcase-event', 'Triangle Cornhole Night'),
  ('event', 'hub-event-ucl-history-1', 'Queen City Winter Classic'),
  ('event', 'hub-event-ucl-history-2', 'Triangle Winter Throwdown'),
  ('event', 'hub-event-ucl-history-3', 'Piedmont Bag Masters'),
  ('event', 'hub-event-ucl-history-4', 'Carolina Spring Open'),
  ('event', 'hub-event-ucl-history-5', 'Capital City Doubles Open'),
  ('event', 'hub-event-ucl-history-6', 'Summer Boards Championship'),
  ('event', 'hub-event-ucl-history-7', 'Midseason Team Challenge'),
  ('event', 'hub-event-ucl-history-8', 'Carolina State Qualifier'),
  ('event', 'hub-event-ucl-history-9', 'Queen City Pairs Classic'),
  ('event', 'hub-event-ucl-history-10', 'Autumn Championship'),
  ('event', 'hub-event-ucl-doubles-live', 'UCL Doubles Showcase'),
  ('event', 'hub-event-ucl-winter-upcoming', 'UCL Winter Open'),
  ('tournament', 'ucl-history-1', 'Queen City Winter Classic'),
  ('tournament', 'ucl-history-2', 'Triangle Winter Throwdown'),
  ('tournament', 'ucl-history-3', 'Piedmont Bag Masters'),
  ('tournament', 'ucl-history-4', 'Carolina Spring Open'),
  ('tournament', 'ucl-history-5', 'Capital City Doubles Open'),
  ('tournament', 'ucl-history-6', 'Summer Boards Championship'),
  ('tournament', 'ucl-history-7', 'Midseason Team Challenge'),
  ('tournament', 'ucl-history-8', 'Carolina State Qualifier'),
  ('tournament', 'ucl-history-9', 'Queen City Pairs Classic'),
  ('tournament', 'ucl-history-10', 'Autumn Championship'),
  ('tournament', 'ucl-singles-live', 'UCL Singles Showcase'),
  ('tournament', 'ucl-doubles-live', 'UCL Doubles Showcase'),
  ('tournament', 'ucl-winter-upcoming', 'UCL Winter Open'),
  ('tournament', 'demo-live-preview', 'UCL Test Tournament'),
  ('tournament', 'ucl-triangle-doubles', 'Triangle Evening Doubles');
