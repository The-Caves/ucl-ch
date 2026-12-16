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
