import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparePages, PUBLIC_FILES } from "../scripts/prepare-pages.mjs";

test("Pages release keeps entry styles, modules and relative imports in one immutable asset path", (t) => {
  const output = mkdtempSync(join(tmpdir(), "ucl-pages-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const release = preparePages(output);
  assert.match(release, /^releases\/[a-f0-9]{20}$/);
  const html = readFileSync(join(output, "index.html"), "utf8");
  const entries = [...html.matchAll(/(?:href|src)="([^"]+\.(?:css|js))"/g)].map((m) => m[1]);
  assert.equal(entries.length, 7);
  const deviceHtml = readFileSync(join(output, "live.html"), "utf8");
  const deviceAssets = [...deviceHtml.matchAll(/(?:href|src)="([^"]+\.(?:css|js))"/g)].map(
    (m) => m[1]
  );
  assert.equal(deviceAssets.length, 2);
  assert.ok(
    deviceAssets.every(
      (path) => path.startsWith(release + "/src/") && existsSync(join(output, path))
    )
  );
  assert.ok(
    entries.every((path) => path.startsWith(release + "/src/") && existsSync(join(output, path)))
  );
  for (const file of PUBLIC_FILES.filter((name) => name.startsWith("src/"))) {
    const body = readFileSync(join(output, release, file), "utf8");
    assert.equal(body, readFileSync(join(output, file), "utf8"));
    for (const dependency of body.matchAll(/(?:from\s+|import\s*)["']\.\/([^"']+\.js)["']/g)) {
      assert.ok(existsSync(join(output, release, "src", dependency[1])), dependency[1]);
    }
  }
  assert.equal(preparePages(output), release);
  assert.ok(!existsSync(join(output, ".env")));
});
