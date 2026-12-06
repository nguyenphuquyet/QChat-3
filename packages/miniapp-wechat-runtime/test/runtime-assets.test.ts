import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  PINNED_BASE_LIBRARY_VERSION,
  RUNTIME_FORMAT,
  readRuntimeManifest,
  repoRuntimeDir,
  resolveBaseLibrary,
  sha256File,
  verifyRuntimeManifest,
} from "../src/index.js";

const runtimeDir = repoRuntimeDir();

test("repo-packaged Base Library 2.25.3 declares every artifact", () => {
  const manifest = readRuntimeManifest(runtimeDir);
  assert.ok(manifest, "runtime/2.25.3/runtime-manifest.json must be readable");
  assert.equal(manifest.format, RUNTIME_FORMAT);
  assert.equal(manifest.version, PINNED_BASE_LIBRARY_VERSION);
  assert.equal(manifest.updateTime, "2022.8.17 12:46:00");

  const byName = new Map(manifest.files.map((file) => [file.name, file]));
  assert.deepEqual(
    [...byName.keys()].sort(),
    ["WAService.js", "WAVersion.json", "WAWebview.js"],
  );

  for (const entry of manifest.files) {
    const file = path.join(runtimeDir, entry.name);
    assert.ok(existsSync(file), `${entry.name} must be vendored`);
    assert.equal(sha256File(file), entry.sha256, `${entry.name} SHA-256`);
    assert.deepEqual(byName.get(entry.name), {
      name: entry.name,
      role: entry.role,
      bytes: entry.bytes,
      sha256: entry.sha256,
    });
  }
});

test("verifyRuntimeManifest accepts the vendored runtime", () => {
  const result = verifyRuntimeManifest(runtimeDir);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.manifest.version, PINNED_BASE_LIBRARY_VERSION);
    assert.equal(result.manifest.files.length, 3);
  }
});

test("verifyRuntimeManifest rejects a size mismatch", () => {
  const manifest = readRuntimeManifest(runtimeDir);
  assert.ok(manifest);
  const tampered = {
    ...manifest,
    files: manifest.files.map((file) =>
      file.name === "WAService.js" ? { ...file, bytes: file.bytes + 1 } : file,
    ),
  };
  const result = verifyRuntimeManifest(runtimeDir, tampered);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "runtime-file-size");
    assert.equal(result.file, "WAService.js");
  }
});

test("resolveBaseLibrary finds the repo runtime without an env override", () => {
  const original = process.env.QCHAT_WECHAT_BASE_LIBRARY;
  delete process.env.QCHAT_WECHAT_BASE_LIBRARY;
  try {
    const baseLibrary = resolveBaseLibrary();
    assert.ok(baseLibrary, "the vendored runtime must resolve by itself");
    assert.equal(
      path.normalize(baseLibrary.dir),
      path.normalize(runtimeDir),
    );
    assert.ok(existsSync(baseLibrary.service));
    assert.ok(existsSync(baseLibrary.webview));
    assert.equal(baseLibrary.version, PINNED_BASE_LIBRARY_VERSION);
    assert.equal(baseLibrary.updateTime, "2022.8.17 12:46:00");
    assert.ok(baseLibrary.manifest, "the repo runtime comes with its manifest");
  } finally {
    if (original === undefined) {
      delete process.env.QCHAT_WECHAT_BASE_LIBRARY;
    } else {
      process.env.QCHAT_WECHAT_BASE_LIBRARY = original;
    }
  }
});
