#!/usr/bin/env node
/**
 * Guard against a stale on-device Service Runtime bundle (ADR 039).
 *
 * `apps/mobile/assets/miniapp/service-host.js` is generated from
 * `packages/miniapp-device-host/src/entry.ts`. The mobile app ships the committed
 * file, so this check rebuilds into a temporary directory and compares bytes:
 * edit the host, run the build, commit both.
 */
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const buildScript = pathToFileURL(join(root, "scripts", "build-miniapp-device-host.mjs")).href;
const { buildDeviceHost, output } = await import(buildScript);

// Windows can refuse esbuild a write under the user's temporary directory even
// when Node itself can write there. Keep the scratch build inside the workspace,
// under the ignored `node_modules` tree, so the check behaves the same on every
// machine and in CI.
const cache = join(root, "node_modules", ".cache");
await mkdir(cache, { recursive: true });
const scratch = await mkdtemp(join(cache, "qchat-device-host-"));
const builtPath = join(scratch, "service-host.js");
try {
  await buildDeviceHost(builtPath);
  const built = await readFile(builtPath);
  let shipped;
  try {
    shipped = await readFile(output);
  } catch {
    console.error("apps/mobile/assets/miniapp/service-host.js is missing.");
    console.error("Run: node scripts/build-miniapp-device-host.mjs");
    process.exit(1);
  }
  if (!built.equals(shipped)) {
    console.error("The Mini App service-host asset is stale.");
    console.error("Run: node scripts/build-miniapp-device-host.mjs");
    process.exit(1);
  }
  console.log(`Mini App service-host asset matches the build (${built.length} bytes).`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
