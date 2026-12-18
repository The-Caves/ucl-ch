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

**Complete — December 18, 2026 (Eastern time).** Independent code re-review approved PRs #60–65 and the owner authorized sequential merges. Refreshed CI used identical approved source trees; cancelled Pilot Readiness jobs were replaced with successful fresh runs because GitHub would not retry the cancelled runs. Each PR's applicable core, Pilot Readiness and multi-persona QA checks passed before merge; the final database integration workflow passed before and after merge. No reviewed source was changed by the CI refresh commits.

- [x] S1 Public player directory and scoped profile access. Name/state-only public search; city checks honor applicant profile jurisdiction, not application jurisdiction. Same-state, cross-state, national, administrator, unauthorized and anonymous cases passed. 34/34 hosted post-deployment regression assertions. No change to discoverability or authorized application review.
- [x] S2 Derived operational event status across director counts, event cards, filters and details, without altering lifecycle/registration rules for sibling tournaments. 16/16 hosted post-deployment assertions.
- [x] S3 Registration limits and minimum launchable capacities across seven configurations: 2 singles players, 2 fixed doubles teams, 3 blind draw players, 4 players for either swap; maxima 128 elimination entries or 256 individuals for doubles-capable draws. Blank capacity is bounded. 101/101 hosted capacity assertions and 34/34 legacy player-pool assertions; no historical tournament settings or registrations rewritten. All 14 pre-existing staging tournaments passed capacity and roster preflight.
- [x] S4 Both singles and doubles preview ratings require ten completed matches; official ratings and algorithm remain unchanged.
- [x] S5 Post-deployment real hosted Auth/RLS smoke passed 17/17 reported steps (including completion); five-identity live scoring passed 38/38 checks using genuine distinct Auth tokens and session IDs, actual independent private WebSocket connections, assignment/round races, board move, spectator reconnect, revoke and audited event close. Five assignment invalidations observed at 186–229 ms from request start (one network run, not a performance SLA). Completed fictional fixture archived; five accounts disabled, no public profiles, zero remaining Auth sessions, refresh tokens, active memberships, director grants, tablets or shares. No credentials retained.
- [x] S6 Disposable PostgreSQL 17 migration replay, role/RLS/actual RPC SQL suite and four independent-connection races using verified pg_blocking_pids overlap. 41 migrations, 21 SQL test files, 805/805 assertions and four capacity races (128 singles, 128 fixed doubles, 256 blind draw, explicit singles cap 2) with exactly one commit per race and the expected rejection/final roster. Disposable database destroyed afterward.

