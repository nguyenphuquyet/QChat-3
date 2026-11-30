#!/usr/bin/env node
/**
 * Mechanical proof that the legacy QApp system is gone (V8.7 section 12.4,
 * `docs/qapp-removal.md` row 53).
 *
 * This script greps every tracked file for the identifiers the removal
 * register lists and fails when one appears outside an explicit, reasoned
 * exception. It is deliberately blunt: a token is either part of the current
 * platform or it is evidence that a removed path came back.
 *
 * What is excluded and why:
 *
 * - `docs/adr/**`, `docs/audit/**`, `docs/qapp-removal.md`,
 *   `docs/compatibility.md` and `STATUS.md` are historical records. They must
 *   be able to name the system that was removed; rewriting them would destroy
 *   the audit trail. The register itself names this exception.
 * - `apps/server/prisma/migrations/**` are applied migrations. A migration is
 *   never rewritten, so a historical file keeps its historical names.
 * - `.git/**`, `node_modules/**` and `pnpm-lock.yaml` are not source.
 *
 * A file that is current source but legitimately mentions a removed name (a
 * guard, a comment that says "this is gone", a test that asserts rejection)
 * is listed in `ALLOW` with the exact tokens it may contain. Listing one token
 * in a file does not allow another: if a new legacy name appears in the same
 * file, the check still fails. An allow entry whose file no longer matches is
 * also a failure, so the list cannot rot into a blanket exclusion.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const TOKENS = [
  { id: "qapp", test: /qapp/i, note: "QApp runtime, qapp_* modules, qapp/* paths" },
  { id: ".japp", test: /\.japp\b/i, note: "legacy package format" },
  { id: "@mna/qchat", test: /@mna\/qchat/i, note: "legacy TSX SDK" },
  { id: "FlutterJsQappRuntime", test: /FlutterJsQappRuntime/, note: "legacy in-process JS engine" },
  { id: "__qchatNative", test: /__qchatNative/, note: "legacy JSON bridge" },
  { id: "MiniAppRuntimeScreen", test: /MiniAppRuntimeScreen/, note: "legacy Flutter host screen" },
  { id: "features/miniapps/", test: /features\/miniapps\//, note: "legacy mobile tree" },
  { id: "/api/miniapps", test: /\/api\/miniapps/, note: "removed server surface" },
  { id: "miniapp-framework", test: /miniapp-framework/i, note: "removed package" },
  // `miniapp-examples-v2` is the current examples package, so the removed one
  // is matched only when it is not followed by `-v2`. POSIX ERE has no
  // lookahead, so the grep form spells the boundary out.
  {
    id: "miniapp-examples",
    test: /miniapp-examples(?!-v2)/i,
    grep: "miniapp-examples([^-]|$)",
    note: "removed examples",
  },
  { id: "miniapp-ui.contract.json", test: /miniapp-ui\.contract\.json/i, note: "removed UI contract" },
  { id: "miniapp-ui-reference", test: /miniapp-ui-reference/i, note: "removed UI reference doc" },
  { id: "generate-miniapp-ui", test: /generate-miniapp-ui/i, note: "removed generator" },
  { id: "MiniAppReview", test: /MiniAppReview/, note: "dropped review model" },
  { id: "MiniAppPermissionRequest", test: /MiniAppPermissionRequest/, note: "dropped permission queue" },
  { id: "miniapps-smoke", test: /miniapps-smoke/i, note: "removed smoke script" },
  { id: "prepare-cli.mjs", test: /prepare-cli\.mjs/i, note: "removed Studio resource step" },
  { id: "qchat-sdk.generated.ts", test: /qchat-sdk\.generated\.ts/i, note: "removed generated SDK" },
  { id: "miniapp-preview", test: /miniapp-preview/i, note: "removed reviewer preview" },
];

const EXCLUDED = [
  ".git/",
  "node_modules/",
  "pnpm-lock.yaml",
  "docs/adr/",
  "docs/audit/",
  "docs/qapp-removal.md",
  "docs/compatibility.md",
  "STATUS.md",
  "apps/server/prisma/migrations/",
];

/**
 * Current files that may name a removed token, with the exact tokens each may
 * contain and the reason the mention is correct today.
 */
