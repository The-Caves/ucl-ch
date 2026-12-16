# UCL Supabase Staging Database Foundation

Updated: 2026-12-16. Live changes verified in the **new UCL-only staging project**, not the unrelated app.

## Confirmed project and isolation

- Supabase organization: \`ucl-cornhole\`
- Supabase project: \`ucl-ch-staging\`
- Project region: \`us-east-1\`
- PostgreSQL 17; status ACTIVE_HEALTHY at verification.
- This staging project is independent of the existing unrelated application in a separate Supabase organization. Do not operate on any other Supabase project without explicit request.

## Migration source of truth

These migrations are already **applied on UCL staging** and are committed verbatim under their Supabase provider-issued migration versions:

1. \`20261216183449_restrict_auto_rls_event_trigger_execution.sql\` — revokes EXECUTE on Supabase's \`public.rls_auto_enable()\` event-trigger function from PUBLIC, anon and authenticated. This preserves automatic RLS while preventing app clients from executing its privileged function.
2. \`20261216183704_account_foundation_hardened.sql\` — account/authorization foundation with RLS, safe grants, opt-in discoverable profiles, private SECURITY DEFINER helpers, and public SECURITY INVOKER \`get_my_access()\`.

The previous *unapplied draft* \`202611170001_account_foundation.sql\` was moved to \`docs/archive/\` for reference only. It is **not a deployable migration**. Never apply it or put it back into \`supabase/migrations\`.

If using Supabase CLI on an existing staging database, first compare remote migration history before running any \`db push\`; avoid replaying already-applied DDL under a different name. Do not execute \`db reset\` against this hosted project.

## Actual deployed resources

Five application tables:
- \`public.profiles\`, keyed to Supabase \`auth.users\`, default \`discoverable=false\` (opt-in);
- \`public.organizations\` (the **app's** cornhole organizations, distinct from the Supabase workspace);
- \`public.organization_memberships\` (owner/director/scorekeeper);
- \`app_private.platform_admins\` (operator-controlled);
- \`app_private.authorization_audit\` (private immutable-to-client ledger).

All five have RLS enabled. Five scoped policies protect public profiles, organization listings and membership roster reads. Three secure triggers maintain new profiles, profile update timestamps and owner membership on trusted organization creation.

Authorization helper functions \`app_private.is_platform_admin\`, \`is_org_member\` and \`is_org_manager\` run with SECURITY DEFINER but are in an **unexposed private schema**, and are callable by authenticated users only. Trigger functions in \`app_private\` are not client executable. \`public.get_my_access()\` is SECURITY INVOKER and authenticated-only.

## Verification completed

- Supabase list_tables confirmed exactly five foundation tables, all with RLS.
- SQL catalog counts: **5 tables / 5 RLS tables / 5 policies / 3 triggers**.
- Anonymous and signed-in users cannot EXECUTE \`public.rls_auto_enable()\`.
- Private platform admin tables grant no direct SELECT to anon or authenticated.
- Signed-in users can update the allowed profile columns, but cannot update the profile ID.
- Public \`get_my_access()\` callable only by authenticated users; it is not SECURITY DEFINER.
- Supabase \`get_issues\` returned **no security, performance, or health issues** at time of check.
- No real test accounts or real tournament rows have been seeded.

## Security boundaries and current limitations

- The current GitHub Pages UI persists tournament data locally in the browser. **It is not yet wired to Supabase**, and tablet/director/spectator on different devices do not share state.
- A Supabase workspace organization (\`ucl-cornhole\`) and an app-level \`public.organizations\` row are conceptually separate. The latter should represent tournament operators or clubs.
- The legacy browser director toggle is only a visual demo; it is not authorization. Production roles must come from authenticated identities and protected database-backed membership.
- Do not create SQL-level fake \`auth.users\` rows; use verified Supabase Auth test accounts and safe account provisioning. Do not store test credentials in GitHub or chat.
- Do not disclose service_role/secret keys or passwords to browser code. Use only publishable keys in a compiled frontend, and privileged server environment secret storage for backend keys.
- Prefer private schemas for all operational internals, RLS for each exposed table, and allow only event-scoped roles to alter boards, matches, and rounds.

## Remaining next milestones (in priority order)

1. Check Supabase Auth settings (email/password, test email delivery and confirmation), configure test identities and one verified operator account; validate RLS through **real authenticated sessions** rather than only catalog assertions. Never grant admin from signup metadata.
2. Add persistent parent events, child tournaments, registrations/teams, bracket/matches, board stations, round ledger, audit and device pairing; use tenant/event keys everywhere.
3. Implement **trusted atomic scoring** with strict board pairing, idempotent round submits, score/version checks, 21-point cancellation scoring, doubles thrower PPR, corrections and bracket advancement.
4. Publish private Realtime subscriptions to directors and board tablets; deliver bounded, public spectator score snapshots without giving spectators privileged operational data.
5. Test laptop/tablet/phone as **independent devices**, then prepare a 10–15 minute credible organization demo.
6. Add private tablet health heartbeat/charging status where browser supports Battery Status API. Safari/iPadOS cannot reliably report battery percentage from a website; show unavailable instead.

The bigger 5,000-viewer architecture and dedicated production project remain later milestones. Do not claim production readiness or 5k load validation without tests.

## Related documentation

- \`docs/PROJECT_ROADMAP.md\`
- \`docs/PILOT_DEMO_READINESS.md\`
- \`docs/PRODUCTION_AUTH_SECURITY.md\`
- \`docs/LIVE_SCORING_ARCHITECTURE.md\`
- \`docs/BOARD_DEVICE_HEALTH.md\`
- \`docs/ENVIRONMENT_AND_SECRETS.md\`