| PR | Merge commit | Refreshed Pilot Readiness |
| --- | --- | --- |
| [#60](https://github.com/The-Caves/ucl-ch/pull/60) | `5f57f3484892ddbb57ec89f7001660573349bd40` | [50242879218](https://github.com/The-Caves/ucl-ch/actions/runs/50242879218) |
| [#61](https://github.com/The-Caves/ucl-ch/pull/61) | `b0dd28e5b2b1b2c60fb10d29b8b02d6b3427448b` | [50243338326](https://github.com/The-Caves/ucl-ch/actions/runs/50243338326) |
| [#62](https://github.com/The-Caves/ucl-ch/pull/62) | `8c5d763bf2880698eeef6a2577dfe503de6781f8` | [50243871601](https://github.com/The-Caves/ucl-ch/actions/runs/50243871601) |
| [#63](https://github.com/The-Caves/ucl-ch/pull/63) | `c4aac9f17e655787ec805b15c9caaddfd3819d14` | [50243987932](https://github.com/The-Caves/ucl-ch/actions/runs/50243987932) |
| [#64](https://github.com/The-Caves/ucl-ch/pull/64) | `40feeb870eed1ce799923e2a8e2051fc404c676a` | [50244125463](https://github.com/The-Caves/ucl-ch/actions/runs/50244125463) |
| [#65](https://github.com/The-Caves/ucl-ch/pull/65) | `09f402c7732b6cecc64f37e867d6a826f33640c6` | [50244209085](https://github.com/The-Caves/ucl-ch/actions/runs/50244209085) |

Final CI: [core checks](https://github.com/The-Caves/ucl-ch/actions/runs/50244209011), [805 database assertions and four races](https://github.com/The-Caves/ucl-ch/actions/runs/50244209005), [270 unit, 107 browser and 300 simulated tournaments (3,380 matches; zero findings)](https://github.com/The-Caves/ucl-ch/actions/runs/50244209028), [main database replay](https://github.com/The-Caves/ucl-ch/actions/runs/50244785931), [Pages deployment](https://github.com/The-Caves/ucl-ch/actions/runs/50244785780). Live site served the tested fingerprinted release `3d9b087239fc17389d06`.

Three approved migrations were applied immediately following their respective merges in the staging deployment sequence: `20261218053000`, `20261218054500`, `20261218060000`. Provider-generated migration history versions were aligned to the exact checked-in versions (tracking rows only, no replay). Verified all 41 hosted migration versions match GitHub. UCL staging only; the unrelated database was not accessed or modified. 185 rollback-only targeted assertions passed against the final schema. No new security/performance/health advisor findings; existing [Auth leaked-password protection warning](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) remains a managed Auth setting and may require an eligible plan. No billing change without owner approval. This does not complete physical-device, venue soak, or public-scale/load gates.

**Next active milestone: 4.4 — Player self-registration, fixed-doubles partner selection, and notifications.** Build on the stabilized schema and director workflows. Use actual Auth identity and narrow RPCs; never accept client-supplied director privilege or bypass registration windows, rating eligibility, capacity or tenant boundaries. One player registers the team without extra approval from the partner; notify the partner. Keep official rating policy, payment processing, public operational data and unrelated projects untouched. New functionality must remain in review branches until independently validated.

4.4A passed independent re-review and merged as PR #67 (reviewed head `3abaff6`, merge `7bc7471`): [Player Self-Registration](PLAYER_SELF_REGISTRATION.md). Explicit per-tournament director opt-in, shared registration cores, own registration status and recipient-only partner notices; no extra partner approval. P2 independent review correction: required event+tournament configuration token, validated under the parent-first transaction locks; ordinary roster writes do not invalidate confirmations. 936 SQL assertions, 277 unit tests, 107 browser tests, all 42 migrations, eight genuine overlapping registration races, 300 simulated tournaments, four workflows passed. 4.4B review branch now implements player discovery/review/history/notifications and director registration management, with explicit stale-token reconfirmation. No new schema changes; full CI and independent review required before merge. Hosted validation is separate from frontend deployment. With express owner approval, only PR #67 migration `20261218071254_player_self_registration_foundation` was applied to dedicated UCL staging; the migration-history timestamp was aligned separately without replay. All 42 staging versions match reviewed GitHub migrations. Five genuine, distinct Auth identities passed 47/47 named hosted registration checks (authorization, privacy, eligibility, capacity, duplicates, stale terms, expiry and notifications). All five temporary accounts were disabled; zero sessions, refresh tokens, discoverable fixture profiles, active memberships or director grants remain. One isolated event and three tournaments were cancelled/frozen and archived; original staging event/match/profile/tournament/organization/participant/entry fingerprints are unchanged. See [hosted evidence and cleanup](https://github.com/The-Caves/ucl-ch/pull/68#issuecomment-7845790477) and [recovery procedure](https://github.com/The-Caves/ucl-ch/pull/68#issuecomment-7844862230). No vnu or billing changes.

4.4B independent review found P2 cross-tab Auth identity isolation. The correction invalidates prior identity scopes and private registration/director workspaces synchronously, obtains server-verified roles for the new identity outside the Auth callback lock, and uses a dedicated data-only SDK client whose bearer provider checks the current stored session, JWT subject and identity scope at dispatch. The transport discards prior-session responses; ordinary same-account token refresh preserves the review. No identity authority is supplied in an RPC payload and no stale confirmation is replayed. Regression tests exercise cross-tab switches before and during writes, delayed private reads/receipts, same-account token refresh and authorized director-to-director switches. The prior profile layout flake at 900px was traced to a redundant public-view DOM rebuild when crossing the navigation breakpoint; navigation now updates without replacing profile cards, with the existing geometry assertions retained plus a stable-node assertion. Local validation: 293 unit tests, formatting, public-source scan, Pages graph and 300 simulations. Full CI evidence for the correction will be recorded on PR #68; do not merge or deploy until independent re-review.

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
