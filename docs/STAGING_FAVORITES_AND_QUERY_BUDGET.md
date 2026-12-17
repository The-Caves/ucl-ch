# Staging Favorites and Query Budget

## Verified staging boundary
The dedicated UCL project, ucl-ch-staging, was healthy on December 16, 2026 (Eastern time). The audit found 0 Auth users, 0 profiles, 0 organizations, 0 official events/tournaments/matches/rounds and 0 applications. Existing authentication and operational schema are deployed, but the rendered competition records are still deterministic browser fixtures.

Migration 20261217042302 adds a private, explicit allowlist of 36 fictional favorite targets and public.preview_favorites with a profile UUID owner foreign key, a composite target foreign key, RLS, and scoped grants. Neither fictional identities nor scores are inserted in official profiles, events, tournaments or matches. Anonymous SELECT, wrong-owner INSERT (under an emulated authenticated role), and absence of authenticated UPDATE grant were checked in the hosted database. Private catalog is intentionally inaccessible to API roles. Its RLS-with-no-policy advisor finding is informational and intentional. No real account positive write has yet been verified: create verified Auth test identities through regular signup/admin tooling, never via raw auth.users SQL or shared credentials in chat.

A successful real sign-in loads the account's saved keys once, keeping them in memory for subsequent page renders. An explicit save sends one insert; confirmed remove sends one filtered delete. Cancel sends no request. A new sign-in on another device reads the shared rows. Active sessions do not subscribe to Favorites realtime changes (sign back in to refresh). Explicit Interactive Demo keeps separate local-only data. Failures are reported without falsely showing a save. Old preview-only local account favorites are not silently imported; there were no real Auth users at migration time.

## Real account pilot
1. Create two dedicated staging player accounts using controlled email inboxes; confirm the emails before login. Use separate accounts for director and board-operator negative/positive authorization tests later. Do not use personal test passwords in the repository/chat.
2. Device A signs in to player A, favorites a player, parent event and tournament, then signs out. Device B signs in as A and verifies all three are loaded. Verify Cancel retains a heart and confirmed Remove deletes it across fresh sessions.
3. Device B signs in as player B, verifies A's rows are absent, saves one target, then reauthenticates A. A should not see B's saved rows. Verify owner policies and database row counts.
4. Configure protected GitHub environment staging with dedicated test secrets and run existing staging smoke checks. No claim of real authenticated browser success until this passes.
5. Next: provision controlled official-fixture test organizations, events, tournaments, teams, match rows and round ledger through authorized commands. Add a public snapshot layer, then test three devices against the same authoritative score.

## Request budget
- Anonymous navigation currently reads zero Favorites rows; static fictional directories still have no operational DB read traffic.
- Auth sign-in/restoration has existing profile/access and director-role requests; Favorites adds one bounded SELECT (only 36 seeded targets currently).
- No Favorites requests per visible heart, render, search keystroke, or category toggle. One mutation per deliberate click; cancelled removal does not write.
- The database uses (user_id,kind,target_key) primary key, owner/created_at and target indexes to serve own-list reads and mutations without scanning other users' rows.
- The mock transport browser QA measures loads/writes and separation. It cannot establish live project throughput.

## Nationwide architecture target (not deployed or load-tested)
- Public discovery should read a narrow, allowlisted, indexed competition projection, never the operational tables or private profile attributes. Debounce typed queries ~300 ms, paginate 25 per request, cap leaderboard at 100, and return only necessary columns. Use cursor pagination at scale; fetch details on demand, not one request per row.
- Public event snapshots and completed historical data: CDN/cache versioned summaries for shared GETs; invalidate on authoritative updates. Short TTL for live directories, longer TTL for historical results, conditional revalidation; no client polling of every event. Cache public data only, never account-scoped rows.
- Scoring: one idempotent, server-authorized transaction per submitted round, with event/board scope and version checks. Compute outcome and update read model once; batch/projection work independently of audience size.
- Spectators subscribe only to the viewed event/match; coalesce and fan out sanitized score-version deltas. Reconnect with one snapshot, retry with jitter/backoff; unsubscribe on navigation. Avoid one raw DB change stream per viewer or one read/snapshot per round per viewer.
- Precompute player and leaderboard aggregates by format/season/location; query bounded summary buckets for statistics, not complete round ledgers for every visit.
- Enforce authorization and server rate limits; monitor API counts, slow queries, CPU, active connections, cache hit rate, websocket connections, fan-out bytes and p95 latency. Pool server-side connections; regular browsers use HTTP/Realtime APIs, not a PostgreSQL connection each.
- Load test against isolated staging/test infra (not the shared public site) at 500, 2,000 and 5,000 concurrently connected spectators plus director/board writers. Measure actual mix, RTT, cache hit rate, delivery delay, error rate and round correctness, then tune compute/quotas before production. No claim of supporting 5k today.

Example: 5,000 viewers independently polling every 5 seconds would generate ~1,000 public read requests per second before any scoring writes. Caching and event-specific updates should remove that multiplicative database read load; realtime egress/connections still need measurement.

### Protected real Favorites smoke
The manual-only **UCL Staging Favorites Smoke** job is opt-in via repository variable UCL_FAVORITES_QA_READY=true. Configure the staging environment's existing UCL_STAGING_PROJECT_REF, UCL_STAGING_URL and UCL_STAGING_PUBLISHABLE_KEY secrets, plus UCL_STAGING_PLAYER_EMAIL/PASSWORD and UCL_STAGING_PLAYER_B_EMAIL/PASSWORD for two dedicated confirmed test accounts. The runner picks a currently unsaved fictional player target, saves using account A, checks a new login, attempts cross-account reads/writes/deletes as B, and removes only the row it inserted in finally. Existing favorites are preserved. No admin key, official data writes, or JWT/credential logging. Until provisioned this job is intentionally disabled; do not count it as passing.
