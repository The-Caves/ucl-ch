# UCL Cornhole Hub — Project Roadmap

Updated 2026-11-17. Keep this file aligned with each feature PR and its tests.

**Current owner-approved milestone checklist:** [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md). Use this consolidated file for future-chat handoffs; chronological history below may describe older states.

## Completed in browser-local prototype
- [x] Multi-tournament parent events, standings, results, bracket tabs and combined venue scoreboard
- [x] Player profiles, CSR leaderboard, singles/doubles statistics and local player follows
- [x] Director demo event creation and child tournament creation
- [x] Event-level board floor, simulated tablet scoring, rounds, cancellation scoring, automatic progression and PPR
- [x] Director result corrections, manual game/forfeit entry, edited rounds/doubles thrower attribution, matchup swaps, audit snapshots
- [x] Safe dependency-aware correction rule: disallow undoing an upstream result once dependent matches have started
- [x] Balanced upper/lower bracket queue with a losers catch-up gate; simulated brackets up to 128
- [x] GitHub pull-request tests and Pages deployment workflows

## NEXT — Must ship before real tournament use
- [ ] **Shared server / persistent database**: migrate authoritative events, brackets, matches, rounds, boards and corrections from localStorage
- [ ] **Authentication / multi-tenant roles**: directors, assistant directors, scorekeepers, referees, player accounts, board tablets and spectators
- [ ] **Transactional scoring and correction APIs**: idempotent, versioned, validated, append-only audit, safe automatic advancement
- [ ] **Real-time cross-device updates**: score, queue, bracket, stats, corrections and board occupancy; reconnect and stale-version handling
- [ ] **Secure tablet pairing**: expiring one-time codes, device revocation, heartbeat, event and assigned-board scope
- [ ] **Production-quality schema and event migration tests**: server-side RLS, REST/RPC contracts, schema evolution and disaster recovery

## NEXT — Tournament quality and safety
- [ ] **Supervised bracket repair** when downstream matches have already begun
- [ ] **Configurable tournament formats**: byes, uneven field seeding, round robin to bracket, best-of, timed games, forfeits/withdrawals
- [ ] **Smarter match queues**: rest time, seeded priorities, director holds, board fairness, travel time, cross-tournament overlap
- [ ] **64/128 bracket performance**: virtualization, load test, 1,000+ changes with several simultaneous event brackets
- [ ] **Commissioner correction review** with detailed audit, approval, alerts and score dispute handling
- [ ] **Doubles partner/roster updates** with restrictions and ratings recalculation rules

## NEXT — Venue pilot and release
- [ ] 3+ brackets and 6–12 tablet devices with two directors
- [ ] Deliberate offline/reconnect and duplicate save races; verify no double-counted rounds
- [ ] Measured end-to-end latency, ideally under 2 seconds once a round is confirmed
- [ ] Enforced session revocation and spectator read-only permissions
- [ ] Audit exports, final scores reconciliation, and reproducible CSR/stat refresh
- [ ] User documentation for directors, board/tablet operators, and competitors

## Source documents
- [Director Workflow Audit (Milestone 4)](DIRECTOR_WORKFLOW_AUDIT.md)
- [Live Scoring Architecture](LIVE_SCORING_ARCHITECTURE.md)
- [Director Corrections and Bracket Scheduling](DIRECTOR_CORRECTIONS_AND_SCHEDULING.md)

Current deployment is a demo. Every user account and score inside the GitHub Pages app is browser-local, and director demo mode is **not** secure authentication. Do not trust the app as the sole system of record for real events.


## 2026-11-17: Director tournament formats and operations epic
### Implemented in browser-local demo
- [x] Freeze individual match or child tournament from new board assignments
- [x] Board flex between child brackets, with safe transfer of running scored game to free board
- [x] Tournament Studio: signups, team building, stage-based launch, entry paid indicators
- [x] Event/day-scoped door fees and director-marked paid status
- [x] Singles, fixed-team doubles, blind draw doubles, singles/doubles swap formats
- [x] Configurable rounders, PPR standings and top/bottom, top/middle, randomized pairing strategies
- [x] Solo Slot and seeded byes for odd/even, non-power-of-two fields
- [x] Random, director-entered points, state/national rankings, and rounder-PPR seed options
- [x] Round-limited matches with scored overtime to break ties

