# UCL Cornhole Hub — Consolidated development roadmap
Updated December 18, 2026. Owner-approved development order and handoff reference. This checklist consolidates the older chronological plans in PROJECT_ROADMAP.md; a checked item means staging implementation, not commercial readiness. Keep this file and PROJECT_ROADMAP.md updated in every feature PR. Deferred items are not blockers for other development.

## 1 — Database and authentication
- [x] Isolated UCL staging database, persistent relational schema, account registration/authentication and profile privacy.
- [x] Separate platform administrator; local/state/national director roles, applications, approvals and jurisdiction restrictions.
- [x] Server-side authorization, immutable audit records, fictional QA accounts and tournament fixtures.
- [ ] Complete real email confirmation/recovery and independent Auth-issued multi-role session checks (synthetic SQL claims and mock browser CI are not that proof).

## 2 — Tournament management and competition logic
- [x] Event, venue, schedule and multiple child-tournament configuration.
- [x] All five formats, director-controlled registration/check-in, withdrawals, private account fields excluded.
- [x] Official CSR/PPR eligibility gates; official facts not generated from demo or candidate ratings.
- [x] Manual/random/official-rating seeds; single/double elimination up to 128 entries, byes, loser crossover and reset.
- [x] Rounders/swap waves, record/PPR rankings, top/bottom, top/middle, top/bottom random, random, top/top formation, solo seats.
- [x] Transactional scoring, progression, board assignment/release, secure pairing and private spectator snapshots.
- [x] Pause/resume, forfeits, audited round and throwing-end corrections, dependent bracket repair and pre-start registration correction.
- [x] Mandatory roster lock after first play activity. No substitute player after start, even for directors. No bag transfer to a substitute. Authorized local directors apply local corrections without higher-level approval; higher-tier independent result review stays in place.
- [x] Verified player facts, private singles/doubles candidate CSR, direct-end individual performance with team component, completion jobs, versioned replay and 64-player candidate research.
- [x] 2.34 Correct erroneous forfeits, preserve actual raw rounds and safely repair affected bracket.
- [x] 2.35 Audited closed-event correction access without reopening registration.
- [x] 2.36 Locked Rounders correction and standings/bracket recalculation with roster protection; rebuild only when elimination is entirely unplayed. Locked forfeit undo and reseeding after elimination begins remain prohibited.
- [x] 2.37 Full recorded-round navigation and correction beyond recent 12-round snapshots.
- **Deferred:** league-approved official rating calibration/publication and physical hardware pilot. Candidate CSR never determines official eligibility.

**Milestone 2 status:** core implementation complete in staging code. The new correction closure regression passed 38 rollback-only checks on the isolated staging database; 253 local unit tests passed. Real-device pilot and official rating policy are still deferred.

## 3 — Live infrastructure and reliability
- [x] Shared director, tablet and spectator score snapshots; private four-second polling.
- [x] 3.1 Private Realtime invalidation implementation for director boards, bracket and Rounders standings, paired tablet and private spectator; authorized snapshot reload, coalescing and bounded fallback.
- [x] Verify actual Realtime private socket authorization/delivery and initialized provider message partitions in isolated staging; 33/33 SQL assertions and five actual authorized sockets. Browser CI still simulates the socket.
- [x] 3.2 Tablet submitted-round recovery: durable same-tab session outbox, stable request retry after refresh/reload, explicit conflict protection, server receipts, online/visibility refresh and last-confirmed state. Director retries retain exact request signature while the form is open.
- [x] 3.8 Automated independent Auth-issued and paired-device network races, actual private socket delivery/authorization, disconnect/rejoin and authoritative recovery. Full venue outage and separately approved unsent/offline scoring policy remain follow-up gates.
- [x] 3.4 Database-owned eligible and held match queues, live counts and director-confirmed next-match recommendations; manual choice remains available among eligible matches.
- [x] 3.5 Cross-tournament scheduling within a parent event, shared participant conflict prevention and fair rotation across child tournaments.
- [x] 3.6 Rounders wave holds and double-elimination lower-bracket catch-up holds, with understandable hold reasons and board conflict labels.
- [x] 3.7 Atomic audited physical board reassignment preserving recorded scores, round ledger, roster and pause state; paired tablet sessions remain attached to physical boards.
- [x] Android-capable best-effort battery/charging telemetry and stale/unsupported status; actual hardware not validated.
- [x] 3.3 Board heartbeat freshness independent of supported/unsupported battery, connection interruption and fallback status; live bracket current scores with viewport preservation.
- [x] 3.9 Query/index performance and isolated venue workload benchmarks: 64/128-entry brackets, overlapping rosters, two venues and 18 active boards. Concurrent venue soak and nationwide load are separate Milestone 6–7 gates.

