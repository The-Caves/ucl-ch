# UCL Access, Landing Page and League Director Governance

Updated 2026-12-16. The project currently has **one hosted staging Supabase project**: \`ucl-cornhole/ucl-ch-staging\`, not connected to the unrelated app.

## Website entry and navigation

- A UCL-branded welcome landing page introduces player **Sign In**, **Create Account**, and **Continue as Spectator**. A lower-emphasis director access/application entry explains the application process. Branding, mark, dark palette, hover/focus/pressed states and responsive mobile layout match the prototype theme.
- **Real Supabase Auth** is the source of truth for authenticated staging accounts. Login, signup, password-reset request and session restoration use a pinned SDK with the staging project's **publishable key only**. Passwords are never stored in GitHub or browser demo localStorage by this code. Email confirmation behavior depends on provider configuration.
- A signed-in user gets a minimal authenticated account workspace showing real profile and own director application statuses and eligible review queue. The server controls role membership through RLS and approval RPCs; a signup cannot grant a director role.
- **Spectator mode requires no account** and opens a public-browsing **fictional demo**: event/tournament directory, player directory, individual event/bracket views and match views. UI actions to register, follow, administer events or submit results are removed/blocked in this mode. All displayed competition results are still browser-local fictional data, **not live public Supabase projections**.
- The top brand/logo links back to the landing page. The account button returns to sign-in or the authenticated workspace.
- **Explore Interactive Demo** appears as a small secondary link and preserves the old browser-local simulated player/director tools for QA. It is not secure Auth, cannot authorize official results and does not confer production permissions.

## Director hierarchy

League approval model:

- **National director**: appointed only by a verified platform administrator through a trusted process, oversees all states, reviews applications for state director.
- **State director**: one active per state (enforced by unique partial index), reviews local director applications within that state.
- **Local director**: applies for their state, approved by its current state director, then may be authorized for events within that state.
- **Players**: can create normal account and compete when registration infrastructure is live.
- **Spectators**: anonymous public read-only access; no competition signup or personal controls.

\`public.director_applications\` stores self-submitted local/state applications with role, state, statement and pending/reviewed status. It does not grant roles. A state leadership vacancy means local applications wait for an appointed state director (or verified platform admin).

\`app_private.director_appointments\` stores actual approved role assignments, with an exclusive active state director per state and optional local directors. \`app_private.director_review_audit\` logs approval/rejection. The public SQL RPC is SECURITY INVOKER only; private privileged review procedures authenticate the requester, check state/national authority, reject self-approval and update assignment/application/audit in one transaction. All governance tables have RLS.

Staging migration: \`supabase/migrations/20261216202816_director_governance_applications_and_approvals.sql\`. It was **already applied** to \`ucl-ch-staging\`, and the Supabase advisors reported zero issues. Do not replay as a duplicate migration or edit unrelated databases.

## Boundaries and next gates

The new staging Auth interface does **not** yet create staging test accounts automatically. Auth configuration and email deliverability must be checked; role-based E2E testing with genuine multiple accounts has not occurred. Do not claim secure director control merely because the site has a director screen.

The existing tournament schema remains service-role-write-only. **Approved director appointments do not yet permit official tournament creation or score mutation**. The next backend milestone is event state-authorization, verified organization memberships, secure board pairing, transactional rounds, spectator read projection and multi-device subscriptions. Never give public/browser SDK an admin or service-role key.

A private club or league can also have organizational directors (operating a club or venue) independent of state appointment. Future event authorization must explicitly check BOTH verified operator membership and applicable geographic director appointment for league-sanctioned official results; avoid using any user-modifiable metadata for privilege decisions.

## QA

Updated browser tests cover landing actions, signup/signin/password-reset screens, anonymous browsing, return-to-landing navigation, and preserved local demo flows. Static tests check the migration, RLS and UI mode guardrails. Real multi-user Supabase RLS and cross-device tests remain a later deployment gate.

The implementation is intended as a staging milestone to demo layout and controlled applications; it is not a nationwide production launch.

## Follow-up: authorized draft events
The staging event command and authenticated draft workspace have now been added. This is draft-only creation requiring BOTH current league appointment and active organization management; tournament and score writes remain disabled. See [Authorized League Event Drafts](AUTHORIZED_LEAGUE_EVENT_DRAFTS.md) for current verification and remaining gates.
