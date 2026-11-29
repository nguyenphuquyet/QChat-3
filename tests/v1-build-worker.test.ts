import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { AddressInfo } from "node:net";

import { verifyPackage } from "@qchat/miniapp-compiler";

import { extractSource } from "../apps/server/src/services/miniapp-source";
import {
  deleteArtifact,
  putArtifact,
  readArtifact,
} from "../apps/server/src/services/miniapp-storage";
import {
  signerFromEnv,
  SignerError,
  type SignerConfig,
} from "../apps/server/src/services/miniapp-signer";
import { createKeyRegistry } from "../apps/server/signer/registry";
import { createSignerServer } from "../apps/server/signer/server";
import {
  compileSource,
  type CompileInput,
} from "../apps/server/worker/compile";
import {
  loaderExecArgv,
  childCompileRunner,
  type CompileRunner,
} from "../apps/server/worker/compile-runner";
import { runBuild, type RunBuildDeps } from "../apps/server/worker/run-build";
import type {
  BuildFailure,
  BuildSuccess,
  WorkerBuildStore,
  WorkerJob,
} from "../apps/server/worker/store";

/* ------------------------------------------------------------------- fixtures */

function crc(data: Buffer): number {
  let value = 0xffffffff;
  for (const byte of data) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
}

/** Stored ZIP writer; the reader is what is under test. */
function zip(files: { name: string; data: string | Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    const name = Buffer.from(file.name, "utf8");
    const checksum = crc(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const sourceZip = (prefix = "") =>
  zip([
    {
      name: `${prefix}app.json`,
      data: JSON.stringify({ pages: ["pages/index/index"], qxColorScheme: "dark" }),
    },
    { name: `${prefix}app.js`, data: "App({})" },
    { name: `${prefix}pages/index/index.wxml`, data: "<view>hi</view>" },
    { name: `${prefix}pages/index/index.js`, data: "Page({})" },
  ]);

const keys = generateKeyPairSync("ed25519");
const PUBLIC_KEY = keys.publicKey;
const PRIVATE_PEM = keys.privateKey.export({
  type: "pkcs8",
  format: "pem",
}) as string;
const KEY_ID = "test-key";

/* A real signing service on an ephemeral port: the compile calls it over HTTP,
 * exactly as the worker does in production (ADR 029). It starts in a `before`
 * hook because the test runner loads this file as CommonJS. */
const SIGNER_TOKEN = "test-signer-token-0123456789";
const SIGNER: SignerConfig = { url: "", token: SIGNER_TOKEN };
const signerRegistry = createKeyRegistry({
  document: {
    keys: [
      {
        id: KEY_ID,
        privateKey: PRIVATE_PEM,
        status: "ACTIVE",
        createdAt: "2026-11-29T00:00:00.000Z",
        rotatedAt: null,
        revokedAt: null,
      },
    ],
  },
});
const signerServer = createSignerServer({
  registry: signerRegistry,
  token: SIGNER_TOKEN,
});
test.before(async () => {
  await new Promise<void>((resolve) =>
    signerServer.listen(0, "127.0.0.1", () => resolve()),
  );
  SIGNER.url = `http://127.0.0.1:${(signerServer.address() as AddressInfo).port}`;
});
test.after(() => new Promise<void>((resolve) => signerServer.close(() => resolve())));

const input = (source: Buffer = sourceZip()): CompileInput => ({
  source,
  appId: "acme.notes",
  name: "Notes",
  version: "1.0.0",
  permissions: [],
  signer: SIGNER,
});

const BUILD_ID = "11111111-1111-4111-8111-111111111111";

type MemRow = {
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  job: WorkerJob;
  attempts: number;
  cancelRequested: boolean;
  artifact?: BuildSuccess;
  failure?: BuildFailure;
  log?: string;
};

function memoryStore(
  overrides: { job?: Partial<WorkerJob>; status?: MemRow["status"] } = {},
) {
  const row: MemRow = {
    status: overrides.status ?? "QUEUED",
    job: {
      id: BUILD_ID,
      miniAppId: "33333333-3333-4333-8333-333333333333",
      appId: "acme.notes",
      name: "Notes",
      version: "1.0.0",
      sourceKey: "sources/acme.notes/22222222-2222-4222-8222-222222222222/r1-abcdef12.zip",
      permissions: [],
      attempts: 0,
      appRevoked: false,
      ...overrides.job,
    },
    attempts: 0,
    cancelRequested: false,
  };

  const store: WorkerBuildStore = {
    async claim(buildId) {
      if (buildId !== BUILD_ID || row.status !== "QUEUED") return false;
      row.status = "RUNNING";
      row.attempts += 1;
      return true;
    },
    async load(buildId) {
      return buildId === BUILD_ID ? row.job : null;
    },
    async cancelRequested(buildId) {
      return buildId === BUILD_ID && row.cancelRequested;
    },
    async succeed(buildId, result) {
      if (buildId !== BUILD_ID || row.status !== "RUNNING") return false;
      row.status = "SUCCEEDED";
      row.artifact = result;
      return true;
    },
    async fail(buildId, result) {
      if (buildId !== BUILD_ID || row.status !== "RUNNING") return false;
      row.status = "FAILED";
      row.failure = result;
      return true;
    },
    async cancel(buildId, log) {
      if (buildId !== BUILD_ID || row.status !== "RUNNING") return false;
      row.status = "CANCELLED";
      row.log = log;
      return true;
    },
    async staleQueued() {
      return [];
    },
    async staleRunning() {
      return 0;
    },
  };

  return { row, store };
}

const compiled = Buffer.from("compiled package bytes");
const SHA = "a".repeat(64);
const MANIFEST = {
  format: "qxpkg",
  formatVersion: 1,
  appId: "acme.notes",
  version: "1.0.0",
  files: [],
};

const successCompile: CompileRunner = async () => ({
  ok: true,
  bytes: compiled,
  sha256: SHA,
  keyId: KEY_ID,
  manifest: MANIFEST,
  diagnostics: [],
});

function deps(
  store: WorkerBuildStore,
  overrides: Partial<RunBuildDeps> = {},
): RunBuildDeps {
  return {
    store,
    compile: successCompile,
    readSource: async () => Buffer.from("source archive"),
    putArtifact: async () => {},
    signer: SIGNER,
    timeoutMs: 5_000,
    cancelPollMs: 10,
    logLimit: 4_096,
    ...overrides,
  };
}

/* ------------------------------------------------------------ source and compile */

test("extractSource removes the shared top-level folder", () => {
  const extracted = extractSource(sourceZip("notes/"));
  assert.equal(extracted.root, "notes/");
  assert.deepEqual([...extracted.files.keys()].sort(), [
    "app.js",
    "app.json",
    "pages/index/index.js",
    "pages/index/index.wxml",
  ]);
  assert.match(extracted.files.get("app.json")!.toString("utf8"), /pages/);
});

test("a source archive compiles into a signed, verifiable package", async () => {
  const outcome = await compileSource(input());
  assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.message);
  if (!outcome.ok) return;

  assert.equal(outcome.bytes.subarray(0, 2).toString("utf8"), "PK");
  assert.equal(outcome.sha256.length, 64);
  const verified = verifyPackage(outcome.bytes, {
    publicKeys: { [KEY_ID]: PUBLIC_KEY },
    runtimeVersion: "1.0.0",
  });
  assert.equal(verified.ok, true, verified.ok ? "" : verified.error.message);
  if (!verified.ok) return;

  const manifest = verified.value.manifest;
  assert.deepEqual(outcome.manifest, manifest);
  assert.equal(manifest.appId, "acme.notes");
  assert.equal(manifest.version, "1.0.0");
  assert.equal(manifest.name, "Notes");
  assert.equal(manifest.qxColorScheme, "dark");
  assert.equal(manifest.entry, "pages/index/index");
  assert.ok(manifest.files.some((file) => file.path === "app.json"));
});

test("a source archive without app.json is refused, not compiled", async () => {
  const outcome = await compileSource(
    input(zip([{ name: "pages/index/index.wxml", data: "<view />" }])),
  );
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.equal(outcome.code, "SOURCE_MANIFEST_MISSING");
});

test("the child process produces the same package", async () => {
  const runner = childCompileRunner(process.execArgv);
  const outcome = await runner(input(), AbortSignal.timeout(60_000));
  assert.equal(outcome.ok, true, outcome.ok ? "" : `${outcome.code}: ${outcome.message}`);
  if (!outcome.ok) return;
  const verified = verifyPackage(outcome.bytes, {
    publicKeys: { [KEY_ID]: PUBLIC_KEY },
    runtimeVersion: "1.0.0",
  });
  assert.equal(verified.ok, true, verified.ok ? "" : verified.error.message);
});

test("only the TypeScript loader survives into the child", () => {
  const loader = loaderExecArgv([
    "--test",
    "--test-isolation=process",
    "--require",
    "E:\\repo\\node_modules\\tsx\\dist\\preflight.cjs",
    "--import",
    "file:///repo/node_modules/tsx/dist/loader.mjs",
    "--max-http-header-size=16384",
  ]);
  assert.deepEqual(loader, [
    "--require",
    "E:\\repo\\node_modules\\tsx\\dist\\preflight.cjs",
    "--import",
    "file:///repo/node_modules/tsx/dist/loader.mjs",
  ]);
});

test("the signing service address is read from the environment or refused", () => {
  assert.equal(signerFromEnv({}), null);
  const config = signerFromEnv({
    MINIAPP_SIGNER_URL: "http://127.0.0.1:4310/",
    MINIAPP_SIGNER_TOKEN: "test-token-0123456789",
  });
  assert.equal(config?.url, "http://127.0.0.1:4310");
  assert.equal(config?.token, "test-token-0123456789");
  assert.throws(
    () => signerFromEnv({ MINIAPP_SIGNER_URL: "http://127.0.0.1:4310" }),
    /MINIAPP_SIGNER_TOKEN/,
  );
  assert.throws(
    () => signerFromEnv({ MINIAPP_SIGNER_TOKEN: "test-token-0123456789" }),
    /MINIAPP_SIGNER_URL/,
  );
  assert.throws(
    () =>
      signerFromEnv({
        MINIAPP_SIGNER_URL: "ftp://127.0.0.1:4310",
        MINIAPP_SIGNER_TOKEN: "test-token-0123456789",
      }),
    /http/,
  );
});

test("an unreachable signing service fails the compile with its code", async () => {
  const outcome = await compileSource(input(), {
    sign: async () => {
      throw new SignerError("SIGNING_UNAVAILABLE", "down");
    },
  });
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.equal(outcome.code, "SIGNING_UNAVAILABLE");
});

/* ---------------------------------------------------------------- run build */

test("a successful build stores the artifact and marks the row", async () => {
  const { row, store } = memoryStore();
  const stored: { key: string; bytes: Buffer }[] = [];
  const result = await runBuild(
    BUILD_ID,
    deps(store, {
      putArtifact: async (key, bytes) => {
        stored.push({ key, bytes });
      },
    }),
  );

  assert.equal(result, "SUCCEEDED");
  assert.equal(row.status, "SUCCEEDED");
  assert.equal(row.attempts, 1);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].key, `artifacts/acme.notes/${BUILD_ID}/${SHA}.qxpkg`);
  assert.deepEqual(stored[0].bytes, compiled);
  assert.equal(row.artifact?.artifactKey, stored[0].key);
  assert.equal(row.artifact?.sha256, SHA);
  assert.equal(row.artifact?.bytes, compiled.length);
  assert.equal(row.artifact?.miniAppId, "33333333-3333-4333-8333-333333333333");
  assert.equal(row.artifact?.version, "1.0.0");
  assert.equal(row.artifact?.keyId, KEY_ID);
  assert.deepEqual(row.artifact?.manifest, MANIFEST);
  assert.match(row.artifact!.log, /artifact stored/);
});

