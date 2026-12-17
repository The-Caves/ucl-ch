# CH — Cornhole Hub

Mobile-first, independent UCL-inspired cornhole competition prototype. Not an official UCL or Scoreholio product.

## Features
Responsive homepage, tournament discovery, searchable brackets, match center, demo director score entry, opponent-adjusted provisional CH Skill ratings, local favorites and browser-local score persistence.

## Run
Run `python3 -m http.server 8000` and open http://localhost:8000. Run `npm test` to verify the bracket and rating unit tests.

## Deploy
GitHub Pages workflow is included. In repository Settings → Pages, choose GitHub Actions as the source. Publishing requires successful workflow completion.

## Tournament discovery and sample season
The demo seeds 10 completed fictional events (six singles, four doubles) with consistent simulated bracket results, per-round bag logs, and a competitive example player record. Singles and doubles statistics are separated; doubles PPR credits only rounds actually thrown by the selected teammate, and doubles ratings are calculated independently. Upcoming/live demonstrations remain available alongside the history.

Tournament discovery includes search, status chips, sorting, expandable date/city controls, and pagination. My Tournaments has its own full searchable list of enrolled/saved events, while the dashboard previews only a few recent events. Player profiles show the last three matches with a separate searchable full match history. The dashboard highlights active matches separately from matches up next. Fixture data is versioned in browser storage; sample season updates may replace earlier fictional fixtures but do not represent real competitions.

## Player discovery and CSR leaderboard
The UCL brand title acts as a dashboard navigation button. The dashboard provides a Players & Leaderboard entry below My Tournaments and above Practice. Player search uses the eight fictional competition participants and includes any browser-local demo profiles as unranked entries. Singles and doubles CSR standings use existing tournament scoring/rating algorithms, with independent qualification thresholds and state/city filters. Geographic ranks are calculated within the filtered area, while name search does not renumber ranks. Public demo player pages include established CSR and recent simulated results. This remains a browser-local prototype, not a server-backed player database or verified real-world ranking.

## Player Hub and multi-tournament event hierarchy
The dashboard now links to a dedicated **Players** area with player search, following, and an embedded singles/doubles CSR leaderboard. Following is per demo account and stored only in the current browser. Player profiles include singles and doubles CSR, overall and state rank, match record, PPR, four-bagger percentage, recent matches, and active/upcoming/completed parent events. No backend or cross-device player account synchronization is claimed.

A hosted parent **Event** has zero or more child **Tournaments**. Child tournaments keep their independent brackets, scores, stats and standings; opening any child bracket provides a link to event-wide scores. The parent event page shows every child bracket and expandable, searchable live/upcoming/final score groups. A versioned migration wraps existing tournaments in parent events without modifying their match IDs or results. The fictional Triangle Cornhole Night fixture demonstrates three simultaneous brackets; other legacy tournaments become one-bracket events. Director demo tools create a venue event separately and then add independent singles or doubles brackets beneath it. The bracket tab is full-width with a large scrollable canvas on desktop and mobile.

These remain **fictional browser-local demonstration data**, not a live multiuser competition service. Production should use server-assigned event IDs, director permissions, audited match updates, and shared player-follow relationships.

## Director board scoring pilot
The Director Tools page now links to a **Board Command Center**. Boards are shared by all tournaments in the parent event; the director can add boards, assign the next ready match, release an unscored assignment, and open a large tablet-style scoring view. Players save in/on bag totals for each side every round (with thrower attribution for doubles). Cancellation scores and bag metrics update immediately; a match reaching 21 advances the existing bracket and frees the board. Optimistic round-number checks prevent duplicate saves in the local pilot. Live round statistics update before match final, while wins, losses and CSR only change when the result is final.

**Important:** This is browser-local demonstration functionality with same-browser tab storage synchronization, **not actual cross-device scoring**. The backend pairing, real-time subscriptions and transactional writes needed for a live event are specified in [Live Board Scoring Architecture](docs/LIVE_SCORING_ARCHITECTURE.md). Do not use the pilot as sole scorekeeping at a real venue.

## Audited director corrections and balanced brackets
Directors in demo mode can enter manual results and forfeits, correct an incorrect winner or score, fix saved round bag data and doubles thrower attribution, correct unplayed opening matchups, swap competitors between opening matches, and reopen matches. Corrections require a reason, preserve a local before/after audit snapshot, and update only unplayed downstream results. Changes that would invalidate an active/final dependent match are blocked pending a supervised rebuild.

