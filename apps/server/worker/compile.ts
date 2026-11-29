/**
 * The compile half of the build worker (ADR 027).
 *
 * Everything here is pure: an archive and a signing key in, bytes and a
 * diagnostic list out. The caller owns the job row, the timeout and the
 * artifact store, so the compiler can be tested without a database and can run
 * in a child process that is killed when it overruns.
 *
 * The archive was already inspected on upload, but it is re-read here: the
 * object is untrusted input to this process, and a revision could have been
 * written by an older build of the API. `extractSource` re-runs the same safe
 * ZIP rules before any byte reaches the filesystem.
 */

import { createHash, createPrivateKey, type KeyObject } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

import {
  createAppPackageFromDirectory,
  type AppPackageOptions,
  type Diagnostic,
} from "@qchat/miniapp-compiler";

import { extractSource, SourceError } from "../src/services/miniapp-source";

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
  keyId: string;
  /** PEM text. A `KeyObject` cannot cross a worker boundary. */
  privateKeyPem: string;
};

export type CompileSuccess = {
  ok: true;
  bytes: Buffer;
  sha256: string;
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

export type SigningKey = {
  keyId: string;
  privateKey: KeyObject;
  /** The PEM the compile process receives. */
  privateKeyPem: string;
};

/**
 * `MINIAPP_BUILD_KEY_ID` names the key the host already trusts;
 * `MINIAPP_BUILD_PRIVATE_KEY` is the Ed25519 private key as PEM. A literal
 * `\n` is accepted so the value can live on one line in an environment file.
 */
export function signingKeyFromEnv(
  env: Record<string, string | undefined> = process.env,
): SigningKey | null {
  const keyId = env.MINIAPP_BUILD_KEY_ID?.trim();
  const privateKeyPem = env.MINIAPP_BUILD_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!keyId || !privateKeyPem) return null;
  return { keyId, privateKeyPem, privateKey: createPrivateKey(privateKeyPem) };
}

/**
 * Compile one source archive into a signed `.qxpkg`.
 *
 * The archive is unpacked under a fresh directory in the OS temp area, never
 * under the storage root, and the directory is removed on every path out. A
 * file that would escape it is refused before it is written.
 */
export async function compileSource(
  input: CompileInput,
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

    const result = createAppPackageFromDirectory(directory, {
      appId: input.appId,
      name: input.name,
      version: input.version,
      minRuntimeVersion: DEFAULT_MIN_RUNTIME_VERSION,
      // The API validated these when the app was written, and `parseManifest`
      // validates the finished manifest again, so an unknown value fails the
      // build instead of shipping.
      permissions: input.permissions as NonNullable<
        AppPackageOptions["permissions"]
      >,
      keyId: input.keyId,
      privateKey: input.privateKeyPem,
    });

    if (!result.ok || !result.created) {
      return failure(
        result.error?.code ?? "COMPILER_DIAGNOSTIC",
        result.error?.message ?? "The build failed.",
        result.diagnostics,
      );
    }

    const bytes = Buffer.from(result.created.bytes);
    return {
      ok: true,
      bytes,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      manifest: result.created.manifest,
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
