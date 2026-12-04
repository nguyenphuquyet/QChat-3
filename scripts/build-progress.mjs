#!/usr/bin/env node
/**
 * Builds docs/compatibility/PROGRESS.md.
 *
 * Sections A (overview) and D (remaining blockers) are generated from the
 * inventory JSON. Sections B (slice log) and C (open project decisions) are
 * hand-written and preserved across runs.
 *
 * `--check` exits 1 when the generated sections drift from the JSON.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FINAL_STATUSES } from "./build-wechat-inventory.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const PROGRESS_FILE = join(ROOT, "docs", "compatibility", "PROGRESS.md");
const INVENTORY_FILE = join(ROOT, "docs", "compatibility", "wechat-runtime-implementation-inventory.json");

const A_START = "<!-- GENERATED:A:START -->";
const A_END = "<!-- GENERATED:A:END -->";
const D_START = "<!-- GENERATED:D:START -->";
const D_END = "<!-- GENERATED:D:END -->";

function git(args) {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

function phaseSort(left, right) {
  const order = (value) => {
    const match = String(value).match(/(\d+)/);
    return match ? Number(match[1]) : 99;
  };
  return order(left) - order(right) || String(left).localeCompare(String(right), "en");
}

export function buildOverview(inventory) {
  const lines = [];
  const date = new Date().toISOString().slice(0, 10);
  const commit = git(["rev-parse", "--short", "HEAD"]) || "không rõ";
  lines.push(`Generated: ${date} — commit ${commit}`);
  lines.push("");
  lines.push("### Theo trạng thái");
  lines.push("");
  lines.push("| Trạng thái | Số lượng |");
  lines.push("| --- | --- |");
  for (const status of FINAL_STATUSES) lines.push(`| ${status} | ${inventory.counts[status]} |`);
  lines.push(`| **Tổng** | **${inventory.total}** |`);
  lines.push("");
  lines.push("### Theo section");
  lines.push("");
  lines.push(`| Section | Tổng | ${FINAL_STATUSES.join(" | ")} |`);
  lines.push(`| --- | --- | ${FINAL_STATUSES.map(() => "---").join(" | ")} |`);
  for (const section of Object.keys(inventory.bySection).sort(phaseSort)) {
    const row = inventory.bySection[section];
    const total = Object.values(row).reduce((sum, value) => sum + value, 0);
    lines.push(`| ${section} | ${total} | ${FINAL_STATUSES.map((status) => row[status]).join(" | ")} |`);
  }
  lines.push("");
  lines.push("### Theo planPhase");
  lines.push("");
  lines.push(`| planPhase | Tổng | ${FINAL_STATUSES.join(" | ")} |`);
  lines.push(`| --- | --- | ${FINAL_STATUSES.map(() => "---").join(" | ")} |`);
  for (const phase of Object.keys(inventory.byPhase).sort(phaseSort)) {
    const row = inventory.byPhase[phase];
    const total = Object.values(row).reduce((sum, value) => sum + value, 0);
    lines.push(`| ${phase} | ${total} | ${FINAL_STATUSES.map((status) => row[status]).join(" | ")} |`);
  }
  lines.push("");
  lines.push("### Entry chưa có trạng thái cuối (`MISSING`) theo planPhase");
  lines.push("");
  const missingByPhase = {};
  for (const entry of inventory.entries) {
    if (entry.status !== "MISSING") continue;
    (missingByPhase[entry.planPhase] = missingByPhase[entry.planPhase] || []).push(entry.name);
  }
  for (const phase of Object.keys(missingByPhase).sort(phaseSort)) {
    const names = missingByPhase[phase];
    lines.push(`<details><summary>${phase}: ${names.length} MISSING</summary>`);
    lines.push("");
    lines.push(names.map((name) => `- \`${name}\``).join("\n"));
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }
  return lines.join("\n");
}

export function buildBlockers(inventory) {
  const blocked = inventory.entries.filter((entry) => entry.status === "BLOCKED" || entry.status === "UNSUPPORTED");
  const lines = [];
  if (blocked.length === 0) {
    lines.push("Không có entry `BLOCKED` hoặc `UNSUPPORTED`.");
    return lines.join("\n");
  }
  lines.push("| API | Trạng thái | Lý do | Điều kiện gỡ |");
  lines.push("| --- | --- | --- | --- |");
  for (const entry of blocked) {
    lines.push(`| \`${entry.name}\` | ${entry.status} | ${entry.blockerReason || "—"} | ${entry.unblockCondition || "—"} |`);
  }
  return lines.join("\n");
}

function defaultHandwritten() {
  return {
    b: [
      "| Ngày | Commit | Slice | planPhase | Chuyển trạng thái | Test đã chạy | Limitation |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| 2026-12-04 | không rõ | Baseline: tạo inventory 928 entry, MATRIX, PLAN-PHASE-MAP, PROGRESS | PHASE 0 | MISSING → MISSING (baseline) | chưa chạy | Baseline trung thực; phần lớn entry còn MISSING |",
      "| 2026-12-04 | không rõ | Áp dụng mặc định mục 9 (Skyline BLOCKED, cross-mini-program/account UNSUPPORTED, share WeChat-exclusive DEFERRED) | PHASE 0 | mới phân loại | chưa chạy | Không có fake success; host trả API_UNSUPPORTED |",
    ].join("\n"),
    c: [
      "- Không có quyết định nào đang chờ. Các mặc định ở mục 9 của `MASTER-PLAN.md` đang được áp dụng.",
    ].join("\n"),
  };
}

export function splitProgress(text) {
  const aStart = text.indexOf(A_START);
  const aEnd = text.indexOf(A_END);
  const dStart = text.indexOf(D_START);
  const dEnd = text.indexOf(D_END);
  if (aStart < 0 || aEnd < 0 || dStart < 0 || dEnd < 0) return null;

  const betweenA = text.slice(aStart + A_START.length, aEnd);
  const betweenD = text.slice(dStart + D_START.length, dEnd);
  const bSection = text.match(/## B\. Nhật ký slice\s*\n([\s\S]*?)\n## C\./);
  const cSection = text.match(/## C\. Quyết định đang chờ chủ dự án\s*\n([\s\S]*?)\n## D\./);
  return {
    a: betweenA,
    d: betweenD,
    b: bSection ? bSection[1].trim() : null,
    c: cSection ? cSection[1].trim() : null,
  };
}

export function renderProgress(inventory, previousSections) {
  const handwritten = defaultHandwritten();
  const b = previousSections?.b?.trim() ? previousSections.b.trim() : handwritten.b;
  const c = previousSections?.c?.trim() ? previousSections.c.trim() : handwritten.c;

  return [
    "# WECHAT MINI PROGRAM RUNTIME — PROGRESS",
    "",
    "> Phần A và D do `scripts/build-progress.mjs` sinh từ inventory JSON. Không sửa tay.",
    "> Phần B và C do người/agent ghi và được giữ nguyên khi chạy lại.",
    "",
    "## A. Tổng quan",
    "",
    A_START,
    buildOverview(inventory),
    A_END,
    "",
    "## B. Nhật ký slice",
    "",
    b,
    "",
    "## C. Quyết định đang chờ chủ dự án",
    "",
    c,
    "",
    "## D. Blocker còn lại",
    "",
    D_START,
    buildBlockers(inventory),
    D_END,
    "",
  ].join("\n");
}

function readInventory() {
  if (!existsSync(INVENTORY_FILE)) throw new Error("run scripts/build-wechat-inventory.mjs first");
  return JSON.parse(readFileSync(INVENTORY_FILE, "utf8"));
}

function normalizeGenerated(text) {
  // The "Generated: <date> — commit <sha>" header is expected to change; the
  // counts below it are what must match.
  return String(text)
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("Generated:"))
    .join("\n")
    .trim();
}

export function run({ check = false } = {}) {
  const inventory = readInventory();
  const existing = existsSync(PROGRESS_FILE) ? readFileSync(PROGRESS_FILE, "utf8") : "";
  const sections = splitProgress(existing);
  const next = renderProgress(inventory, sections);

  if (check) {
    if (!existing) return { ok: false, reason: `${PROGRESS_FILE} is missing` };
    if (!sections) return { ok: false, reason: `${PROGRESS_FILE} has no generated markers` };
    if (normalizeGenerated(sections.a) !== normalizeGenerated(buildOverview(inventory))) {
      return { ok: false, reason: `${PROGRESS_FILE} section A is stale; run scripts/build-progress.mjs` };
    }
    if (normalizeGenerated(sections.d) !== normalizeGenerated(buildBlockers(inventory))) {
      return { ok: false, reason: `${PROGRESS_FILE} section D is stale; run scripts/build-progress.mjs` };
    }
    return { ok: true };
  }

  writeFileSync(PROGRESS_FILE, next, "utf8");
  return { ok: true };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const check = process.argv.includes("--check");
  const result = run({ check });
  if (!result.ok) {
    console.error(result.reason);
    process.exit(1);
  }
  console.log(check ? "progress: up to date" : "progress: written");
}