The shared board scheduler now interleaves upper and lower bracket waves, with an explicit losers catch-up gate: upper round 3 waits for lower round 2, upper round 4 for lower round 4, etc. Fully simulated brackets work for 4, 8, 16, 32, 64 and 128 participants. Director Board Command shows ready games and held upper games. **These features remain browser-local demonstrations; edits and audits are not trusted across devices.**

See the [Director Corrections & Scheduling Guide](docs/DIRECTOR_CORRECTIONS_AND_SCHEDULING.md) and the [Project Roadmap](docs/PROJECT_ROADMAP.md) for acceptance criteria and outstanding production tasks.

## Tournament Studio: formats, registration and board flexibility
Director Tools now includes a Tournament Studio for singles, fixed-team doubles, blind-draw doubles, and singles/doubles swap rounders. Directors can choose single or double elimination, set a round cap, choose random or director-entered ranking/points seedings, build set teams, register demo players, and track child-tournament entry and parent event/day door fee indicators. Swap tournaments can progress from scored rounders to PPR-ordered playoff pairings (top/bottom, top/middle, randomized top/bottom, or blind draw). Odd doubles fields use an unranked Solo Slot, and seeded byes auto-advance without invented results.

Board Command Center can freeze/unfreeze individual matches or child tournaments from new board assignments. Flex Board reassigns eligible games between boards and brackets in the same event; already-scored games may be transferred to a free board without discarding their scorecards. A configured round limit ends at the first non-tied final when the cap is reached, with a recorded sudden-death extra round when tied. These are **browser-local prototype features only**, not authenticated multi-device tools or actual payment collection. Full conditions and release requirements: [Director Tournament Epic](docs/DIRECTOR_TOURNAMENT_EPIC.md) and [Project Roadmap](docs/PROJECT_ROADMAP.md).

## Production user accounts and secure infrastructure foundation
A **staged** Supabase Auth/PostgreSQL migration and account service are included for real player signup, login, password reset, self-managed profiles, organization-scoped director/scorekeeper access and private, operator-provisioned platform admins. The database schema enables RLS, restricts profile edits and prevents browser-side role promotion. See [Production Infrastructure, Accounts & Security](docs/PRODUCTION_AUTH_SECURITY.md).

**Not live:** the current GitHub Pages app deliberately still uses fictional local demo accounts and a demo director toggle; real accounts are not registered or connected to production infrastructure. No Supabase project, credentials, migrations or account email service have been deployed yet. Real sign-in must not be enabled until the event data, scoring and permission checks have been moved to authenticated server APIs.

## Nationwide live spectator experience (planned)
UCL is intended to be a **public live cornhole scoreboard for spectators nationwide**, not just a director app. The production roadmap includes Today / Live discovery, searchable player-to-current-match tracking, event-wide scores, shareable deep links, public read-only snapshots through a CDN, and selective low-latency updates for active spectators. We will test **5,000 concurrent spectators across many events and 5,000 watching one event** separately. Those tests and the scalable public APIs are **not yet implemented**. See [Spectator-First Nationwide Architecture](docs/SPECTATOR_SCALING_ARCHITECTURE.md) and [Project Roadmap](docs/PROJECT_ROADMAP.md).

## Next milestone: real database + repeatable private pilot
The next blocker is not merely a database subscription: UCL needs **shared persistent event data, authenticated transactions and live spectator reads** so a director laptop, a board tablet and a spectator phone all see the same official score. The repo now includes a daily/manual GitHub Actions **Pilot Readiness Checks** workflow with local tests and an *opt-in* read-only Supabase staging smoke test. The staging test is disabled until a real staging project, dedicated test accounts and protected secrets are configured. It does not perform scoring writes, create a database or fix defects autonomously. The recommended organization pitch is a scripted private pilot with clearly fictional records and genuine cross-device sync. See [Pilot and Demo Readiness](docs/PILOT_DEMO_READINESS.md).

## Safe environment configuration
We have a tracked [`.env.example`](.env.example) with blank browser-safe Supabase URL/publishable-key placeholders, and a [`.gitignore`](.gitignore) protecting local `.env` files from accidental commits. No real credentials belong in the repo or this chat. The current plain static GitHub Pages demo does **not** load `.env`; a future frontend build/configuration step is required. We will create a dedicated UCL Supabase staging project rather than using any unrelated project's database. For setup, GitHub protected staging credentials, and least-privilege key handling, see [Environment & Secrets](docs/ENVIRONMENT_AND_SECRETS.md).

## Director board battery visibility (browser-local prototype)
The Director **Board Command Center** now has passive battery indicators for board tablets when supported by their browsers, including charging status, low battery under 25%, critical battery under 10%, unsupported devices and stale check-ins. Safari/iPadOS does **not** provide the browser Battery Status API; its status displays **Battery unavailable** instead of inventing a charge. The local demo only shares telemetry across tabs in one browser profile; reporting from real tablets to a different director computer requires authenticated device pairing and a shared backend. There are no battery push alerts. Details: [Board Device Health](docs/BOARD_DEVICE_HEALTH.md).

