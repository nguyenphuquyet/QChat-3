import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSourceArchive } from "../src/index.js";

function project(): string {
  const root = mkdtempSync(join(tmpdir(), "qchat-source-"));
  mkdirSync(join(root, "pages", "index"), { recursive: true });
  mkdirSync(join(root, "node_modules", "left-pad"), { recursive: true });
  mkdirSync(join(root, ".qchat", "build"), { recursive: true });
  writeFileSync(
    join(root, "app.json"),
    JSON.stringify({ pages: ["pages/index/index"], qxColorScheme: "light" }),
  );
  writeFileSync(join(root, "app.js"), "App({});\n");
  writeFileSync(join(root, "pages", "index", "index.wxml"), "<view>Hi</view>\n");
  writeFileSync(join(root, "pages", "index", "index.js"), "Page({});\n");
  writeFileSync(join(root, "node_modules", "left-pad", "index.js"), "module.exports = 1;\n");
  writeFileSync(join(root, ".qchat", "build", "view.json"), "{}\n");
  writeFileSync(join(root, ".DS_Store"), "noise");
  return root;
}

test("the source archive is byte-identical across runs and skips noise", () => {
  const root = project();
  try {
    const first = createSourceArchive(root);
    const second = createSourceArchive(root);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;

    assert.deepEqual(first.archive.files.map((file) => file.path), [
      "app.js",
      "app.json",
      "pages/index/index.js",
      "pages/index/index.wxml",
    ]);
    assert.equal(first.archive.sha256, second.archive.sha256);
    assert.deepEqual(
      Buffer.from(first.archive.bytes),
      Buffer.from(second.archive.bytes),
    );
    assert.equal(first.archive.size, first.archive.bytes.length);
    assert.match(first.archive.sha256, /^[0-9a-f]{64}$/);
    // Stored, not deflated: the local header's method field is zero.
    assert.equal(Buffer.from(first.archive.bytes).readUInt16LE(8), 0);
    assert.equal(Buffer.from(first.archive.bytes).subarray(0, 2).toString(), "PK");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a folder without a root app.json is refused", () => {
  const root = mkdtempSync(join(tmpdir(), "qchat-source-"));
  try {
    writeFileSync(join(root, "index.js"), "Page({});\n");
    const result = createSourceArchive(root);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "SOURCE_MISSING_MANIFEST");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the file limit is enforced before anything is written", () => {
  const root = project();
  try {
    const result = createSourceArchive(root, { limits: { maxFiles: 2 } });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "SOURCE_TOO_MANY_FILES");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
