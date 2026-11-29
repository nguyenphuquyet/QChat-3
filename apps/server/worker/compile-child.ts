/**
 * The child process that runs one compile (ADR 027).
 *
 * A compile is synchronous CPU work: no `AbortSignal` can interrupt it. The
 * worker therefore hands it to a child process and kills that process on a
 * timeout or a cancel request, which is the only way a stuck source tree stops
 * burning CPU.
 *
 * The child has no database, no Redis and no storage. It receives the archive
 * and the signing service address over IPC, returns bytes or diagnostics, and
 * exits. It never holds a private key (ADR 029).
 */

import {
  compileSource,
  type CompileInput,
  type WireCompileOutcome,
} from "./compile";

export type CompileRequest = Omit<CompileInput, "source"> & {
  source: Uint8Array;
};

if (!process.send)
  throw new Error("compile-child must be started with an IPC channel");

process.once("message", async (request: CompileRequest) => {
  let outcome: WireCompileOutcome;
  try {
    const result = await compileSource({
      ...request,
      source: Buffer.from(request.source),
    });
    outcome = result.ok
      ? {
          ok: true,
          bytes: result.bytes,
          sha256: result.sha256,
          keyId: result.keyId,
          manifest: result.manifest,
          diagnostics: result.diagnostics,
        }
      : result;
  } catch (error) {
    outcome = {
      ok: false,
      code: "BUILD_FAILED",
      message: error instanceof Error ? error.message : "The build failed.",
      diagnostics: [],
    };
  }
  // Wait for the message to flush before leaving; a large artifact is one
  // message and an immediate exit would truncate it.
  process.send?.(outcome, undefined, {}, () => process.exit(0));
});
