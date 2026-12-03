/**
 * Conformance probe: build and launch an existing Mini App source tree and
 * report every page with a machine-readable status.
 *
 * The probe is deliberately separate from `loadSample`: the loader stops at the
 * first failing page because a partially compiled sample cannot be launched.
 * A diagnostic run has the opposite requirement. It must visit every page,
 * keep the warnings, and say which page failed so a report never turns "the
 * build stopped early" into "every later page passed".
 *
 * Statuses follow the vocabulary the compatibility report uses:
 *
 * - `PASS`          the step completed.
 * - `FAIL`          the step threw, or returned an invalid result.
 * - `MISSING`       a module or function the package required is absent.
 * - `UNSUPPORTED`   the runtime refused the call with `API_UNSUPPORTED`.
 * - `EXPECTED_FAIL` a negative case failed exactly as the caller required.
 * - `TIMEOUT`       the step did not settle inside its budget.
 * - `SKIP`          the step could not run because an earlier step failed.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildViewBundle, type Diagnostic } from "@qchat/miniapp-compiler";
import { isSafePackagePath, isSafeRoute } from "@qchat/miniapp-contracts";
import { MemoryStorageAdapter } from "@qchat/miniapp-service-runtime";
import { createSampleHost } from "./host.js";
import { loadSample, SampleError, type SamplePackage } from "./sample.js";

export type ConformanceStatus =
  | "PASS"
  | "FAIL"
  | "MISSING"
  | "UNSUPPORTED"
  | "EXPECTED_FAIL"
  | "TIMEOUT"
  | "SKIP";

export type ConformanceKind = "build" | "launch" | "case";

export interface ConformanceDiagnostic {
  code: string;
  severity: "error" | "warning";
  file: string;
  line: number;
  column: number;
  message: string;
}

export interface ConformanceResult {
  /** Stable id: `build:<route>`, `launch:<route>` or the caller's case id. */
  id: string;
  kind: ConformanceKind;
  status: ConformanceStatus;
  /** Page route for a page-scoped result; absent for app-level steps. */
  page?: string;
  message?: string;
  durationMs: number;
  /** Present on build results only. */
  diagnostics?: ConformanceDiagnostic[];
}

export interface ConformanceSummary {
  PASS: number;
  FAIL: number;
  MISSING: number;
  UNSUPPORTED: number;
  EXPECTED_FAIL: number;
  TIMEOUT: number;
  SKIP: number;
}

export interface ConformanceReport {
  format: "qchat-conformance";
  version: 1;
  runtimeVersion: string;
  generatedAt: string;
  root: string;
  build: {
    ok: boolean;
    diagnostics: ConformanceDiagnostic[];
  };
  results: ConformanceResult[];
  summary: ConformanceSummary;
}

export interface ConformanceOptions {
  runtimeVersion?: string;
  /** Per-step budget for asynchronous cases. Synchronous launches ignore it. */
  timeoutMs?: number;
  /** Host appearance. Defaults to light. */
  theme?: "light" | "dark";
  /** System information the host measures; the device supplies the real one. */
  systemInfo?: Readonly<Record<string, unknown>>;
  /** Capsule rectangle the host measured. */
  menuButton?: Readonly<Record<string, number>>;
  /** Battery state the host measured. */
  batteryInfo?: Readonly<Record<string, unknown>>;
  /** Extra console sink; the conformance run records nothing by default. */
  onConsole?: (level: "log" | "warn" | "error", args: unknown[]) => void;
}

