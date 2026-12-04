#!/usr/bin/env node
/**
 * Builds the WeChat Mini Program runtime implementation inventory.
 *
 * Inputs (never edited by this script):
 *   docs/compatibility/sources/wechat_miniprogram_runtime_functions_full.md
 *   docs/compatibility/PLAN-PHASE-MAP.json
 *   docs/compatibility/wechat-inventory-overrides.json
 *
 * Outputs (generated):
 *   docs/compatibility/wechat-runtime-implementation-inventory.json
 *   docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md
 *
 * `--check` regenerates in memory and exits 1 when a tracked output drifts.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..");
const DOCS = join(ROOT, "docs", "compatibility");

export const SOURCE_FILE = join(DOCS, "sources", "wechat_miniprogram_runtime_functions_full.md");
export const PHASE_MAP_FILE = join(DOCS, "PLAN-PHASE-MAP.json");
export const OVERRIDES_FILE = join(DOCS, "wechat-inventory-overrides.json");
export const INVENTORY_FILE = join(DOCS, "wechat-runtime-implementation-inventory.json");
export const MATRIX_FILE = join(DOCS, "WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md");

export const FINAL_STATUSES = [
  "VERIFIED",
  "IMPLEMENTED",
  "PARTIAL",
  "MISSING",
  "BLOCKED",
  "UNSUPPORTED",
  "DEFERRED",
  "VERSION_DEPENDENT",
  "NOT_APPLICABLE",
];

const CLASSIFICATIONS = [
  "OFFICIAL_VERIFIED",
  "OFFICIAL_VERSION_DEPENDENT",
  "SUPPLEMENTAL_VERIFIED",
  "INTERNAL_RUNTIME_MECHANISM",
  "UNVERIFIED",
  "NOT_APPLICABLE",
];

const BLOCKER_REASONS = ["HARDWARE_REQUIRED", "EXTERNAL_SERVICE_REQUIRED", "PLATFORM_LIMITATION"];

const STATUS_RANK = Object.fromEntries(FINAL_STATUSES.map((status, index) => [status, index]));

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function normalizeName(raw) {
  return String(raw)
    .replace(/`/g, "")
    .replace(/\(\)$/, "")
    .replace(/[.\s]+$/, "")
    .trim();
}

function slug(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function inferEntryType(name, group) {
  if (group === "Lifecycle App" || group === "Lifecycle Page" || group === "Lifecycle Component") return "lifecycle";
  if (group === "Page/Component instance") return "method";
  if (name === "wx.env" || name === "wx.router") return "object";
  if (/^wx\.on[A-Z]/.test(name) || /^wx\.off[A-Z]/.test(name) || /\.on[A-Z]/.test(name) || /\.off[A-Z]/.test(name)) return "event";
  if (/\.(on|off)[A-Z]/.test(name)) return "event";
  if (/^[A-Z][A-Za-z0-9]*(\.[A-Za-z0-9_]+)*$/.test(name) && !name.startsWith("wx.") && !name.includes(".")) return "class";
  if (name.includes(".")) return "method";
  return "function";
}

/**
 * Parse the pinned source reference into one record per documented item.
 * The arithmetic is deliberately exact: the plan fixes the inventory at 928
 * entries, so a drifting parser must fail instead of silently shrinking scope.
 */
