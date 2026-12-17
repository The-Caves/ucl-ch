import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  spectatorHome,
  spectatorEvents,
  filterPublicEvents,
  publicHeaderNav,
  distanceMiles,
} from "../src/spectator-views.js";
import {
  APPROVED_BAG_COMPANIES,
  SAMPLE_BAG_COMPANIES,
  searchBagCompanies,
  filterBags,
  renderBags,
  renderCompany,
  renderBoards,
} from "../src/equipment-catalog.js";
const groups = [
  {
    id: "a",
    name: "Triangle Night",
    city: "Raleigh, NC",
    venue: "Venue A",
    status: "Active",
    count: 3,
    tournamentNames: ["Singles Showcase"],
  },
  {
    id: "b",
    name: "Winter Open",
    city: "Raleigh, NC",
    venue: "Venue B",
    status: "Upcoming",
    count: 1,
  },
  {
    id: "c",
    name: "Fall Open",
    city: "Charlotte, NC",
    venue: "Venue C",
    status: "Completed",
    count: 2,
  },
];
test("spectator home prioritizes events with no player-specific registrations or repeated directories", () => {
  const h = spectatorHome(groups, { tab: "events" });
  for (const term of [
    "Spectator Home",
    "Live Events",
    "Upcoming Events",
    "Completed Events",
    "View Live Scores",
    "spectatortab:players",
    "spectatortab:events",
  ])
    assert.match(h, new RegExp(term));
  assert.match(h, /eventgroupscores:a/);
  assert.doesNotMatch(h, /My Tournaments|Register for Tournament|Jordan Matthews/);
  assert.equal((h.match(/Triangle Night/g) || []).length, 1);
});
test("single spectator directory filters by city, status, or child-tournament name", () => {
  assert.deepEqual(
    filterPublicEvents(groups, "live", "Raleigh").map((x) => x.id),
    ["a"]
  );
  assert.deepEqual(
    filterPublicEvents(groups, "all", "Singles Showcase").map((x) => x.id),
    ["a"]
  );
  assert.deepEqual(filterPublicEvents(groups, "completed", "Raleigh"), []);
  const h = spectatorEvents(groups, { status: "live", query: "Raleigh" });
  assert.match(h, /spectatorEventSearch/);
  assert.match(h, /Triangle Night/);
  assert.doesNotMatch(h, /Winter Open|Fall Open/);
});
test("equipment navigation orders Bags before Boards, remains accessible in public pages", () => {
  const h = publicHeaderNav("equipmentboards");
  assert.match(h, /page:spectatorhome/);
  assert.match(h, /<summary aria-current="page">Equipment/);
  assert.ok(h.indexOf("page:equipmentbags") < h.indexOf("page:equipmentboards"));
});
test("equipment directory never presents fictional concepts as league-approved", () => {
  assert.deepEqual(APPROVED_BAG_COMPANIES, []);
  for (const c of SAMPLE_BAG_COMPANIES)
    for (const b of c.bags) assert.equal(b.approvalStatus, "preview");
  assert.match(renderBags(), /official UCL-approved bag list has not been published/);
  assert.match(renderBoards(), /not official UCL equipment requirements/);
  assert.equal(searchBagCompanies("Ridge Control").length, 1);
  assert.equal(searchBagCompanies("unmatched query").length, 0);
});
test("brand pages include product photo, both example speed sides, materials and manufacturer theme", () => {
  const h = renderCompany("ridge-demo");
  assert.match(h, /Ridge Control/);
  assert.match(h, /Slow Side/);
  assert.match(h, /Fast Side/);
  assert.match(h, /Sample · Not Approved/);
  assert.match(h, /Example Speed Ratings/);
  assert.match(h, /--company-accent:#22664f/);
  assert.match(h, /public\/equipment\/bag-ridge.webp/);
  assert.match(renderCompany("invalid-company"), /<h1>Bags<\/h1>/);
});
test("Pages publishes the authenticated event service, public modules and optimized concept images", () => {
  const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  for (const f of [
    "src/league-event-service.js",
    "src/spectator-views.js",
    "src/equipment-catalog.js",
    "src/public-catalog.css",
    "src/public-discovery-utils.js",
    "src/public-player-analytics.js",
    "public/equipment/bag-ridge.webp",
    "public/equipment/bag-summit.webp",
    "public/equipment/board.webp",
  ]) {
    assert.ok(workflow.includes(f), f);
    assert.ok(existsSync(new URL("../" + f, import.meta.url)), f);
  }
});

test("radius filtering requires a supported origin and uses approximate distance", () => {
  assert.deepEqual(
    filterPublicEvents(groups, "all", "", "Raleigh, NC", "25").map((x) => x.id),
    ["a", "b"]
  );
  assert.deepEqual(
    filterPublicEvents(groups, "all", "", "Charlotte, NC", "25").map((x) => x.id),
    ["c"]
  );
  assert.deepEqual(filterPublicEvents(groups, "all", "", "Unknown", "25"), []);
  assert.ok(distanceMiles([35.7796, -78.6382], [35.2271, -80.8431]) > 100);
});
test("all-bag directory and company pages filter slow/fast speed, material and name", () => {
  assert.deepEqual(
    filterBags(SAMPLE_BAG_COMPANIES, { query: "Ridge Control" }).map(({ bag }) => bag.name),
    ["Ridge Control"]
  );
  assert.equal(filterBags(SAMPLE_BAG_COMPANIES, { query: "Ridge Demo Bags" }).length, 6);
  assert.equal(filterBags(SAMPLE_BAG_COMPANIES, { fast: "9" }).length, 3);
  assert.equal(filterBags(SAMPLE_BAG_COMPANIES, { slow: "4", fast: "9" }).length, 0);
  assert.ok(filterBags(SAMPLE_BAG_COMPANIES, { material: "Smooth Woven Fabric" }).length >= 2);
  assert.match(renderBags(), /All Bags/);
  assert.match(renderBags(), /manufacturer-button/);
  assert.match(renderBags({ fast: "7" }), /Ridge Control/);
  assert.doesNotMatch(renderBags({ fast: "7" }), /Summit Glide/);
  assert.match(renderCompany("ridge-demo", { fast: "10" }), /No bags match/);
});

test("expanded catalog has twelve fictional bag models and varied materials", () => {
  assert.equal(SAMPLE_BAG_COMPANIES.flatMap((c) => c.bags).length, 12);
  assert.ok(
    new Set(SAMPLE_BAG_COMPANIES.flatMap((c) => c.bags.map((b) => b.slowMaterial))).size >= 4
  );
  assert.match(renderCompany("ridge-demo"), /6 Sample Bag Models/);
  assert.match(renderBags(), /Catalog information only, not a store/);
});
test("events paginate at six cards and show American date format", () => {
  const many = Array.from({ length: 25 }, (_, i) => ({
    ...groups[0],
    id: "event-" + i,
    name: "Event " + i,
    date: "2026-12-16",
  }));
  const h = spectatorEvents(many, { status: "live", page: 2 });
  assert.equal((h.match(/class="public-event-card"/g) || []).length, 6);
  assert.match(h, /25 Events · Showing 7–12/);
  assert.match(h, /12\/16\/2026/);
  assert.match(h, /spectatoreventpage:3/);
});