export interface ConformanceCaseOptions {
  /** A negative case: completing successfully is a FAIL, throwing is EXPECTED_FAIL. */
  expect?: "pass" | "fail";
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 5_000;

class ConformanceTimeout extends Error {
  readonly code = "TIMEOUT";
  constructor(ms: number) {
    super(`did not settle within ${ms} ms`);
    this.name = "ConformanceTimeout";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Turn a thrown value into the one status the report uses for it. */
export function classifyConformanceError(error: unknown): ConformanceStatus {
  if (isRecord(error) && error.code === "API_UNSUPPORTED") return "UNSUPPORTED";
  if (isRecord(error) && error.code === "TIMEOUT") return "TIMEOUT";
  const text = error instanceof Error ? error.message : String(error);
  if (/not a function|not defined|module .* is missing|No Component\(\) definition/i.test(text)) {
    return "MISSING";
  }
  return "FAIL";
}

function messageOf(error: unknown): string {
  if (isRecord(error) && typeof error.message === "string") return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

function withTimeout<T>(value: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConformanceTimeout(ms)), ms);
    value.then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Run one asynchronous case. A synchronous throw and a rejected Promise take
 * the same path, so a missing function cannot escape the report.
 */
export async function runConformanceCase(
  id: string,
  run: () => unknown,
  options: ConformanceCaseOptions = {},
): Promise<ConformanceResult> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    await withTimeout(Promise.resolve().then(run), timeoutMs);
    return {
      id,
      kind: "case",
      status: options.expect === "fail" ? "FAIL" : "PASS",
      ...(options.expect === "fail" ? { message: "the negative case completed successfully" } : {}),
      durationMs: Date.now() - started,
    };
  } catch (error) {
    const status = classifyConformanceError(error);
    return {
      id,
      kind: "case",
      status: options.expect === "fail" && status !== "TIMEOUT" ? "EXPECTED_FAIL" : status,
      message: messageOf(error),
      durationMs: Date.now() - started,
    };
  }
}

function diagnosticRecord(entry: Diagnostic): ConformanceDiagnostic {
  return {
    code: entry.code,
    severity: entry.severity ?? "error",
    file: entry.file,
    line: entry.line,
    column: entry.column,
    message: entry.message,
  };
}

function readPackageFile(root: string, path: string): string | null {
  if (!isSafePackagePath(path)) return null;
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return null;
  }
}

function declaredRoutes(read: (path: string) => string | null): string[] {
  const text = read("app.json");
  if (text === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isRecord(value) || !Array.isArray(value.pages)) return [];
  return value.pages.filter(
    (route): route is string => typeof route === "string" && isSafeRoute(route) && !route.includes(".."),
  );
}

function belongsToPage(file: string, route: string): boolean {
  const prefix = `${route}.`;
  if (!file.startsWith(prefix)) return false;
  const rest = file.slice(prefix.length);
  return rest === "wxml" || rest === "wxss" || rest === "js" || rest === "json";
}

/** Compile every page and report one build result per route plus `build:app`. */
export function runBuildProbe(root: string): {
  ok: boolean;
  diagnostics: ConformanceDiagnostic[];
  results: ConformanceResult[];
} {
  const started = Date.now();
  const read = (path: string): string | null => readPackageFile(root, path);
  const routes = declaredRoutes(read);
  const built = buildViewBundle(read);
  const diagnostics = built.diagnostics.map(diagnosticRecord);
  const results: ConformanceResult[] = [];

  const appDiagnostics = diagnostics.filter(
    (entry) => !routes.some((route) => belongsToPage(entry.file, route)),
  );
  const appErrors = appDiagnostics.filter((entry) => entry.severity === "error");
  results.push({
    id: "build:app",
    kind: "build",
    status: appErrors.length === 0 ? "PASS" : "FAIL",
    ...(appErrors.length > 0
      ? { message: appErrors.map((entry) => `${entry.file} ${entry.code}: ${entry.message}`).join("; ") }
      : {}),
    durationMs: Date.now() - started,
    diagnostics: appDiagnostics,
  });

  for (const route of routes) {
    const own = diagnostics.filter((entry) => belongsToPage(entry.file, route));
    const errors = own.filter((entry) => entry.severity === "error");
    results.push({
      id: `build:${route}`,
      kind: "build",
      page: route,
      status: errors.length === 0 ? "PASS" : "FAIL",
      ...(errors.length > 0
        ? {
            message: errors
              .map((entry) => `${entry.file}:${entry.line}:${entry.column} ${entry.code} ${entry.message}`)
              .join("; "),
          }
        : {}),
      durationMs: 0,
      diagnostics: own,
    });
  }

  return { ok: built.ok, diagnostics, results };
}

