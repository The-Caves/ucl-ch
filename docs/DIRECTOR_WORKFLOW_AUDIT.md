# Director workflow audit — Milestone 4.1–4.3

Updated December 17, 2026 (ET). This is a requirements and implementation audit for the **authenticated UCL staging workspace**, not the browser-local simulator, not a launch-readiness claim, and not a proposal to reproduce another application's design.

## Findings and design standard

The old Hub still described registration and scoring as future work. Its competition list used a grid of repeated metric cards, mixed scope and status in a dropdown, and placed event information ahead of actionable controls. Creation exposed nearly all fields in a long single column. Existing authorization, database transactions, and scoring infrastructure already support materially more than those screens communicated.

Use the UCL navy/red/blue identity from `src/brand.css`, the existing light/dark surface tokens, and semantic status colors: green live/positive, blue scheduled, amber draft/action needed, neutral completed, red destructive or error. Reserve brand red for primary commitments and active navigation. Panels use centered headings, clear section borders, consistent controls and readable contrast. Status must include text; never rely on color alone. Event list counts come from server projections and do not change misleadingly with pagination or filtering. On narrow screens stack controls and cards without clipping. Retain keyboard focus, normal form labels, and actual state feedback. Use no filler slogans or deceptive controls.

### Reference research (workflow requirements only)

- [Scoreholio organizer overview](https://scoreholio.com/) describes guided setup, registration/payment/QR arrival, live standings/scoreboards, court alerts and multiple formats. [Scoreholio round-robin walkthrough](https://scoreholio.com/legacy/running-a-round-robin-cornhole-tournament-with-scoreholio/) illustrates format, game count, partners, courts, check-in and starting round-robin.
- [ACL 2026 app launch](https://www.iplaycornhole.com/about/acl-information/acl-news/2026-release-cornhole-app) describes event setup, score/bracket management and day-of check-in. [ACL FAQ](https://iplaycornhole.com/about/acl-informations/faqs) documents event discovery, authenticated registration and director-issued refunds. [ACL director guide](https://iplaycornhole.com/director-guide) identifies director training and a member-only resource center. Private director software was not accessed; these references do not establish every competitor capability.
- UCL's differentiators to prioritize: organization-scoped authority, one venue/event with multiple child tournaments sharing boards, explicit ready/held queues, physical-board reassignment preserving score history, battery and connectivity, individual throwing-end-based candidate rating research, audited corrections, and a scalable spectator architecture. These are UCL's own workflows, not claims of exclusivity.

## Lifetime of a director-run event

| Stage | UCL implemented capability | UX or product gap |
| --- | --- | --- |
| Director access | Local/state/national appointments and scoped roles; separate organization membership; state restrictions; review audits | Clear scoped dashboard and approval visibility in this batch; guardian/assistant/referee policies and onboarding later |
| Parent event | Name, organization, permitted event level/state, saved venue and full address, venue time zone, date/time, registration window, total participant cap, optional door fee, description; private draft/schedule/cancel | Grouped create/edit and configuration summary this batch. Address verification, event templates, public publishing and calendar/discovery later |
| Child tournaments | Five formats (singles, fixed doubles, blind draw doubles, singles swap, doubles swap), single/double elimination, optional round limit, registration capacity, entry fee, independent dates or event defaults, official CSR/PPR bounds | Contextual format/entry-capacity guidance, seeding configuration and review this batch. Timed matches, best-of, additional standalone pool/league formats, rule presets and repeat-event setup need requirements decisions; do not add unsupported switches |
| Seed/qualification | Manual/random/official CSR/PPR; swaps use Rounders standings; start Rounders with record/PPR rank, singles/doubles elimination entries, pairing strategy, rotating sit-outs | Show Rounders-only settings for swaps, hide inapplicable options. Dedicated visual seed/formation workspace later |
| Registration and check-in | Authorized lookup independent of public profile visibility, eligibility, director registration, full-team fixed doubles, individual player pools, checked-in/withdrawn states, locked roster after play | Existing participant action paths retained and contextual guidance added. Player self-registration, one player selecting teammate without mandatory opt-in, emails/alerts, QR arrival later. Never expose email, phone, password/auth details |
| Fee handling | Stored optional door and entry fee amounts; browser-local demo has paid indicators | No claim of live payment processing, payout/refund, or staging payment-ledger implementation. Need scoped audited fee workflow and business policy in M4 |
| Launch | Reviewed seed plan lock, bracket generation, ready/held queue, director dispatch, shared venue floor | 128 elimination-entry implementation; blind draw supports up to 256 individual players and swaps support 128 singles or 256 players for doubles elimination. Registration capacity field allows a higher configured ceiling (or blank); launch still enforces its supported field size. This batch explains actual limits; align capacity policy with the launch constraints in follow-up, not a silent server rule change |
| Live operation | Secure tablet pairing, realtime invalidations + fallback, scores, standings, battery/heartbeat, pause/resume, cross-tournament fairness, board transfer | Direct Board Control shortcuts for manageable scheduled/live events; dedicated visual floor/queue, device status, bracket navigation later. Physical equipment pilot deferred |
| Corrections and closure | Authorized audited round/thrower/forfeit corrections, dependency checks, closed-event corrections, no post-start player substitution; private candidate rating jobs | Event lifecycle controls prioritized this batch; dedicated repair/dispute UX and private rating explanation later. No change to approval or roster policy |
| Player/spectator follow-through | Private authenticated player summary and private spectator snapshot | Public events/scoreboards, follows, notification delivery, expanded public stats visibility and official rating publication are later milestones |

## Batch delivered

1. Original director Hub with real scope totals, status shortcuts, manage/create actions, competition activity, approvals and directory summaries.
2. Events and Tournaments portfolio with server status/scope filters, focused search, organization and location, event-zone dates, tournament previews, participant counts, board shortcuts and oversight-only rows. Metrics are **all events in authorized scope**, not search results. Managed means organization membership, not necessarily personally created. Result paging uses the existing bounded RPC. Event detail puts controls and child tournaments before venue details/audit.
3. Grouped event and tournament create/edit forms with a live unsaved summary, explicit private draft action, saved venues, relevant format/qualification/fee fields, capacity and eligibility guidance. Swap seeds reflect Rounders standings; rank and elimination team size are chosen at Rounders start. No autosave/publish/start, no backend schema or permission change. The existing write RPC retains schedule, time-zone/DST, rating restriction, edit revision and access enforcement. No data migration in this batch.

## Next items

- Player self-registration and teammate selection with confirmation notification; define notification delivery and registration window/withdrawal semantics.
- High-density roster/check-in, dedicated seeding/team formation, board/device and bracket operations (including large brackets and director correction UX).
- Fee/payment status, refunds, payouts, and policy; no payment provider selected.
- Player experience, stats and rating history, Operations Center and responsive review. Official rating publication, public data visibility depth, physical venue test, and nationwide load remain explicitly separate.

## Verification

- Local Node regressions include portfolio scope metric semantics, oversight-only actions, escaping, draft form contract and role-scoped state choices.
- GitHub browser journeys exercise real application rendering with mocked authorized RPCs, event filter and search, theme modes, saved-venue prefill, summary values, format-dependent fields, existing create/schedule/register/check-in/withdraw and director workflows on desktop and mobile. This is not a real-device/venue test.
- No new database change required; the existing `director_operations`, `competition_event_detail`, `competition_record`, `competition_venues`, and authorized `competition_write` contracts supply the data and mutation rights.