export function parseSource(text) {
  const lines = text.split(/\r?\n/);
  const records = [];
  let section = null;
  let sectionTitle = "";
  let subsection = "";
  let pendingGroup = "";

  const push = (rawName, group) => {
    const name = normalizeName(rawName);
    if (!name) return;
    records.push({
      name,
      section: section ?? "?",
      sectionTitle,
      subsection,
      group: group || subsection,
    });
  };

  for (const line of lines) {
    const sectionMatch = line.match(/^## (\d+)\.\s*(.+)$/);
    if (sectionMatch) {
      section = sectionMatch[1];
      sectionTitle = sectionMatch[2].trim();
      subsection = "";
      pendingGroup = "";
      if (section === "0") pendingGroup = "globals";
      continue;
    }
    if (section === null) continue;

    const subMatch = line.match(/^### (.+)$/);
    if (subMatch) {
      subsection = subMatch[1].trim();
      continue;
    }

    if (section === "0") {
      const lifecycle = line.match(/^-\s+Lifecycle (App|Page|Component):\s*(.+)$/);
      if (lifecycle) {
        for (const token of lifecycle[2].split(",")) push(token, `Lifecycle ${lifecycle[1]}`);
        continue;
      }
      const instance = line.match(/^-\s+Page\/Component instance:\s*(.+)$/);
      if (instance) {
        for (const token of instance[1].split(",")) push(token, "Page/Component instance");
        continue;
      }
      if (/^-\s+`/.test(line)) {
        // The prose bullet for getCurrentPages() is a second record for a name
        // already listed in the global line; it is marked NOT_APPLICABLE later.
        const token = line.match(/`([^`]+)`/);
        if (token) push(token[1], "globals");
        continue;
      }
      const tokens = [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
      for (const token of tokens) push(token, "globals");
      continue;
    }

    const bullet = line.match(/^-\s+`([^`]+)`/);
    if (bullet) push(bullet[1]);
  }

  return records;
}

function phaseFor(record, phaseMap) {
  const override = (phaseMap.subsectionOverrides || []).find(
    (item) => item.section === record.section && item.subsection === record.subsection,
  );
  if (override) return override.planPhase;
  const section = (phaseMap.sections || []).find((item) => item.section === record.section);
  if (!section) return "unknown";
  if (record.section === "0") {
    const groupPhase = phaseMap.section0Groups?.[record.group];
    if (groupPhase) return groupPhase;
  }
  return section.planPhase;
}

function groupByName(groups, name) {
  return (groups || []).find((group) => Array.isArray(group.names) && group.names.includes(name));
}

export function buildInventory() {
  const sourceText = readFileSync(SOURCE_FILE, "utf8");
  const phaseMap = readJson(PHASE_MAP_FILE);
  const overrides = readJson(OVERRIDES_FILE);
  const parsed = parseSource(sourceText);

  const seen = new Map();
  const entries = [];

  for (const [index, record] of parsed.entries()) {
    const id = `MP-${String(index + 1).padStart(4, "0")}`;
    // A name repeats harmlessly across lifecycle contexts (App onShow vs Page
    // onShow). Only the same documented item is a duplicate: same group, or a
    // namespaced API documented twice in two sections.
    const duplicateKey = `${record.name}::${record.group}`;
    const namespaced = record.name.startsWith("wx.") || record.name.includes(".");
    const seenKey = namespaced ? record.name : duplicateKey;
    const occurrence = (seen.get(seenKey) || 0) + 1;
    seen.set(seenKey, occurrence);

    const planPhase = phaseFor(record, phaseMap);
    let classification =
      overrides.classificationBySubsection?.[record.subsection] ||
      overrides.classificationByName?.[record.name] ||
      phaseMap.defaults?.classification ||
      "OFFICIAL_VERIFIED";
    let status = phaseMap.defaults?.status || "MISSING";
    let limitation = overrides.defaultLimitation || null;
    let blockerReason = null;
    let unblockCondition = null;
    let note = null;
    let files = [];
    let tests = [];

    if (occurrence > 1) {
      status = "NOT_APPLICABLE";
      classification = "NOT_APPLICABLE";
      note = "Entry nguồn trùng tên; bản ghi đầu tiên giữ trạng thái triển khai.";
      limitation = null;
    } else {
      const statusGroup = groupByName(overrides.statusGroups, record.name);
      if (statusGroup) {
        status = statusGroup.status;
        if (statusGroup.planPhase) {
          // planPhase stays from the map unless the plan itself assigns it.
        }
        blockerReason = statusGroup.blockerReason || null;
        unblockCondition = statusGroup.unblockCondition || null;
        limitation = statusGroup.note || limitation;
      }

      const implemented = groupByName(overrides.implementedGroups, record.name);
      if (implemented) {
        status = implemented.status;
        files = implemented.files || [];
        tests = implemented.tests || [];
        limitation = implemented.limitation ?? null;
        blockerReason = null;
        unblockCondition = null;
      }
    }

    if (status === "BLOCKED") {
      if (!blockerReason) throw new Error(`${record.name}: BLOCKED without blockerReason`);
      if (!BLOCKER_REASONS.includes(blockerReason)) throw new Error(`${record.name}: invalid blockerReason ${blockerReason}`);
      if (!unblockCondition) throw new Error(`${record.name}: BLOCKED without unblockCondition`);
    }
    if (!CLASSIFICATIONS.includes(classification)) throw new Error(`${record.name}: invalid classification ${classification}`);
    if (!FINAL_STATUSES.includes(status)) throw new Error(`${record.name}: invalid status ${status}`);

    entries.push({
      id,
      name: record.name,
      category: `${record.section}. ${record.sectionTitle}`,
      section: record.section,
      subsection: record.group || record.subsection,
      description: `${record.group || record.subsection || record.sectionTitle} — ${record.name}`,
      version: null,
      entryType: inferEntryType(record.name, record.group),
      planPhase,
      classification,
      status,
      occurrence,
      implementationFiles: files,
      tests,
      limitation,
      blockerReason,
      unblockCondition,
      note,
    });
  }

  const counts = Object.fromEntries(FINAL_STATUSES.map((status) => [status, 0]));
  const byPhase = {};
  const bySection = {};
  for (const entry of entries) {
    counts[entry.status] += 1;
    byPhase[entry.planPhase] = byPhase[entry.planPhase] || Object.fromEntries(FINAL_STATUSES.map((status) => [status, 0]));
    byPhase[entry.planPhase][entry.status] += 1;
    bySection[entry.category] = bySection[entry.category] || Object.fromEntries(FINAL_STATUSES.map((status) => [status, 0]));
    bySection[entry.category][entry.status] += 1;
  }

  return {
    schemaVersion: 1,
    source: "docs/compatibility/sources/wechat_miniprogram_runtime_functions_full.md",
    plan: "docs/compatibility/MASTER-PLAN.md",
    baseLibrary: phaseMap.baseLibrary || "3.18.1",
    total: entries.length,
    counts,
    byPhase,
    bySection,
    entries,
  };
}

export function buildMatrix(inventory) {
  const lines = [];
  lines.push("# WECHAT RUNTIME IMPLEMENTATION MATRIX");
  lines.push("");
  lines.push("> Generated by `scripts/build-wechat-inventory.mjs`. Do not edit by hand.");
  lines.push("");
  lines.push(`Source: \`${inventory.source}\``);
  lines.push(`Base library: ${inventory.baseLibrary} — total entries: ${inventory.total}`);
  lines.push("");
  lines.push("## Counts by status");
  lines.push("");
  lines.push("| Status | Count |");
  lines.push("| --- | --- |");
  for (const status of FINAL_STATUSES) lines.push(`| ${status} | ${inventory.counts[status]} |`);
  lines.push("");
  lines.push("## Counts by planPhase");
  lines.push("");
  const phaseNames = Object.keys(inventory.byPhase).sort((left, right) => left.localeCompare(right, "en"));
  const header = ["planPhase", "total", ...FINAL_STATUSES];
  lines.push(`| ${header.join(" | ")} |`);
  lines.push(`| ${header.map(() => "---").join(" | ")} |`);
  for (const phase of phaseNames) {
    const row = inventory.byPhase[phase];
    const total = Object.values(row).reduce((sum, value) => sum + value, 0);
    lines.push(`| ${phase} | ${total} | ${FINAL_STATUSES.map((status) => row[status]).join(" | ")} |`);
  }
  lines.push("");
  lines.push("## Entries");
  lines.push("");
  lines.push("| ID | API | planPhase | Status | Source | Implementation | Tests |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const entry of inventory.entries) {
    const files = entry.implementationFiles.length ? entry.implementationFiles.map((file) => `\`${file}\``).join("<br>") : "—";
    const tests = entry.tests.length ? entry.tests.map((file) => `\`${file}\``).join("<br>") : "—";
    lines.push(`| ${entry.id} | \`${entry.name}\` | ${entry.planPhase} | ${entry.status} | ${entry.classification} | ${files} | ${tests} |`);
  }
  lines.push("");
  return lines.join("\n");
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function run({ check = false } = {}) {
  const inventory = buildInventory();
  const matrix = buildMatrix(inventory);
  const problems = [];

  if (inventory.total !== 928) problems.push(`inventory total is ${inventory.total}, expected 928`);
  for (const entry of inventory.entries) {
    if (!entry.planPhase) problems.push(`${entry.id} (${entry.name}) has no planPhase`);
    if (entry.status === "MISSING" && entry.planPhase === "unknown") problems.push(`${entry.id} has unknown phase`);
  }
  if (problems.length) {
    throw new Error(`inventory validation failed:\n${problems.join("\n")}`);
  }

  const inventoryText = `${JSON.stringify(inventory, null, 2)}\n`;
  if (check) {
    if (!existsSync(INVENTORY_FILE)) return { ok: false, reason: `${INVENTORY_FILE} is missing` };
    if (readFileSync(INVENTORY_FILE, "utf8") !== inventoryText) return { ok: false, reason: `${INVENTORY_FILE} is stale` };
    if (!existsSync(MATRIX_FILE)) return { ok: false, reason: `${MATRIX_FILE} is missing` };
    if (readFileSync(MATRIX_FILE, "utf8").trim() !== matrix.trim()) return { ok: false, reason: `${MATRIX_FILE} is stale` };
    return { ok: true, inventory };
  }

  writeFileSync(INVENTORY_FILE, inventoryText, "utf8");
  writeFileSync(MATRIX_FILE, `${matrix}\n`, "utf8");
  return { ok: true, inventory };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const check = process.argv.includes("--check");
  const result = run({ check });
  if (!result.ok) {
    console.error(result.reason);
    process.exit(1);
  }
  if (check) console.log("wechat inventory: up to date");
  else console.log(`wechat inventory: ${result.inventory.total} entries, ${result.inventory.counts.VERIFIED} VERIFIED, ${result.inventory.counts.MISSING} MISSING`);
}

export { STATUS_RANK, CLASSIFICATIONS, BLOCKER_REASONS, slug };
