/**
 * Build the WeChat runtime implementation inventory from the pinned source list.
 *
 * Source: `wechat_miniprogram_runtime_functions_full.md` (870 bullet entries plus
 * the framework globals and lifecycle names in section 0).
 *
 * The generated JSON is the single source of truth for
 * `WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md` and the phase reports. Its status is
 * a conservative baseline: an API is VERIFIED only when a test file mentions it,
 * IMPLEMENTED when runtime code mentions it, PARTIAL when only the registry
 * declares it, and MISSING otherwise. Later phases replace the baseline with
 * behavioural evidence through `docs/compatibility/wechat-runtime-overrides.json`.
 *
 * Usage:
 *   node scripts/build-wechat-inventory.mjs
 */

import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = join(root, "wechat_miniprogram_runtime_functions_full.md");
const outDir = join(root, "docs", "compatibility");
const jsonPath = join(outDir, "wechat-runtime-implementation-inventory.json");
const matrixPath = join(outDir, "WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md");
const overridesPath = join(outDir, "wechat-runtime-overrides.json");

const BASE_LIBRARY = "3.18.1";

const SOURCE_ROOTS = [
  "packages",
  "apps/mobile/lib",
  "apps/miniapp-ide/src",
  "apps/server/src",
];

const TEST_ROOTS = [
  "packages",
  "tests",
  "apps/mobile/test",
  "apps/server/test",
];

const EXCLUDED_SEGMENTS = new Set([
  "node_modules",
  ".git",
  "build",
  "dist",
  "coverage",
  ".dart_tool",
  "Pods",
  "public",
  "assets",
  "generated",
]);

const CODE_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".js", ".mjs", ".kt", ".swift", ".dart", ".c", ".h"]);
const TEST_EXTENSIONS = new Set([".ts", ".mts", ".js", ".mjs", ".dart"]);

const SECTION_0 = "0. Hàm toàn cục / framework";

/**
 * Original-plan phase for each source section.
 *
 * The original execution plan itself is not checked into this repository, so
 * the mapping is reconstructed from the order recorded in the PHASE reports and
 * the source list: PHASE 0 was the inventory (section 0), PHASE 1 the basic
 * runtime / storage / canvas / media / device / WXML surface, PHASE 2 route,
 * PHASE 3 UI, PHASE 4 network, PHASE 5 payment (policy-deferred), PHASE 6 file,
 * location and Open API. Anything that does not match a section stays
 * "không rõ" instead of guessing. `build-progress.mjs` prints this same mapping
 * so a reviewer can challenge it.
 */
const PLAN_PHASE_BY_SECTION = {
  "0.": "PHASE 0",
  "1.": "PHASE 1",
  "2.": "PHASE 2",
  "3.": "PHASE 3",
  "4.": "PHASE 4",
  "5.": "PHASE 5",
  "6.": "PHASE 1",
  "7.": "PHASE 1",
  "8.": "PHASE 1",
  "9.": "PHASE 6",
  "10.": "PHASE 6",
  "11.": "PHASE 1",
  "12.": "PHASE 1",
};

function planPhaseFor(category) {
  const prefix = /^(\d+)\./.exec(category ?? "")?.[1];
  return prefix ? PLAN_PHASE_BY_SECTION[`${prefix}.`] ?? "không rõ" : "không rõ";
}

function normalisePath(value) {
  return value.split(sep).join("/");
}

async function walk(absolute, roots) {
  const results = [];
  async function visit(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (EXCLUDED_SEGMENTS.has(entry.name)) continue;
        await visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = entry.name.slice(entry.name.lastIndexOf("."));
      if (!roots.extensions.has(extension)) continue;
      results.push(full);
    }
  }
  await visit(absolute);
  return results;
}

function sourceDescription(rest) {
  return rest.replace(/^[\s:—-]+/, "").trim();
}

/**
 * Parse the markdown source. Every bullet is one entry; section 0's inline
 * globals, lifecycle lists and instance methods are entries too.
 */
