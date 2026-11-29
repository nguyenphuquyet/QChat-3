/**
 * One build, from claim to result (ADR 027).
 *
 * The order matters: claim first (so a cancelled build is never started), then
 * read the pinned revision, then compile under a timeout and a cancel poll,
 * then store the artifact, then finish the row. Every write is guarded by
 * `RUNNING`, so a late worker cannot overwrite a result.
 *
 * The compile runs through a `CompileRunner`, which is where the compile process
 * lives. This file only knows that it can be stopped through a signal, which
 * makes the whole lifecycle testable without spawning processes.
 */

import type { BuildAbort } from "./abort";
import { artifactKey, type CompileOutcome } from "./compile";
import type { CompileRunner } from "./compile-runner";
import type { SignerConfig } from "../src/services/miniapp-signer";
import type { WorkerBuildStore } from "./store";

export type RunBuildDeps = {
  store: WorkerBuildStore;
  compile: CompileRunner;
  readSource(key: string): Promise<Buffer>;
  putArtifact(key: string, bytes: Buffer): Promise<void>;
  /** Where the signing service listens; `null` when the process was started
   * without one, and every build then fails with `SIGNING_UNAVAILABLE` instead
   * of waiting forever. The worker holds no private key (ADR 029). */
  signer: SignerConfig | null;
  timeoutMs: number;
  cancelPollMs: number;
  logLimit: number;
  now?(): number;
};

export type RunBuildResult = "SUCCEEDED" | "FAILED" | "CANCELLED" | "SKIPPED";

class BuildLog {
  private readonly lines: string[] = [];
  private size = 0;
  private truncated = false;

  constructor(private readonly limit: number) {}

  add(line: string): void {
    const text = `${new Date().toISOString()} ${line}`;
    if (this.size + text.length + 1 > this.limit) {
      if (!this.truncated) {
        this.truncated = true;
        this.lines.push("[log truncated]");
      }
      return;
    }
    this.lines.push(text);
    this.size += text.length + 1;
  }

  text(): string {
    return this.lines.join("\n");
  }
}

export async function runBuild(
  buildId: string,
  deps: RunBuildDeps,
): Promise<RunBuildResult> {
  const clock = deps.now ?? Date.now;
  const startedAt = clock();
  const log = new BuildLog(Math.max(1024, deps.logLimit));

  if (!(await deps.store.claim(buildId))) {
    // Another worker won the claim, or the build was cancelled while queued.
    return "SKIPPED";
  }
  log.add(`claimed build ${buildId}`);

  const job = await deps.store.load(buildId);
  if (!job) {
    // The row vanished between the claim and the read (account deletion). There
    // is nowhere to record a result.
    console.error("Mini App build row disappeared after claim", { buildId });
    return "FAILED";
  }

  const failed = async (
    code: string,
    message: string,
    diagnostics: unknown[] = [],
  ): Promise<RunBuildResult> => {
    log.add(`${code}: ${message}`);
    await deps.store.fail(buildId, {
      code,
      message,
      log: log.text(),
      diagnostics,
    });
    return "FAILED";
  };

  if (job.appRevoked)
    return failed("APP_REVOKED", "The app is revoked and cannot be built.");
  if (!job.sourceKey)
    return failed("SOURCE_REQUIRED", "The project has no source revision.");
  if (!deps.signer)
    return failed(
      "SIGNING_UNAVAILABLE",
      "The build worker has no signing service configured.",
    );

  let source: Buffer;
  try {
    source = await deps.readSource(job.sourceKey);
  } catch {
    return failed(
      "SOURCE_NOT_FOUND",
      "The pinned source revision could not be read.",
    );
  }
  log.add(`source read: ${source.length} bytes`);

  const controller = new AbortController();
  const timeout = setTimeout(() => {
    const reason: BuildAbort = {
      code: "BUILD_TIMEOUT",
      message: `The build exceeded ${deps.timeoutMs} ms.`,
    };
    controller.abort(reason);
  }, deps.timeoutMs);

  let polling = false;
  const poll = setInterval(() => {
    if (polling || controller.signal.aborted) return;
    polling = true;
    void deps.store
      .cancelRequested(buildId)
      .then((requested) => {
        if (requested) {
          const reason: BuildAbort = {
            code: "BUILD_CANCELLED",
            message: "The build was cancelled.",
          };
          controller.abort(reason);
        }
      })
      // A failed poll must not kill a healthy build; the timeout still applies.
      .catch(() => {})
      .finally(() => {
        polling = false;
      });
  }, deps.cancelPollMs);

  let outcome: CompileOutcome;
  try {
    outcome = await deps.compile(
      {
        source,
        appId: job.appId,
        name: job.name,
        version: job.version,
        permissions: job.permissions,
        signer: deps.signer,
      },
      controller.signal,
    );
  } catch (error) {
    outcome = {
      ok: false,
      code: "COMPILER_UNAVAILABLE",
      message:
        error instanceof Error ? error.message : "The compiler failed to run.",
      diagnostics: [],
    };
  } finally {
    clearTimeout(timeout);
    clearInterval(poll);
  }

  if (!outcome.ok) {
    if (outcome.code === "BUILD_CANCELLED") {
      log.add("cancelled by request");
      await deps.store.cancel(buildId, log.text());
      return "CANCELLED";
    }
    return failed(outcome.code, outcome.message, outcome.diagnostics);
  }

  log.add(`compiled ${outcome.bytes.length} bytes in ${clock() - startedAt} ms`);

  // The compile finished after a cancel arrived; the artifact is not wanted.
  if (await deps.store.cancelRequested(buildId).catch(() => false)) {
    log.add("cancel requested before the artifact was stored");
    await deps.store.cancel(buildId, log.text());
    return "CANCELLED";
  }

  const key = artifactKey(job.appId, buildId, outcome.sha256);
  try {
    await deps.putArtifact(key, outcome.bytes);
  } catch (error) {
    return failed(
      "ARTIFACT_STORE_FAILED",
      error instanceof Error
        ? error.message
        : "The compiled package could not be stored.",
    );
  }
  log.add(`artifact stored: ${key} (${outcome.bytes.length} bytes)`);

  const finished = await deps.store.succeed(buildId, {
    miniAppId: job.miniAppId,
    version: job.version,
    artifactKey: key,
    sha256: outcome.sha256,
    bytes: outcome.bytes.length,
    keyId: outcome.keyId,
    manifest: outcome.manifest,
    log: log.text(),
    diagnostics: outcome.diagnostics,
  });
  if (!finished) {
    // The row left RUNNING while the artifact was written. The bytes stay in
    // storage under a digest key and are unreferenced; nothing reports success.
    console.error("Mini App build result discarded: the row is no longer RUNNING", {
      buildId,
      artifactKey: key,
    });
    return "SKIPPED";
  }
  return "SUCCEEDED";
}
