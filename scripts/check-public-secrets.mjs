import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ignored = new Set([
  ".git",
  "node_modules",
  "_site",
  "qa-reports",
  "playwright-report",
  "test-results",
  "dist",
  "coverage",
  ".temp",
  ".branches",
]);
const patterns = [
  ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{16,}\b/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  [
    "Private key material",
    /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----\s+[A-Za-z0-9+/]/,
  ],
  ["Database password in URL", /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@<>'"]+@/i],
];
export function secretKinds(content) {
  const findings = patterns.filter(([, pattern]) => pattern.test(content)).map(([kind]) => kind);
  // Legacy Supabase JWTs may be browser-safe anon keys, but never service-role keys.
  for (const token of content.matchAll(
    /\beyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+\b/g
  )) {
    try {
      if (JSON.parse(Buffer.from(token[1], "base64url").toString("utf8")).role === "service_role")
        findings.push("Privileged service-role JWT");
    } catch {}
  }
  return [...new Set(findings)];
}
function walk(dir = "") {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    ignored.has(entry.name)
      ? []
      : entry.isDirectory()
        ? walk(join(dir, entry.name))
        : entry.isFile()
          ? [join(dir, entry.name)]
          : []
  );
}
function run() {
  const git = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  const files = git.status === 0 ? git.stdout.split("\0").filter(Boolean) : walk();
  const findings = [];
  for (const file of files) {
    // Binary assets are not interpreted as text; known text/config/source extensions only.
    if (/(?:^|\/)(?:\.env(?:\..*)?|\.npmrc)$/.test(file) && !/\.example$/.test(file)) {
      findings.push([file, "Private local configuration committed"]);
      continue;
    }
    if (
      !/\.(?:js|mjs|cjs|ts|json|css|html|svg|md|yaml|yml|sql|toml|txt|sh|env|example|webmanifest)$/i.test(
        file
      )
    )
      continue;
    for (const kind of secretKinds(readFileSync(join(root, file), "utf8")))
      findings.push([file, kind]);
  }
  if (findings.length) {
    for (const [file, kind] of findings) console.error(file + ": " + kind);
    console.error(
      "Potential secret material detected. Rotate real exposed credentials and investigate before publishing."
    );
    process.exitCode = 1;
  } else
    console.log(
      "Public-source secret scan passed (" +
        files.length +
        " files checked for configuration or known token patterns)."
    );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) run();
