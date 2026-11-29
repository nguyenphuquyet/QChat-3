import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  createAppPackageFromDirectory,
  verifyPackage,
  type AppPackageResult,
  type ViewBundle,
} from "../src/index.js";

const keys = generateKeyPairSync("ed25519");
const PUBLIC: Record<string, KeyObject> = { "test-key": keys.publicKey };

const OPTIONS = {
  appId: "qchat.npm",
  version: "1.0.0",
  name: "Npm",
  minRuntimeVersion: "0.1.0",
  keyId: "test-key",
  privateKey: keys.privateKey,
};

function write(root: string, path: string, text: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "qchat-npm-"));
  for (const [path, text] of Object.entries(files)) write(root, path, text);
  return root;
}

function page(source: string): Record<string, string> {
  return {
    "app.json": JSON.stringify({ pages: ["pages/index/index"] }),
    "app.js": "App({});",
    "pages/index/index.js": source,
    "pages/index/index.wxml": "<view>hi</view>",
  };
}

function build(root: string): AppPackageResult {
  const result = createAppPackageFromDirectory(root, OPTIONS);
  assert.equal(result.ok, true, result.error?.message);
  return result;
}

function filesOf(result: AppPackageResult): Map<string, Buffer> {
  const verified = verifyPackage(result.created!.bytes, {
    publicKeys: PUBLIC,
    runtimeVersion: "0.1.0",
  });
  assert.equal(verified.ok, true, verified.ok ? "" : verified.error.message);
  if (!verified.ok) throw new Error("unreachable");
  return verified.value.files;
}

