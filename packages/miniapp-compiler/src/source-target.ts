/**
 * Source-target detection (specification section 6).
 *
 * QChat builds a WeChat Mini Program, so a project may hand us three shapes:
 *
 * - `native`: `app.json` at the project root (or at `project.config.json`'s
 *   `miniprogramRoot`).
 * - `uniapp`: a generated `mp-weixin` tree under `dist/dev/mp-weixin`,
 *   `dist/build/mp-weixin` or `unpackage/dist/...`, with `@dcloudio/uni-app`
 *   in the project's dependencies.
 * - `taro`: a generated `mp-weixin` tree under `dist`, with `@tarojs/taro` in
 *   the project's dependencies.
 *
 * Detection never compiles the framework source. It locates the generated
 * Mini Program directory and then the ordinary compiler takes over. A project
 * whose output is missing is an error: silently building the framework source
 * would ship a tree the runtime cannot execute.
 */

import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

import type { Diagnostic } from "./diagnostics.js";

export type SourceTarget = "native" | "uniapp" | "taro";

export interface SourceTargetResult {
  ok: boolean;
  target: SourceTarget;
  /** Mini Program root, relative to the input directory ("" for itself). */
  root: string;
  /** The framework detected from the project manifest, if any. */
  framework: SourceTarget;
  diagnostics: Diagnostic[];
}

/** `app.json` keys QChat cannot execute; a build must fail, not ignore them. */
const UNSUPPORTED_APP_KEYS = ["plugins", "workers", "functionalPages"] as const;

const GENERATED_ROOTS = [
  "dist/dev/mp-weixin",
  "dist/build/mp-weixin",
  "unpackage/dist/dev/mp-weixin",
  "unpackage/dist/build/mp-weixin",
  "dist",
] as const;

function diagnostic(file: string, message: string): Diagnostic {
  return { code: "COMPILER_DIAGNOSTIC", message, file, line: 1, column: 1 };
}

function readJsonObject(path: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Normalize a `miniprogramRoot` and reject anything that escapes the project. */
function normalizeRoot(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let root = value.trim();
  if (root === "" || root === "./") return "";
  if (root.includes("\\") || root.includes("\0") || root.startsWith("/")) return null;
  while (root.startsWith("./")) root = root.slice(2);
  while (root.endsWith("/")) root = root.slice(0, -1);
  const segments = root.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null;
  }
  return root;
}

function frameworkOf(manifest: Record<string, unknown> | null): SourceTarget {
  if (!manifest) return "native";
  const dependencies = {
    ...(typeof manifest.dependencies === "object" && manifest.dependencies !== null
      ? (manifest.dependencies as Record<string, unknown>)
      : {}),
    ...(typeof manifest.devDependencies === "object" && manifest.devDependencies !== null
      ? (manifest.devDependencies as Record<string, unknown>)
      : {}),
  };
  const names = Object.keys(dependencies);
  if (names.some((name) => name === "@tarojs/taro" || name.startsWith("@tarojs/"))) return "taro";
  if (names.some((name) => name === "@dcloudio/uni-app" || name.startsWith("@dcloudio/uni-"))) {
    return "uniapp";
  }
  return "native";
}

function appManifestAt(root: string, relativeRoot: string): { ok: boolean; diagnostics: Diagnostic[] } {
  const appJson = relativeRoot === "" ? "app.json" : `${relativeRoot}/app.json`;
  const appJs = relativeRoot === "" ? "app.js" : `${relativeRoot}/app.js`;
  const diagnostics: Diagnostic[] = [];
  if (!isFile(join(root, appJson))) {
    diagnostics.push(diagnostic(appJson, "app.json is missing from the Mini Program root."));
    return { ok: false, diagnostics };
  }
  if (!isFile(join(root, appJs))) {
    diagnostics.push(diagnostic(appJs, "app.js is missing from the Mini Program root."));
  }
  const manifest = readJsonObject(join(root, appJson));
  if (!manifest) {
    diagnostics.push(diagnostic(appJson, "app.json is not a JSON object."));
    return { ok: false, diagnostics };
  }
  for (const key of UNSUPPORTED_APP_KEYS) {
    if (manifest[key] !== undefined) {
      diagnostics.push(
        diagnostic(appJson, `"${key}" is not supported by the QChat runtime.`),
      );
    }
  }
  return { ok: diagnostics.length === 0, diagnostics };
}

/**
 * Find the generated Mini Program tree in a project directory.
 *
 * The explicit `miniprogramRoot` wins. Otherwise a framework project is
 * searched in its usual generated locations, and a native project must have
 * `app.json` at the root.
 */
export function detectSourceTarget(root: string): SourceTargetResult {
  const project = readJsonObject(join(root, "project.config.json"));
  const manifest = readJsonObject(join(root, "package.json"));
  const framework = frameworkOf(manifest);

  const explicit = project?.miniprogramRoot !== undefined
    ? normalizeRoot(project.miniprogramRoot)
    : null;
  if (project?.miniprogramRoot !== undefined && explicit === null) {
    return {
      ok: false,
      target: framework,
      root: "",
      framework,
      diagnostics: [
        diagnostic("project.config.json", "miniprogramRoot is not a safe relative directory."),
      ],
    };
  }

  const candidates: string[] = [];
  if (explicit !== null) {
    candidates.push(explicit);
  } else if (framework !== "native") {
    for (const generated of GENERATED_ROOTS) candidates.push(generated);
    candidates.push("");
  } else {
    candidates.push("");
  }

  for (const candidate of candidates) {
    if (!isDirectory(join(root, candidate))) continue;
    if (!isFile(join(root, candidate === "" ? "app.json" : `${candidate}/app.json`))) continue;
    const checked = appManifestAt(root, candidate);
    return {
      ok: checked.ok,
      target: framework === "native" ? "native" : framework,
      root: candidate,
      framework,
      diagnostics: checked.diagnostics,
    };
  }

  const hint = framework === "native"
    ? "app.json was not found at the project root."
    : `${framework} output was not found; run the framework's mp-weixin build first.`;
  return {
    ok: false,
    target: framework,
    root: "",
    framework,
    diagnostics: [diagnostic("app.json", hint)],
  };
}

/** True when `path` stays inside `root`; used by callers that resolve roots. */
export function isInsideRoot(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}
