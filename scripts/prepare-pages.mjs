import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// Only explicitly public assets enter the deployment artifact.
export const PUBLIC_FILES = [
  "index.html",
  "live.html",
  "src/live-competition.js",
  "src/live-device.js",
  "src/live-refresh.js",
  "src/live-competition.css",
  "manifest.webmanifest",
  "public/ucl-mark.svg",
  "public/equipment/bag-ridge.webp",
  "public/equipment/bag-summit.webp",
  "public/equipment/board.webp",
  "src/app.js",
  "src/metric-labels.js",
  "src/progression-chart.js",
  "src/favorites.js",
  "src/brand.css",
  "src/brand.js",
  "src/entry-views.js",
  "src/player-registration-service.js",
  "src/public-spectator-service.js",
  "src/public-event-workspace.js",
  "src/spectator-following.js",
  "src/player-registration-workspace.js",
  "src/league-event-service.js",
  "src/competition-management.js",
  "src/spectator-views.js",
  "src/equipment-catalog.js",
  "src/public-catalog.css",
  "src/public-discovery-utils.js",
  "src/public-player-analytics.js",
  "src/ucl-auth-client.js",
  "src/auth-identity.js",
  "src/ucl-public-config.js",
  "src/production-account-service.js",
  "src/entry.css",
  "src/engine.js",
  "src/scoring.js",
  "src/scorecard.js",
  "src/match-scorecard-view.js",
  "src/demo.js",
  "src/bracket-layout.js",
  "src/season-history.js",
  "src/player-statistics.js",
  "src/rating-eligibility.js",
  "src/tournament-search.js",
  "src/leaderboard.js",
  "src/leaderboard-view.js",
  "src/event-hierarchy.js",
  "src/hub-views.js",
  "src/board-control.js",
  "src/board-views.js",
  "src/board-battery.js",
  "src/director-corrections.js",
  "src/director-correction-views.js",
  "src/scheduling-policy.js",
  "src/director-operations.js",
  "src/tournament-formats.js",
  "src/director-epic-views.js",
  "src/styles.css",
  "src/theme.css",
];

/** Stage the public site and fingerprint the entire browser module/style graph. */
export function preparePages(output) {
  const hash = createHash("sha256");
  const modules = PUBLIC_FILES.filter((file) => file.startsWith("src/")).sort();
  for (const file of modules) {
    hash.update(file);
    hash.update("\0");
    hash.update(readFileSync(join(root, file)));
    hash.update("\0");
  }
  const release = "releases/" + hash.digest("hex").slice(0, 20);
  for (const file of PUBLIC_FILES) {
    const source = join(root, file);
    const target = join(output, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
    if (file.startsWith("src/")) {
      const versioned = join(output, release, file);
      mkdirSync(dirname(versioned), { recursive: true });
      copyFileSync(source, versioned);
    }
  }
  // Content-addressed paths keep all static relative imports in the same release.
  for (const page of ["index.html", "live.html"]) {
    const index = readFileSync(join(output, page), "utf8").replace(
      /((?:src|href)=")(src\/[\w.-]+\.(?:js|css))(?:\?[^"]*)?"/g,
      (_, prefix, file) => {
        if (!modules.includes(file)) throw new Error("Unpublished asset: " + file);
        return prefix + release + "/" + file + '"';
      }
    );
    writeFileSync(join(output, page), index);
  }
  writeFileSync(join(output, ".nojekyll"), "");
  return release;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = join(root, "_site");
  rmSync(output, { recursive: true, force: true });
  console.log("Prepared Pages artifact:", preparePages(output));
}
