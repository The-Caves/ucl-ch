# Milestone 4.4 — Player registration

## 4.4A: backend and client contract (review branch only)

Implement explicit manager opt-in at the **individual tournament** level. Existing tournaments remain disabled and private by default. The manager can enable an editable scheduled tournament or disable player access, guarded by the same jurisdiction/organization grants and optimistic revision as existing management commands. A scheduled event does not automatically become registerable, nor does opting in expose the full event/roster or grant any director authority.

Confirmed, non-anonymous, non-admin accounts may discover opt-in tournaments during their registration windows. The bounded listing contains event/tournament labels, state, event city (not player city), effective dates, entry fee information, rating requirements, format, capacity and the caller's registration status. It excludes private tournament participants, player/auth PII and operational tables. Player registration derives the registrant from Auth; it never accepts a registrant ID, role, check-in or director operation. A fixed-doubles partner must be a different eligible, searchable player. One player registers the team without another approval step. The transaction notifies that partner in-app; a duplicate request cannot create duplicate registration or notices. No email/SMS notification service is enabled. Hidden accounts can still be registered by an authorized director, per established rules.

The original director and new player RPC paths call the same non-exposed registration cores and state/capacity/rating checks. The parent event lock serializes director and player registrations with configuration, registration and launch. Capacity units and official rating eligibility are unchanged. Signed-in users can read their own registration history, including disabled/closed tournaments, and mark only their own partner notices read. Notice and history queries are explicitly bounded. No direct grants to the notice table, no public roster, no payment processing, no change to bracket generation or tournament history.

| Public authenticated RPC | Purpose |
| --- | --- |
| `set_player_registration(event,tournament,revision,enabled)` | Authorized director opt-in, stale revisions rejected |
| `player_registration_options(search,offset)` | Bounded open opt-in discovery |
| `player_register(event,tournament,partner)` | Auth actor registration; partner only for fixed doubles |
| `my_player_registrations(offset)` | Own individual/team/pool status and own team partner |
| `my_registration_notices(offset)` | Recipient-only partner notices |
| `read_registration_notice(notice)` | Mark own notice read idempotently |

The names above omit the SQL parameter prefix `p_`; the client adapter `src/player-registration-service.js` defines the exact RPC payload. Player registration doesn't automatically check in, collect money or override a rating gate. Self withdrawal/cancellation policy is **not** introduced in this batch; directors retain their authoritative withdrawal/correction tools. A subsequent product decision is required before exposing a player-driven team withdrawal affecting another player.

Validation: rollback-only player registration regression across all formats, Auth-derived identity, private default, manager controls, cross-tenant denial, exact capacity, official-rating rejection, partner restrictions, notice isolation and retries, own status, and direct-internal-helper grant denial; existing 805 SQL assertions retained. Disposable CI adds director vs player and player vs player last-slot races, verifying actual lock contention and exactly one commit. Client service unit tests cover bounded reads, role-free payloads, receipts and error propagation.

## 4.4B: responsive UX and hosted pilot — next

- Player workspace: discover opt-in tournaments, see clear format/capacity, fee and registration-window labels, select a searchable doubles partner, review/confirm team details, display a server-confirmed success state and own registrations. No client-side fake success.
- Director tournament dashboard: scoped opt-in toggle, explicit consequences, revision/error feedback, registration freshness and roster visibility.
- Player notifications: partner registration notice with unread/read state, bounded pagination, no exposed personal data, responsive phone/tablet/desktop layouts.
- Browser tests for successful/failed registration, retries, capacity reached, format-specific partner selection, notices, locked state, and no unauthenticated operational reads.
- Independent code review, disposable database replay, full browser/simulation QA, then coordinated staging schema/frontend deployment and real distinct-account validation. Do not point this branch at another database. Do not publish official ratings or add any charge/payment workflow.
