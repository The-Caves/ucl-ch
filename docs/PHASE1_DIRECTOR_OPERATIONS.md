# Phase 1 director operations workspace

The signed-in director routes now use a single bounded staging read model, not browser-local demo competition data. Workspace navigation separates the dashboard, approvals, directory, individual director profiles and competition operations. The director and player views share one identity; site administrator accounts remain separate.

## Scope and data

- National directors can inspect active national, state and local appointments and event summaries nationwide. State directors see their own state's appointments, national leadership and competitions in their state. Local directors see themselves and their supervisory directors; event reads also require a matching state and active organization management membership.
- Approval history follows the existing reviewer rules. State directors review local requests in their state; national directors review state requests. The reviewer can open pending requests or read the immutable decision history for previously reviewed applications, including reviewer, timestamp and reason. Actors cannot review their own request. No changes were made to appointment or approval routing.
- Directory profiles use appointment IDs and show events explicitly attributed to that director by the existing event creation audit, plus associated tournament and participant summaries within the viewer's scope. Unknown event ownership is not inferred. At most 25 events, 10 tournaments and 10 participant names per event are returned. No private contact details are exposed.
- Search, filter, sort and paging are performed on the server for the relevant view. The dashboard counts are scoped totals, not list lengths. A record limit is enforced on every request; local directors do not have an approvals page.
- Player mode has the same player hub as a normal player account and reads the player's own non-draft registration history. Registration, event publication, bracket execution, live scoring and official statistics are separate milestones. QA preview favorites continue to be explicitly labeled.

## Verification

The staging migration `20261217182649_phase1_director_operations.sql` installs private authorization-checked functions with public invoker wrappers and authenticated-only execute grants. Existing RLS and event draft command remain intact. Staging SQL verified national/state scopes, ordinary-player denial of director operations and no anonymous function access. Tests exercise dashboard navigation, directory profile routing, player-mode session restoration, read-only audit decisions, and event draft restrictions.

The database does not automatically provision organization memberships. An authorized director still needs an active owner/director membership for event draft creation. Onboarding organization access and operational tournament writes are later work; an appointment alone must not grant global write access.