test("a bare require is copied under npm/ and rewritten", () => {
  const root = project({
    ...page('const pad = require("left-pad"); Page({ data: { value: pad("x", 3) } });'),
    "node_modules/left-pad/package.json": JSON.stringify({
      name: "left-pad",
      version: "1.3.0",
      main: "index.js",
    }),
    "node_modules/left-pad/index.js": "module.exports = function (text, width) { return text; };",
  });
  try {
    const result = build(root);
    const files = filesOf(result);
    assert.equal(
      files.get("pages/index/index.js")!.toString("utf8"),
      'const pad = require("npm/left-pad/index.js"); Page({ data: { value: pad("x", 3) } });',
    );
    assert.ok(files.has("npm/left-pad/index.js"));
    assert.ok(files.has("npm/left-pad/package.json"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a scoped package and a subpath resolve to their copied files", () => {
  const root = project({
    ...page('require("@scope/pkg"); require("@scope/pkg/extra"); Page({});'),
    "node_modules/@scope/pkg/package.json": JSON.stringify({
      name: "@scope/pkg",
      version: "1.0.0",
      main: "index.js",
    }),
    "node_modules/@scope/pkg/index.js": "module.exports = 1;",
    "node_modules/@scope/pkg/extra.js": "module.exports = 2;",
  });
  try {
    const files = filesOf(build(root));
    const source = files.get("pages/index/index.js")!.toString("utf8");
    assert.match(source, /require\("npm\/@scope\/pkg\/index\.js"\)/);
    assert.match(source, /require\("npm\/@scope\/pkg\/extra\.js"\)/);
    assert.ok(files.has("npm/@scope/pkg/extra.js"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a dependency chain is bundled recursively", () => {
  const root = project({
    ...page('require("a"); Page({});'),
    "node_modules/a/package.json": JSON.stringify({ name: "a", main: "index.js" }),
    "node_modules/a/index.js": 'module.exports = require("b");',
    "node_modules/b/package.json": JSON.stringify({ name: "b", main: "lib/b.js" }),
    "node_modules/b/lib/b.js": "module.exports = 2;",
  });
  try {
    const files = filesOf(build(root));
    assert.match(files.get("npm/a/index.js")!.toString("utf8"), /require\("npm\/b\/lib\/b\.js"\)/);
    assert.ok(files.has("npm/b/lib/b.js"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a Node built-in, a missing package and a native addon are rejected", () => {
  const cases: Array<Record<string, string>> = [
    page('require("fs"); Page({});'),
    page('require("missing-package"); Page({});'),
    {
      ...page('require("native"); Page({});'),
      "node_modules/native/package.json": JSON.stringify({ name: "native", main: "index.js" }),
      "node_modules/native/index.js": "module.exports = 1;",
      "node_modules/native/binding.gyp": "{}",
    },
  ];
  for (const files of cases) {
    const root = project(files);
    try {
      const result = createAppPackageFromDirectory(root, OPTIONS);
      assert.equal(result.ok, false);
      assert.equal(result.ok ? "" : result.error?.code, "COMPILER_DIAGNOSTIC");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("a dynamic require, a JSON require and two versions are rejected", () => {
  const dynamic = project(page("const name = 'x'; require(name); Page({});"));
  try {
    const result = createAppPackageFromDirectory(dynamic, OPTIONS);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error?.message ?? "", /dynamic require/);
  } finally {
    rmSync(dynamic, { recursive: true, force: true });
  }

  const json = project(page('require("./data.json"); Page({});'));
  try {
    const result = createAppPackageFromDirectory(json, OPTIONS);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error?.message ?? "", /JSON/);
  } finally {
    rmSync(json, { recursive: true, force: true });
  }

  const conflict = project({
    ...page('require("a"); require("b"); Page({});'),
    "node_modules/a/package.json": JSON.stringify({ name: "a", main: "index.js" }),
    "node_modules/a/index.js": 'module.exports = require("dep");',
    "node_modules/a/node_modules/dep/package.json": JSON.stringify({ name: "dep", version: "1.0.0", main: "index.js" }),
    "node_modules/a/node_modules/dep/index.js": "module.exports = 1;",
    "node_modules/b/package.json": JSON.stringify({ name: "b", main: "index.js" }),
    "node_modules/b/index.js": 'module.exports = require("dep");',
    "node_modules/b/node_modules/dep/package.json": JSON.stringify({ name: "dep", version: "2.0.0", main: "index.js" }),
    "node_modules/b/node_modules/dep/index.js": "module.exports = 2;",
  });
  try {
    const result = createAppPackageFromDirectory(conflict, OPTIONS);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error?.message ?? "", /one version/);
  } finally {
    rmSync(conflict, { recursive: true, force: true });
  }
});

test("a framework output resolves npm from the project root", () => {
  const root = project({
    "package.json": JSON.stringify({
      dependencies: { "@dcloudio/uni-app": "3.0.0" },
    }),
    "dist/dev/mp-weixin/app.json": JSON.stringify({ pages: ["pages/index/index"] }),
    "dist/dev/mp-weixin/app.js": "App({});",
    "dist/dev/mp-weixin/pages/index/index.js": 'require("dep"); Page({});',
    "dist/dev/mp-weixin/pages/index/index.wxml": "<view>hi</view>",
    "node_modules/dep/package.json": JSON.stringify({ name: "dep", main: "index.js" }),
    "node_modules/dep/index.js": "module.exports = 1;",
  });
  try {
    const files = filesOf(build(root));
    assert.match(
      files.get("pages/index/index.js")!.toString("utf8"),
      /require\("npm\/dep\/index\.js"\)/,
    );
    assert.ok(files.has("npm/dep/index.js"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a package without npm keeps the old view bundle", () => {  const root = project(page("Page({});"));
  try {
    const result = build(root);
    const verified = verifyPackage(result.created!.bytes, {
      publicKeys: PUBLIC,
      runtimeVersion: "0.1.0",
    });
    assert.equal(verified.ok, true);
    if (!verified.ok) return;
    const bundle = JSON.parse(verified.value.files.get("build/view.json")!.toString("utf8")) as ViewBundle;
    assert.deepEqual(Object.keys(bundle.pages), ["pages/index/index"]);
    assert.equal([...verified.value.files.keys()].some((path) => path.startsWith("npm/")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
