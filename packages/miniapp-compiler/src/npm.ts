/**
 * Build-time npm bundling for the compatible CommonJS subset.
 *
 * WeChat resolves a bare `require("lodash")` through `miniprogram_npm`, a copy
 * of the package made by the developer tools. QChat does the same at build
 * time, but it writes the copy under `npm/` and rewrites the call to
 * `require("npm/lodash/index.js")`. The Service Runtime then needs no new
 * resolution rule: it already loads any package-relative path.
 *
 * The compatible subset is deliberately small and fails loudly:
 *
 * - CommonJS JavaScript only; no native addons (`binding.gyp`, `.node`), no
 *   Node built-ins and no JSON `require`.
 * - A literal `require` only. A dynamic call cannot be bundled.
 * - One version per bare specifier. Two files that resolve the same name to
 *   different package directories are a build error, not a silent choice.
 * - The package must be installable under the project's `node_modules`, which
 *   includes pnpm's symlinked layout.
 */

import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

import type { Diagnostic } from "./diagnostics.js";
import { isAllowedPackageFile } from "./package.js";
import { rewriteRequires, scanRequires } from "./require-scan.js";

export interface NpmBundleResult {
  ok: boolean;
  /** The input files plus the rewritten sources and the `npm/` copy. */
  files: Map<string, Buffer>;
  diagnostics: Diagnostic[];
  /** Bare specifier to the package path it was rewritten to. */
  packages: Record<string, string>;
}

/** Node built-ins have no meaning in the Service Runtime. */
const NODE_BUILTINS = new Set([
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console",
  "constants", "crypto", "dgram", "diagnostics_channel", "dns", "domain",
  "events", "fs", "http", "http2", "https", "inspector", "module", "net",
  "os", "path", "perf_hooks", "process", "punycode", "querystring",
  "readline", "repl", "stream", "string_decoder", "sys", "timers", "tls",
  "trace_events", "tty", "url", "util", "v8", "vm", "wasi", "worker_threads",
  "zlib",
]);

function diagnostic(file: string, message: string): Diagnostic {
  return { code: "COMPILER_DIAGNOSTIC", message, file, line: 1, column: 1 };
}