### Remaining
- [ ] Shared persistent transactional backend, authenticated director/board permissions and multi-device sync
- [ ] Verified league points / rankings imports and real payment flows
- [ ] Audited roster removals/substitutions and fee history / refunds
- [ ] Supervised bracket rebuild, director overrides, rest windows, and load testing
- [ ] Multi-day check-in workflows and reliable tournament-day financial exports
- [ ] Full venue integration tests with 6–12 tablets and concurrent divisions

See [Director Tournament Epic](DIRECTOR_TOURNAMENT_EPIC.md).

## Production accounts and infrastructure — foundation drafted, not deployed (2026-11-17)
- [x] Auth/profiles organization-membership schema + private platform admin table + authorization audit baseline in migration
- [x] RLS and least-privilege profile reads/updates; no client role mutation policies
- [x] Supabase v2 account service scaffold: signup, sign-in, sign-out, reset, profile edits, server-derived access
- [x] Mocked unit tests and static schema security checks
- [ ] Provision staging and production Supabase projects with email delivery and MFA for privileged roles
- [ ] Apply migrations and validate RLS using real JWT roles/SQL integration tests against staging
- [ ] Bootstrap verified founder/admin account from trusted operator console; no public admin signup
- [ ] Build and deploy a production frontend with verified auth flows, email confirmation and account recovery
- [ ] Replace demo localStorage event and score mutations with server-authorized APIs and event/organization access control
- [ ] Secure tablet pairing, server-side scoring transactions, private realtime subscriptions and tested offline recovery
- [ ] Penetration review, security headers, audit retention, backup restore drills and production pilot approval

See [Production Infrastructure, Accounts & Security](PRODUCTION_AUTH_SECURITY.md). Do not treat the current demo login/director toggle as a production security boundary.

## Nationwide scale planning — architecture only (2026-11-17)
- [ ] Move public site from GitHub Pages to a production CDN host (e.g., Cloudflare Pages/Workers) with a custom domain, TLS, WAF, versioned deploys and rollbacks.
- [ ] Keep one centralized authoritative Postgres database initially (US East is a reasonable US default); use indexes, pooled DB connections and paginate/cached public results.
- [ ] Separate public high-volume spectator reads from privileged scoring writes: CDN/cache published standings; use private scoped Realtime only where scores truly need live updates.
- [ ] Benchmark event simulations: 10, 50 and 100 simultaneous multi-board events; separately simulate spectator bursts of 500, 2,000 and 10,000 viewers.
- [ ] Capacity-plan Supabase Realtime limits: current capped Pro tier 500 concurrent connections/500 messages per second; Pro without spend cap permits up to 10,000 connections and 2,500 messages per second, subject to pricing and load testing. Check provider limits again at deployment.
- [ ] Add availability targets, dashboards, connection/message-rate and p95 latency metrics, peak event-day alerting, automatic retries and fail-safe offline scoring.
- [ ] Validate multi-tenant security under concurrency, schema growth, backups and tested disaster recovery before claiming nationwide readiness.

The proposed infrastructure can serve geographically distributed US users, but these scale tests and the backend are NOT implemented. Sources: https://supabase.com/docs/guides/realtime/limits and https://developers.cloudflare.com/pages/platform/limits/.

## Spectator-first nationwide live scoring (new primary product track, 2026-11-17)
Our goal is a **public sports scoreboard and player-tracking platform**, not director-only software. A spectator may visit without a login from a venue or from home.

- [ ] Public Today / Live nationwide directory: state, city, date, live status, event format and venue filters; shareable URLs
- [ ] Public event hub with every child tournament, currently playing games, all scores, upcoming matches, final results and standings
- [ ] Player lookup that identifies active event/bracket, board, opponent, confirmed score, live PPR and recent match history
- [ ] Public read-model tables/indexes with paginated search, bounded responses and trusted score-version snapshots
- [ ] CDN caching for public read-only listings and score snapshots; never cache privileged or payment data
- [ ] Selective live updates in foreground views, clear freshness/offline indicators, no raw Postgres Changes fanout to every viewer
- [ ] Separate trustworthy scoring writes and director/board Realtime traffic from high-volume public spectators
- [ ] Load-test 500, 2,000 and **5,000 simultaneous spectators distributed across events**, plus **5,000 concentrated** on one popular event
- [ ] Measure origin RPS, cache hit ratio, p95/p99 latency, Realtime messages/sec, round-to-screen delay, mobile performance, costs and resilience
- [ ] Add notification/follow opt-in, privacy controls, and replay/history after public browsing and score delivery are proven

