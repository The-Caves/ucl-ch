# Live Board Scoring Architecture

Status: a browser-local Director Board Command Center and board-side round-scoring pilot are implemented. This is NOT a secure, cross-device production scoring system. Static GitHub Pages cannot host the required write API.

## Venue workflow
1. Director creates one Event with one or more child Tournaments (singles, doubles).
2. Director configures the shared venue Board floor. Boards can rotate across brackets.
3. Director pairs each tablet to a physical board through a short-lived one-time code. No director permissions are exposed to the tablet.
4. Director assigns a ready match from any child tournament. Assigned tablet receives that match automatically.
5. Player enters bags in/on per side for each round; in doubles, selects each actual thrower. A server transaction validates the round and calculates cancellation scoring to 21.
6. After each acknowledged save, director, spectator board and player bag metrics update through authenticated real-time notifications.
7. On final score, a single transaction advances the winner/loser bracket, publishes the game result, and releases the board for the next match.

## Recommended stack
- Keep GitHub Pages as frontend; add a trusted write backend.
- Recommend Supabase Postgres + Auth + Realtime Broadcast and trusted scoring API functions. This is a proposed stack, not a deployed connection.
- PostgreSQL must be source of truth. Broadcast notifications notify clients about committed IDs and versions; clients reload authoritative snapshots after reconnect.
- Require private authenticated Realtime channels, row-level security, short-lived JWTs, and verified device permissions. Public spectator reads must not allow writes.
- Use version locks and transactions to enforce uniqueness across concurrent devices.

## Relational schema (proposed)
- organizations / organization_members: tenant, director/admin permissions
- events: name, director, venue, date and lifecycle
- tournaments: parent event, format, config, bracket state
- event_boards: parent event, board number/name, enabled status
- board_pairing_codes: hashed one-time pairing code, expiry, used_at
- board_sessions: paired device, event, board, revoked_at, heartbeat
- matches: tournament, assigned board, version, status, teams, scores and advancement links
- match_rounds: match, monotonically increasing round, bag counts, actual doubles throwers, timestamp, unique(match_id,round_number)
- scoring_requests: request UUID, board session, committed response; unique(request_id) for idempotency
- score_audit: actor, timestamp, old/new, correction reason
- player_stats / rating_snapshots: derived bag metrics plus final-result ratings

## Submit Round API
The board submits: board_session, request_id, match_id, expected_match_version, expected_round, a_in, a_on, b_in, b_on, and optional doubles thrower IDs.

The trusted backend transaction MUST:
1. Authenticate board session and verify its exact assigned match and event.
2. Lock match and board rows. Reject stale/final/unready matches, conflicts, invalid four-bag totals, or wrong doubles throwers.
3. Deduplicate by request_id and unique match/round. Retried requests return their prior result.
4. Recompute score and PPR from committed round records on the server; never trust submitted total scores.
5. Insert immutable round and audit records; increment match version and recalculate current scores.
6. If finished, atomically finalize the match, advance the bracket (including reset finals), and release the board.
7. Commit then publish a versioned change. Clients waiting for acknowledgment must not claim their local round is official.

## Director controls
Board pairing/revocation; assign next eligible match; block boards; monitor connected devices; correct scores with audit reason; pause/forfeit; inspect all child tournaments; live board occupancy and queue; view last saved round and conflicts. A board belongs to the Event, not any child tournament.

## Tablet UX
Show assigned match and big names/scores; one-touch four-bag in/on controls; named doubles thrower selection; clear Save Round acknowledgment, offline/pending/error states, and confirmed per-round history. After match final, show result then idle until director assigns another match.

## Disconnected scoring
Store unsent round drafts locally with stable request IDs. Do not publish or advance a bracket without server acknowledgment. On reconnect fetch current match assignment and version before replay. Assignment changes and conflicting rounds require director review, not silent overwrite.

## Director correction milestone (browser-local)
Director tools include manual completed match entry, forfeits, wrong-winner/score correction, recorded-round and doubles thrower edits, opening matchup swaps and explicit reopen. Each action records an actor, reason and before/after snapshots in a **local** audit. Result changes only recalculate downstream matches not yet started. Once a dependent match is active/final, the system rejects the edit pending supervised replay. See [Director Corrections & Scheduling](DIRECTOR_CORRECTIONS_AND_SCHEDULING.md).

The scheduling policy prioritizes interleaved winners/losers waves; upper round R >= 3 waits for losers round 2R-4. The 4–128 double-elimination generator is exercised with automated complete-bracket simulations. Director Board Command displays queue holds.