function isBuiltin(request: string): boolean {
  if (request.startsWith("node:")) return true;
  const root = request.split("/")[0];
  return NODE_BUILTINS.has(root);
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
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

function parseSpecifier(request: string): { name: string; subpath: string } | null {
  if (request.length === 0 || request.length > 256) return null;
  if (
    request.startsWith("/")
    || request.startsWith(".")
    || request.includes("\\")
    || request.includes("\0")
    || /^[A-Za-z]:/.test(request)
  ) {
    return null;
  }
  const parts = request.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  if (request.startsWith("@")) {
    if (parts.length < 2) return null;
    return { name: `${parts[0]}/${parts[1]}`, subpath: parts.slice(2).join("/") };
  }
  return { name: parts[0], subpath: parts.slice(1).join("/") };
}

/** Resolve a file, a `.js` file or a directory's `index.js`, inside `dir`. */
function resolveFile(dir: string, request: string): string | null {
  const base = join(dir, request);
  if (!isInside(dir, base)) return null;
  for (const candidate of [base, `${base}.js`, join(base, "index.js")]) {
    if (isFile(candidate)) return candidate;
  }
  return null;
}

interface ResolvedPackage {
  /** The real package directory. */
  dir: string;
  /** The bare name, including a scope. */
  name: string;
  /** The resolved entry file, relative to `dir`. */
  entry: string;
}

function resolvePackage(root: string, fromDir: string, request: string): ResolvedPackage | null {
  const parsed = parseSpecifier(request);
  if (!parsed) return null;

  let directory = fromDir;
  while (isInside(root, directory)) {
    const candidate = join(directory, "node_modules", ...parsed.name.split("/"));
    if (isDirectory(candidate)) {
      let real = candidate;
      try {
        real = realpathSync(candidate);
      } catch {
        real = candidate;
      }
      if (!isInside(root, real)) return null;
      const manifest = readJsonObject(join(real, "package.json"));
      if (!manifest) return null;
      const entry = parsed.subpath
        ? resolveFile(real, parsed.subpath)
        : resolveFile(real, typeof manifest.main === "string" ? manifest.main : "index.js")
          ?? resolveFile(real, "index.js");
      if (!entry) return null;
      if (!entry.endsWith(".js")) return null;
      return { dir: real, name: parsed.name, entry: toPosix(relative(real, entry)) };
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

function packageOutput(name: string, entry: string): string {
  return `npm/${name}/${entry}`;
}

function walkFiles(directory: string, visit: (path: string, relativePath: string) => void): void {
  const seen = new Set<string>();
  const walk = (current: string, prefix: string): void => {
    let real: string;
    try {
      real = realpathSync(current);
    } catch {
      return;
    }
    if (seen.has(real)) return;
    seen.add(real);
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".bin" || entry.name === ".git") continue;
      const absolute = join(current, entry.name);
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (isDirectory(absolute)) {
        walk(absolute, path);
        continue;
      }
      if (isFile(absolute)) visit(absolute, path);
    }
  };
  walk(directory, "");
}

export function bundleNpmModules(
  root: string,
  input: ReadonlyMap<string, Buffer>,
  /** The project directory that owns `node_modules`; defaults to `root`. */
  resolveRoot: string = root,
): NpmBundleResult {
  const files = new Map(input);
  const diagnostics: Diagnostic[] = [];
  const packages: Record<string, string> = {};
  const resolvedDirs: Record<string, string> = {};
  const copied = new Set<string>();
  const pending: Array<{ path: string; dir: string }> = [];
  const processed = new Set<string>();

  function fail(file: string, message: string): void {
    diagnostics.push(diagnostic(file, message));
  }

  function copyPackage(resolved: ResolvedPackage, requestedFrom: string): void {
    if (copied.has(resolved.dir)) return;
    copied.add(resolved.dir);
    const manifest = readJsonObject(join(resolved.dir, "package.json"));
    if (manifest?.gypfile === true) {
      fail(requestedFrom, `npm package "${resolved.name}" has a native binding.`);
      return;
    }
    walkFiles(resolved.dir, (absolute, path) => {
      if (path === "binding.gyp" || path.endsWith(".node")) {
        fail(requestedFrom, `npm package "${resolved.name}" has a native addon (${path}).`);
        return;
      }
      if (!isAllowedPackageFile(path)) return;
      const target = packageOutput(resolved.name, path);
      files.set(target, readFileSync(absolute));
      if (path.endsWith(".js")) pending.push({ path: target, dir: dirname(absolute) });
    });
  }

  function enqueueInitial(): void {
    for (const path of input.keys()) {
      if (!path.endsWith(".js") || path.startsWith("npm/")) continue;
      pending.push({ path, dir: dirname(join(root, path)) });
    }
  }

  function relativeRequest(from: string, request: string): boolean {
    if (request.endsWith(".json")) {
      fail(from, `require("${request}") loads JSON, which the Service Runtime cannot evaluate.`);
      return true;
    }
    const extension = request.slice(request.lastIndexOf("/") + 1);
    if (extension.includes(".") && !extension.endsWith(".js")) {
      fail(from, `require("${request}") is not a JavaScript module.`);
      return true;
    }
    return false;
  }

  enqueueInitial();
  while (pending.length > 0) {
    const item = pending.shift() as { path: string; dir: string };
    if (processed.has(item.path)) continue;
    processed.add(item.path);
    const source = files.get(item.path);
    if (!source) continue;
    const text = source.toString("utf8");
    const scan = scanRequires(text);
    if (scan.dynamic) {
      fail(item.path, "A dynamic require() cannot be bundled; use a string literal.");
      continue;
    }

    const result = rewriteRequires(text, (request) => {
      if (request.startsWith(".")) {
        relativeRequest(item.path, request);
        return null;
      }
      if (request.startsWith("npm/")) {
        if (!files.has(request)) {
          fail(item.path, `require("${request}") points at a missing bundled file.`);
        }
        return null;
      }
      if (isBuiltin(request)) {
        fail(item.path, `require("${request}") is a Node built-in, which the Service Runtime does not provide.`);
        return null;
      }
      const resolved = resolvePackage(resolveRoot, item.dir, request);
      if (!resolved) {
        fail(item.path, `require("${request}") cannot be resolved from node_modules.`);
        return null;
      }
      const output = packageOutput(resolved.name, resolved.entry);
      const previousDir = resolvedDirs[request];
      if (previousDir !== undefined && previousDir !== resolved.dir) {
        fail(
          item.path,
          `require("${request}") resolves to two package directories ("${previousDir}" and "${resolved.dir}"); one version per package is supported.`,
        );
        return null;
      }
      resolvedDirs[request] = resolved.dir;
      const previous = packages[request];
      if (previous !== undefined && previous !== output) {
        fail(
          item.path,
          `require("${request}") resolves to both "${previous}" and "${output}"; one version per package is supported.`,
        );
        return null;
      }
      packages[request] = output;
      copyPackage(resolved, item.path);
      return output;
    });

    if (result.rewritten > 0) files.set(item.path, Buffer.from(result.code, "utf8"));
  }

  if (diagnostics.length > 0) {
    return { ok: false, files: new Map(input), diagnostics, packages };
  }
  return { ok: true, files, diagnostics, packages };
}
