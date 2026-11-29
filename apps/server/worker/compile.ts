/**
 * The compile half of the build worker (ADR 027).
 *
 * Everything here is pure: an archive and a signer address in, bytes and a
 * diagnostic list out. The private key stays in the signing service (ADR 029).
 * The caller owns the job row, the timeout and the artifact store, so the
 * compiler can be tested without a database and can run in a child process that
 * is killed when it overruns.
 *
 * The archive was already inspected on upload, but it is re-read here: the
 * object is untrusted input to this process, and a revision could have been
 * written by an older build of the API. `extractSource` re-runs the same safe
 * ZIP rules before any byte reaches the filesystem.
 */

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

import {
  finalizePackage,
  prepareAppPackageFromDirectory,
  type Diagnostic,
  type PackageMetadata,
} from "@qchat/miniapp-compiler";

import { extractSource, SourceError } from "../src/services/miniapp-source";
import {
  httpSigner,
  SignerError,
  type Signer,
  type SignerConfig,
} from "../src/services/miniapp-signer";

/** The oldest runtime a fresh build may target. Older versions exist only for
 * already-installed packages, which keep their own manifest. */
export const DEFAULT_MIN_RUNTIME_VERSION = "1.0.0";

export type CompileInput = {
  /** The source archive exactly as uploaded; never a path. */
  source: Buffer;
  appId: string;
  name: string;
  version: string;
  permissions: readonly string[];
  /** Where the signing service listens; the worker holds no private key. */
  signer: SignerConfig;
};

export type CompileSuccess = {
  ok: true;
  bytes: Buffer;
  sha256: string;
  /** The key the signer chose; the package row records it. */
  keyId: string;
  /** The signed manifest exactly as the compiler wrote it. It is JSON, so it
   * crosses the process boundary and is stored verbatim. */
  manifest: unknown;
  diagnostics: Diagnostic[];
};

export type CompileFailure = {
  ok: false;
  code: string;
  message: string;
  diagnostics: Diagnostic[];
};

export type CompileOutcome = CompileSuccess | CompileFailure;

/** The result as it crosses a worker boundary. A `Buffer` arrives as a plain
 * `Uint8Array`, so the wire type says so and the runner re-wraps it. */
export type WireCompileOutcome =
  | {
      ok: true;
      bytes: Uint8Array;
      sha256: string;
      keyId: string;
      manifest: unknown;
      diagnostics: Diagnostic[];
    }
  | CompileFailure;

function failure(
  code: string,
  message: string,
  diagnostics: Diagnostic[] = [],
): CompileFailure {
  return { ok: false, code, message, diagnostics };
}

/**
 * Compile one source archive into a signed `.qxpkg`.
 *
 * The archive is unpacked under a fresh directory in the OS temp area, never
 * under the storage root, and the directory is removed on every path out. A
 * file that would escape it is refused before it is written.
 *
 * The package is prepared here, signed by the separate signing service (ADR
 * 029), then finalized: the private key never enters this process.
 */
export async function compileSource(
  input: CompileInput,
  signer: Signer = httpSigner(input.signer),
): Promise<CompileOutcome> {
  let directory: string;
  try {
    directory = await mkdtemp(join(tmpdir(), "qchat-build-"));
  } catch {
    return failure(
      "WORKER_STORAGE_UNAVAILABLE",
      "The build could not create a temporary directory.",
    );
  }

  try {
    let extracted: ReturnType<typeof extractSource>;
    try {
      extracted = extractSource(input.source);
    } catch (error) {
      if (error instanceof SourceError)
        return failure(error.code, "The source archive was refused.");
      throw error;
    }

    for (const [path, bytes] of extracted.files) {
      const target = resolve(directory, path);
      if (!target.startsWith(directory + sep))
        return failure(
          "SOURCE_PATH_UNSAFE",
          `The source archive contains an unsafe path: ${path}.`,
        );
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes, { mode: 0o600 });
    }

    const result = prepareAppPackageFromDirectory(directory, {
      appId: input.appId,
      name: input.name,
      version: input.version,
      minRuntimeVersion: DEFAULT_MIN_RUNTIME_VERSION,
      // The API validated these when the app was written, and `parseManifest`
      // validates the finished manifest again, so an unknown value fails the
      // build instead of shipping.
      permissions: input.permissions as PackageMetadata["permissions"],
    });

    if (!result.ok || !result.prepared) {
      return failure(
        result.error?.code ?? "COMPILER_DIAGNOSTIC",
        result.error?.message ?? "The build failed.",
        result.diagnostics,
      );
    }

    let signed: Awaited<ReturnType<Signer["sign"]>>;
    try {
      signed = await signer.sign(result.prepared.canonical);
    } catch (error) {
      if (error instanceof SignerError)
        return failure(error.code, error.message, result.diagnostics);
      throw error;
    }

    const finalized = finalizePackage(result.prepared, signed.signature, signed.keyId);
    if (!finalized.ok) {
      return failure(
        finalized.error.code,
        finalized.error.message,
        result.diagnostics,
      );
    }

    const bytes = Buffer.from(finalized.value.bytes);
    return {
      ok: true,
      bytes,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      keyId: signed.keyId,
      manifest: finalized.value.manifest,
      diagnostics: result.diagnostics,
    };
  } catch (error) {
    return failure(
      "BUILD_FAILED",
      error instanceof Error ? error.message : "The build failed.",
    );
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

/** Where an artifact lives. The digest is in the name, so a key can never
 * point at bytes that do not match it. */
export function artifactKey(
  appId: string,
  buildId: string,
  sha256: string,
): string {
  return `artifacts/${appId}/${buildId}/${sha256}.qxpkg`;
}
