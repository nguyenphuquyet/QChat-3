import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  PACKAGE_ROOT,
  PINNED_BASE_LIBRARY_VERSION,
  readRuntimeManifest,
  repoRuntimeDir,
  sha256File,
} from "../src/index.js";

const version = PINNED_BASE_LIBRARY_VERSION;
const runtimeDir = repoRuntimeDir(version);
const iosResourceDir = path.join(
  PACKAGE_ROOT,
  "ios",
  "Sources",
  "qchat_miniapp_wechat_runtime",
  "Resources",
  "WechatRuntime",
  version,
);
const iosRoot = path.join(PACKAGE_ROOT, "ios");

const manifest = readRuntimeManifest(runtimeDir);
const runtimeNames = [
  ...(manifest?.files.map((file) => file.name) ?? []),
  "runtime-manifest.json",
].sort();

test("iOS packaged Base Library is byte-identical to runtime/2.25.3", () => {
  assert.ok(manifest, "runtime/2.25.3/runtime-manifest.json must be readable");
  assert.ok(existsSync(iosResourceDir), `${iosResourceDir} must exist`);

  for (const name of runtimeNames) {
    const canonical = path.join(runtimeDir, name);
    const packaged = path.join(iosResourceDir, name);
    assert.ok(existsSync(canonical), `${name} must exist in runtime/2.25.3`);
    assert.ok(existsSync(packaged), `${name} must exist in the iOS resources`);

    const canonicalBytes = statSync(canonical).size;
    const packagedBytes = statSync(packaged).size;
    assert.equal(
      packagedBytes,
      canonicalBytes,
      `${name} is ${packagedBytes} bytes on iOS, expected ${canonicalBytes}`,
    );
    assert.equal(
      sha256File(packaged),
      sha256File(canonical),
      `${name} differs from runtime/2.25.3; run scripts/sync-ios-runtime.mjs`,
    );
  }
});

test("iOS resources contain exactly the vendored runtime and no compiler binary", () => {
  const packaged = readdirSync(iosResourceDir).sort();
  assert.deepEqual(packaged, runtimeNames);
  assert.ok(!packaged.includes("wcc.exe"), "wcc.exe must never be packaged");
  assert.ok(!packaged.includes("wcsc.exe"), "wcsc.exe must never be packaged");
});

test("Swift package bundles the copied resources and the podspec lists the same four files", () => {
  const packageSwift = readFileSync(path.join(iosRoot, "Package.swift"), "utf8");
  assert.match(packageSwift, /name: "qchat-miniapp-wechat-runtime"/);
  assert.match(packageSwift, /\.iOS\(\.v15\)/);
  assert.match(packageSwift, /\.copy\("Resources\/WechatRuntime"\)/);
  assert.match(packageSwift, /qchat_miniapp_wechat_runtime/);

  const podspec = readFileSync(
    path.join(iosRoot, "qchat_miniapp_wechat_runtime.podspec"),
    "utf8",
  );
  for (const name of runtimeNames) {
    assert.ok(
      podspec.includes(`Resources/WechatRuntime/${version}/${name}`),
      `podspec must reference ${name}`,
    );
  }
  assert.ok(!podspec.includes("wcc.exe"));
  assert.ok(!podspec.includes("wcsc.exe"));
});

test("sync script copies the pinned runtime into the iOS target", () => {
  const script = readFileSync(
    path.join(PACKAGE_ROOT, "scripts", "sync-ios-runtime.mjs"),
    "utf8",
  );
  assert.match(script, /const version = "2\.25\.3";/);
  assert.match(script, /"qchat_miniapp_wechat_runtime"/);
  assert.match(script, /"Resources"/);
  assert.match(script, /"WechatRuntime"/);
  assert.match(script, /copyFileSync/);
});
