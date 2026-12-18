# Disposable Database Integration Testing

This job is a separate development gate, not a substitute for the live staging network test, mock browser UX, simulation, physical tablet pilot or nationwide load testing.

- The GitHub Actions workflow starts a fresh local Supabase PostgreSQL 17 stack in a temporary project without linking a hosted project, using the pinned CLI. It installs the hosted RLS event-trigger equivalent only when absent in the disposable distribution, then replays **every** checked-in migration in order. No migration is edited or skipped.
- The SQL suite executes actual deployed-style database grants, policies and RPCs under PostgreSQL roles and synthetic JWT subjects. Failures raise exceptions, including historical tests that previously only returned false assertion rows. The administrator escalation test now creates a rollback-only synthetic administrator rather than requiring an existing staging administrator.
- Each transaction suite rolls back; the runner verifies an empty database before and after those suites. A separate committed fixture then exercises four independent-connection last-slot races using the real authenticated director RPCs, with exactly one commit, one capacity error and a final roster at the limit. This is intentionally not a same-transaction simulation.
- The runner has a fixed loopback URL, explicit opt-in, fresh-database marker and no staging project credentials. The workflow destroys the local stack even when SQL or migration validation fails. Do not run committed race fixtures against a hosted database.
- PR jobs use no hosted secrets. A green disposable database job verifies migration replay and database authorization/constraints with synthetic roles, not real Auth-issued tokens, browser Realtime synchronization, physical tablet capability or production load; the S5 network test and later readiness gates cover those separately.

## Initial CI evidence — December 18, 2026

[Run 50237531157](https://github.com/The-Caves/ucl-ch/actions/runs/50237531157) passed on commit `4622208d1b928f592e99b34e67ae5939c10d03f4`. All steps succeeded: fresh PostgreSQL 17 startup, full migration replay, database regression and four independent last-slot race scenarios, and stack cleanup. This is a disposable-stack result; it does not prove the stabilization migrations are deployed to UCL staging. The final main-targeted PR revision must pass CI after dependency review. Existing PR checks remain independent.
