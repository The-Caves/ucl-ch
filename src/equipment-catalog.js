// Fictional preview catalog; approval must eventually come from trusted site-admin records.
// Do not add real approvals without a league-approved source and review process.
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const action = (label, id, kind = "") =>
  '<button type="button" class="equipment-action ' +
  kind +
  '" data-action="' +
  esc(id) +
  '">' +
  esc(label) +
  "</button>";
export const APPROVED_BAG_COMPANIES = Object.freeze([]);
const concept = (
  id,
  name,
  photo,
  slow,
  fast,
  slowMaterial,
  fastMaterial,
  description,
  fill = "Example Resin Fill"
) => ({
  id,
  name,
  photo,
  slow,
  fast,
  slowMaterial,
  fastMaterial,
  fill,
  description,
  shape: "Rounded Square",
  approvalStatus: "preview",
});
export const SAMPLE_BAG_COMPANIES = Object.freeze([
  {
    id: "ridge-demo",
    name: "Ridge Demo Bags",
    accent: "#22664f",
    light: "#eaf4ed",
    description: "A sample manufacturer profile for exploring control-oriented bags.",
    bags: [
      {
        id: "ridge-control",
        name: "Ridge Control",
        photo: "public/equipment/bag-ridge.webp",
        slow: 4,
        fast: 7,
        description:
          "A fictional two-sided bag profile with a more controlled side and a smoother pushing side.",
        slowMaterial: "Textured Woven Fabric",
        fastMaterial: "Smooth Woven Fabric",
        fill: "Example Resin Fill",
        shape: "Rounded Square",
        approvalStatus: "preview",
      },
      concept(
        "ridge-anchor",
        "Ridge Anchor",
        "public/equipment/bag-ridge.webp",
        2,
        5,
        "Carpet Weave",
        "Textured Woven Fabric",
        "An illustrative slower combination for controlled placement."
      ),
      concept(
        "ridge-trail",
        "Ridge Trail",
        "public/equipment/bag-ridge.webp",
        3,
        6,
        "Hybrid Carpet",
        "Smooth Woven Fabric",
        "A sample balanced, textured model."
      ),
      concept(
        "ridge-drift",
        "Ridge Drift",
        "public/equipment/bag-ridge.webp",
        5,
        8,
        "Woven Control Fabric",
        "Performance Twill",
        "An example of a mid-speed control side and a faster twill side."
      ),
      concept(
        "ridge-crest",
        "Ridge Crest",
        "public/equipment/bag-ridge.webp",
        6,
        9,
        "Performance Twill",
        "Slick Woven Fabric",
        "An illustrative faster model with a responsive feel."
      ),
      concept(
        "ridge-steady",
        "Ridge Steady",
        "public/equipment/bag-ridge.webp",
        4,
        6,
        "Hybrid Carpet",
        "Textured Woven Fabric",
        "A fictional two-sided hybrid example.",
        "Example Mixed Resin Fill"
      ),
    ],
  },
  {
    id: "summit-demo",
    name: "Summit Demo Bags",
    accent: "#a5273c",
    light: "#faeef0",
    description: "A sample manufacturer profile for exploring faster bag options.",
    bags: [
      {
        id: "summit-glide",
        name: "Summit Glide",
        photo: "public/equipment/bag-summit.webp",
        slow: 5,
        fast: 9,
        description:
          "A fictional speed-oriented bag profile intended to demonstrate the catalog layout.",
        slowMaterial: "Woven Control Fabric",
        fastMaterial: "Smooth Woven Fabric",
        fill: "Example Resin Fill",
        shape: "Rounded Square",
        approvalStatus: "preview",
      },
      concept(
        "summit-flow",
        "Summit Flow",
        "public/equipment/bag-summit.webp",
        4,
        8,
        "Woven Control Fabric",
        "Performance Twill",
        "A fictional all-around speed combination."
      ),
      concept(
        "summit-peak",
        "Summit Peak",
        "public/equipment/bag-summit.webp",
        7,
        10,
        "Performance Twill",
        "Slick Woven Fabric",
        "A sample fast-side pairing for comparing speed ratings."
      ),
      concept(
        "summit-edge",
        "Summit Edge",
        "public/equipment/bag-summit.webp",
        3,
        7,
        "Carpet Weave",
        "Smooth Woven Fabric",
        "An illustrative slower carpet side and smooth faster side."
      ),
      concept(
        "summit-ridge",
        "Summit Ridge",
        "public/equipment/bag-summit.webp",
        5,
        8,
        "Hybrid Carpet",
        "Performance Twill",
        "An example hybrid bag with contrasting surfaces."
      ),
      concept(
        "summit-stride",
        "Summit Stride",
        "public/equipment/bag-summit.webp",
        6,
        9,
        "Textured Woven Fabric",
        "Slick Woven Fabric",
        "A fictional fast model with alternative fill.",
        "Example Mixed Resin Fill"
      ),
    ],
  },
]);
export const equipmentCompanies = () => SAMPLE_BAG_COMPANIES;
export function searchBagCompanies(query = "", companies = equipmentCompanies()) {
  const q = String(query).trim().toLowerCase();
  return companies.filter(
    (c) =>
      !q ||
      [c.name, ...c.bags.flatMap((b) => [b.name, b.description])]
        .join(" ")
        .toLowerCase()
        .includes(q)
  );
}
const previewNote =
  '<p class="equipment-preview-note"><strong>Catalog Preview</strong> · These companies, models and ratings are fictional examples. The official UCL-approved bag list has not been published. Catalog information only, not a store.</p>';
