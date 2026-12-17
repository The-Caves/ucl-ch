# Development Standards

- Install the pinned tools with `npm ci` (Node 22). Run `npm run format` before committing; CI enforces `npm run format:check`.
- Use small, named functions and modules with descriptive identifiers. Prefer explicit data contracts, shared components and centralized design tokens over duplicate rules. Keep comments focused on why a decision is made, edge cases, authorization and statistical definitions; document new public APIs and consequential calculations.
- UI labels for CSR and OPPR live in `src/metric-labels.js`. Change those labels without renaming stored metric fields. Brand colors are in `src/brand.css`. The progression chart module handles reusable axes, series controls and signed DPR readouts.
- Player statistics are individual attributed turns. Partner-card individual metrics use each player's turns in their shared matches; team metrics divide combined points by combined recorded turns. Opposing points come from the opposing thrower in each corresponding turn. No unmatched or incomplete rounds are fabricated.
- Run `npm test`, `npm run qa:simulate` and the browser QA workflows before merge. Use behavior tests where possible; avoid making tests depend on source whitespace. Keep changes to SQL migration files intentional rather than auto-formatting applied migrations.
- Run `npm run security:check` locally; CI also runs it. Never add real .env files, privileged Supabase keys, passwords or user session tokens. Public client keys are compatible with restrictive RLS; see [Environment and Secrets](ENVIRONMENT_AND_SECRETS.md).
