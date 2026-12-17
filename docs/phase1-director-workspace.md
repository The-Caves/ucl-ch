# Phase 1: Director workspace

Approved directors keep one authenticated identity and can switch between player and director views. The player view is not a second login and switching views does not modify permissions. Platform administrators use the administration workspace only.

Director navigation: Overview, Approvals, Director Directory, Events and Tournaments (private drafts), and My Applications. The directory returns at most 100 active appointments in scope: national directors can see all tiers; state directors see national directors and their state; local directors see their own appointment and supervising state/national directors. The initial list is bounded, not a nationwide search interface.

Approval routing remains local → state, state → national, and administrator override/escalation. National appointments remain restricted to the trusted administrator procedure; peer national appointment rules are not enabled. The review dialog retrieves an individual application through a role-checked RPC, including the applicant name, city/state, submitted statement, business and venue address if provided. It does not expose authentication credentials or home street addresses. A decision reason is required in the UI, and the existing transactional review RPC records the decision and audit entry. Canceling does not write anything.

Account workspace routes are carried in the URL fragment. Refresh restores the validated Supabase session and checks current server roles before rendering the intended page. A fragment is not a grant. Signing out clears the route. The application preserves public browsing if no valid session exists.

The next milestone is official event/tournament registration and scoring with authoritative database records, including enforcing the separation of administrative identities from competition participation. Browser-local QA competition and player statistics are not official records.
