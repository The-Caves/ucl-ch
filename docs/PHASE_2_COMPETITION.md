# Phase 2 — Private competition setup

## Scope (2026-12-17)

The staging project already contains normalized events, tournaments, entries, participants, boards, matches, round ledger, director appointments, and immutable authorization/review history. Extend these tables; do not create parallel browser-local competition records. The additive migration `20261217192256_phase2_private_competition_management.sql` adds event and tournament settings, revision checks, and manager-scoped RPCs. All changes remain private staging; no public registration, payment, scoring, or bracket generation is enabled.

- **2.1 Foundation:** authoritative Postgres records; event/tournament writes require confirmed active director and active organization manager grants. Jurisdiction and event level enforced server-side. National can manage assigned organizations across states; state can manage local/regional/state/open within their state; local can manage local events within their state. Platform admin remains separate. Audit includes before/after and reasons, recorded transactionally. Detail returns 25 tournaments and 20 recent audit entries. Stale revisions are rejected.
- **2.2 Events:** create/edit draft with venue-local start/end, registration windows, address, capacity, tier, description, schedule privately, cancel unstarted event with reason. Scheduling requires at least one draft tournament; cancelling cascades to unstarted draft tournaments.
- **2.3 Tournaments:** create/edit/cancel five supported format configurations, single/double elimination, entry capacity and fee (integer cents, no payment), seeding method, swap qualification/pairing, optional round limit. Configuration does not create entries or matches.
- **2.4+ Next:** durable registrations/check-in, seeding/team formation, bracket-generation transactions, board assignment and pairing, live scoring, corrections and safe spectator projections. Test separate user sessions and devices before public rollout.

## 2.8 — Statistics design (planned, not implemented)

Keep authoritative round ledger and official results immutable or versioned with audited corrections. Tournament aggregates update incrementally on committed rounds/results; cache public read projections rather than querying the ledger for each viewer. A completed-match job updates per-player and per-format aggregates using sums/counts (round-weighted PPR and OPPR, DPR, bags, wins/losses, four-baggers), and append rating history using a deterministic ordered result version. Idempotent job keys include result revision, not timer invocation. Corrections invalidate and rebuild affected summaries/rating history, not the entire league. A scheduled reconciliation around 3 a.m. Eastern verifies drift and refreshes leaderboard projections; date/time zone and scheduling frequency should be configurable. Public pages read bounded summaries and date buckets; no weekly-only wait, per-round career recomputation, or direct spectator subscriptions to all round records. Define queue retry and audit policy, benchmark before nationwide rollout.

## Validation

Run the rollback-only SQL tests `supabase/tests/authorized_event_drafts_transaction.sql` and `supabase/tests/phase2_competition_transaction.sql` on staging or a disposable DB. These exercise actual SQL roles and synthetic JWT claims, not Auth-issued tokens. Existing staging records are not published or altered by the test. Browser QA mocks the RPCs; real multi-device Auth and load testing remain separate acceptance gates.

Legacy events default to UTC because existing timestamps were absolute and the original venue timezone was not stored. Directors can set their venue timezone when editing. Ambiguous fall-back wall times follow PostgreSQL's standard-time resolution; nonexistent spring-forward local times are rejected. Time zone and event-level policy should be revisited with league requirements before production.