**Production gap:** local corrections are not authenticated and cannot serve as a legally or competitively reliable record. Backend authorizations, immutable transaction logs, director approval, conflict recovery and cross-device publication are required.

## Rollout
Phase 1 (implemented): local board floor, round scoring, auto final/advance, immediate local PPR, browser-tab sync, unit and smoke tests.
Phase 2: server schema, Auth, RLS, scoring transaction, live subscriptions and durable server records.
Phase 3: one-time tablet pairing, board heartbeats, realtime match handoffs, secured director workflow.
Phase 4: offline resilience, audited score corrections, notifications, spectator displays.
Phase 5: venue pilot with 6–12 tablets, at least three concurrent tournaments, two directors, many matches and deliberate Wi-Fi interruptions.

## Production acceptance criteria
- A tablet updates without refreshing when a director assigns a match from another device.
- 2 concurrent submissions of the same round create exactly 1 committed round.
- Venue updates target under 2 seconds after a confirmed save; measure this in field tests.
- No board or player can occupy two simultaneous matches.
- Reconnection never invents acknowledged results or silently overwrites a competing score.
- Doubles individual thrower PPR agrees with round records.
- Match final advances exactly once, frees the board, and remains audited.
- Unpaired or revoked devices cannot submit rounds.
- Cross-event tenant isolation works under RLS and private Realtime permissions.

## Explicit current limitations
The pilot currently stores data in browser localStorage. Browser storage event listeners can sync tabs in the same origin/browser profile, not different laptops/tablets. There is no secure device pairing and no shared backend. It must NOT be relied on as sole scorekeeping for a real event.

## Identity, infrastructure and role foundation (not deployed)
The first staged migration for Supabase Auth, profiles, organization membership, platform admins, authorization audit and restrictive RLS is documented in [Production Infrastructure, Accounts & Security](PRODUCTION_AUTH_SECURITY.md). It does not yet provide event-scoped scoring permissions or replace the existing local demo UI. Build the trusted event + score command APIs and verify RLS in staging before running a venue.


## December 17 staging implementation

Phase 2.7 implements the private shared-database path, including director Board Control, paired tablet and spectator code pages. The transactional RPCs settle each real round, store immutable receipts, finalize and advance rounder/elimination matches, and release boards. This supersedes earlier browser-local-only status for private staging. Preview/local demo remains fictional and isolated. Private pages poll server snapshots at four seconds; Realtime push, public fan-out, real-device testing, supervised bracket corrections and approved official CSR publication remain incomplete. See [Phase 2](PHASE_2_COMPETITION.md).


## Milestone 3.1–3.3 — Private live invalidations and score recovery

Migration 20261218033034 is applied to the isolated UCL staging database. All score, bracket and standings content remains in the existing role/token-validated RPCs. A private broadcast carries an empty change notification (Realtime adds its own message ID) after the authoritative transaction commits, coalesced to one signal per event per transaction. Directors subscribe to own-event topics using the same organization/state authorization as the board-floor RPC. Tablet/spectator codes exchange for separate domain-separated opaque notification capabilities; the topic alone cannot read scores or write rounds. No client INSERT/presence policy. Revocation/rotation/expiry removes the capability from future fanout even if a socket cached its original permission. The private spectator share is still a limited-access venue view, not a nationwide read model.

Clients use existing Supabase JS, coalesce rapid hints, re-read after join/rejoin, and retain four-second fallback polling (12-second safety polling with subscribed socket). Reconnect/visibility restores authorized snapshots; late or wrong-route responses cannot replace the current match. Score submissions are still transactional, with immutable receipts and expected versions. A tablet stores a submitted-but-unconfirmed request in same-tab sessionStorage before calling the RPC. It never claims the round was saved before acknowledgment, does not auto-replay on reconnect, and permits retry of only the exact request once a fresh read succeeds. A reloaded tab still offers receipt recovery. Browser storage denied: in-memory recovery only, keep the tab open. A dirty form detects a changed assignment/version or pause, preserves typed bags and blocks stale submission pending deliberate refresh. Revoked device access clears the credential and advises the director to verify any unresolved score. Unsubmitted drafts across tab closures and offline autonomous scoring are not implemented. Director retry protection is form-scoped, not a persisted outbox.

Board floor displays heartbeat freshness separately from battery support/percentage. Last-confirmed status is not proof that a device is online. Director bracket displays active scores and preserves its scroll and zoom across background changes. Rounders refresh preserves expanded waves. Existing event-level lock, roster rules, receipt identity, board assignment invariants and audit stay intact.

