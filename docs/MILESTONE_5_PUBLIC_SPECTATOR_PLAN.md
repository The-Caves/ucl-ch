# Milestone 5 — Public Spectator Platform

Planning document; no Milestone 5 schema, frontend, infrastructure, or billing changes are authorized by this plan. Begin implementation after the Milestone 4.4 deployment gate closes. Milestones 4.5–4.8 remain open, not implicitly completed; coordinate their dependencies before modifying director operations, fees, rating views or admin tools.

## Objective

A spectator without an account can find an event or player nationwide and see authoritative confirmed competition results on a phone or desktop. The existing scoring ledger and director/board authorization remain authoritative. A venue's spectators must not compete with scorekeepers for database/Realtime capacity.

## 5.1 — Public visibility and contract foundation

- Inventory existing public directories, event shares, match/board snapshots, player profiles, indexes and access policies. Identify existing public vs private/unpublished event policy. Define explicit event publication/withdrawal behavior and inherit visibility for every child tournament, match, roster and player lookup. Do not expose draft or private events by inference or guessed IDs.
- Design bounded, versioned, read-only projections with approved fields only: event/venue and state, published player name/state, competition status, confirmed score, bracket and standings, board label when published, authoritative version and last-committed timestamp. Do not expose a player's city, private contact information, account IDs/tokens, registration notices, payment or director-only records. Honor discoverability and approved public statistics rules.
- Implement minimal audited database/API changes in an independently reviewed PR, with a migration/recovery procedure. Use server-derived authorization and test anonymous, player, director (same/cross scope), administrator, unpublished and withdrawn states, direct table access, ID enumeration, bounded queries, and cache invalidation when visibility changes. No unreviewed migration or public grants.

## 5.2 — Nationwide event directory and event hub

- Build a cohesive responsive public directory: Live, Upcoming, Completed; name/state/date/format filters, clear search/reset, pagination, meaningful live/completed/stale states and accessible dark/light styling. Map/location enhancements may follow once venue-data policy is approved; do not expose profile city or infer private locations.
- Event hub: all published child tournaments, active match and board listings, bracket and standings links, upcoming games/recent results. Shareable deep links, explicit no-results, unavailable/loading/stale states, accessible keyboard navigation and mobile layout. Preserve existing public navigation and use actual server results, not fabricated scores.
- Verify published vs private event visibility, multiple events and child tournaments, empty events, sanitized names/labels, date boundaries/time zones, search and pagination, deep links, reconnect, and desktop/mobile themes.

## 5.3 — Player live tracking and results

- Public search by name/state; show eligible public player identity, active published competition, board, opponent, official confirmed score, last committed version/time and published PPR subject to policy. Link to match/round history, full brackets and standings; do not expose private stats or official rating policy changes.
- Handle multiple concurrent tournaments, no active games, withdrawn/unlisted events, postponed games, bracket correction and final results. Check that a corrected confirmed ledger propagates consistently and a pending/unsubmitted tablet score never appears.
- Follow players/events with authenticated preferences and recipient-only in-app notifications. Define dedupe, opt-out and retention; no external/email/SMS delivery or paid service without approval. Preserve existing favorites and 4.4 registration notifications.

## 5.4 — Efficient public delivery and operational validation

- Add selective compact indexed read models and conditional cache/version refresh; compare existing event-scoped private Broadcast with a bounded public snapshot path. Make public cache keys independent of viewer and never cache private responses. Revoke or invalidate unpublished content and purge/version stale caches. Test freshness and clear last-confirmed timestamp during outage; no unauthenticated raw round-table or broad Realtime access.
- Measure queries, payload sizes, request rate, cache hit ratio, p50/p95/p99 latency, invalidation lag, disconnect recovery, and score-write behavior before selecting hosting/fanout arrangements. Start with existing authorized staging infrastructure; use synthetic isolated fixture data. Cost/quotas estimate must precede any new paid service or billing configuration. Full nationwide load gates (500/2,000/5,000 distributed and 5,000 concentrated) remain Milestone 7; never claim those have passed without evidence.
- Use [Spectator Scaling Architecture](SPECTATOR_SCALING_ARCHITECTURE.md) as design context; its early implementation-state descriptions are historical. Existing core live scoring and staged registration are implemented. Assess current SDK/service policies and platform limits before provisioning any CDN/Workers/new services.

## Delivery and acceptance

Each numbered batch gets its own review branch/PR and full regression replay where applicable: approved SQL migration set, SQL assertions, browser/unit tests, security scan, race/large venue checks, 300 simulations, and real hosted access checks using disposable fixtures. Check private data projections under anon/authenticated and scoped director roles, desktop/mobile layouts and theme parity, and clean/restore staging fixtures. Publish exact commit, test evidence, known limitations, recovery and rollout plan. Independently review before merge or deployment. Keep physical-device venue pilot, production scale/backup and formal privacy/rating policy as separate gates; preserve unrelated vnu and all billing settings.

### 5.4 delivery sequence

- **5.4A (candidate):** [conditional public snapshots](SPECTATOR_CONDITIONAL_SNAPSHOTS.md), with no shared authorization cache or scoring write fanout. Measure payload and execution time on disposable data, validate all eight public routes and privacy/withdrawal, then independent code review, specific migration authorization, hosted evidence review, frontend deployment, smoke and cleanup.
- **5.4B (pending):** inspect measured query plans and existing indexes, optimize verified bottlenecks with bounded public projections, and evaluate hosted request/latency/invalidation behavior against a score-write baseline. Cost/quotas, cache key and immediate withdrawal strategy precede any CDN/service decision. Never enable paid services or modify billing without owner approval; production-scale gates remain in Milestone 7.