test("a compile failure is recorded with its code and diagnostics", async () => {
  const { row, store } = memoryStore();
  const result = await runBuild(
    BUILD_ID,
    deps(store, {
      compile: async () => ({
        ok: false,
        code: "COMPILER_DIAGNOSTIC",
        message: "Unexpected tag <foo>.",
        diagnostics: [
          { code: "COMPILER_DIAGNOSTIC", message: "Unexpected tag <foo>.", file: "pages/index/index.wxml", line: 1, column: 1 },
        ],
      }),
    }),
  );

  assert.equal(result, "FAILED");
  assert.equal(row.status, "FAILED");
  assert.equal(row.failure?.code, "COMPILER_DIAGNOSTIC");
  assert.equal(row.failure?.diagnostics.length, 1);
  assert.match(row.failure!.log, /COMPILER_DIAGNOSTIC/);
});

test("a cancel request stops a running build", async () => {
  const { row, store } = memoryStore();
  row.cancelRequested = true;
  const hanging: CompileRunner = (_input, signal) =>
    new Promise((settle) => {
      signal.addEventListener(
        "abort",
        () => settle({ ok: false, code: "BUILD_CANCELLED", message: "stopped", diagnostics: [] }),
        { once: true },
      );
    });

  const result = await runBuild(BUILD_ID, deps(store, { compile: hanging }));
  assert.equal(result, "CANCELLED");
  assert.equal(row.status, "CANCELLED");
  assert.match(row.log ?? "", /cancelled/);
});

