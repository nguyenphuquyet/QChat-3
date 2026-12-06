// Copies the vendored WeChat Base Library into the iOS Swift package.
//
// SwiftPM only allows a target's resources inside that target's directory, and
// `runtime/2.25.3` lives at the package root. The iOS resource folder is
// therefore a byte-for-byte copy, refreshed by this script; it is never edited
// by hand and never recompresses or rewrites a file. `test/ios-runtime.test.ts`
// fails if the copy and the canonical runtime diverge.
//
// Usage: node scripts/sync-ios-runtime.mjs

import { copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const version = "2.25.3";
const source = path.join(packageRoot, "runtime", version);
const destination = path.join(
  packageRoot,
  "ios",
  "Sources",
  "qchat_miniapp_wechat_runtime",
  "Resources",
  "WechatRuntime",
  version,
);

const manifest = JSON.parse(
  readFileSync(path.join(source, "runtime-manifest.json"), "utf8"),
);
const names = manifest.files.map((file) => file.name);
if (!names.includes("runtime-manifest.json")) {
  names.push("runtime-manifest.json");
}

mkdirSync(destination, { recursive: true });
for (const name of names) {
  const from = path.join(source, name);
  const to = path.join(destination, name);
  copyFileSync(from, to);
  console.log(`${name}: ${statSync(to).size} bytes -> ${to}`);
}
