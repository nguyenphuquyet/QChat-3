#!/usr/bin/env node
/**
 * Bundles the build sidecar and, optionally, the Node runtime the installer
 * ships. The sidecar is the only build path in Studio: it runs the real WeChat
 * toolchain (`wcc`/`wcsc`) through `@qchat/miniapp-wechat-runtime` and writes a
 * bundle directory plus the publishable `.zip`.
 *
 * Usage:
 *   node scripts/prepare-sidecar.mjs
 *   node scripts/prepare-sidecar.mjs --with-node   # bundle the running Node
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ideDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(ideDir, "..", "..");
const resourcesDir = path.join(ideDir, "src-tauri", "resources");
const sidecarDir = path.join(resourcesDir, "sidecar");
const nodeDir = path.join(resourcesDir, "node");
const runtimeDir = path.join(resourcesDir, "wechat-runtime");
const runtimeSource = path.join(
  repoRoot,
  "packages",
  "miniapp-wechat-runtime",
  "runtime",
);
// esbuild is a declared dev dependency, but a packaged checkout may not have
// linked it into this app yet; the repo root is a valid resolution root.
const esbuildRoots = [ideDir, repoRoot];
const entries = [
  {
    entry: path.join(ideDir, "sidecar", "build.ts"),
    outfile: path.join(sidecarDir, "build.mjs"),
  },
];

const withNode =
  process.argv.includes("--with-node") ||
  process.env.SIDECAR_BUNDLE_NODE === "1";

function fail(message) {
  console.error(`\nprepare-sidecar: ${message}\n`);
  process.exit(1);
}

function formatSize(bytes) {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function resolveFrom(request, fromDirs) {
  for (const fromDir of fromDirs) {
    try {
      const requireFrom = createRequire(path.join(fromDir, "package.json"));
      return requireFrom.resolve(request);
    } catch {
      // Try the next resolution root.
    }
  }
  return null;
}

async function bundleSidecar() {
  const esbuildEntry = resolveFrom("esbuild", esbuildRoots);
  if (!esbuildEntry) {
    fail("esbuild is not installed. Run `corepack pnpm install` first.");
  }
  const esbuild = await import(pathToFileURL(esbuildEntry).href);
  const sizes = [];
  for (const { entry, outfile } of entries) {
    if (!existsSync(entry)) fail(`the sidecar entry is missing: ${entry}`);
    const result = await esbuild.build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node20",
      sourcemap: false,
      logLevel: "warning",
      legalComments: "none",
    });
    if (result.errors.length > 0) {
      fail(`the sidecar bundle ${path.basename(outfile)} reported errors`);
    }
    if (!existsSync(outfile) || statSync(outfile).size === 0) {
      fail(`the sidecar bundle was not written to ${outfile}`);
    }
    sizes.push({ name: path.basename(outfile), bytes: statSync(outfile).size });
  }
  return sizes;
}

function copyNodeRuntime() {
  mkdirSync(nodeDir, { recursive: true });
  if (!withNode) {
    for (const name of ["node.exe", "node", "README.txt"]) {
      rmSync(path.join(nodeDir, name), { force: true });
    }
    writeFileSync(
      path.join(nodeDir, "README.txt"),
      "Run `corepack pnpm prepare:sidecar -- --with-node` to bundle a Node runtime.\n",
    );
    return null;
  }

  rmSync(path.join(nodeDir, "README.txt"), { force: true });
  const target = path.join(
    nodeDir,
    process.platform === "win32" ? "node.exe" : "node",
  );
  cpSync(process.execPath, target);
  return { path: target, version: process.version };
}

function copyRuntime() {
  if (!existsSync(runtimeSource)) {
    fail(`the pinned Base Library folder is missing: ${runtimeSource}`);
  }
  const versions = readdirSync(runtimeSource, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(path.join(runtimeSource, entry.name, "WAService.js")),
    )
    .map((entry) => entry.name);
  if (versions.length === 0) {
    fail(`the pinned Base Library is missing from ${runtimeSource}`);
  }
  rmSync(runtimeDir, { recursive: true, force: true });
  mkdirSync(runtimeDir, { recursive: true });
  for (const version of versions) {
    cpSync(path.join(runtimeSource, version), path.join(runtimeDir, version), {
      recursive: true,
    });
  }
  return { version: versions.join(", "), path: runtimeDir };
}

async function main() {
  mkdirSync(sidecarDir, { recursive: true });

  const sizes = await bundleSidecar();
  const node = copyNodeRuntime();
  const runtime = copyRuntime();

  const compiler = JSON.parse(
    readFileSync(
      path.join(repoRoot, "packages", "miniapp-wechat-runtime", "package.json"),
      "utf8",
    ),
  );
  console.log("");
  for (const { name, bytes } of sizes) {
    console.log(
      `  sidecar bundle  ${name} ${formatSize(bytes)} · compiler ${compiler.version}`,
    );
  }
  console.log(
    `  node runtime    ${node ? `${node.version} (${node.path})` : "not bundled"}`,
  );
  console.log(`  wechat runtime  ${runtime.version} (${runtime.path})`);
  console.log(`  resources       ${resourcesDir}`);
  console.log("");
}

main().catch((error) =>
  fail(error instanceof Error ? error.message : String(error)),
);