function parseSource(text) {
  const entries = [];
  let category = "";
  let subsection = "";

  const push = (name, rest, entryType, classification) => {
    const clean = name.trim().replace(/^`|`$/g, "").replace(/\.$/, "").trim();
    if (clean.length === 0) return;
    entries.push({
      name: clean,
      category,
      subsection,
      description: sourceDescription(rest ?? ""),
      entryType,
      sourceClassification: classification,
    });
  };

  const classify = (name) => {
    if (category.startsWith("5.")) return "OFFICIAL_VERIFIED";
    if (subsection.includes("bổ sung") || text.includes("*(bổ sung)*")) return "UNVERIFIED";
    if (!name.startsWith("wx.") && !name.includes(".")) return "INTERNAL_RUNTIME_MECHANISM";
    return "OFFICIAL_VERIFIED";
  };

  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const heading2 = /^## (.+)$/.exec(line);
    if (heading2) {
      category = heading2[1].trim();
      subsection = "";
      continue;
    }
    const heading3 = /^### (.+)$/.exec(line);
    if (heading3) {
      subsection = heading3[1].trim();
      continue;
    }
    const bullet = /^- `([^`]+)`(.*)$/.exec(line);
    if (bullet) {
      const name = bullet[1];
      push(name, bullet[2], name.startsWith("wx.") ? "wx-api" : name.includes(".") ? "class-method" : "framework-global", classify(name));
      continue;
    }
    if (line.includes("`App` `Page`")) {
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        const token = match[1];
        push(token, "", "framework-global", "INTERNAL_RUNTIME_MECHANISM");
      }
      continue;
    }
    const lifecycle = /^- Lifecycle (App|Page|Component): (.+)$/.exec(line);
    if (lifecycle) {
      for (const name of lifecycle[2].split(",")) {
        push(name, lifecycle[0], "lifecycle", "INTERNAL_RUNTIME_MECHANISM");
      }
      continue;
    }
    const instance = /^- Page\/Component instance: (.+)$/.exec(line);
    if (instance) {
      for (const name of instance[1].split(",")) {
        push(name, instance[0], "instance-method", "INTERNAL_RUNTIME_MECHANISM");
      }
    }
  }
  return entries;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matches(fileText, entry) {
  if (fileText.includes(entry.name)) return true;
  if (!entry.name.includes(".")) return false;
  const dot = entry.name.indexOf(".");
  const owner = entry.name.slice(0, dot);
  const member = entry.name.slice(dot + 1);
  if (entry.name.startsWith("wx.")) return false;
  const ownerPattern = new RegExp(`\\b${escapeRegExp(owner)}\\b`);
  const memberPattern = new RegExp(`\\b${escapeRegExp(member)}\\b`);
  return ownerPattern.test(fileText) && memberPattern.test(fileText);
}

function isRegistryFile(path) {
  return (
    path.endsWith("packages/miniapp-contracts/src/apis.ts") ||
    path.endsWith("packages/miniapp-contracts/src/components.ts") ||
    path.endsWith("packages/miniapp-contracts/src/permissions.ts")
  );
}

function slug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function main() {
  if (!existsSync(sourcePath)) {
    throw new Error(`Inventory source not found: ${sourcePath}`);
  }
  const text = await readFile(sourcePath, "utf8");
  const parsed = parseSource(text);

  const sourceFiles = (
    await Promise.all(SOURCE_ROOTS.map((rootPath) => walk(join(root, rootPath), { extensions: CODE_EXTENSIONS })))
  ).flat();
  const testFiles = (
    await Promise.all(TEST_ROOTS.map((rootPath) => walk(join(root, rootPath), { extensions: TEST_EXTENSIONS })))
  ).flat().filter((path) => /(^|[\\/])(test|tests|__tests__)([\\/]|$)/.test(path));

  const sourceCache = new Map();
  for (const path of sourceFiles) {
    try {
      sourceCache.set(path, await readFile(path, "utf8"));
    } catch {
      // A file removed or unreadable during the scan is not evidence.
    }
  }
  const testCache = new Map();
  for (const path of testFiles) {
    try {
      testCache.set(path, await readFile(path, "utf8"));
    } catch {
      // Ignore unreadable tests.
    }
  }

  const overrides = existsSync(overridesPath)
    ? JSON.parse(await readFile(overridesPath, "utf8"))
    : {};

  const entries = parsed.map((entry, index) => {
    const implementationMatches = [];
    const registryMatches = [];
    for (const [path, contents] of sourceCache) {
      if (!matches(contents, entry)) continue;
      const rel = normalisePath(relative(root, path));
      if (isRegistryFile(rel)) registryMatches.push(rel);
      else implementationMatches.push(rel);
    }
    const relatedTests = [];
    for (const [path, contents] of testCache) {
      if (matches(contents, entry)) relatedTests.push(normalisePath(relative(root, path)));
    }
    implementationMatches.sort();
    registryMatches.sort();
    relatedTests.sort();

    const deferred = entry.category.startsWith("5.");
    const override = overrides[entry.name] ?? {};
    let status = "MISSING";
    let blocker = "No implementation found in the audited JS, Dart, Kotlin or Swift sources.";
    let limitations = "";

    if (deferred) {
      status = "DEFERRED";
      blocker = "";
      limitations = "Payment is deliberately deferred by the project owner (execution plan §6).";
    } else if (implementationMatches.length > 0) {
      status = relatedTests.length > 0 ? "VERIFIED" : "IMPLEMENTED";
      blocker = "";
      if (status === "IMPLEMENTED") {
        limitations = "Runtime code exists; no behavioural test names this API yet.";
      }
    } else if (registryMatches.length > 0) {
      status = "PARTIAL";
      blocker = "Declared in the API registry but no runtime operation was found.";
      limitations = "Declaration/registry only.";
    }

    const finalStatus = override.status ?? status;
    const finalBlocker = override.blocker ?? blocker;
    const finalLimitations = override.limitations ?? limitations;
    const finalFiles = override.implementationFiles ?? [...new Set([...implementationMatches, ...registryMatches])];
    const finalTests = override.testFiles ?? relatedTests;

    return {
      id: `${entry.name.startsWith("wx.") ? "WXAPI" : "RUNTIME"}-${String(index + 1).padStart(4, "0")}`,
      name: entry.name,
      category: entry.category,
      subsection: entry.subsection,
      planPhase: planPhaseFor(entry.category),
      description: entry.description,
      version: override.version ?? null,
      entryType: entry.entryType,
      sourceClassification: override.sourceClassification ?? entry.sourceClassification,
      status: finalStatus,
      implementationFiles: finalFiles,
      testFiles: finalTests,
      limitations: finalLimitations,
      blocker: finalBlocker,
    };
  });

  entries.sort((a, b) => {
    const categoryCompare = a.category.localeCompare(b.category, "en", { numeric: true });
    if (categoryCompare !== 0) return categoryCompare;
    return a.id.localeCompare(b.id);
  });

  const counts = {};
  for (const entry of entries) counts[entry.status] = (counts[entry.status] ?? 0) + 1;

  const inventory = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: {
      file: "wechat_miniprogram_runtime_functions_full.md",
      url: "https://developers.weixin.qq.com/miniprogram/dev/api/",
      entryCount: entries.length,
      note: "Supplemental entries are marked UNVERIFIED; framework globals and lifecycle names are internal runtime mechanisms.",
    },
    baseLibrary: {
      version: BASE_LIBRARY,
      basis: "ADR 005 pins WeChat base library v3.18.1 (2026-11-17).",
    },
    statuses: [
      "VERIFIED",
      "IMPLEMENTED",
      "PARTIAL",
      "MISSING",
      "BLOCKED",
      "UNSUPPORTED",
      "VERSION_DEPENDENT",
      "NOT_APPLICABLE",
      "DEFERRED",
    ],
    counts,
    entries,
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(jsonPath, `${JSON.stringify(inventory, null, 2)}\n`, "utf8");

  const lines = [];
  lines.push("# WeChat runtime — implementation matrix");
  lines.push("");
  lines.push("Generated from `wechat-runtime-implementation-inventory.json` by");
  lines.push("`node scripts/build-wechat-inventory.mjs`. Do not edit the tables by hand.");
  lines.push("");
  lines.push(`Pinned base library: **v${BASE_LIBRARY}** (ADR 005).`);
  lines.push("");
  lines.push("| Status | Entries |");
  lines.push("| --- | ---: |");
  for (const status of inventory.statuses) {
    lines.push(`| ${status} | ${counts[status] ?? 0} |`);
  }
  lines.push(`| **Total** | **${entries.length}** |`);
  lines.push("");
  lines.push("A `VERIFIED` row means a behavioural test mentions the name, not that device hardware");
  lines.push("was exercised. `BLOCKED` marks an environmental dependency; `DEFERRED` is policy.");
  lines.push("");

  let currentCategory = "";
  for (const entry of entries) {
    if (entry.category !== currentCategory) {
      currentCategory = entry.category;
      lines.push(`## ${currentCategory}`);
      lines.push("");
      lines.push("| ID | Name | Subsection | Source | Status | Implementation | Tests |");
      lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    }
    const impl = entry.implementationFiles.length > 0 ? entry.implementationFiles.map((path) => `\`${path}\``).join("<br>") : "—";
    const tests = entry.testFiles.length > 0 ? entry.testFiles.map((path) => `\`${path}\``).join("<br>") : "—";
    lines.push(
      `| ${entry.id} | \`${entry.name}\` | ${entry.subsection || "—"} | ${entry.sourceClassification} | ${entry.status} | ${impl} | ${tests} |`,
    );
  }

  await writeFile(matrixPath, `${lines.join("\n")}\n`, "utf8");

  console.log(`Parsed ${entries.length} entries from ${normalisePath(relative(root, sourcePath))}`);
  console.log(`Wrote ${normalisePath(relative(root, jsonPath))}`);
  console.log(`Wrote ${normalisePath(relative(root, matrixPath))}`);
  console.log(JSON.stringify(counts, null, 2));
}

await main();
