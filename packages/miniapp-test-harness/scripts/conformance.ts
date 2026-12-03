#!/usr/bin/env node
/**
 * Build and launch a Mini App source tree and print a JSON conformance report.
 *
 * Usage, from the repository root:
 *
 *   pnpm --filter @qchat/miniapp-test-harness conformance -- wx-compat-test
 *   pnpm --filter @qchat/miniapp-test-harness conformance -- <dir> --json report.json
 *
 * The exit code is 1 when the build has an error or any result is FAIL. It is
 * 0 when the only non-PASS results are UNSUPPORTED, EXPECTED_FAIL or SKIP that
 * the caller asked for; those are real observations, not a passing build.
 */

import { writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { conformanceJson, runConformance, runRuntimeConformance } from "../src/conformance.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

function argValue(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  const value = process.argv[index + 1];
  return value === undefined ? null : value;
}

const explicit = process.argv.slice(2).filter((value, index, all) => {
  if (value.startsWith("--")) return false;
  return all[index - 1] !== "--json";
})[0];

const root = resolve(explicit === undefined ? join(repoRoot, "wx-compat-test") : isAbsolute(explicit) ? explicit : join(repoRoot, explicit));
const runtimeVersion = process.env.QCHAT_RUNTIME_VERSION ?? "3.18.1";
const binary = process.argv.includes("--run");
// The Node host has no real battery or capsule; these are the values a phone
// with a 390x844 window supplies. They are recorded only in the probe's host,
// never in the runtime itself.
const host = {
  systemInfo: {
    platform: "devtools",
    model: "QChat Node host",
    system: "QChat",
    SDKVersion: runtimeVersion,
    windowWidth: 390,
    windowHeight: 844,
    screenWidth: 390,
    screenHeight: 844,
    pixelRatio: 2,
    networkType: "wifi",
  },
  menuButton: { width: 87, height: 32, top: 26, right: 368, bottom: 58, left: 281 },
  batteryInfo: { level: 100, isCharging: false },
};
const report = binary
  ? await runRuntimeConformance(root, { runtimeVersion, ...host })
  : runConformance(root, { runtimeVersion });
const json = conformanceJson(report);

const jsonPath = argValue("--json");
if (jsonPath !== null) {
  writeFileSync(resolve(jsonPath), json, "utf8");
}
process.stdout.write(json);

const failed = !report.build.ok || report.summary.FAIL > 0 || report.summary.MISSING > 0;
if (failed) process.exitCode = 1;
