import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBuild } from "../apps/miniapp-ide/sidecar/build";
import { runSourceArchive } from "../apps/miniapp-ide/sidecar/source";

const HELLO = join(process.cwd(), "packages", "miniapp-examples-v2", "qchat-hello");

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("the sidecar builds view.json, a manifest and an unsigned archive", () => {
  const out = tempDir("qchat-sidecar-");
  try {
    const result = runBuild({
      project: HELLO,
      out,
      appId: "qchat.hello",
      version: "1.2.3",
      name: "Hello",
    });
    assert.equal(result.ok, true, result.error?.message);
    assert.deepEqual(result.diagnostics, []);
    assert.ok(result.outputs);

    const bundle = JSON.parse(readFileSync(result.outputs.view, "utf8")) as {
      format: string;
      formatVersion: number;
      pages: Record<string, unknown>;
    };
    assert.equal(bundle.format, "qchat-view-bundle");
    assert.equal(bundle.formatVersion, 1);
    assert.ok(Object.keys(bundle.pages).length > 0);

    const manifest = JSON.parse(readFileSync(result.outputs.manifest, "utf8")) as Record<string, unknown>;
    assert.equal(manifest.format, "qxpkg");
    assert.equal(manifest.appId, "qchat.hello");
    assert.equal(manifest.version, "1.2.3");
    assert.equal("signature" in manifest, false);

    const archive = readFileSync(result.outputs.package);
    assert.equal(archive.subarray(0, 2).toString("latin1"), "PK");
    assert.match(result.outputs.package, /qchat\.hello-1\.2\.3\.unsigned\.qxpkg$/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the source sidecar writes a byte-identical archive for the same folder", () => {
  const out = tempDir("qchat-source-sidecar-");
  try {
    const first = runSourceArchive({ project: HELLO, out: join(out, "first.zip") });
    const second = runSourceArchive({ project: HELLO, out: join(out, "second.zip") });
    assert.equal(first.ok, true, first.error?.message);
    assert.equal(second.ok, true, second.error?.message);
    assert.equal(first.sha256, second.sha256);
    assert.ok(first.files.length > 0);
    assert.deepEqual(
      readFileSync(join(out, "first.zip")),
      readFileSync(join(out, "second.zip")),
    );
    assert.equal(first.bytes, readFileSync(join(out, "first.zip")).length);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the sidecar refuses an invalid app id before writing anything", () => {
  const out = tempDir("qchat-sidecar-bad-id-");
  try {
    const result = runBuild({ project: HELLO, out, appId: "Not An Id" });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "MANIFEST_INVALID");
    assert.equal(result.outputs, undefined);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("a broken project returns compiler diagnostics instead of an artifact", () => {
  const project = tempDir("qchat-sidecar-project-");
  const out = tempDir("qchat-sidecar-broken-");
  try {
    mkdirSync(join(project, "pages"), { recursive: true });
    writeFileSync(
      join(project, "app.json"),
      JSON.stringify({ pages: ["pages/missing/missing"] }),
      "utf8",
    );
    writeFileSync(join(project, "app.js"), "App({});", "utf8");
    writeFileSync(join(project, "app.wxss"), ".page{color:#000}", "utf8");
    const result = runBuild({ project, out, appId: "qchat.broken" });
    assert.equal(result.ok, false);
    assert.ok(result.diagnostics.length > 0);
    assert.equal(result.diagnostics[0].file, "pages/missing/missing.wxml");
    assert.equal(result.outputs, undefined);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});
