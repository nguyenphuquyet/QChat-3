/**
 * The production compile runner (ADR 027).
 *
 * Each build gets a fresh child process. The parent keeps the handle, so a
 * timeout or a cancel request kills the process instead of waiting for a
 * synchronous compile to notice a flag it cannot see. A separate process also
 * gives the compile its own heap: a source tree that exhausts memory kills the
 * build, not the worker.
 *
 * The child must be loaded with the same TypeScript loader as the worker. Only
 * the tsx flags are copied: the test runner's own options (`--test`,
 * `--test-isolation`, ...) are not valid child options and would make the
 * child run as a test runner.
 */

import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

import { abortReason } from "./abort";
import type {
  CompileInput,
  CompileOutcome,
  WireCompileOutcome,
} from "./compile";

const CHILD = fileURLToPath(new URL("./compile-child.ts", import.meta.url));

/** A runner compiles one archive and settles on the first of: a result, an
 * error, or `signal`. It must stop the work when the signal fires. */
export type CompileRunner = (
  input: CompileInput,
  signal: AbortSignal,
) => Promise<CompileOutcome>;

export function loaderExecArgv(execArgv: readonly string[]): string[] {
  const kept: string[] = [];
  for (let index = 0; index < execArgv.length; index += 1) {
    const argument = execArgv[index];
    if (
      argument === "--require" ||
      argument === "--import" ||
      argument === "--loader"
    ) {
      const value = execArgv[index + 1];
      if (value && /tsx/i.test(value)) {
        kept.push(argument, value);
        index += 1;
      }
      continue;
    }
    if (
      (argument.startsWith("--require=") ||
        argument.startsWith("--import=") ||
        argument.startsWith("--loader=")) &&
      /tsx/i.test(argument)
    )
      kept.push(argument);
  }
  return kept;
}

export function childCompileRunner(
  execArgv: readonly string[] = process.execArgv,
): CompileRunner {
  const loader = loaderExecArgv(execArgv);
  return (input, signal) =>
    new Promise<CompileOutcome>((settle) => {
      if (signal.aborted) {
        const reason = abortReason(signal);
        settle({ ok: false, ...reason, diagnostics: [] });
        return;
      }

      let child: ChildProcess;
      try {
        child = fork(CHILD, [], {
          execArgv: loader,
          serialization: "advanced",
          stdio: ["ignore", "inherit", "inherit", "ipc"],
        });
      } catch (error) {
        settle({
          ok: false,
          code: "COMPILER_UNAVAILABLE",
          message:
            error instanceof Error
              ? error.message
              : "The compiler process could not start.",
          diagnostics: [],
        });
        return;
      }

      let settled = false;
      const finish = (outcome: CompileOutcome) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        child.kill();
        settle(outcome);
      };
      const onAbort = () => {
        const reason = abortReason(signal);
        finish({ ok: false, ...reason, diagnostics: [] });
      };

      signal.addEventListener("abort", onAbort, { once: true });
      child.once("message", (outcome: WireCompileOutcome) => {
        finish(
          outcome.ok
            ? {
                ok: true,
                bytes: Buffer.from(outcome.bytes),
                sha256: outcome.sha256,
                keyId: outcome.keyId,
                manifest: outcome.manifest,
                diagnostics: outcome.diagnostics,
              }
            : outcome,
        );
      });
      child.once("error", (error) => {
        finish({
          ok: false,
          code: "COMPILER_UNAVAILABLE",
          message: error.message,
          diagnostics: [],
        });
      });
      child.once("exit", (code, signalName) => {
        finish({
          ok: false,
          code: "COMPILER_UNAVAILABLE",
          message: `The compiler stopped without a result (${signalName ?? `exit code ${code}`}).`,
          diagnostics: [],
        });
      });

      try {
        child.send({ ...input, source: input.source });
      } catch (error) {
        finish({
          ok: false,
          code: "COMPILER_UNAVAILABLE",
          message:
            error instanceof Error
              ? error.message
              : "The build could not be handed to the compiler.",
          diagnostics: [],
        });
      }
    });
}
