-- UCL staging: persistent tenant-scoped tournament foundation.
-- This migration exposes manager-only reads; no browser may create or mutate
-- operational rows. Device pairing, scoring RPCs and spectator projections
-- are intentionally separate release gates.
-- No fixture data, account creation, production settings or secrets.

-- Index previously unindexed FKs in the account foundation.
create index organizations_created_by_idx on public.organizations(created_by);
create index organization_memberships_granted_by_idx on public.organization_memberships(granted_by);
create index platform_admins_granted_by_idx on app_private.platform_admins(granted_by);
create index authorization_audit_actor_idx on app_private.authorization_audit(actor_user_id);
create index authorization_audit_target_idx on app_private.authorization_audit(target_user_id);
create index authorization_audit_org_idx on app_private.authorization_audit(organization_id);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (char_length(trim(name)) between 2 and 120),
  venue text check (char_length(venue) <= 160),
  city text check (char_length(city) <= 100),
  state text check (char_length(state) <= 100),
  starts_at timestamptz not null,
  event_tier text not null default 'local' check (event_tier in ('local','regional','state','open','national')),
  status text not null default 'draft' check (status in ('draft','scheduled','live','completed','cancelled')),
  created_at timestamptz not null default now(),
  unique (organization_id,id)
);

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  name text not null check (char_length(trim(name)) between 2 and 120),
  format text not null check (format in ('singles','fixed_doubles','blind_draw_doubles','singles_swap','doubles_swap')),
  elimination text not null check (elimination in ('single','double')),
  round_limit integer check (round_limit between 1 and 100),
  status text not null default 'draft' check (status in ('draft','registration','ready','live','completed','cancelled')),
  frozen boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (organization_id,event_id) references public.events(organization_id,id),
  unique (organization_id,event_id,id)
);

-- Event-scoped display identities include guests. Do not expose these rows
-- to spectators; a future publish step builds an allowlisted projection.
create table public.event_participants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  profile_id uuid references public.profiles(id) on delete set null,
  display_name text not null check (char_length(trim(display_name)) between 2 and 80),
  created_at timestamptz not null default now(),
  foreign key (organization_id,event_id) references public.events(organization_id,id),
  unique (organization_id,event_id,id),
  unique (organization_id,event_id,profile_id)
);
create index event_participants_profile_idx on public.event_participants(profile_id);

-- An entry represents a singles entrant or a doubles team, not a user role.
create table public.tournament_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  tournament_id uuid not null,
  display_name text not null check (char_length(trim(display_name)) between 2 and 160),
  status text not null default 'registered' check (status in ('registered','checked_in','withdrawn')),
  seed integer check (seed > 0),
  created_at timestamptz not null default now(),
  foreign key (organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
  unique (organization_id,event_id,tournament_id,id),
  unique (organization_id,event_id,tournament_id,seed)
);

create table public.entry_members (
  organization_id uuid not null,
  event_id uuid not null,
  tournament_id uuid not null,
  entry_id uuid not null,
  participant_id uuid not null,
  slot smallint not null check (slot between 1 and 2),
  primary key (organization_id,event_id,tournament_id,entry_id,participant_id),
  foreign key (organization_id,event_id,tournament_id,entry_id)
    references public.tournament_entries(organization_id,event_id,tournament_id,id),
  foreign key (organization_id,event_id,participant_id)
    references public.event_participants(organization_id,event_id,id),
  unique (organization_id,event_id,tournament_id,entry_id,slot),
  unique (organization_id,event_id,tournament_id,participant_id)
);
create index entry_members_participant_idx on public.entry_members(organization_id,event_id,participant_id);