## Development
Run `npm test` to validate the engine, scorecards, historical fixtures and player statistics. GitHub Actions runs tests on pull requests and before Pages publication.

## Limitations
All sample people, events and scores are fictional. This is a single-browser demonstration, not a real multiuser tournament backend. No official league feed, account system, realtime synchronization, secure director authentication, production-certified bracket engine, real payments or native store apps. A production implementation needs a verified score/audit pipeline and permissioned server.

## Branding
Edit `src/brand.js` for naming and `index.html` theme variables for colors. Licensed artwork can replace placeholder assets after permission is obtained.
\n## Throw scoring\nDirectors can enter four bags per round (0 off, 1 board, 3 hole), view recorded PPR and placement counts in match details, and export CSV. This is browser-local demo data, not synchronized across tablets.\n
## Staging Supabase database foundation (2026-12-16)
The independent **`ucl-cornhole` / `ucl-ch-staging`** Supabase project is connected. Its first production-compatible account and security migrations have been applied: private default profiles, organization memberships, operator-only admin provisioning, and enforced RLS with private privileged helper functions. The project is still **not connected to the browser-local Pages prototype**: no active test accounts, shared bracket/round schema, trusted scoring API, or multi-device live scoring exists yet. The exact applied SQL, not earlier draft filenames, is checked into `supabase/migrations`. See [Staging Database Foundation](docs/STAGING_DATABASE_FOUNDATION.md). Never push the legacy draft under its old migration filename.

## Automated multi-persona QA (2026-12-16)
[UCL Multi-Persona QA](.github/workflows/qa-agents.yml) performs repeatable fictional tournament simulations plus headless Chromium player, director, spectator-style, and UX journeys at desktop and mobile widths. QA reports, screenshots, and traces are attached to GitHub Actions. The pipeline uses browser-local data and **does not create Supabase users or test real cross-device synchronization**. Details: [QA Agent Test Plan](docs/QA_AGENT_TEST_PLAN.md).

## Landing page, spectator entry, and approved league directors (2026-12-16)
The new UCL-branded landing screen offers player sign-in, registration, a no-account spectator browsing path and secondary director access. Supabase Auth supports secure sign-in, sign-up, email confirmation and password recovery using the staging publishable key only. An authenticated account workspace can submit pending local/state director applications and shows review actions only for authorized leaders. The new Supabase governance tables enforce one active state director per state, state-approves-local, national-approves-state, and trusted platform-admin appointment of national leaders. **No applicant can approve themselves.**

Spectator browsing currently reads clearly labeled fictional demo tournament/player information, not a real server-backed public scoreboard. The existing local director scoring tools are preserved behind a labeled **Explore Interactive Demo** link, and **are not authorized to write official staging tournaments**. Real player registrations, trusted score writes and live spectator event projections remain next milestones. [Full access and governance notes](docs/ACCESS_AND_DIRECTOR_GOVERNANCE.md).

## Authorized staging event drafts (2026-12-16)

Approved directors with active organization management membership can now create private, local-tier event drafts within their authorized state(s) through a dedicated SQL command and authenticated account workspace. Drafts cannot be published or scored. The real hosted database passed 28 governance, 20 event authorization and 39 existing foundation checks; fake SQL test fixtures were rolled back. Dedicated Auth test accounts and genuine multi-session scoring remain outstanding. See [Authorized League Event Drafts](docs/AUTHORIZED_LEAGUE_EVENT_DRAFTS.md).


### Preview branding and Favorites
- Update the shared UCL identity in `src/brand.css` (core color tokens, including chart colors) and `src/brand.js` (logo path, short name, header logo option). Equipment manufacturer accents and sport status colors are independent.
- Favorites for fictional preview players, events and tournaments are persisted per authenticated account in UCL staging. Anonymous spectators can browse but must sign in or create a player account to save. The explicit Interactive Demo retains device-local Favorites. Preview records are isolated from official competition IDs. See [Staging Favorites and Query Budget](docs/STAGING_FAVORITES_AND_QUERY_BUDGET.md).
- Advanced Stats separates monthly averages from round-weighted, career-to-date progression; recorded competition days are scrub-selectable and CSR remains reconstructed from results.

## Development workflow

See [Development Standards](docs/DEVELOPMENT_STANDARDS.md) for formatting, tests, shared metric labels, and public-repository credential safeguards.
