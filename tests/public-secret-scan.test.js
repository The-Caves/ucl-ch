import test from "node:test";
import assert from "node:assert/strict";
import { secretKinds } from "../scripts/check-public-secrets.mjs";

test("secret scanner detects privileged keys without classifying publishable keys as secrets", () => {
  assert.deepEqual(secretKinds("sb_publishable_" + "x".repeat(40)), []);
  assert.deepEqual(secretKinds("sb_secret_" + "x".repeat(40)), ["Supabase secret key"]);
  const jwt = (role) =>
    "eyJ" +
    "x".repeat(4) +
    "." +
    Buffer.from(JSON.stringify({ role })).toString("base64url") +
    ".signature";
  assert.deepEqual(secretKinds(jwt("anon")), []);
  assert.deepEqual(secretKinds(jwt("service_role")), ["Privileged service-role JWT"]);
});