function launchOne(sample: SamplePackage, route: string, options: ConformanceOptions): ConformanceResult {
  const started = Date.now();
  let host: ReturnType<typeof createSampleHost> | null = null;
  try {
    host = createSampleHost(sample, {
      storage: new MemoryStorageAdapter(),
      hostTheme: options.theme ?? "light",
      ...(options.onConsole ? { onConsole: options.onConsole } : {}),
    });
    host.launch(route);
    if (host.tree() === null) {
      return {
        id: `launch:${route}`,
        kind: "launch",
        page: route,
        status: "FAIL",
        message: "the page produced no render tree",
        durationMs: Date.now() - started,
      };
    }
    return {
      id: `launch:${route}`,
      kind: "launch",
      page: route,
      status: "PASS",
      durationMs: Date.now() - started,
    };
  } catch (error) {
    const status = classifyConformanceError(error);
    return {
      id: `launch:${route}`,
      kind: "launch",
      page: route,
      status,
      message: messageOf(error),
      durationMs: Date.now() - started,
    };
  } finally {
    try {
      host?.close();
    } catch {
      // A host that already failed to start needs no second error.
    }
  }
}

/**
 * Build every page, then launch each declared page in a fresh host. A launch
 * probe is skipped when the build has errors, because a half-built package
 * cannot be launched honestly.
 */
export function runConformance(root: string, options: ConformanceOptions = {}): ConformanceReport {
  const build = runBuildProbe(root);
  const results: ConformanceResult[] = [...build.results];
  const routes = declaredRoutes((path) => readPackageFile(root, path));

  if (!build.ok) {
    for (const route of routes) {
      results.push({
        id: `launch:${route}`,
        kind: "launch",
        page: route,
        status: "SKIP",
        message: "the build has errors",
        durationMs: 0,
      });
    }
  } else {
    let sample: SamplePackage;
    try {
      sample = loadSample(root);
    } catch (error) {
      const status: ConformanceStatus =
        error instanceof SampleError ? "FAIL" : classifyConformanceError(error);
      results.push({
        id: "launch:load",
        kind: "launch",
        status,
        message: messageOf(error),
        durationMs: 0,
      });
      for (const route of routes) {
        results.push({
          id: `launch:${route}`,
          kind: "launch",
          page: route,
          status: "SKIP",
          message: "the package could not be loaded",
          durationMs: 0,
        });
      }
      return finish(root, build, results, options);
    }
    for (const route of routes) {
      results.push(launchOne(sample, route, options));
    }
  }

  return finish(root, build, results, options);
}

const PAGE_STATUSES = new Set<ConformanceStatus>([
  "PASS",
  "FAIL",
  "MISSING",
  "UNSUPPORTED",
  "EXPECTED_FAIL",
  "TIMEOUT",
  "SKIP",
]);

function pageStatus(value: unknown): ConformanceStatus {
  const text = typeof value === "string" ? value.toUpperCase() : "";
  if (text === "RUN") return "TIMEOUT";
  return PAGE_STATUSES.has(text as ConformanceStatus) ? (text as ConformanceStatus) : "FAIL";
}

