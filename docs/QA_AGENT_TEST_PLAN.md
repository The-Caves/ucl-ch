# UCL Multi-Persona QA and Tournament Simulation

Updated: 2026-12-16.

## Scope

This introduces **repeatable automated QA checks**, rather than autonomous AI agents. Tests run against the browser-local prototype in `The-Caves/ucl-ch`. They never modify the separate Supabase staging project, never create real Supabase Auth accounts, and never erase real events. The GitHub Actions runner has no staging secrets or write privileges.

**Simulation:** `node scripts/qa-simulate.mjs` runs 60 deterministic fictional parent events, each with five child tournaments: singles, fixed-team doubles, blind-draw doubles, swap singles, and swap doubles. Simulations register fictional players, make teams, advance rounders and playoffs, record bag-by-bag scores, and check completed matches, winner routing, duplicates, rejected invalid bags and scoring replays. An artifact is written to `qa-reports/simulation.json` with counts and failures. All tournament data exists only in memory during the run.

**Browser journeys:** Playwright drives headless Chromium at desktop and mobile widths, exercising the player dashboard, tournament directory, players, statistics, director access, board command, and scoring tablet. Each role captures screenshots, and a UX heuristic pass records empty headings, duplicate IDs, unnamed controls, narrow tap targets, page overflow, and basic navigation consistency. Browser reports/traces/screenshots are retained as workflow artifacts. These are navigation *indicators*, not proof that a screen is visually pleasing or easy to use.

Run locally: `npm test`, `npm run qa:simulate`; for browser tests install `@playwright/test` and a browser locally, then `npm run qa:browser`. In GitHub, use **Actions → UCL Multi-Persona QA → Run workflow**. The workflow also checks PRs and runs weekly. Results and screenshots are retained for 14 days.

## Honest current limitations

- The app automatically opens a demo-player session; it does **not** implement genuine login-free spectator access.
- Demo identities and director privileges use local browser storage. They cannot serve as real authorization or prove cross-account isolation.
- Scores and tournaments are stored in browser `localStorage` and do **not** synchronize between physically separate tablets, phones and director laptops.
- Browser journeys verify testable workflows but do not yet prove a tournament is fully usable by someone unfamiliar with the application. Qualitative review of screenshots, labels and navigation is an additional step.
- There are no authenticated staging fixture accounts, score-writing APIs, or live event schema yet. Browser tests must never be labeled secure cross-device tests before these exist.

## QA personas and key acceptance tests

- **Player:** search events and players, inspect current match, profile statistics and history, confirm buttons/labels and navigation.
- **Director:** create an event and formats, register users, assign games, freeze boards, correct mistakes, audit outcomes and prevent unauthorized edits.
- **Tablet operator:** save a cancellation-scored round, show updated PPR, handle duplicate requests and disconnected/reconnected tablets once the backend exists.
- **Spectator:** view all child tournaments, confirmed scores, player-to-board mapping, results, update freshness and public accessibility.
- **UX reviewer:** compare desktop/mobile screenshots; report navigation friction, ambiguous language, duplicated controls, tap targets, keyboard accessibility, empty states, broken layout, and dead-end flows.

## Next stage once live Supabase scoring exists

1. Use `ucl-cornhole / ucl-ch-staging` **only**, never the unrelated Supabase project.
2. Create a dedicated QA fixture organization and authenticated **staging-only** player/director/scorekeeper identities through the supported Supabase Auth API or admin dashboard. Never write `auth.users` directly. Do not reveal or commit credentials.
3. Give each fixture event and user a test-run marker so removal targets **only** data created for the specific run. Retain enough findings for debugging, but do not truncate shared tables or delete the Supabase project as a cleanup shortcut.
4. Test actual RLS restrictions: ordinary players cannot promote themselves; directors cannot edit another organization's brackets; spectators cannot write; score tablets can report only for paired boards.
5. Test real simultaneous scoring: two independent browser contexts, duplicate requests, stale updates, network failures, round corrections, bracket advancement and reconnects.
6. Report findings by role, device/browser, severity, reproduction steps, expected vs actual, screenshot/trace link and whether each is a confirmed bug, product gap, or speculative UX suggestion.

**Release order:** protect scoring integrity and authorization first; then multi-device reliability; then navigation/accessibility and visual polish. The private organization demo should demonstrate the same *committed* round on independent director/tablet/spectator devices before making such a claim.

## Public access and real governance update (2026-12-16)
The UCL welcome screen now offers sign-in, create account, director application access and **Continue as Spectator**. The public browser uses fictional local events; all registration/director actions are removed or rejected. Tests cover these transitions on mobile and desktop. National, state and local director application/approval logic now lives in staging SQL with RLS; no real test accounts have been created yet. The next QA jobs need real staging identities and a safe, resettable fixture scope, and a dedicated RLS test proving state isolation and no self-approval.