Supabase Pro spending-capped Realtime (500 sockets / 500 messages per second) is **not** a viable architecture for 5,000 direct live sockets. Pro with spend cap off documents 10,000 sockets / 2,500 messages per second, still requiring careful fanout capacity. See [Spectator-First Nationwide Architecture](SPECTATOR_SCALING_ARCHITECTURE.md) for contracts, failure modes, and acceptance criteria. **Not implemented or load-tested.**


## Immediate priority: database-backed private pilot and organization presentation (2026-11-17)
**The critical path is shared persistence PLUS trusted scoring APIs**, not just a hosted database.
- [x] Stage Supabase Auth/profile/organization schema and local account service scaffold (not deployed).
- [x] Prepare automated GitHub Actions pilot-readiness agent: daily/manual regression suite, with opt-in read-only staging Auth/RLS smoke after database provisioning.
- [ ] Create UCL-owned staging Supabase project, review/apply migration, configure test accounts, protect GitHub Environment secrets, enable staging check.
- [ ] Implement event/tournament/match/board/round database schema with tenant-isolated RLS and seed reset for a fictional organization.
- [ ] Trusted idempotent match-round submission and automatic bracket advancement in one transaction.
- [ ] Replace browser-local director and tablet writes with shared server APIs; enable private board/device realtime and public spectator snapshots.
- [ ] E2E two-browser/two-device tests (director, tablet, anonymous spectator) and isolated scoring concurrency tests, with audit and offline recovery.
- [ ] Deliver a rehearsed **10–15 minute organization demo**: Today/Live, player search, multi-bracket event hub, board tablet scores, PPR, director correction, role boundaries.
- [ ] Conduct venue pilot and 5k-viewer load tests as separate later release gates; never claim public capacity based on demo.

**Current gate:** Supabase staging and the account schema are connected, but there are no real test accounts, no shared tournament/scoring schema or secure API yet; the optional staging smoke has not been enabled. The scheduler does not provision Supabase, access production data, or autonomously repair failures. Details: [Private Pilot & Organization Demo Readiness](PILOT_DEMO_READINESS.md).

## Separate UCL database and secret management (2026-11-18)
- [x] Confirm existing Supabase connection belongs to a Supabase account with an unrelated project; **do not modify that project**.
- [x] Add `.gitignore` protection for local `.env` files, a blank `.env.example`, and [safe configuration instructions](ENVIRONMENT_AND_SECRETS.md).
- [x] Created isolated Supabase organization `ucl-cornhole` and project `ucl-ch-staging` (US East), verified healthy and separate from the unrelated application.
- [x] Hardened and applied UCL Auth/profile/organization membership RLS foundation to staging only; verified five tables, five policies, three triggers, function privileges, and no provider advisory issues. No test users yet.
- [ ] Configure protected GitHub `staging` Environment secrets and enable the optional staging smoke checks.
- [ ] Build compiled frontend public config for URL/publishable key and trusted server-only secret handling; the current static GitHub Pages app cannot load `.env`.
- [ ] Build the shared event and scoring schema/API, then end-to-end test laptop, tablet and spectator across separate devices.

## Director tablet battery health and event tiers (2026-11-23)
- [x] Browser-local best-effort battery level/charging reporting, passive low (<25%)/critical (<10%) board cards, and unknown/unsupported/stale status; tests cover supported/unsupported browsers.
- [ ] Implement board pairing and **authenticated** cross-device battery heartbeat in the new UCL Supabase database, visible only to authorized event directors.
- [ ] Test Android Chrome tablet telemetry, iPad Safari unsupported fallback, reconnects, heartbeats while backgrounded, and real physical device swaps.
- [ ] Support optional parent-event classification (local, regional, state, open, national) independently of bracket format and player volume.
- [x] Provisioned `ucl-cornhole` / `ucl-ch-staging` as the sole UCL Supabase hosted project. Leave the unrelated app untouched; add production only before actual live users.

