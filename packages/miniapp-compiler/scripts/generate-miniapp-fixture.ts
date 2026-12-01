/**
 * Generate the committed `.qxpkg` fixtures the Flutter verifier tests read.
 *
 * Packages are unsigned (ADR 042), so the archives are deterministic: running
 * this script twice must not change a byte, and a diff means the package format
 * or the compiler changed.
 *
 *   pnpm --filter @qchat/miniapp-compiler fixture:miniapp
 */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createAppPackage } from "../src/index.js";

const SOURCES: Record<string, string> = {
  "app.json": JSON.stringify({
    pages: ["pages/index/index"],
    qxColorScheme: "light",
    window: { navigationBarTitleText: "Fixture" },
  }),
  "app.js": "App({});",
  "app.wxss": ".page{color:#1f2937}",
  "pages/index/index.wxml": '<view class="page">{{title}}</view>',
  "pages/index/index.wxss": ".page{padding:16rpx}",
  "pages/index/index.js": "Page({data:{title:'Fixture'}});",
  "pages/index/index.json": '{"navigationBarTitleText":"Fixture"}',
};

/**
 * A package with a subpackage exercises the merged route table and the
 * `subPackages` field on the manifest.
 */
const SUBPACKAGE_SOURCES: Record<string, string> = {
  ...SOURCES,
  "app.json": JSON.stringify({
    pages: ["pages/index/index"],
    subPackages: [{ root: "packageA", pages: ["pages/cat"] }],
    qxColorScheme: "light",
    window: { navigationBarTitleText: "Fixture" },
  }),
  "packageA/pages/cat.js": "Page({data:{name:'Cat'}});",
  "packageA/pages/cat.wxml": '<view class="cat">{{name}}</view>',
};

/**
 * `fixture-1.0.0-alt` is a second valid package for the same version with
 * different content: the installer must refuse it instead of overwriting the
 * version that is already installed.
 */
type Fixture = {
  file: string;
  version: string;
  sources: Record<string, string>;
};

const FIXTURES: readonly Fixture[] = [
  { file: "fixture-1.0.0", version: "1.0.0", sources: SOURCES },
  { file: "fixture-1.1.0", version: "1.1.0", sources: SOURCES },
  { file: "fixture-1.2.0", version: "1.2.0", sources: SOURCES },
  {
    file: "fixture-1.0.0-alt",
    version: "1.0.0",
    sources: {
      ...SOURCES,
      "app.js": "App({alternative: true});",
    },
  },
  {
    file: "fixture-subpackages",
    version: "2.0.0",
    sources: SUBPACKAGE_SOURCES,
  },
];

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const outDir = join(repoRoot, "apps", "mobile", "test", "fixtures", "miniapp");

mkdirSync(outDir, { recursive: true });

for (const { file, version, sources } of FIXTURES) {
  const result = createAppPackage(
    (path) => (Object.hasOwn(sources, path) ? sources[path] : null),
    {
      appId: "qchat.fixture",
      version,
      name: "Fixture",
      minRuntimeVersion: "0.1.0",
    },
  );
  if (!result.ok || !result.created) {
    throw new Error(
      `fixture ${file}: ${result.error?.message ?? "no package"}`,
    );
  }
  const target = join(outDir, `${file}.qxpkg`);
  writeFileSync(target, result.created.bytes);
  console.log(
    `${target} ${result.created.bytes.length} bytes sha256=${createHash(
      "sha256",
    )
      .update(result.created.bytes)
      .digest("hex")}`,
  );
}
