/**
 * Generate section A of `docs/compatibility/PROGRESS.md`.
 *
 * Section A is the only generated part of the progress log; sections B (slice
 * log), C (pending decisions) and D (blockers) are written by hand and must stay
 * untouched. The generator rewrites everything between the two markers:
 *
 *   <!-- PROGRESS:BEGIN -->
 *   ...
 *   <!-- PROGRESS:END -->
 *
 * Usage:
 *   node scripts/build-progress.mjs           # rewrite section A
 *   node scripts/build-progress.mjs --check   # fail when section A is stale
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inventoryPath = join(root, "docs", "compatibility", "wechat-runtime-implementation-inventory.json");
const progressPath = join(root, "docs", "compatibility", "PROGRESS.md");

const BEGIN = "<!-- PROGRESS:BEGIN -->";
const END = "<!-- PROGRESS:END -->";

// Kept in sync with `PLAN_PHASE_BY_SECTION` in build-wechat-inventory.mjs. The
// original plan document is not in the repository, so the table is restated here
// to make the reconstruction auditable from the generated page alone.
const PHASE_ORDER = ["PHASE 0", "PHASE 1", "PHASE 2", "PHASE 3", "PHASE 4", "PHASE 5", "PHASE 6"];
const PHASE_SECTIONS = {
  "PHASE 0": "0.",
  "PHASE 1": "1. 6. 7. 8. 11. 12.",
  "PHASE 2": "2.",
  "PHASE 3": "3.",
  "PHASE 4": "4.",
  "PHASE 5": "5.",
  "PHASE 6": "9. 10.",
};

function commitHash() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "không rõ";
  }
}

function sectionKey(category) {
  const match = /^(\d+)\./.exec(category ?? "");
  return match ? `${match[1]}.` : "khác";
}

function sectionLabel(category) {
  const match = /^(\d+)\./.exec(category ?? "");
  return match ? category : category || "khác";
}

function countBy(entries, key) {
  const map = new Map();
  for (const entry of entries) {
    const value = key(entry);
    map.set(value, (map.get(value) ?? 0) + 1);
  }
  return map;
}

function statusLine(statuses, counts, status) {
  return counts.get(status) ?? 0;
}

function buildBlock(inventory, commit) {
  const statuses = inventory.statuses ?? [];
  const entries = inventory.entries ?? [];
  const counts = countBy(entries, (entry) => entry.status);
  const orderedStatuses = [...statuses].sort((a, b) => {
    const ai = statuses.indexOf(a);
    const bi = statuses.indexOf(b);
    return ai - bi;
  });
  const generatedDate = (inventory.generatedAt ?? "").slice(0, 10) || "không rõ";

  const lines = [];
  lines.push(BEGIN);
  lines.push("");
  lines.push("## A. Tổng quan (tự sinh)");
  lines.push("");
  lines.push("Phần này do `node scripts/build-progress.mjs` sinh từ");
  lines.push("`docs/compatibility/wechat-runtime-implementation-inventory.json`.");
  lines.push("Không sửa tay.");
  lines.push("");
  lines.push("| Mục | Giá trị |");
  lines.push("| --- | --- |");
  lines.push(`| Ngày sinh inventory | ${generatedDate} |`);
  lines.push(`| Commit | \`${commit}\` |`);
  lines.push(`| Base library | v${inventory.baseLibrary?.version ?? "không rõ"} |`);
  lines.push(`| Nguồn | \`${inventory.source?.file ?? "không rõ"}\` (${inventory.source?.entryCount ?? entries.length} entry) |`);
  lines.push(`| Tổng entry | ${entries.length} |`);
  lines.push("");

  lines.push("### Theo trạng thái");
  lines.push("");
  lines.push("| Trạng thái | Số lượng |");
  lines.push("| --- | ---: |");
  for (const status of orderedStatuses) {
    lines.push(`| ${status} | ${statusLine(statuses, counts, status)} |`);
  }
  lines.push(`| **Tổng** | **${entries.length}** |`);
  lines.push("");

  lines.push("### Theo phase của kế hoạch gốc");
  lines.push("");
  lines.push("| planPhase | Section nguồn | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | DEFERRED | UNSUPPORTED | Khác |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  const phaseEntries = new Map();
  for (const entry of entries) {
    const phase = entry.planPhase ?? "không rõ";
    if (!phaseEntries.has(phase)) phaseEntries.set(phase, []);
    phaseEntries.get(phase).push(entry);
  }
  const phaseOrder = [...PHASE_ORDER.filter((phase) => phaseEntries.has(phase))];
  if (phaseEntries.has("không rõ")) phaseOrder.push("không rõ");
  for (const phase of phaseOrder) {
    const rows = phaseEntries.get(phase);
    const phaseCounts = countBy(rows, (entry) => entry.status);
    const known = ["VERIFIED", "IMPLEMENTED", "PARTIAL", "MISSING", "BLOCKED", "DEFERRED", "UNSUPPORTED"];
    const other = rows.length - known.reduce((sum, status) => sum + (phaseCounts.get(status) ?? 0), 0);
    lines.push(
      `| ${phase} | ${PHASE_SECTIONS[phase] ?? "không rõ"} | ${rows.length} | ${statusLine(statuses, phaseCounts, "VERIFIED")} | ${statusLine(statuses, phaseCounts, "IMPLEMENTED")} | ${statusLine(statuses, phaseCounts, "PARTIAL")} | ${statusLine(statuses, phaseCounts, "MISSING")} | ${statusLine(statuses, phaseCounts, "BLOCKED")} | ${statusLine(statuses, phaseCounts, "DEFERRED")} | ${statusLine(statuses, phaseCounts, "UNSUPPORTED")} | ${other} |`,
    );
  }
  lines.push("");
  lines.push("Phase được suy ra từ section nguồn. Kế hoạch gốc không có trong repo,");
  lines.push("nên bảng ánh xạ ở trên là bản tái dựng từ thứ tự trong các PHASE report:");
  lines.push("PHASE 0 = section 0; PHASE 1 = section 1, 6, 7, 8, 11, 12; PHASE 2 = section 2;");
  lines.push("PHASE 3 = section 3; PHASE 4 = section 4; PHASE 5 = section 5; PHASE 6 = section 9, 10.");
  lines.push("Entry không khớp section nào ghi `không rõ`.");
  lines.push("");

  lines.push("### Theo section");
  lines.push("");
  lines.push("| Section | planPhase | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | DEFERRED | UNSUPPORTED | Khác |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  const sections = new Map();
  for (const entry of entries) {
    const key = sectionKey(entry.category);
    if (!sections.has(key)) sections.set(key, { label: sectionLabel(entry.category), entries: [] });
    sections.get(key).entries.push(entry);
  }
  const sectionOrder = [...sections.keys()].sort((a, b) => {
    if (a === "khác") return 1;
    if (b === "khác") return -1;
    return Number.parseInt(a, 10) - Number.parseInt(b, 10);
  });
  for (const key of sectionOrder) {
    const group = sections.get(key);
    const sectionCounts = countBy(group.entries, (entry) => entry.status);
    const phases = [...new Set(group.entries.map((entry) => entry.planPhase ?? "không rõ"))];
    const known = ["VERIFIED", "IMPLEMENTED", "PARTIAL", "MISSING", "BLOCKED", "DEFERRED", "UNSUPPORTED"];
    const other = group.entries.length - known.reduce((sum, status) => sum + (sectionCounts.get(status) ?? 0), 0);
    lines.push(
      `| ${group.label} | ${phases.join(", ")} | ${group.entries.length} | ${statusLine(statuses, sectionCounts, "VERIFIED")} | ${statusLine(statuses, sectionCounts, "IMPLEMENTED")} | ${statusLine(statuses, sectionCounts, "PARTIAL")} | ${statusLine(statuses, sectionCounts, "MISSING")} | ${statusLine(statuses, sectionCounts, "BLOCKED")} | ${statusLine(statuses, sectionCounts, "DEFERRED")} | ${statusLine(statuses, sectionCounts, "UNSUPPORTED")} | ${other} |`,
    );
  }
  lines.push("");
  lines.push(END);
  return lines.join("\n");
}

async function main() {
  const check = process.argv.includes("--check");
  if (!existsSync(inventoryPath)) {
    throw new Error(`Inventory not found: ${inventoryPath}. Run node scripts/build-wechat-inventory.mjs first.`);
  }
  if (!existsSync(progressPath)) {
    throw new Error(`Progress log not found: ${progressPath}`);
  }
  const inventory = JSON.parse(await readFile(inventoryPath, "utf8"));
  const progress = await readFile(progressPath, "utf8");
  const start = progress.indexOf(BEGIN);
  const end = progress.indexOf(END);
  if (start < 0 || end < 0 || end < start) {
    throw new Error(`PROGRESS.md must contain ${BEGIN} and ${END} markers in that order.`);
  }
  const block = buildBlock(inventory, commitHash());
  const next = `${progress.slice(0, start)}${block}${progress.slice(end + END.length)}`;

  if (check) {
    if (next !== progress) {
      console.error("PROGRESS.md section A is stale. Run node scripts/build-progress.mjs.");
      process.exitCode = 1;
      return;
    }
    console.log("PROGRESS.md section A matches the inventory.");
    return;
  }

  await writeFile(progressPath, next, "utf8");
  console.log(`Wrote ${progressPath}`);
}

await main();