See [Board Device Health](BOARD_DEVICE_HEALTH.md). Browser-only telemetry does **not** cross to separate devices, and its reports are not proof of connectivity.

## Supabase staging foundation deployed (2026-12-16)
- [x] Verified Supabase project `ucl-ch-staging` belongs to independent organization `ucl-cornhole`.
- [x] Reproduced provider-executed migrations in `supabase/migrations`: restrict `rls_auto_enable()` execution and apply hardened account foundation.
- [x] All five application tables have RLS, profile discoverability is opt-in, privileged helpers are in `app_private`, public API access is invoker-only, and Supabase security/performance/health checks returned zero warnings.
- [ ] Configure staging Auth provider settings, safe non-production accounts, RLS integration tests with authentic JWTs, and GitHub protected `staging` secrets without exposing credentials.
- [ ] Implement server-owned tenant-scoped event/tournament/board/match/round tables and authorized mutation endpoints; prove separate device synchronization.
- [ ] Prepare seeded fictional demo organization only after authentication and tenant isolation are proven.

See [Staging Database Foundation](STAGING_DATABASE_FOUNDATION.md).

## Shared tournament database foundation deployed (2026-12-16)
- [x] Verified existing isolated UCL project and applied provider migration `20261216192852_tournament_foundation` (eight persistent operational tables, composite tenant FKs, manager-only reads, no browser writes).
- [x] Live staging catalog verification: 39/39 passed. Supabase checks complete, no warnings/critical issues. Round ledger constraints and prior missing FK indexes added.
- [x] Expanded read-only staging smoke runner for operational table visibility, pinned UCL project and optional two-tenant fixture checks.
- [ ] Create actual isolated Auth accounts and two fictional organization/event fixtures, verify JWT role boundaries and configure protected GitHub staging credentials.
- [ ] Implement trusted transactional score/assignment APIs, tablet pairing, bracket advancement/corrections and spectator-safe snapshots/realtime.
- [ ] Validate independent director laptop, scoring tablet and spectator phone. Browser-local demo unchanged.

See [Staging Tournament Foundation](STAGING_TOURNAMENT_FOUNDATION.md). Applied staging schema is not proof of cross-device scoring.

## Governance and public entry release gate (2026-12-16)
- [x] Staging-only migration: local/state director application queue, state/national review hierarchy, operator-appointed national roles, one active state director per state, private immutable review audit, and RLS; no browser can self-grant director roles.
- [x] UCL-branded landing interface with real Supabase sign-in/sign-up/forgot password, unauthenticated spectator entry, and a small director access callout.
- [x] Isolate existing browser-local interactive demonstration from authenticated staging account workspace; show honest fictional-data disclosure.
- [ ] Complete real Supabase Auth E2E testing: email confirmation, reset-password callbacks, multiple account roles and state-level permissions; provision staging-only test identities and trusted national director.
- [ ] Authorize official event writes using BOTH organization membership and applicable approved state/national director appointment, with trusted event/board APIs.
- [ ] Replace fictional spectator feed with RLS-safe public projections and subscribe to server-owned confirmed scores.
- [ ] Create independent-device live score demonstration; never claim browser-local demo is live production.

See [Access and Director Governance](ACCESS_AND_DIRECTOR_GOVERNANCE.md).


## Current phase — private competition management (2026-12-17)

See [Phase 2 — Private competition setup](PHASE_2_COMPETITION.md) for the database contract, event and tournament configuration scope, acceptance gates, and planned incremental statistics architecture. This section supersedes earlier statements about the absence of staging competition tables and private QA data.

### Milestone 2 progress — December 17, 2026