/** True once a page's self-reported result list has no case still running. */
function pageResultsSettled(data: Record<string, unknown>): boolean {
  const results = data.results;
  if (!Array.isArray(results) || results.length === 0) return false;
  return results.every(
    (entry) => isRecord(entry) && typeof entry.status === "string" && entry.status.toUpperCase() !== "RUN",
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wait for a page to settle. Test pages publish a `results` array whose cases
 * start as `RUN`; a page without one is considered settled after a short quiet
 * period. A page that never finishes is cut off by the caller's timeout.
 */
async function settlePage(host: ReturnType<typeof createSampleHost>, timeoutMs: number): Promise<Record<string, unknown>> {
  const started = Date.now();
  let previous = "";
  while (Date.now() - started < timeoutMs) {
    await delay(50);
    const data = host.data();
    if (pageResultsSettled(data)) return data;
    const snapshot = JSON.stringify(data);
    if (snapshot === previous && Date.now() - started >= 300) return data;
    previous = snapshot;
  }
  return host.data();
}

/**
 * Turn a page's own reported state into cases. Two conventions are accepted:
 * a `results` array of `{ name, status }` objects, and any string field whose
 * value starts with a status word (`PASS: ...`, `FAIL: ...`).
 */
function pageCases(route: string, data: Record<string, unknown>): ConformanceResult[] {
  const results: ConformanceResult[] = [];
  const reported = data.results;
  if (Array.isArray(reported)) {
    reported.forEach((entry, index) => {
      if (!isRecord(entry)) return;
      const name = typeof entry.name === "string" && entry.name.length > 0 ? entry.name : `#${index}`;
      const raw = entry.status;
      const status = pageStatus(raw);
      const message = typeof entry.msg === "string" && entry.msg.length > 0 ? entry.msg : undefined;
      results.push({
        id: `case:${route}:${name}`,
        kind: "case",
        page: route,
        status,
        ...(message ? { message: message.slice(0, 500) } : {}),
        durationMs: 0,
      });
    });
  }
  for (const [key, value] of Object.entries(data)) {
    if (key === "results" || typeof value !== "string") continue;
    const match = /^(PASS|FAIL|MISSING|UNSUPPORTED|EXPECTED_FAIL|TIMEOUT|SKIP)(?::|\s|$)/.exec(value);
    if (!match) continue;
    results.push({
      id: `state:${route}:${key}`,
      kind: "case",
      page: route,
      status: pageStatus(match[1]),
      message: value.slice(match[0].length).trim().slice(0, 500),
      durationMs: 0,
    });
  }
  return results;
}

/**
 * Build, launch and settle every page, then read the cases the page reports.
 * The synchronous {@link runConformance} only proves that a page opens; this
 * probe also waits for its asynchronous tests and keeps their outcomes.
 */
export async function runRuntimeConformance(
  root: string,
  options: ConformanceOptions = {},
): Promise<ConformanceReport> {
  const build = runBuildProbe(root);
  const results: ConformanceResult[] = [...build.results];
  const routes = declaredRoutes((path) => readPackageFile(root, path));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (!build.ok) {
    for (const route of routes) {
      results.push({
        id: `launch:${route}`,
        kind: "launch",
        page: route,
        status: "SKIP",
        message: "the build has errors",
        durationMs: 0,
      });
    }
    return finish(root, build, results, options);
  }

  let sample: SamplePackage;
  try {
    sample = loadSample(root);
  } catch (error) {
    const status: ConformanceStatus =
      error instanceof SampleError ? "FAIL" : classifyConformanceError(error);
    results.push({
      id: "launch:load",
      kind: "launch",
      status,
      message: messageOf(error),
      durationMs: 0,
    });
    for (const route of routes) {
      results.push({
        id: `launch:${route}`,
        kind: "launch",
        page: route,
        status: "SKIP",
        message: "the package could not be loaded",
        durationMs: 0,
      });
    }
    return finish(root, build, results, options);
  }

  for (const route of routes) {
    const started = Date.now();
    let host: ReturnType<typeof createSampleHost> | null = null;
    try {
      host = createSampleHost(sample, {
        storage: new MemoryStorageAdapter(),
        hostTheme: options.theme ?? "light",
        ...(options.systemInfo ? { systemInfo: options.systemInfo } : {}),
        ...(options.menuButton ? { menuButton: options.menuButton } : {}),
        ...(options.batteryInfo ? { batteryInfo: options.batteryInfo } : {}),
        ...(options.onConsole ? { onConsole: options.onConsole } : {}),
      });
      host.launch(route);
      if (host.tree() === null) throw new SampleError("the page produced no render tree");
      const data = await settlePage(host, timeoutMs);
      results.push({
        id: `launch:${route}`,
        kind: "launch",
        page: route,
        status: "PASS",
        durationMs: Date.now() - started,
      });
      results.push(...pageCases(route, data));
    } catch (error) {
      results.push({
        id: `launch:${route}`,
        kind: "launch",
        page: route,
        status: classifyConformanceError(error),
        message: messageOf(error),
        durationMs: Date.now() - started,
      });
    } finally {
      try {
        host?.close();
      } catch {
        // A host that already failed to start needs no second error.
      }
    }
  }

  return finish(root, build, results, options);
}

function finish(
  root: string,
  build: { ok: boolean; diagnostics: ConformanceDiagnostic[] },
  results: ConformanceResult[],
  options: ConformanceOptions,
): ConformanceReport {
  const summary: ConformanceSummary = {
    PASS: 0,
    FAIL: 0,
    MISSING: 0,
    UNSUPPORTED: 0,
    EXPECTED_FAIL: 0,
    TIMEOUT: 0,
    SKIP: 0,
  };
  for (const result of results) summary[result.status] += 1;
  return {
    format: "qchat-conformance",
    version: 1,
    runtimeVersion: options.runtimeVersion ?? "unknown",
    generatedAt: new Date().toISOString(),
    root,
    build: { ok: build.ok, diagnostics: build.diagnostics },
    results,
    summary,
  };
}

/** Serialize a report for CI or a compatibility page; keys keep their order. */
export function conformanceJson(report: ConformanceReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
