import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  createAppPackageFromDirectory,
  detectSourceTarget,
  verifyPackage,
} from "../src/index.js";

const keys = generateKeyPairSync("ed25519");
const PUBLIC: Record<string, KeyObject> = { "test-key": keys.publicKey };

const OPTIONS = {
  appId: "qchat.target",
  version: "1.0.0",
  name: "Target",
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
  const root = mkdtempSync(join(tmpdir(), "qchat-target-"));
  for (const [path, text] of Object.entries(files)) write(root, path, text);
  return root;
}

function miniProgram(prefix = ""): Record<string, string> {
  const base = prefix === "" ? "" : `${prefix}/`;
  return {
    [`${base}app.json`]: JSON.stringify({ pages: ["pages/index/index"] }),
    [`${base}app.js`]: "App({});",
    [`${base}pages/index/index.js`]: "Page({});",
    [`${base}pages/index/index.wxml`]: "<view>hi</view>",
  };
}

function build(root: string) {
  const result = createAppPackageFromDirectory(root, OPTIONS);
  assert.equal(result.ok, true, result.error?.message);
  const verified = verifyPackage(result.created!.bytes, {
    publicKeys: PUBLIC,
    runtimeVersion: "0.1.0",
  });
  assert.equal(verified.ok, true, verified.ok ? "" : verified.error.message);
  return verified.ok ? verified.value.files : new Map<string, Buffer>();
}

test("a native project with miniprogramRoot builds from that directory", () => {
  const root = project({
    "project.config.json": JSON.stringify({ miniprogramRoot: "miniprogram/" }),
    ...miniProgram("miniprogram"),
  });
  try {
    assert.deepEqual(
      (({ target, root: sourceRoot }) => ({ target, root: sourceRoot }))(detectSourceTarget(root)),
      { target: "native", root: "miniprogram" },
    );
    const files = build(root);
    assert.ok(files.has("pages/index/index.js"));
    assert.equal(files.has("miniprogram/pages/index/index.js"), false);
    assert.equal(files.has("project.config.json"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a UniApp project builds its generated mp-weixin output", () => {
  const root = project({
    "package.json": JSON.stringify({
      dependencies: { "@dcloudio/uni-app": "3.0.0" },
    }),
    ...miniProgram("dist/dev/mp-weixin"),
  });
  try {
    assert.equal(detectSourceTarget(root).target, "uniapp");
    assert.equal(detectSourceTarget(root).root, "dist/dev/mp-weixin");
    const files = build(root);
    assert.ok(files.has("pages/index/index.js"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a Taro project builds its generated dist output", () => {
  const root = project({
    "package.json": JSON.stringify({
      dependencies: { "@tarojs/taro": "4.0.0" },
    }),
    ...miniProgram("dist"),
  });
  try {
    assert.equal(detectSourceTarget(root).target, "taro");
    assert.equal(detectSourceTarget(root).root, "dist");
    assert.ok(build(root).has("pages/index/index.js"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a framework project without generated output fails loudly", () => {
  const root = project({
    "package.json": JSON.stringify({
      dependencies: { "@dcloudio/uni-app": "3.0.0" },
    }),
  });
  try {
    const detected = detectSourceTarget(root);
    assert.equal(detected.ok, false);
    assert.match(detected.diagnostics[0].message, /mp-weixin/);
    const result = createAppPackageFromDirectory(root, OPTIONS);
    assert.equal(result.ok, false);
    assert.equal(result.ok ? "" : result.error?.code, "COMPILER_DIAGNOSTIC");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unsupported app.json feature fails the build", () => {
  const root = project({
    ...miniProgram(),
    "app.json": JSON.stringify({
      pages: ["pages/index/index"],
      plugins: { myPlugin: { version: "1.0.0", provider: "wxid" } },
    }),
  });
  try {
    const detected = detectSourceTarget(root);
    assert.equal(detected.ok, false);
    assert.match(detected.diagnostics[0].message, /"plugins"/);
    assert.equal(createAppPackageFromDirectory(root, OPTIONS).ok, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unsafe miniprogramRoot is refused", () => {
  const root = project({
    "project.config.json": JSON.stringify({ miniprogramRoot: "../elsewhere" }),
  });
  try {
    const detected = detectSourceTarget(root);
    assert.equal(detected.ok, false);
    assert.match(detected.diagnostics[0].message, /miniprogramRoot/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
