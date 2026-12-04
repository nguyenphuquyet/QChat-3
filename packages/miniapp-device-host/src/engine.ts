/**
 * The Service Engine contract, implemented inside the engine itself.
 *
 * The device host is not a Node process: its "engine" is the QuickJS or
 * JavaScriptCore context the Dart runtime owns, so the adapter cannot call out
 * to a native object. Everything the contract asks for is expressed in
 * JavaScript on the global object:
 *
 * - `evaluate` runs the source with an indirect `eval`, which is a global
 *   script exactly like `JS_Eval(..., JS_EVAL_TYPE_GLOBAL)` on Android and
 *   `evaluateScript` on iOS. The module loader's wrapper relies on that.
 * - `call` invokes the SDK's global function with the JSON arguments the
 *   runtime already validated; a non-function is an error, never a silent
 *   `undefined`.
 * - `defineGlobal` is a plain assignment. Only the SDK bootstrap and the module
 *   loader use it; a Mini App module never receives the object.
 *
 * The limits are descriptive: the native adapter enforces the memory ceiling,
 * the stack and the timeout (ADR 017/019), so this layer reports the same
 * defaults instead of pretending to enforce them.
 */

import {
  DEFAULT_ENGINE_LIMITS,
  checkEngineArgs,
  type EngineEvaluation,
  type EngineKind,
  type EngineLimits,
  type ServiceEngine,
} from "@qchat/miniapp-service-runtime/engine";
import { miniAppError } from "@qchat/miniapp-contracts";

export interface DeviceEngineOptions {
  kind?: EngineKind;
  limits?: Partial<EngineLimits>;
  /** Console sink for a module that logs; the host reports it, bounded. */
  onConsole?: (level: "log" | "warn" | "error", args: unknown[]) => void;
}

const MAX_MESSAGE = 2048;
const MAX_STACK = 8192;

function messageOf(cause: unknown): string {
  if (cause instanceof Error) return cause.message.slice(0, MAX_MESSAGE);
  if (typeof cause === "object" && cause !== null) {
    const record = cause as Record<string, unknown>;
    if (typeof record.message === "string") return record.message.slice(0, MAX_MESSAGE);
    if (typeof record.code === "string") return record.code.slice(0, MAX_MESSAGE);
  }
  return String(cause).slice(0, MAX_MESSAGE);
}

function stackOf(cause: unknown): string | null {
  if (cause instanceof Error && typeof cause.stack === "string") {
    return cause.stack.slice(0, MAX_STACK);
  }
  return null;
}

function failure(cause: unknown): EngineEvaluation {
  const error = miniAppError("RUNTIME_SCRIPT_ERROR", messageOf(cause));
  const stack = stackOf(cause);
  if (stack !== null) error.details = { stack };
  return { ok: false, error, durationMs: 0 };
}

/**
 * A console that only exists inside the engine. A Mini App's `console.log` must
 * never reach the host log verbatim, so each line is bounded and handed to the
 * sink, which records it as a host message.
 */
function installConsole(sink: (level: "log" | "warn" | "error", args: unknown[]) => void): void {
  const scope = globalThis as unknown as Record<string, unknown>;
  // `console.group` only indents later lines on the host log: QuickJS and
  // JavaScriptCore have no devtools console to collapse, and WeChat's grouped
  // output is a debug aid rather than a value the app can observe.
  let depth = 0;
  const write = (level: "log" | "warn" | "error") => (...args: unknown[]) => {
    if (args.length === 0) return;
    const values = args.map((value) => String(value).slice(0, 500)).slice(0, 8);
    if (depth > 0) values[0] = `${"  ".repeat(depth)}${values[0]}`;
    sink(level, values);
  };
  const log = write("log");
  scope.console = {
    log,
    info: log,
    warn: write("warn"),
    error: write("error"),
    debug: log,
    group: (...args: unknown[]) => {
      log(...args);
      depth += 1;
    },
    groupEnd: () => {
      if (depth > 0) depth -= 1;
    },
  };
}

export function createDeviceEngine(options: DeviceEngineOptions = {}): ServiceEngine {
  const limits: EngineLimits = { ...DEFAULT_ENGINE_LIMITS, ...(options.limits ?? {}) };
  let terminated = false;
  if (options.onConsole) installConsole(options.onConsole);

  function evaluate(source: string, filename: string): EngineEvaluation {
    if (terminated) {
      return { ok: false, error: miniAppError("RUNTIME_CRASH", "The engine is closed."), durationMs: 0 };
    }
    if (typeof source !== "string") {
      return { ok: false, error: miniAppError("RUNTIME_SCRIPT_ERROR", "The source is not a string."), durationMs: 0 };
    }
    const startedAt = Date.now();
    try {
      // Indirect eval: global scope, like the native adapters' global script.
      const value = (0, eval)(`${source}\n//# sourceURL=${filename.replace(/[\r\n]/g, "")}`);
      return { ok: true, value, durationMs: Date.now() - startedAt };
    } catch (cause) {
      return { ...failure(cause), durationMs: Date.now() - startedAt };
    }
  }

  return {
    kind: options.kind ?? "quickjs",

    evaluate,

    call(functionName, args = []) {
      const invalid = checkEngineArgs(functionName, args);
      if (invalid !== null) return { ok: false, error: invalid, durationMs: 0 };
      const fn = (globalThis as unknown as Record<string, unknown>)[functionName];
      if (typeof fn !== "function") {
        return {
          ok: false,
          error: miniAppError("RUNTIME_SCRIPT_ERROR", `The SDK function ${functionName} is missing.`),
          durationMs: 0,
        };
      }
      const startedAt = Date.now();
      try {
        return { ok: true, value: (fn as (...values: unknown[]) => unknown)(...args), durationMs: Date.now() - startedAt };
      } catch (cause) {
        return { ...failure(cause), durationMs: Date.now() - startedAt };
      }
    },

    defineGlobal(name, value) {
      (globalThis as unknown as Record<string, unknown>)[name] = value;
    },

    setLimits(next) {
      Object.assign(limits, next);
    },

    limits() {
      return { ...limits };
    },

    memoryUsageBytes() {
      return null;
    },

    terminate() {
      terminated = true;
    },

    terminated() {
      return terminated;
    },
  };
}