test("a build that overruns its timeout fails instead of hanging", async () => {
  const { row, store } = memoryStore();
  const hanging: CompileRunner = (_input, signal) =>
    new Promise((settle) => {
      signal.addEventListener(
        "abort",
        () => settle({ ok: false, code: "BUILD_TIMEOUT", message: "too slow", diagnostics: [] }),
        { once: true },
      );
    });

  const result = await runBuild(
    BUILD_ID,
    deps(store, { compile: hanging, timeoutMs: 20 }),
  );
  assert.equal(result, "FAILED");
  assert.equal(row.failure?.code, "BUILD_TIMEOUT");
});

test("a build another worker claimed is skipped, not compiled", async () => {
  const { store } = memoryStore({ status: "RUNNING" });
  let called = false;
  const result = await runBuild(
    BUILD_ID,
    deps(store, {
      compile: async () => {
        called = true;
        return { ok: true, bytes: compiled, sha256: SHA, keyId: KEY_ID, manifest: MANIFEST, diagnostics: [] };
      },
    }),
  );
  assert.equal(result, "SKIPPED");
  assert.equal(called, false);
});

test("a build without source or without a signer fails with a clear code", async () => {
  const missingSource = memoryStore({ job: { sourceKey: "" } });
  assert.equal(
    await runBuild(BUILD_ID, deps(missingSource.store)),
    "FAILED",
  );
  assert.equal(missingSource.row.failure?.code, "SOURCE_REQUIRED");

  const noSigner = memoryStore();
  assert.equal(
    await runBuild(BUILD_ID, deps(noSigner.store, { signer: null })),
    "FAILED",
  );
  assert.equal(noSigner.row.failure?.code, "SIGNING_UNAVAILABLE");

  const revoked = memoryStore({ job: { appRevoked: true } });
  assert.equal(await runBuild(BUILD_ID, deps(revoked.store)), "FAILED");
  assert.equal(revoked.row.failure?.code, "APP_REVOKED");
});