function imageCard(b, alt) {
  return (
    '<figure class="equipment-product-photo"><img src="' +
    esc(b.photo) +
    '" alt="' +
    esc(alt) +
    '" loading="lazy" width="960" height="640"><figcaption>Manufacturer Concept Image · Illustrative, Not Model-Specific</figcaption></figure>'
  );
}
export function filterBags(
  companies,
  { query = "", slow = "all", fast = "all", material = "all" } = {}
) {
  const phrase = String(query).trim().toLowerCase().replace(/\s+/g, " ");
  return companies.flatMap((c) =>
    c.bags
      .filter((b) => {
        const hay = [c.name, b.name, c.name + " " + b.name].map((name) => name.toLowerCase());
        return (
          (!phrase || hay.some((name) => name.includes(phrase))) &&
          (slow === "all" || Number(slow) === b.slow) &&
          (fast === "all" || Number(fast) === b.fast) &&
          (material === "all" || [b.slowMaterial, b.fastMaterial, b.fill].includes(material))
        );
      })
      .map((b) => ({ company: c, bag: b }))
  );
}
function bagFilters(filters = {}, companies = equipmentCompanies()) {
  const { query = "", slow = "all", fast = "all", material = "all" } = filters;
  const materials = [
    ...new Set(
      companies.flatMap((c) => c.bags.flatMap((b) => [b.slowMaterial, b.fastMaterial, b.fill]))
    ),
  ].sort();
  const select = (id, label, values, value) =>
    "<label>" +
    label +
    '<select id="' +
    id +
    '"><option value="all">Any</option>' +
    values
      .map(
        (v) =>
          '<option value="' +
          esc(v) +
          '" ' +
          (String(v) === String(value) ? "selected" : "") +
          ">" +
          esc(v) +
          "</option>"
      )
      .join("") +
    "</select></label>";
  return (
    '<div class="discovery-filter-panel equipment-filters"><label class="equipment-search" for="equipmentSearch">Search Bags<input id="equipmentSearch" type="search" placeholder="Company or Bag Name" autocomplete="off" value="' +
    esc(query) +
    '"></label><div class="discovery-filter-grid equipment-filter-grid">' +
    select(
      "equipmentSlow",
      "Slow Side Speed",
      Array.from({ length: 10 }, (_, i) => i + 1),
      slow
    ) +
    select(
      "equipmentFast",
      "Fast Side Speed",
      Array.from({ length: 10 }, (_, i) => i + 1),
      fast
    ) +
    select("equipmentMaterial", "Material", materials, material) +
    "</div></div>"
  );
}
export function renderBags(filters = {}) {
  if (typeof filters === "string") filters = { query: filters };
  const companies = equipmentCompanies(),
    rows = filterBags(companies, filters);
  return (
    '<div class="equipment-shell"><header class="equipment-heading"><h1>Bags</h1></header>' +
    previewNote +
    '<section class="equipment-company-picker"><h2>Manufacturers</h2><div class="equipment-company-buttons">' +
    companies
      .map(
        (c) =>
          '<button class="manufacturer-button" style="--company-accent:' +
          c.accent +
          ";--company-light:" +
          c.light +
          '" data-action="equipmentcompany:' +
          c.id +
          '">' +
          esc(c.name) +
          "<span>" +
          c.bags.length +
          " " +
          (c.bags.length === 1 ? "Bag" : "Bags") +
          " ›</span></button>"
      )
      .join("") +
    "</div></section>" +
    bagFilters(filters, companies) +
    '<section class="equipment-all-models"><div class="public-section-heading"><h2>All Bags</h2><span>' +
    rows.length +
    ' Results</span></div><div class="equipment-product-grid">' +
    (rows.length
      ? rows.map(({ company, bag }) => productCard(bag, company, true)).join("")
      : '<p class="public-empty">No bags match these filters.</p>') +
    "</div></section></div>"
  );
}
function speed(label, value, side) {
  return (
    '<div class="equipment-speed"><div><span>' +
    label +
    "</span><strong>" +
    esc(value) +
    '<small>/10</small></strong></div><div class="equipment-speed-track" aria-label="' +
    label +
    " example rating " +
    esc(value) +
    ' out of 10"><span class="' +
    side +
    '" style="width:' +
    Math.max(0, Math.min(100, Number(value) * 10)) +
    '%"></span></div></div>'
  );
}
function productCard(b, c, showBrand = false) {
  return (
    '<article class="equipment-bag-card"' +
    (c ? ' style="--company-accent:' + c.accent + ";--company-light:" + c.light + '"' : "") +
    ">" +
    imageCard(b, "Illustrative front and reverse of " + b.name) +
    '<div class="equipment-bag-body"><div class="equipment-bag-label">Sample · Not Approved</div>' +
    (showBrand && c
      ? '<button class="equipment-action back" data-action="equipmentcompany:' +
        c.id +
        '">' +
        esc(c.name) +
        "</button>"
      : "") +
    "<h2>" +
    esc(b.name) +
    "</h2><p>" +
    esc(b.description) +
    '</p><div class="equipment-speed-panel"><h3>Example Speed Ratings</h3>' +
    speed("Slow Side", b.slow, "slow") +
    speed("Fast Side", b.fast, "fast") +
    '</div><dl class="equipment-specs"><div><dt>Slow Side</dt><dd>' +
    esc(b.slowMaterial) +
    "</dd></div><div><dt>Fast Side</dt><dd>" +
    esc(b.fastMaterial) +
    "</dd></div><div><dt>Fill</dt><dd>" +
    esc(b.fill) +
    "</dd></div><div><dt>Shape</dt><dd>" +
    esc(b.shape) +
    "</dd></div></dl></div></article>"
  );
}
export function renderCompany(id, filters = {}) {
  const c = equipmentCompanies().find((c) => c.id === id);
  if (!c) return renderBags();
  return (
    '<div class="equipment-shell equipment-brand-page" style="--company-accent:' +
    c.accent +
    ";--company-light:" +
    c.light +
    '">' +
    action("← Back to All Bags", "page:equipmentbags", "back") +
    '<header class="equipment-brand-heading"><span class="brand-catalog-kicker">UCL Equipment Directory</span><h1>' +
    esc(c.name) +
    "</h1><p>" +
    esc(c.description) +
    '</p><span class="brand-catalog-count">' +
    c.bags.length +
    " Sample Bag Models</span></header>" +
    previewNote +
    bagFilters(filters, [c]) +
    '<div class="equipment-product-grid">' +
    (filterBags([c], filters).length
      ? filterBags([c], filters)
          .map(({ bag }) => productCard(bag, c))
          .join("")
      : '<p class="public-empty">No bags match these filters.</p>') +
    '</div><p class="equipment-catalog-footnote">Speed numbers are sample manufacturer ratings; actual slide performance can vary with playing conditions. League approval and product details will be verified before publication.</p></div>'
  );
}
export function renderBoards() {
  return '<div class="equipment-shell"><header class="equipment-heading"><h1>Boards</h1><p>Learn about board construction and the specifications that will be used for UCL competition.</p></header><p class="equipment-preview-note"><strong>Board Preview</strong> · The board and dimensions below are illustrative, not official UCL equipment requirements.</p><section class="equipment-board-card"><figure><img src="public/equipment/board.webp" alt="Illustrative natural wood cornhole board with a single hole and rear support legs" width="960" height="640"><figcaption>Concept Image</figcaption></figure><div class="equipment-board-details"><h2>Competition Board Profile</h2><p>An example of how official board specifications will be presented when approved.</p><dl class="equipment-specs board-specs"><div><dt>Playing Surface</dt><dd>24 × 48 in (example)</dd></div><div><dt>Hole Diameter</dt><dd>6 in (example)</dd></div><div><dt>Top Material</dt><dd>Wood (example)</dd></div><div><dt>Construction</dt><dd>Rigid Frame &amp; Rear Legs</dd></div><div><dt>Surface Finish</dt><dd>To Be Confirmed</dd></div><div><dt>Official Approval</dt><dd>Not Yet Published</dd></div></dl></div></section></div>';
}