const ALLOW = [
  {
    path: ".github/workflows/miniapp-ide.yml",
    tokens: ["qapp", ".japp", "prepare-cli.mjs", "qchat-sdk.generated.ts", "miniapp-ui.contract.json"],
    reason: "the Studio guard greps for the legacy paths and fails when they return",
  },
  {
    path: ".github/workflows/legacy.yml",
    tokens: ["qapp"],
    reason: "the guard workflow names the system it proves is gone",
  },
  {
    path: "scripts/check-miniapp-isolation.mjs",
    tokens: ["@mna/qchat", "miniapp-framework", "miniapp-examples", "qapp"],
    reason: "the isolation guard names the packages it refuses to import",
  },
  {
    path: "scripts/check-legacy-removal.mjs",
    tokens: TOKENS.map((token) => token.id),
    reason: "this script holds the identifier list",
  },
  {
    path: "apps/server/prisma/schema.prisma",
    tokens: [".japp"],
    reason: "a comment explains why the historical MiniAppVersion rows are kept but unused",
  },
  {
    path: "apps/server/src/modules/v1/versions/store.ts",
    tokens: [".japp"],
    reason: "a comment records that the legacy version row is deliberately not read",
  },
  {
    path: "apps/server/src/modules/v1/permissions/store.ts",
    tokens: ["MiniAppPermissionRequest"],
    reason: "a comment records that the legacy approval queue was dropped",
  },
  {
    path: "apps/server/src/services/miniapp-storage.ts",
    tokens: [".japp"],
    reason: "the delete-only key pattern removes objects that removed builds left behind",
  },
  {
    path: "packages/miniapp-service-runtime/src/index.ts",
    tokens: ["qapp"],
    reason: "a comment states that no new-runtime module imports the legacy QApp code",
  },
  {
    path: "tests/v1-projects.test.ts",
    tokens: [".japp"],
    reason: "the test asserts that a legacy package path is rejected as an unsafe source path",
  },
  {
    path: "tests/zip.test.ts",
    tokens: [".japp"],
    reason: "a comment explains that the ZIP checks are independent of the removed format",
  },
  {
    path: "docs/MINIAPPS.md",
    tokens: ["/api/miniapps", ".japp", "qapp"],
    reason: "the platform overview states which legacy surface and format were removed",
  },
  {
    path: "docs/MINIAPP-DEVELOPER-GUIDE.md",
    tokens: [".japp", "@mna/qchat", "__qchatNative", "/api/miniapps", "qapp"],
    reason: "the developer guide lists what is not supported",
  },
  {
    path: "docs/security/threat-model.md",
    tokens: ["qapp"],
    reason: "the threat model records that the QApp runtime is out of scope and removed",
  },
];

function runGitGrep(pattern) {
  // No pathspec: the whole index, then filter in JavaScript so the exclusion
  // rules are the same on every platform.
  const result = spawnSync("git", ["grep", "-n", "-I", "-i", "-E", pattern], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status === 1) return [];
  if (result.status !== 0) {
    process.stderr.write(result.stderr || "git grep failed\n");
    process.exit(2);
  }
  return result.stdout.split(/\r?\n/).filter(Boolean);
}

function runGitLsFiles() {
  const result = spawnSync("git", ["ls-files"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(result.stderr || "git ls-files failed\n");
    process.exit(2);
  }
  return result.stdout.split(/\r?\n/).filter(Boolean);
}

function isExcluded(file) {
  return EXCLUDED.some((prefix) =>
    prefix.endsWith("/") ? file.startsWith(prefix) : file === prefix,
  );
}

function tokensOf(text) {
  return TOKENS.filter((token) => token.test.test(text));
}

const allowByPath = new Map(ALLOW.map((entry) => [entry.path, entry]));
const pattern = TOKENS.map((token) => `(${token.grep ?? token.test.source})`).join("|");
const matches = runGitGrep(pattern);

const failures = [];
const seen = new Map();

for (const line of matches) {
  const first = line.indexOf(":");
  const second = line.indexOf(":", first + 1);
  if (first === -1 || second === -1) continue;
  const file = line.slice(0, first);
  const lineNumber = line.slice(first + 1, second);
  const text = line.slice(second + 1);
  if (isExcluded(file)) continue;

  const found = tokensOf(text);
  if (found.length === 0) continue;

  const entry = allowByPath.get(file);
  const allowed = new Set(entry ? entry.tokens : []);
  const unexpected = found.filter((token) => !allowed.has(token.id));

  if (unexpected.length > 0) {
    failures.push({
      file,
      lineNumber,
      text: text.trim(),
      tokens: unexpected,
      reason: entry
        ? `this file may only contain ${entry.tokens.join(", ")}`
        : "not in the allowlist",
    });
    continue;
  }

  const key = `${file}\u0000${found.map((token) => token.id).join(",")}`;
  seen.set(key, (seen.get(key) ?? 0) + 1);
}

for (const entry of ALLOW) {
  if (!existsSync(entry.path)) {
    failures.push({
      file: entry.path,
      lineNumber: "-",
      text: "",
      tokens: [],
      reason: "allowlisted file no longer exists; remove the entry",
    });
    continue;
  }
  const stillMatches = [...seen.keys()].some((key) => key.startsWith(`${entry.path}\u0000`));
  if (!stillMatches) {
    failures.push({
      file: entry.path,
      lineNumber: "-",
      text: "",
      tokens: [],
      reason: "allowlisted file no longer contains its tokens; remove or update the entry",
    });
  }
}

const fileCount = runGitLsFiles().length;
const referenceCount = [...seen.values()].reduce((total, count) => total + count, 0);

if (failures.length > 0) {
  process.stderr.write("check:legacy - legacy QApp references outside the allowlist\n\n");
  for (const failure of failures) {
    const where = failure.lineNumber === "-" ? failure.file : `${failure.file}:${failure.lineNumber}`;
    process.stderr.write(`  ${where}\n`);
    if (failure.tokens.length > 0) {
      const names = failure.tokens.map((token) => `\`${token.id}\` (${token.note})`).join(", ");
      process.stderr.write(`    found:  ${names}\n`);
    }
    if (failure.text) process.stderr.write(`    line:   ${failure.text}\n`);
    process.stderr.write(`    reason: ${failure.reason}\n\n`);
  }
  process.stderr.write(
    `${failures.length} problem(s). Remove the code, or add a reasoned entry to ALLOW in\n` +
      "scripts/check-legacy-removal.mjs if the mention is correct today.\n",
  );
  process.exit(1);
}

process.stdout.write(
  `check:legacy - OK (${fileCount} tracked files scanned, ` +
    `${referenceCount} allowlisted reference(s) in ${seen.size} file/token pair(s))\n`,
);
