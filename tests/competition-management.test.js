import test from "node:test";
import assert from "node:assert/strict";
import {
  competitionDetailView,
  competitionFields,
  eventCreateForm,
} from "../src/competition-management.js";

test("private setup respects director level and escapes organization fields", () => {
  const html = eventCreateForm(
    [{ id: "x", name: "<script>" }],
    [["NC", "North Carolina"]],
    [{ role: "local" }]
  );
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /value="national"/);
  assert.match(html, /name="starts_local"/);
  assert.match(html, /name="time_zone"/);
});
test("setup sends allowlisted fields and converts dollars into integer cents", () => {
  const values = new FormData();
  values.set("name", "Singles");
  values.set("format", "singles");
  values.set("entry_fee", "12.50");
  values.set("status", "live");
  assert.deepEqual(competitionFields("create_tournament", values), {
    name: "Singles",
    format: "singles",
    entry_fee_cents: 1250,
  });
  values.set("entry_fee", "12.555");
  assert.throws(() => competitionFields("create_tournament", values), /valid entry fee/);
});
test("detail has revision-aware setup, private scheduling and safe audit history", () => {
  const detail = {
    event: { id: "event", name: "<script>", state: "NC", status: "draft", revision: 2 },
    tournament_count: 1,
    board_count: 2,
    participant_count: 3,
    tournaments: [
      {
        id: "t",
        name: "Doubles",
        format: "fixed_doubles",
        status: "draft",
        revision: 3,
        entry_fee_cents: 1000,
      },
    ],
    audit: [{ action: "competition_edit_event", actor: "<script>", occurred_at: "2026-12-17" }],
  };
  const html = competitionDetailView(detail, [{ role: "national" }]);
  assert.match(html, /data-revision="2"/);
  assert.match(html, /data-revision="3"/);
  assert.match(html, /Schedule Event/);
  assert.match(html, /Cancel Tournament/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  detail.event.status = "cancelled";
  assert.doesNotMatch(competitionDetailView(detail, []), /data-competition-command/);
});