-- Boards belong to parent events, not an individual tournament.
create table public.event_boards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  board_number integer not null check (board_number > 0),
  label text not null check (char_length(trim(label)) between 1 and 80),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (organization_id,event_id) references public.events(organization_id,id),
  unique (organization_id,event_id,id),
  unique (organization_id,event_id,board_number)
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  tournament_id uuid not null,
  match_number integer not null check (match_number > 0),
  status text not null default 'pending' check (status in ('pending','ready','live','final','void')),
  a_entry_id uuid,
  b_entry_id uuid,
  board_id uuid,
  a_score integer not null default 0 check (a_score >= 0),
  b_score integer not null default 0 check (b_score >= 0),
  version bigint not null default 0 check (version >= 0),
  frozen boolean not null default false,
  next_round integer not null default 1 check (next_round > 0),
  created_at timestamptz not null default now(),
  foreign key (organization_id,event_id,tournament_id) references public.tournaments(organization_id,event_id,id),
  foreign key (organization_id,event_id,tournament_id,a_entry_id) references public.tournament_entries(organization_id,event_id,tournament_id,id),
  foreign key (organization_id,event_id,tournament_id,b_entry_id) references public.tournament_entries(organization_id,event_id,tournament_id,id),
  foreign key (organization_id,event_id,board_id) references public.event_boards(organization_id,event_id,id),
  check (a_entry_id is null or b_entry_id is null or a_entry_id <> b_entry_id),
  check (status not in ('ready','live','final') or (a_entry_id is not null and b_entry_id is not null)),
  check ((status = 'live') = (board_id is not null)),
  check (status <> 'final' or a_score <> b_score),
  unique (organization_id,event_id,tournament_id,match_number),
  unique (organization_id,event_id,tournament_id,id,a_entry_id,b_entry_id)
);
create unique index matches_one_live_per_board_idx on public.matches(organization_id,event_id,board_id) where board_id is not null;
create index matches_board_fk_idx on public.matches(organization_id,event_id,board_id);
create index matches_a_entry_idx on public.matches(organization_id,event_id,tournament_id,a_entry_id);
create index matches_b_entry_idx on public.matches(organization_id,event_id,tournament_id,b_entry_id);
create index matches_event_status_idx on public.matches(organization_id,event_id,status);

-- Append-only to the server role; eventual RPC checks assignment, version,
-- thrower eligibility and idempotency in one transaction. Scores supplied
-- by the browser are never authoritative. Bag points are derived in SQL.
create table public.match_rounds (
  organization_id uuid not null,
  event_id uuid not null,
  tournament_id uuid not null,
  match_id uuid not null,
  round_number integer not null check (round_number > 0),
  request_id uuid not null unique,
  a_entry_id uuid not null,
  b_entry_id uuid not null,
  a_thrower_id uuid not null,
  b_thrower_id uuid not null,
  a_in smallint not null check (a_in between 0 and 4),
  a_on smallint not null check (a_on between 0 and 4),
  b_in smallint not null check (b_in between 0 and 4),
  b_on smallint not null check (b_on between 0 and 4),
  a_points integer generated always as (greatest(0,3*a_in+a_on-3*b_in-b_on)) stored,
  b_points integer generated always as (greatest(0,3*b_in+b_on-3*a_in-a_on)) stored,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null references public.profiles(id),
  primary key (organization_id,event_id,tournament_id,match_id,round_number),
  foreign key (organization_id,event_id,tournament_id,match_id,a_entry_id,b_entry_id)
    references public.matches(organization_id,event_id,tournament_id,id,a_entry_id,b_entry_id),
  foreign key (organization_id,event_id,tournament_id,a_entry_id,a_thrower_id)
    references public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id),
  foreign key (organization_id,event_id,tournament_id,b_entry_id,b_thrower_id)
    references public.entry_members(organization_id,event_id,tournament_id,entry_id,participant_id),
  check (a_in+a_on <= 4),
  check (b_in+b_on <= 4)
);
create index match_rounds_match_fk_idx on public.match_rounds(organization_id,event_id,tournament_id,match_id,a_entry_id,b_entry_id);
create index match_rounds_a_thrower_idx on public.match_rounds(organization_id,event_id,tournament_id,a_entry_id,a_thrower_id);
create index match_rounds_b_thrower_idx on public.match_rounds(organization_id,event_id,tournament_id,b_entry_id,b_thrower_id);
create index match_rounds_recorded_by_idx on public.match_rounds(recorded_by);

-- RLS policies only allow active owner/director for the exact organization.
-- In particular, being authenticated, being a scorekeeper, or knowing UUIDs
-- is not enough. Tablet board scope will be implemented before tablet reads.
do $$
declare t text;
begin
  foreach t in array array['events','tournaments','event_participants','tournament_entries','entry_members','event_boards','matches','match_rounds']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant select,insert on public.%I to service_role',t);
    if t <> 'match_rounds' then
      execute format('grant update on public.%I to service_role',t);
    end if;
    execute format('create policy manager_read on public.%I for select to authenticated using (app_private.is_org_manager(organization_id))',t);
  end loop;
end $$;

-- No Realtime publication or public score read model yet. The next migration
-- must establish a transactional score command and separately scoped access.