**Verification:** 21 new rollback-only SQL assertions passed on staging, including capability isolation, revocation, receipt replay, stale competing requests and planned fanout; 76 Rounders/live and 38 correction-closure assertions passed. 260 unit tests pass. Browser CI includes simulated channels, independent tablet/spectator contexts, loss of an acknowledged response, reload/retry and pause while editing. The provider currently has no realtime.messages partitions because no WebSocket client has initialized the service. The SQL test reports this explicitly and conditionally runs the actual message-row RLS and delivery-plan persistence checks after partitions exist. This is implementation and database authorization evidence, not a measured end-to-end production Realtime result. Real delivery, independent Auth sessions, true concurrent requests and venue latency must be verified before pilot readiness. See https://supabase.com/kb/troubleshooting/realtime-warn-sending-broadcast-message.

**Capacity boundary:** the fanout targets current paired boards plus the private share and manager topic for one venue per transaction; not suitable for nationwide spectator sockets. Future work: targeted board signals if venue load warrants, multi-event load/latency measurements, large-venue queue and pacing measurements, public cached spectator read models. On Realtime failures, the database remains authoritative and fallback polling is retained.

## Milestone 3.4–3.7 — Venue scheduling and physical board moves

Migration 20261218035354 extends the authorized board floor response with a bounded eligible list (256), held list (128), tournament queue summary (128), and exact aggregate counts. Pending bracket slots are not held matches. Each ready match receives a server-derived hold reason: closed event, unavailable/paused tournament, paused match, unfinished earlier Rounder, unfinished required lower-bracket wave, or shared player actively occupying another board. The ready queue uses one scoped match set; only manager-authorized snapshots include hold details. Existing manual assignment locks the event and checks the same hard rules.

Queue policy ucl-event-fair-wave-v1 recommends a previously scored returning game first, then the least recently served tournament (unserved first), fewest active matches, bracket wave and oldest ready age, with stable identity tie-breakers. Dispatch time and ready-state transitions are stored on matches. Existing data without these timestamps uses creation time as the ready-order fallback and no invented historical dispatch. Assign Recommended Match recomputes the ranking inside the event transaction and requires the displayed match ID/version; a changed recommendation returns a conflict, not an unexpected assignment. Selection remains director-controlled. The director may manually select a different eligible game but cannot override safety holds. No automatic dispatch, configurable minimum rest or tournament priority policy was introduced.

Move Match is an event-scoped transaction with explicit source, enabled empty destination, match ID/version and required reason. It acquires the event lock and both board locks in consistent order. It changes only board ID and optimistic version, retains participants, records, scores, round number and both pause states, and writes actor and before/after board data and reason to authorization audit. Physical pairing keys remain with their boards. The moved match is returned to the destination device on snapshot refresh; previous tablet cannot submit a new round on it, but an already stored exact receipt may be recovered. The two previous board snapshots, score-version conflicts and Realtime invalidations retain their existing protections.

41 staging transaction checks passed before and after migration, including cross-tenant authorization, shared-player conflicts, tournament rotation, W3/L2 and W4/L4 holds, stale recommendations, paused move/release/reassign, immutable 12–0 round history, old-tablet receipt recovery and new-round denial. 263 previous SQL regression checks also passed. Tests use synthetic claims and rolled-back fixtures, not live network concurrency. 262 unit tests pass. The browser workflow simulates the RPCs on desktop/mobile. Actual Realtime socket delivery/partition checks remain gated, as do real simultaneous-session races, large venue/load benchmarks and hardware testing.

## Milestone 3.8–3.9 — Actual staging network and venue workload

See [Staging Reliability and Capacity](STAGING_RELIABILITY_AND_CAPACITY.md), which supersedes earlier gated-partition status: five provider message partitions initialized, 33/33 complete live-signal SQL assertions, actual independent Auth sessions and five private WebSockets, 27/27 direct network assertions, concurrent exact-once and stale-version protection, and revoked capabilities. The owner-approved isolated fictional event was closed and its credentials, sessions and grants invalidated. Actual broadcasts contain only the provider's own UUID as metadata, not score, player or capability data. An observed assignment signal reached all five sockets in 146–148 ms from request start; positive socket delivery was measured for assignment, scoring tested via independent network transactions/snapshots and persisted data-free invalidations. Browser CI still mocks RPCs and sockets.

Migration 20261218041355 scopes membership and live-match joins and materializes bracket nodes/source edges once; queue order, hard holds and snapshots unchanged. Two-venue rollback workload exercised 128/64-entry elimination and 18 active paired tablets, reporting database timings rather than network load SLA. Real venue/browser/Android battery, sustained outage/load, public spectator fanout and nationwide capacity are still release gates. Unsent offline draft policy remains a business decision.
