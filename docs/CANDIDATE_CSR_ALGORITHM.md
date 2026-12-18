# Candidate CSR v1 — private staging, not official eligibility

## Goal

Separate singles and doubles ratings. In doubles, the team result matters, but each actual thrower must be evaluated against the opposing thrower at their end. Never infer a player's bags from team totals. A good player may gain in a team loss; a carried player may lose in a team win. Tournament-completion publication avoids changing published standings after every match.

## Candidate algorithm (initial parameters, not yet calibrated or league-approved)

* Start independently at 1500 in each discipline; show privately as provisional through 9 eligible completed matches. Existing official eligibility requires ten appropriate-discipline games, and only official snapshots can qualify a player.
* Use K = 32; Elo expectation = 1/(1+10^((opponent rating - own rating)/400)), exponent bounded to [-6,6]. Take a single pre-match rating snapshot for each participant. Singles is ordinary match-result Elo.
* Doubles, exactly two verified players per side, one identifiable opposing thrower per end: team expected score uses mean team CSR vs mean opponent-team CSR. Individual expectation uses the actual opposing thrower's CSR.
* Individual observed score = clamp(0.5 + (own raw bag points - direct opponent bag points)/(4 × recorded head-to-head rounds), 0, 1). Thus a mean raw-points margin of +2 or greater yields 1; -2 or less yields 0. Individual PPR = actual raw bag points / actual paired rounds.
* Rating delta = team component + individual component. Team = 32 × 0.25 × min(1, minimum throws among the four players / 3) × (team win (1/0) - team expectation). Individual = 32 × 0.75 × min(1, own paired rounds / 3) × (individual observed - individual expectation). Each component is rounded to four decimals and added to internal CSR. Only presentation rounds CSR to an integer. Short samples are shrunk, not extrapolated.
* Both discipline and score attribution are derived from server-owned effective ledger. Exclude administrative forfeits, byes, uneven/solo doubles, missing or unknown participants, and missing/untrusted thrower data from this candidate calculation and rated-game count; don't fabricate bag statistics. Career verified scoring facts remain separate from CSR candidate history.
* Equal-rating doubles example: over six alternating rounds, A1 scores 9 PPR vs B1 6; A2 scores 3 vs B2 9; Team A loses 9–18. Changes: A1 +8, A2 -16, B1 -8, B2 +16. A1 would gain more with the same individual performance and a team win.

## Transaction and history

Tournament completion enqueues a private job atomically. The staging pg_cron worker executes approximately every minute, one tournament per invocation; global advisory lock serializes candidate computation. Match numbers supply a stable topological order inside a tournament. Persist actual publication sequence (queue arrivals can overlap). One transaction records each participant's rating before/after, team and individual expected/observed components, net points, throws, match result version and algorithm version, and updates candidate current state. A failed job retries up to three times; failure pauses the chain. Owner-only RPC exposes bounded recent tournament and match explanations. No direct browser grants to internal tables or worker, and never write to official rating snapshots.

A finalized score correction invalidates processed candidate observations. While stale/failed or replay pending, candidate read fails closed rather than showing a misleading rating. Trusted database operator can call private prepare_rating_candidate_replay with an audited reason after reviewing affected tournaments. It preserves superseded match calculations as rows and archives their job/history snapshots, restores only affected players' derived current state from retained prior observations, and requeues the affected publication suffix before new jobs. Cap 100 jobs/50,000 history rows for staging; beyond that a production reconciliation strategy must be approved. No original round, match, or official rating history is removed. This is separate from an official publication workflow.

## Calibration and promotion gates

Run season-scale simulations/backtests on actual authorized competition data, verify resistance to weak-partner bias, repeat partner/opponent farming, outlier margins, unequal skill and short games, skill prediction/accuracy and stability by discipline. Evaluate alternative weights (e.g. 60/40, 70/30, 80/20), K and evidence shrinkage. Agree on sanctioned tournament eligibility, rating imports/initialization, odd partner/solo scoring treatment, forfeits, Rounders inclusion, season resets (if any), official rating corrections, notification and nightly reconciliation policy. Only then promote a versioned trusted projection into player_rating_snapshots. Until explicitly approved, no official registration eligibility or public leaderboard uses candidate CSR. Existing browser-local demo ratings remain illustrative; real staging candidate history comes from the database.

## Validation

Rollback-only SQL test phase2_director_rating_transaction.sql runs actual authenticated director scoring, round and bracket correction, freeze/resume, administrative final/forfeit, completion enqueue, worker, direct-end signals, separate disciplines, unauthorized actor/read/write denial, player-owned history, correction invalidation, versioned suffix replay and no official snapshot. Unit test exercises rendering of controls, forfeit result, candidate history and private/stale state. No QA accounts or official ratings persist.

## v2 research — December 17, 2026 (unofficial; v1 worker remains unchanged)

Reproduce with `node scripts/csr-rating-research.mjs`; deterministic three seeds, 64 synthetic players per seed, 1,600 played matches per seed per scenario, 19,200 unique simulated matches total. All competing formulas receive identical match results. This is synthetic skill recovery, not a real-world rating validation.

* Experiment with a closed rating-point pot: expected team strength determines pool; the winning side's combined positive movement exactly equals the losing side's combined negative movement. Both winners have a floor of zero. A losing teammate can gain at most 6 if their partner offsets it; cap each movement at 24. These are **experimental limits**, not adopted policy.
* Distribute within each team by a blended individual direct-end residual and own absolute PPR vs a hypothetical rating-to-PPR curve (compare 0%, 30%, 60%, 90% absolute weighting). A poor winner receives less of the win pool, not a forced negative.
* In isolated divisions, conservation of points preserves each isolated population's initial mean; no combination of ordinary zero-sum match updates can identify the stronger disconnected group. Compare optional provisional placement from an independent 30-round PPR sample using a synthetic anchor, not an official placement rule or replacement for the existing ten-match eligibility policy.
* Results: mean Pearson correlation of final rating with simulated latent skill across seeds (1 means perfect linear relationship).

| Match pattern | Team-only | Existing v1 | 60% absolute hybrid | Hybrid + synthetic placement |
|---|---:|---:|---:|---:|
| Permanently paired stronger/weaker teammates; segregated opposing ends | 0.000 | 0.482 | 0.974 | 0.975 |
| Same partnerships, mixed opposing ends | 0.000 | 0.986 | 0.972 | 0.972 |
| Isolated skill divisions | 0.218 | 0.225 | 0.227 | 0.966 |
| Random partners | 0.977 | 0.990 | 0.990 | 0.991 |

The hybrid never takes points from a winner in this experiment and conserves the four-player total to floating-point tolerance. The absolute synthetic anchor is deliberately simplistic and depends on the same simulated score scale; do not infer real-world accuracy from placement success. Team prediction/calibration, score reliability, selective participation, short samples, strength of schedule, bag scoring integrity and actual sanctioned event data remain important tests. v1 database candidate remains unchanged; no official publication, eligibility or leaderboard changes. Choose the absolute-PPR mapping, initial rating, gain cap, win floor, weights, rating population and publication policy after actual-data validation and league approval.
