# Public UI and Equipment

## Entry and spectator flow

The landing page uses a replaceable SVG logo at `public/ucl-mark.svg`; replace that file when the official mark is ready. Player registration uses a display name; the director-intent form uses first and last names (currently combined into the existing profile display-name field). Both flows use the same account foundation and do not grant director authorization. Existing application and approval rules remain in force. Additional private director details (legal name fields, address, business/venue, etc.) require a future privacy-conscious schema and form.

Spectator Preview is anonymous; it has its own Home, tournament directory, player browsing and Equipment navigation. Its events are clearly labeled sample data, not a connected live event feed. The separate account controls return visitors to authentication. The local demo player and director tools remain available through their existing demo path.

## Equipment catalog

`src/equipment-catalog.js` contains a separate approved-company collection and a clearly labeled, fictional preview catalog. No official approval list has been supplied. The Bags page lists manufacturers, company-specific catalog cards with theme colors, both faces, example speeds and descriptions. The Boards page shows an example product and illustrative dimensions, not adopted league rules.

Future site-admin publishing should use authenticated, server-authorized writes, a league-owned source of truth, approval state and dates, reviewed images/metadata, and read-only public published records. Do not turn the demo entries into approved products without verified approval; no site-admin write controls are implemented here.

## Concept artwork

These three optimized WebP files are generated fictional product mockups, not real products or endorsements.

- `public/equipment/bag-ridge.webp`: Use case: product-mockup. Asset type: fictional cornhole bag manufacturer website catalog image. Studio catalog photograph on a light neutral charcoal-tinted seamless background of exactly two flat, square regulation-style fabric cornhole bags, side-by-side with generous margins. The left bag shows one face, a deep forest-green woven fabric with a restrained geometric cream motif and stitched border; the right bag shows its reverse face in contrasting plain dark textured fabric. Both flat front-facing top-down views, soft studio shadows, realistic fabric weave and rounded slightly irregular sewn edges. No brand logos, text, watermark, hands or extra objects. Wide 3:2 composition.
- `public/equipment/bag-summit.webp`: Use case: product-mockup. Asset type: fictional cornhole equipment catalog product photo. A clean studio top-down catalog photograph of exactly two square competition-style cornhole bags side by side, showing front and reverse face of one bag model. Front face deep crimson with subtle charcoal angular graphic, reverse face dark navy woven fabric with sewn seam. Bright neutral gray seamless background, gentle realistic shadows, square rounded stitched bag edges, fine natural fabric texture. No real brand, lettering, watermark, extra objects. Wide 3:2 photo.
- `public/equipment/board.webp`: Use case: product-mockup. Asset type: fictional league cornhole board specifications page. Photorealistic studio product photo of a single premium regulation-style cornhole board; long rectangular light natural maple playing surface, single circular hole toward its elevated end, dark charcoal sides and rear support legs, subtly visible construction. Three-quarter elevated angle clearly showing the top, hole, side thickness and rear leg. On clean pale neutral studio backdrop with realistic shadows. No printed text, no logos, no bag, no people, no decorative branding or additional holes. Landscape 3:2 framing with generous margins.

## Tests

Run `npm test` for unit/integration checks and `npm run qa:browser` with Playwright installed for desktop/mobile coverage. The Pages workflow explicitly includes all catalog assets, styles and modules.

## December 16 — Discovery, registrations and catalog filtering

- Both signup paths now require first and last name plus password confirmation. City/state are optional. Supabase Auth retains the UUID; the profile trigger stores the separate name fields and composes the legacy display name for backward compatibility. Password confirmation never leaves the client. Older profiles retain their existing names (no unsafe guessing/backfill).
- The director application collects optional business/venue name, business street address, city and ZIP after authentication. Existing applicant/reviewer RLS protects those details; no role is granted through signup. The additive staging migration was applied and recorded as `20261216214626_structured_registration_and_director_details.sql`. A rolled-back DB fixture confirmed names persisted and signup metadata could not grant a director appointment. Anonymous application read access remains denied.
- Anonymous spectator Home defaults to Players with an Events toggle. Search by player name, state then city, or event/tournament/location plus status and radius. Radius uses approximate city-center distances for supported fictional geography, not user GPS; nationwide radius search requires published event coordinates and a verified city geocoder.
- Public profiles preview up to three completed events and five recent matches, with paginated searchable histories and a detailed statistics page. Leaderboard maintains the existing format-specific minimum games and permits CSR, PPR (completed recorded rounds), and win percentage.
- Equipment now has manufacturer buttons and a combined bag grid. Filters for name, both speed sides and material work on the combined view and branded pages. All products and speeds remain fictional, not approved.

## December 16 — Discovery performance, visual identity and director onboarding

- Public discovery renders at most five players and six events on a page; all filters reset paging, and result counts remain accurate. The leaderboard renders 25 at a time up to 100; filters can narrow the ranking. This is a bounded-rendering demonstration, not yet a production database pagination/search endpoint. Production must query indexed public results with a limit/cursor or equivalent; never fetch an entire nationwide directory.
- Spectator demo disclosure moved to the footer, and navy/red UCL design tokens carry through search, cards, profiles, section headers, leaderboards, and statistics. The equipment dropdown closes on outside pointer and Escape. Date-only ISO strings display in US month/day/year format.
- Registration requires city and state. Director-intent registrations select local/state, state and experience. The staging migration `20261216222512_confirmed_director_signup_workflow.sql` stores the private signup request, queues an application only after email confirmation, and grants no role. The account kind cannot be client-edited. A director account with no active appointment opens a restricted pending/rejected screen with the full application UUID, refresh and sign out only. National appointments remain trusted-administration only. The migration preserves legacy profiles and earlier administrative provisioning; new web-signup metadata is validated server-side. Business/venue information is still separate from signup; future approved-director profile editing can collect it.
- A rolled-back database fixture confirmed no request pre-verification, one pending local request after verification, no appointment, no client access to private requests, and no residual fixture.
- Analytics use completed matches, individual recorded turns, bag counts in/on/off, PPR/DPR, win rate and match margin, best win streak, head-to-head opponent records, and reconstructed cumulative PPR/Win%/format-qualified CSR charts. CSR history is reconstructed from tournament date and saved order, not official snapshots. Missing recorded rounds are not fabricated.
- The catalog contains 12 fictional bag models with varied speed/material data. Existing manufacturer concept images are reused and labeled as illustrative, not model-specific. No store/checkout or invented manufacturer URL.