- [x] Director-controlled event/tournament configuration, registration/check-in and withdrawals across all five formats.
- [x] Server-enforced CSR/PPR eligibility using private authoritative rating snapshots; real ratings require the trusted official-results projection or approved source.
- [x] Checked-in singles/fixed doubles/blind draw seed preview and lock (random, CSR, PPR); atomic blind draw pairing, odd solo entry, no fabricated matches.
- [x] Manual seed preview reorder, validation, audit and lock.
- [x] Database-owned Rounders scheduling, standings (PPR or record), rotating sit-outs, five pairing methods and elimination team formation/seeding.
- [x] Transactional single/double elimination generation, 2–128 entries, sibling-section loser crossover, seeded byes and conditional reset; internal advancement resolver tested.
- [x] Trusted round scoring and atomic finalization/advancement, board release, immutable request receipts, audited recorded-round and throwing-end corrections preserving original ledger.
- [x] Whole-tournament pause/resume, audited ready/live forfeits without fabricated scores, frozen active elimination winner reversal with atomic unplayed-descendant repair.
- [x] Direct audited local correction and independent higher-tier review of scored winner reversals with already-started dependencies, including completed tournaments; audited retirement, replay, stale-rating invalidation.
- [x] Pre-start registration corrections for generated singles, fixed doubles and blind-draw elimination brackets; direct local authorization, original seed/teammate retained, only unplayed bracket slots rebuilt. Roster locked once play begins, including for directors.
- [x] Finalized forfeit correction, audited completed parent-event reopen, locked Rounders standings recalculation before any elimination play, and paginated historical round navigation including reviewed earlier-round winner reversal. Locked Rounders forfeit undo and automatic reseeding after elimination play are prohibited. Post-start player substitution is prohibited, not a future feature.
- [x] Event board assignment, single-use tablet pairing, revoked/expired session enforcement, passive battery heartbeat, shared score snapshots and expiring private spectator access.
- [x] Private Realtime invalidation implementation with scoped snapshots and 4-second fallback / 12-second healthy-socket safety polling, tablet pending-round receipts across reload and independent device heartbeat status.
- [ ] Actual staging Realtime socket and initialized message-partition authorization tests; nationwide public fanout remains separate.
- [x] Per-match staging player facts and owner-only PPR, games, recorded rounds and win/loss summaries.
- [x] Private candidate Singles/Doubles rating pipeline, individual direct-end vs team contribution, tournament-completion queue, staging cron worker, owner history and bounded versioned replay.
- [x] Unofficial 64-player synthetic point-pot, win-floor, direct-end and absolute-PPR/placement research; no deployed formula change.
- [ ] League-approved official CSR/PPR calibration, publication and official correction policy; candidate ratings do not determine eligibility.
- [ ] Director UI polish and remaining automated Auth integration checks.
- [ ] Later owner-led physical-device pilot (director laptop, Android tablet, spectator phone), not a blocker for ongoing development; complete before venue/organization demonstration.

### Milestone 3 — live infrastructure and reliability (December 17, 2026)

The [consolidated roadmap](DEVELOPMENT_ROADMAP.md) is authoritative for current milestones and handoffs.

- [x] 3.1–3.3: private Realtime invalidation implementation with authorized snapshot recovery and fallback polling, durable submitted-round receipt recovery, independent board heartbeat/battery status and live bracket scores.
- [x] 3.4–3.7: venue-owned eligible/held queue and explicit recommended assignment, cross-tournament rotation and shared participant availability, Rounders and double-elimination pacing, audited atomic board moves. Staging migration 20261218035354. No roster changes or result changes permitted during board moves.
- [x] 3.8: separate Auth-issued sessions, positive private socket delivery, conflicting concurrent assignment/scoring, duplicate receipts and spectator disconnect/recovery tested over the real staging network. 27 direct network checks and 33 partition-enabled SQL assertions; extended outage/venue testing remains separate.
- [x] 3.9: measured 64/128-entry workload (572 generated matches, two venues, 18 active boards, 53 rollback-only assertions), optimized bracket/dispatch queries and verified unchanged outputs. Not a concurrent venue soak or nationwide capacity test; see [Staging Reliability and Capacity](STAGING_RELIABILITY_AND_CAPACITY.md).
- [ ] Owner-led physical pilot (Milestone 6); official rating publication (Milestone 7) remain deferred.

### December 18 stabilization gate
PR #59 merged. Follow the prioritized S1–S6 stabilization gate in [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) before player self-registration. Corrective branches are forward-only, independently reviewed, and not automatically merged. PRs #60–#65 contain the six corresponding changes. The initial [S6 disposable database integration run](https://github.com/The-Caves/ucl-ch/actions/runs/50237531157) passed: full migration replay, database regression, four independent-connection registration races, and cleanup on commit `4622208`. Review each dependency in order, verify the main-targeted diffs and rerun applicable CI before merging; persistent staging rollout remains separately gated.
