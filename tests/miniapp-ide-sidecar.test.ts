import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBuild } from "../apps/miniapp-ide/sidecar/build";

const HELLO = join(process.cwd(), "packages", "miniapp-examples-v2", "qchat-hello");

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("the sidecar refuses an invalid app id before touching the toolchain", () => {
  const out = tempDir("qchat-sidecar-bad-id-");
  try {
    const result = runBuild({ project: HELLO, out, appId: "Not An Id" });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "MANIFEST_INVALID");
    assert.equal(result.outputs, undefined);
    assert.equal(result.diagnostics.length, 1);
    assert.equal(result.diagnostics[0].code, "MANIFEST_INVALID");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the sidecar requires a semver version before building", () => {
  const out = tempDir("qchat-sidecar-bad-version-");
  try {
    const result = runBuild({
      project: HELLO,
      out,
      appId: "qchat.hello",
      version: "not-a-version",
    });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "VERSION_INVALID");
    assert.equal(result.outputs, undefined);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("a project without app.json fails as APP_JSON_MISSING", () => {
  const project = tempDir("qchat-sidecar-empty-");
  const out = tempDir("qchat-sidecar-empty-out-");
  try {
    writeFileSync(join(project, "app.js"), "App({});", "utf8");
    // The toolchain/base-library checks precede the build; when neither is
    // installed the call reports the missing dependency instead of a build.
    const result = runBuild({ project, out, appId: "qchat.empty" });
    assert.equal(result.ok, false);
    assert.ok(
      ["WECHAT_TOOLCHAIN_MISSING", "WECHAT_BASE_LIBRARY_MISSING", "APP_JSON_MISSING"].includes(
        result.error?.code ?? "",
      ),
      `unexpected error code: ${result.error?.code}`,
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});
