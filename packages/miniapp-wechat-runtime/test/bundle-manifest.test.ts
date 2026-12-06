import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  BUNDLE_FORMAT,
  BUNDLE_FORMAT_VERSION,
  BundleManifestError,
  checkBundle,
  parseBundleManifest,
  verifyBundleManifest,
  writeBundleArchive,
  type BundleManifest,
} from "../src/index.js";

function digest(bytes: Buffer) {
  return {
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function fixture() {
  const files: Record<string, Buffer> = {
    "app-config.json": Buffer.from('{"pages":["pages/index/index"]}'),
    "app-service.js": Buffer.from("App({});"),
    "app.wxml.js": Buffer.from("$gwx();"),
    "pages/index/index.wxss.js": Buffer.from("window.__wxAppCode__={};"),
  };
  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt: "2026-01-01T00:00:00.000Z",
    appId: "com.example.hello",
    name: "Hello",
    version: "1.0.0",
    entryPage: "pages/index/index",
    pages: ["pages/index/index"],
    components: [],
    wxs: [],
    baseLibrary: {
      version: "2.25.3",
      updateTime: "2022.8.17 12:46:00",
      service: { name: "WAService.js", ...digest(Buffer.from("service")) },
      webview: { name: "WAWebview.js", ...digest(Buffer.from("webview")) },
    },
    toolchain: {
      devToolsRoot: "C:/DevTools",
      wcc: { name: "wcc.exe", ...digest(Buffer.from("wcc")) },
      wcsc: { name: "wcsc.exe", ...digest(Buffer.from("wcsc")) },
      wxssVersion: "v0.4me_20200724_db",
    },
    artifacts: Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [name, digest(bytes)]),
    ),
  };
  return { files, manifest };
}

test("parses the published bundle manifest", () => {
  const { manifest } = fixture();
  assert.deepEqual(parseBundleManifest(manifest), manifest);
});

test("rejects a manifest with another format version", () => {
  const { manifest } = fixture();
  assert.throws(
    () => parseBundleManifest({ ...manifest, formatVersion: 9 }),
    (error: unknown) =>
      error instanceof BundleManifestError &&
      error.code === "BUNDLE_FORMAT_UNSUPPORTED",
  );
});

test("rejects an entry page that is not declared", () => {
  const { manifest } = fixture();
  assert.throws(
    () => parseBundleManifest({ ...manifest, entryPage: "pages/other/other" }),
    /entryPage is not one of the pages/,
  );
});

test("verifies every artifact digest", () => {
  const { files, manifest } = fixture();
  verifyBundleManifest(manifest, (name) => files[name] ?? null);

  const tampered: Record<string, Buffer> = {
    ...files,
    "app-service.js": Buffer.from("App({x:1});"),
  };
  assert.throws(
    () => verifyBundleManifest(manifest, (name) => tampered[name] ?? null),
    (error: unknown) =>
      error instanceof BundleManifestError &&
      error.code === "BUNDLE_HASH_MISMATCH",
  );
});

test("requires the three files the native hosts boot", () => {
  const { files, manifest } = fixture();
  const missing = { ...manifest };
  delete missing.artifacts["app.wxml.js"];
  const result = checkBundle(missing, (name) => files[name] ?? null);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "BUNDLE_ARTIFACT_MISSING");
});

test("checkBundle reports a missing artifact instead of throwing", () => {
  const { manifest } = fixture();
  const result = checkBundle(manifest, () => null);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "BUNDLE_ARTIFACT_MISSING");
});

test("packs a bundle directory into a ZIP carrying the manifest", () => {
  const { files, manifest } = fixture();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-bundle-"));
  try {
    fs.writeFileSync(
      path.join(root, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );
    for (const [name, bytes] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), bytes);
    }
    const archive = writeBundleArchive(root);
    assert.equal(archive.files, 5);
    assert.equal(archive.bytes.readUInt32LE(0), 0x04034b50);
    assert.equal(
      archive.sha256,
      createHash("sha256").update(archive.bytes).digest("hex"),
    );
    assert.match(archive.bytes.toString("latin1"), /manifest\.json/);
    assert.deepEqual(archive.manifest, manifest);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