**Milestone 3 first implementation batch:** applied migration 20261218033034 to isolated UCL staging; 21 new SQL assertions passed before and after apply, 114 older scoring/correction assertions passed, 260 unit tests passed. Database Realtime message partitions were not initialized at that checkpoint; the third batch resolves that gate. Private venue fanout is not the nationwide spectator architecture. This batch is merged.

**Milestone 3 second implementation batch:** UCL staging migration 20261218035354; 41/41 scheduling and board-move SQL checks passed before and after apply, plus 263 prior scoring, rating, correction and live-invalidation checks. 262 local unit tests pass. A desktop/mobile browser journey exercises recommendation, hold reason and move controls using mocked RPCs. Queue policy v1 prioritizes partially scored returning matches, then least-recently-served child tournament, active match count, bracket wave and ready age. Directors choose when to dispatch and can choose another eligible match; no automatic dispatch, minimum-rest rule or event-priority policy was introduced. Hard holds cannot be overridden. The new queue is venue-scoped; the third batch adds real independent session races, but nationwide capacity remains unproven. This batch is merged. Physical-device testing and official ratings remain intentionally deferred.

**Milestone 3 third implementation batch:** [Staging Reliability and Capacity](STAGING_RELIABILITY_AND_CAPACITY.md) records migration 20261218041355, the actual 27-check independent Auth/Realtime network run and safely disabled archived fictional fixture. Five authorized sockets received the assignment signal in 146–148 ms from request start, actual conflicting/duplicate scoring and assignment requests resolved correctly, and the spectator recovered on reconnection. 53/53 large venue SQL checks, 56/56 same-fixture equivalence experiment, 316 prior SQL checks and 264 local unit checks passed. 128-entry bracket median database read improved from 94.30 to 22.35 ms; large-venue recommendation assignment from 49.47 to 17.34 ms. No new security/performance advisor findings. **Core Milestone 3 implementation and automated staging verification complete; PR #58 merged.** No physical tablet, real browser-over-venue-network demonstration, prolonged outage/soak or nationwide throughput proof. Keep those as release gates and leave unsent/offline scoring policy and official ratings unpublished. Next development milestone: 4, director/player experience.

## 4 — Director and player experience
- [x] 4.1 Audit director workflows and common tournament requirements; establish consistent UCL theme and functional requirements in [Director Workflow Audit](DIRECTOR_WORKFLOW_AUDIT.md).
- [x] 4.2 Redesign Director Hub and Events & Tournaments dashboards: scoped status metrics/filters, compact event records, actionable links, child tournaments and lifecycle controls.
- [x] 4.3 Guided event/tournament creation and editing: grouped fields, saved venue and venue-local dates, relevant format/seeding/qualification options, eligibility and fee configuration, live review summary, private draft lifecycle. Retain director registration/check-in/withdrawal actions and clarify their availability.
- [ ] 4.4 Player self-registration, doubles partner selection and notifications (business policy: one player registers the team; do not require extra opt-in unless subsequently requested).
- [ ] 4.5 High-density registration/check-in, dedicated seeding/team formation, board management dashboard, device status, full-width pan/zoom brackets and audit/dispute management. Align registration capacity and verified launch sizes; keep actual bracket cap visible.
- [ ] 4.6 Entry/door fee, refund and payout management; paid markers are not payment processing.
- [ ] 4.7 Player dashboard/profile, advanced stats and understandable rating history; final public stat depth policy not decided; player city is private except to the owner and authorized directors/administrators. Account email, phone, passwords/auth never exposed.
- [ ] 4.8 Operations Center and admin dashboard polish; responsive desktop/tablet/mobile review.

**Milestone 4 first batch:** 4.1–4.3 merged in PR #59 after independent review and locked-jurisdiction venue correction. Original UCL layouts, server-provided totals and existing authorized RPCs; no schema or policy changes. Creation/editing review is in-page, not an autosave or separate publishing wizard. Self-registration and notifications are the next distinct feature; registration policy, official ratings and physical pilot are unchanged.

### Stabilization gate — required before 4.4

Owner-approved independent audit follow-up, in priority order. All corrective PRs must build forward from the merged code, remain unmerged until independent review, and record actual database/browser validation. No reversal of completed features.