test("a storage failure fails the build instead of claiming success", async () => {
  const { row, store } = memoryStore();
  const result = await runBuild(
    BUILD_ID,
    deps(store, {
      putArtifact: async () => {
        throw new Error("S3 is down");
      },
    }),
  );
  assert.equal(result, "FAILED");
  assert.equal(row.failure?.code, "ARTIFACT_STORE_FAILED");
  assert.equal(row.status, "FAILED");
});

/* --------------------------------------------------------------- artifact keys */

test("artifacts round trip through storage and reject a foreign key", async (t) => {
  if (
    process.env.S3_ENDPOINT &&
    process.env.S3_ACCESS_KEY &&
    process.env.S3_SECRET_KEY
  ) {
    t.skip("S3 is configured; the filesystem adapter is not under test");
    return;
  }
  const previous = process.env.MINIAPP_STORAGE_DIR;
  const directory = mkdtempSync(join(tmpdir(), "qchat-artifacts-"));
  process.env.MINIAPP_STORAGE_DIR = directory;
  try {
    const key = `artifacts/acme.notes/${BUILD_ID}/${SHA}.qxpkg`;
    await putArtifact(key, compiled);
    assert.deepEqual(await readArtifact(key), compiled);
    await deleteArtifact(key);

    await assert.rejects(
      () => putArtifact(`miniapps/mp_abcdefabcdef/${SHA}.qxpkg`, compiled),
      /INVALID_STORAGE_KEY/,
    );
    await assert.rejects(
      () => readArtifact(`artifacts/acme.notes/${BUILD_ID}/short.qxpkg`),
      /INVALID_STORAGE_KEY/,
    );
  } finally {
    if (previous === undefined) delete process.env.MINIAPP_STORAGE_DIR;
    else process.env.MINIAPP_STORAGE_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  }
});
