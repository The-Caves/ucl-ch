# Phase 1: authenticated staging foundation

**Project:** `ucl-ch-staging` (`flcqnpbyfgjvptotuhhq`). Never seed or provision into another Supabase project.

## Auth configuration

Set Authentication → URL Configuration → Site URL to
`https://the-caves.github.io/ucl-ch/` and add that exact URL to the redirect allowlist.
Signup and recovery now request this canonical URL. Keep email confirmation enabled.
Confirmation is stored in `auth.users.email_confirmed_at`, not in the publicly readable
profile table. A failed callback redirect can occur after a successful verification.
Configure branded confirmation/recovery templates and custom SMTP before production.
Do not commit SMTP credentials, Auth admin keys, test passwords, or access tokens.

## Dedicated accounts and approvals

Use the Supabase Auth Admin API or staging dashboard to create test accounts with
distinct credentials stored only in a password manager/protected staging environment.
Do not insert rows directly into Auth tables. Test email verification with a controlled
inbox instead of auto-confirming that journey.

- Platform administrator: the owner's independently verified account. Grant via the
  trusted bootstrap procedure in the account migration and append an authorization audit row.
- QA Player A and B (NC / SC): ordinary accounts, explicitly opt in for public discovery.
- QA National Director: trusted operator appointment, not a signup option.
- QA NC State Director: application reviewed by the national director.
- QA NC Local Director: application reviewed by the NC state director.
- QA SC Local Director: pending/out-of-state test; must not be given NC access.

The national appointment must be made by a trusted database operator using the verified
test user's UUID. Never assign it based on signup metadata. Applications must go through
existing review RPCs to exercise the actual authorization checks. Once the NC local director
is approved, use `supabase/fixtures/phase1_test_tournaments.sql` with their verified UUID.
The script creates a private event with five test tournament drafts. Avoid publishing
until public competition projections and live scoring are ready.

## Platform administrator workspace

The authenticated Operations Center is separate from the player and director workspaces.
The account service must return confirmed email and server-evaluated platform access before
the admin workspace is rendered. The administrator is not enrolled in competition or offered
personal stats, discoverability, player favorites, or director application controls.

- Platform Status shows staging-wide totals and recent activity; each recent-record list is
  bounded to 25 rows by the overview RPC.
- Access and Approvals uses the existing authorized director review command and its audit trail.
- Account Support and Competition Operations are currently read-only oversight panels.
  Account suspension, director revocation, score correction, and catalog editing will need
  narrowly authorized, audited commands before they become actionable tools.
- Viewing the public staging directory preserves its explicit discoverability filter; QA
  fixtures remain isolated. Admin access is not a grant to submit scores or register for events.

## Acceptance gates

- Confirmation screen, resend, real sign-in, confirmed profile and account ID.
- Admin RPC only for a confirmed platform admin; reject ordinary and anonymous identities.
- Director application queues and jurisdiction restrictions.
- Public player directory only returns opted-in real profiles with bounded, submitted
  name searches; no sample season on the normal spectator route.
- QA sample competition remains explicitly separate for regression testing.
- Existing cross-device preview Favorites smoke requires two dedicated authenticated
  accounts and protected staging credentials.
- No real bracket publication or live scoring yet. Private draft test tournaments do not
  imply real match/statistics functionality.
