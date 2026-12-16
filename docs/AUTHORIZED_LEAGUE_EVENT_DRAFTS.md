# Authorized league event drafts — staging milestone (2026-12-16)

## Deployed and verified

The existing dedicated **ucl-cornhole / ucl-ch-staging** database is the only project used. The exact applied migration is `supabase/migrations/20261216205703_authorized_league_event_drafts.sql`. Do not apply it again under a different migration version.

The authenticated account's **Manage League Events** panel lists authorized draft events and saves new drafts via `public.create_league_event_draft`. The publicly exposed function is SECURITY INVOKER; the narrowly scoped SECURITY DEFINER command in the non-exposed `app_private` schema validates the actual Auth user, locks active role grants, verifies an owner/director organization membership and a current geographic league appointment, forces a private local-tier draft, and appends an audit record atomically. No client INSERT/UPDATE/DELETE grants were added to operational tables. An ordinary member, pending applicant, scorekeeper, suspended manager, revoked director or unaffiliated national director cannot use this command. Platform administrators do not bypass the two-grant requirement.

Local/state directors may create draft events only in their appointed state; national directors may create local-tier drafts nationally **only** within organizations where they are active managers. This is a conservative first-stage event creation choice, not a final tier/league policy decision. Existing operational SELECT remains organization-manager scoped; the draft UI additionally filters its query to the active appointment states. No publication, official child-bracket creation, registrations, scoring, or live spectator updates are enabled. The existing local demo remains independent. Date/time input is interpreted in the director's device time zone and sent as UTC; venue time zone scheduling is a later improvement.

## QA results from the actual hosted staging database

- `supabase/tests/director_governance_transaction.sql`: **28/28** passed. Includes national-to-state and state-to-local approval, state boundaries, rejection audit, no self approval, one active state director, no forged application, no client role promotion, revocation and anonymous denial.
- `supabase/tests/authorized_event_drafts_transaction.sql`: **20/20** passed, both before deployment in a rolled-back transaction and after applying the exact migration. Includes same-state positive writes, wrong-state and wrong-org denial, pending/revoked/suspended/no-membership/scorekeeper denial, no direct table inserts, and atomic audit.
- `supabase/tests/tournament_foundation_checks.sql`: **39/39** passed. Existing operational tables still have RLS and no browser write grants.
- These tests simulate the database role and JWT subject following Supabase's database testing pattern. All fictitious users, organizations, applications and event drafts roll back. They are not actual GoTrue logins or JWT/API end-to-end tests. Run each SQL file as one transaction in UCL staging or a disposable local test database, never in production. The QA scripts require two vacant state-director jurisdictions (choose NC/SC first if vacant).
- Security and performance advisors returned informational findings only (four deliberately inaccessible policy-less private tables, and unused indexes in the empty staging environment). No warning or critical finding from these checks.
- Frontend staging adapter, workspace, escaping, scope and existing entry tests: 15/15 passed locally. CI and actual account/browser smoke are separate gates.

## Remaining staging account and pilot gates

The database still has no permanent Auth test accounts, organizations, or tournaments. The available Supabase database connector cannot provision identity credentials through Auth Admin. Keep real test passwords in protected staging secrets only. The existing `scripts/staging-smoke.mjs` intentionally remains disabled until dedicated users and known fixture IDs are configured; do not confuse a skipped secret-bearing smoke with a successful live login.

Create six dedicated fictional identities through Supabase Auth Admin (normal player, national director, state director, local director, unrelated-state director, board scorekeeper). Bootstrap the national appointment through trusted administration after user identity verification, and then exercise the real state and local application UI; never promote through signup metadata. Create two isolated fictional organizations with active manager memberships, test denied cross-state/tenant writes against real access tokens, and keep the player profile private. Only the approved director with both grants should see a usable draft form. No credentials belong in chat or Git.

Next: expand trusted commands to child tournament creation and registration, board pairing, versioned round scoring and final bracket advancement; implement an allowlisted public spectator snapshot before any Realtime fanout. Demonstrate with three independent sessions: director laptop, scoring tablet and spectator phone. Do not label this staging slice as production scoring.
