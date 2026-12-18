# Milestone 5.1 — Public spectator data and publication

**Review branch only.** Staging remains on the 42 independently approved migrations. Do not merge or deploy until independent security/functional review and all checks pass.

## Inventory and policy

Existing Auth registration discovery (including opted-in draft registration), private director competition routes, player name/state directory, private 24-hour spectator code, board tablet capabilities, audit ledger, and private Realtime invalidation remain unchanged. Organization listing, player self-registration, and private share creation are never public competition publication. The migration adds default-false event and tournament flags; it does not backfill or publish any existing data. Existing RLS, table grants, scoring and tournament algorithms are retained.

An authorized director publishes a scheduled/live/completed event individually. The event header (name, city/state, venue, schedule, tier/status) becomes anonymous-readable. It does not automatically publish any child. A director separately publishes a registration/ready/live/completed tournament; draft/cancelled children are never public. Scores/graphs require ready/live/completed status. Withdrawing an event atomically clears every opted-in child; republishing requires fresh child opt-ins. A cancelled/draft event is unavailable regardless of previous publication. Lifecycle transitions to draft/cancelled clear the corresponding flag. Public withdrawal does **not** revoke an existing private capability code; that is a separate director control. The UI makes these boundaries explicit.

Publication uses the established confirmed director organization/state/tier grants, event-first row locks, target tournament lock and authenticated actor. Administrators retain existing read/oversight policy rather than receiving competition-write authority. Operational revision and independent publication version must both match the reviewed parent and child. Publication does not change operational or registration configuration revisions, seed plans, ratings, entry capacity, scoring or history. Writes are audited (actor, scope, old/new flag, affected child count); no speculative UI success or silent stale retry. Director controls use the same identity-bound transport as the registration workspace; account changes discard delayed responses and require a fresh review.

## Public RPC contracts (v1)

All public reads are stable, explicit security-invoker wrappers over narrowly scoped private security-definer endpoints. Each request revalidates publication; unknown, private, mismatched and withdrawn IDs return the same 42501 unavailable error. No public table, operational helper, Auth, raw round, role, device, or Realtime grants. No changes to existing direct profile or private share grants.

| Endpoint (omit `p_` prefix) | Projection and bounds |
| --- | --- |
| `public_spectator_events(search,state,status,offset)` | Literal name/event city/state/venue, optional state/status, 25 rows |
| `public_spectator_event(event,offset)` | Published header + 25 independently published child summaries |
| `public_spectator_tournament(event,tournament,offset)` | Published event/tournament + 64 authoritative match/graph nodes |
| `public_spectator_match(event,tournament,match)` | Exact scoped match, never retired repair nodes |
| `public_spectator_standings(event,tournament,offset)` | Official rounder rankings with rank/games/wins/losses and safe labels, 25 rows; elimination uses bracket outcomes, no fabricated placements |
| `public_spectator_player_matches(player,offset)` | Look up an existing discoverable directory ID; at most 25 ready/live/final published matches |
| `set_spectator_publication(event,event_revision,event_publication_version,tournament,tournament_revision,tournament_publication_version,published)` | Authenticated scoped director; null child fields for parent; explicit reviewed versions |

Fixed limits with deterministic ordering and next-offset (maximum 10,000); overlong search and invalid filters/offsets rejected. The adapter validates v1 and propagates errors without cache or automatic retries. No public route UI is introduced until 5.2. Existing public directory ID is a lookup input only; new projections do not expose account or participant UUIDs. Competition IDs are public only through the two publication gates.

Match scores are the authoritative persisted score, winner/bye/forfeit and bracket-source references, live board label and score version. No original bag ledger or scoring receipts exposed. Previously retired matches excluded. Teams use active entrant members' canonical discoverable name/state; private/guest/banned/unconfirmed/anonymous/soft-deleted/admin identities display “Private Player,” never raw participant/team display labels. A profile visibility change is observed by the next read; no public rating/PPR or private profile city, email, contact, fee, description, address, membership, notices, private revisions, or audit details are returned. Event venue label/city/state are explicitly opted-in event metadata, not player city. Standings deliberately reuse persisted official rounder ranking; deeper stats and historical placement policy deferred.

## Freshness and scale

Version is SHA-256 over the returned allowlisted content (including publication times), not private revision counters. A separate observed timestamp is read time; record timestamps are server write times of committed public-relevant rows, not literal transaction commit clocks. Existing old matches have no fabricated timestamp backfill; publication time/record creation are available. Same-row stamps do not add a new venue-wide contention row. Public operational status derives only from published children, not private sibling activity. Partial event/state and tournament publication indexes complement existing scope/entry/match indexes. This is a bounded query foundation, not a CDN/cache or a nationwide load benchmark. No shared cache or broad realtime fanout enabled; future cache must revalidate/evict on visibility/profile withdrawal and never serve a stale unavailable response. Already viewed/copied public content cannot be retroactively erased.

## Validation and rollout

New rollback-only SQL test uses real role changes, scoped publication commands, generated bracket and existing scoring/rounder RPCs; checks secret/identity masking, publication defaults, guessed/cross-scope IDs, page limits, revisions, stale settings, authenticated/anon reads, recipient privacy, withdrawal and private-share compatibility. Existing full regression suite and eight independent registration races remain unchanged. Unit and browser coverage includes two-level director opt-in, stale refresh/reconfirm, cross-tab identity binding, and responsive layout. Full PR CI will be tracked on the review PR. Staging hosted validation is **pending independently approved migration and frontend**; do not test a new unapproved schema against staging.

Recovery: if the new public read surface misbehaves after eventual approved rollout, first withdraw affected events using scoped director controls (all opted-in children cleared) or revoke only the six new public read RPC wrapper grants via a separately approved corrective migration; do not revoke established private-share, registration, scoring or directory RPCs. Verify anon returns unavailable, retain audit/competition history, restore prior frontend fingerprint if needed. Never replay earlier migrations or drop operational tables, never drop columns without a separately reviewed dependency-aware recovery migration. No staging fixture or live data changes are authorized during 5.1 code review.
