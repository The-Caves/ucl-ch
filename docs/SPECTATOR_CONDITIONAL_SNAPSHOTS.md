# Milestone 5.4A — Conditional public snapshots

## API and authorization

Migration 47 candidate: `20261229053802_spectator_conditional_snapshots.sql`, SHA-256 `122ef5b2393c5e21b6f3947219d8330bb13ac5d603240a3e61940453afb8725b`. UCL staging remains at the independently verified 46 migrations; this migration is **not applied**. No prior migration is changed.

Initial load and explicit navigation continue calling the original public RPCs. The anonymous transport (publishable key only, credentials omitted, no-store, no redirects, 12-second timeout) uses a conditional POST on subsequent background reads for the exact same endpoint and normalized parameter object:

```json
{
  "p_endpoint": "public_spectator_event",
  "p_parameters": {"p_event": "00000000-0000-4000-8000-000000000001", "p_offset": 0},
  "p_known_version": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

The RPC is `public.public_spectator_revalidate(text,jsonb,text)`. Only explicit anon/authenticated EXECUTE is granted, with invoker security, empty search path and static dispatch to the existing authorized public RPCs. Allowlist: filtered events, event scoreboard, event, tournament, match, standings, player tracking, bracket. Exact parameter keys (including null filters), bounded object (2048 JSONB text bytes), typed UUIDs, bounded integer pagination and existing endpoint filter validation. No dynamic SQL, new tables, private RPC exposure, raw table access, Auth or scoring changes. Legacy unfiltered events RPC remains unchanged.

Each call recomputes the original sanitized projection, including inherited publication, discoverability and authoritative scores/results, before comparing its existing server-generated SHA-256 version. A version is neither an authorization capability nor a secret. A changed result is the original full envelope. An identical current result returns only:

```json
{"schema_version":1,"version":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","observed_at":"2026-12-29T12:00:00Z","unchanged":true}
```

An unauthorized, removed or withdrawn resource still raises its original error; a former validator never bypasses that check. Directory/list projections return changed pages when their elements disappear. No HTTP 304, CDN, persistent response cache or cached authorization. Private following, registration, director and scorer calls do not use this endpoint.

## Workspace lifecycle

Use the validator only with the current in-memory, already validated snapshot and the exact normalized endpoint/parameter key; route, filter and pagination changes cause full reads. A compact reply must contain exactly the four expected fields, the same version and a valid non-regressing observed time. Revalidate local response shape and scope before rendering. Late results after navigation/closure or disconnect cannot restore old content. A withdrawal or permission denial clears contents and confirmation time; a network/contract failure clears contents and displays only the last confirmed time with an explicit unavailable state. Reconnect requests a fresh full snapshot. Existing bounded foreground/visibility polling remains, with no overlapping background reads; focus, filters, pagination and bracket zoom remain preserved.

## Measurement and limitations

The database regression uses rollback-only fixtures, full-equivalence assertions for all eight projections, invalid input and cross-tenant access checks, a 255-match real generated bracket, privacy and publication withdrawal, and actual director score/board-move operations. It alternates 20 full and 20 conditional reads per endpoint in the same transaction and reports JSONB text bytes and database elapsed p50/p95/p99; asserts all 160 unchanged samples compact and all 160 full samples full. These are *disposable synthetic* measurements, not HTTP wire size, real hosted latency, cache hit ratios under actual changing games, or throughput capacity. Fixed fixture expected 100% unchanged hit ratio, not a production expectation. CI results and exact-head numbers must be attached to the PR; no hosted tests until approval.

Current intervals 30 seconds directory/15 seconds active detail imply approximately 167 or 333 originating requests/s respectively if 5,000 continuously visible viewers poll one route at the minimum interval. This change does **not** reduce those request counts or the server projection work, and can add wrapper cost; only unchanged response size and browser update work are reduced. Shared cache and index tuning require measured evidence, privacy-safe invalidation and owner-approved cost/quotas. No new service, infrastructure or billing change. No production scalability claim. Next batch: profile plans and current indexes, quantify mixed-event and concentrated reads versus concurrent scoring writes, compare actual hosted bytes/latency/unchanged ratio and withdrawal/reconnect lag, then propose bounded read improvements. Full production load gates remain Milestone 7.

## Rollout / recovery

1. Validate complete disposable migration replay and all SQL/unit/browser/security/pilot/simulation suites on exact candidate commit. Obtain independent code approval.
2. Obtain explicit owner authorization for only this migration/checksum. Verify UCL staging project, 46 history entries, existing data fingerprints, recovery plan and function grants. Apply only approved SQL once; confirm 47 aligned entries, never replay earlier migrations. If migration history filename differs, request separate metadata-only authorization.
3. Test actual anonymous HTTPS first/full and matching/changing validators across all eight routes; authorized independent director score/board updates and user privacy/withdrawal; cross-tenant and malformed inputs; sample bytes, timing, confirmation lag and disconnect recovery with disposable fixtures. Remove all fixtures and check preexisting fingerprints. Obtain independent hosted approval.
4. Merge and deploy frontend only after DB validation. Verify live anonymous HTTP requests and deployed browser conditional refresh, withdrawal, navigation, account separation and outage/recovery. Clean up fixtures and record exact evidence.
5. If deployment fails, restore last approved frontend release (the original RPCs remain intact). Stop on any failed migration/validation; separately review and authorize additive-function revoke/removal if needed. No database rollback/replay, unreviewed schema change, private data restoration or vnu access. No existing data changes are required by the migration.