- [ ] S1 Public player directory and scoped profile access; confirm Auth password protection setting. Restricted directory and database access regression implemented in the S1 review branch. 22/22 actual staging database assertions passed in a rollback-only transaction; PR #60 all workflows passed (266 unit, 107 browser). Persistent migration and matching UI deployment remain gated on review. Discoverability preferences and hidden QA identities are preserved. Independent review corrective change: application detail now uses the same city helper independently of application jurisdiction; expanded role/decision/privacy regressions and effective RPC audit are pending CI and re-review.
- [ ] S2 Derived operational event status across director counts, event cards, filters and details without changing lifecycle/registration rules for sibling tournaments. Implemented in the S2 review branch; 16/16 rollback-only database checks on mixed-state child tournaments passed, including real assignment, registration, scoring, closure and reopening. PR #61 stacked on #60; both available QA workflows passed.
- [ ] S3 Align registration, entry formation and elimination launch capacities across formats. Implemented: 128 singles/teams, 256 blind draw or doubles elimination rounders players; blank capacity is bounded. Newly configured rounders specify elimination team size; legacy records retain their launch choice within safe limits. 40/40 actual rollback-only staging RPC assertions passed across seven configurations (exact limit, overflow, retries, withdrawal, setup and rounders launch mismatch); independent concurrent registration was subsequently verified by the S6 disposable database job. 267 local unit tests passed. Independent review correction: setup minimums 2 singles players, 2 fixed doubles teams, 3 blind draw players and 4 swap players (both elimination team sizes); UI and launch messages agree, partial registrations remain legal. New exact-boundary and real launch regressions pending clean CI; no existing rows rewritten.
- [ ] S4 Ten completed games for both singles and doubles preview eligibility, without changing rating methodology or official publication. Centralized the preview threshold for single/doubles provisional flags, rankings, player profile eligibility and leaderboard copy; nine remains provisional, ten qualifies, unfinished matches do not count. Official SQL and rating changes remain untouched.
- [ ] S5 Validate all five independent Auth identities and their role/session isolation, score synchronization and fixture cleanup. Updated runner completed 38/38 actual network checks: five separately signed-in users and five unique Auth session IDs, verified own private profiles and server roles, denied all non-directors, separate real Realtime sockets, conflicting/duplicate score synchronization and recovery. Fictional event closed; all five accounts disabled, zero fixture Auth sessions, refresh tokens, memberships, director grants, tablets or shares remained. No persistent stabilization schema changes applied.
- [ ] S6 Disposable database migration/RLS/RPC integration CI, distinct from unit, mock browser and simulation checks; retain physical-device and load gates. Implemented a separate local Supabase PostgreSQL 17 CI job, full migration replay and transaction regressions with hard failures, four real independent-connection last-slot registration races (singles, fixed doubles, blind draw and smaller explicit cap), always destroy the fixture stack, no staging credentials. Initial [isolated CI run](https://github.com/The-Caves/ucl-ch/actions/runs/50237531157) passed on `4622208`: startup, full migration replay, rollback-only regression suite, all four independent registration races, and cleanup. Independent review requested a deterministic race; the revised runner verifies B is blocked by A using pg_blocking_pids before permitting A to commit, with separate connection deadlines and exact rejection/final-count checks. Full CI must rerun on the corrected stack; re-review and merge remain gated.

Do not resume self-registration until stabilization is validated. The managed Auth leaked-password protection advisory is reviewed separately from SQL; it is a hosted Auth setting and may require an eligible plan. No billing change without owner approval.

## 5 — Public spectator platform
- [ ] Nationwide live event directory with search/filters, public event hubs and event-wide scoreboards.
- [ ] Live player search/tracking, board/opponent lookup, public match/bracket/standings and live PPR.
- [ ] Player/event follows and notifications; historical results and leaderboards.
- [ ] Selective public delivery with sanitized bounded read models, CDN caching and explicit public privacy/security checks.

## 6 — Organization demo and venue pilot (owner-led scheduling)
- [ ] Repeatable fictional demo organization, director laptop, Android tablet, independent spectator phone and true staging cross-device tests.
- [ ] Real-time latency, battery/unsupported devices, reconnection, multi-tournament venue and 6–12 tablets.
- [ ] Rehearsed organization presentation. Physical test timing is deferred until the owner has equipment; do not claim venue proof before this passes.

## 7 — Production launch and nationwide scale
- [ ] League approves official ratings and production policies, separate production database and secrets.
- [ ] Production CDN host/domain, TLS, WAF and rollbacks; optimized public spectator read path.
- [ ] Multi-event load tests, 500 / 2,000 / 5,000 distributed concurrent spectators and 5,000 concentrated on one event.
- [ ] Security and privacy audit, backup/restore and recovery drills, operational health alerts.
- [ ] Director documentation/onboarding, limited monitored release, then nationwide rollout.

## Handoff rules
- Work exclusively in The-Caves/ucl-ch and the verified isolated ucl-cornhole staging project. Do not modify unrelated vnu or create production prematurely.
- Keep local director authority scoped by organization and state; protect private account data and original round ledgers; all corrections need actor/reason/time and before/after audit.
- Test both database authorization/transactions and browser workflows. Never conflate mocked tests with real independent Auth/device sessions.
- Existing design decisions and migrations are documented in PHASE_1_STAGING.md, PHASE_2_COMPETITION.md, PROJECT_ROADMAP.md, DIRECTOR_CORRECTIONS_AND_SCHEDULING.md, and PILOT_DEMO_READINESS.md.
- Start the next chat from this file, the latest main commit, current PRs, and staging migration history rather than reconstructing prior chat messages.
