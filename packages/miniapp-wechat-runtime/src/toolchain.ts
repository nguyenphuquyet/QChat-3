import crypto from "node:crypto";
import fs, { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Locations of the compiler binaries shipped inside the installed WeChat
 * DevTools. We never download or mirror these; they are taken from the local
 * install so a build always uses the exact toolchain the IDE uses.
 */
export interface WechatToolchain {
  /** Root of the installed DevTools. */
  devToolsRoot: string;
  /** Absolute path to wcc.exe (WXML -> JS). */
  wcc: string;
  /** Absolute path to wcsc.exe (WXSS -> JS). */
  wcsc: string;
}

/**
 * An extracted Base Library (`WAService.js` + `WAWebview.js`). The DevTools ship
 * it as a `.wxvpkg`; either the caller extracts it or it comes from the runtime
 * this package vendors under `runtime/<version>/`.
 */
export interface WechatBaseLibrary {
  dir: string;
  service: string;
  webview: string;
  /** Base Library version read from `WAVersion.json` when present. */
  version?: string;
  /** Base Library build time read from `WAVersion.json` when present. */
  updateTime?: string;
  /** Verified manifest, when the directory is the repo-packaged runtime. */
  manifest?: RuntimeManifest;
}

/** One file recorded by `runtime-manifest.json`. */
export interface RuntimeFileEntry {
  name: string;
  role: string;
  bytes: number;
  sha256: string;
}

/** `runtime/<version>/runtime-manifest.json`. */
export interface RuntimeManifest {
  format: string;
  formatVersion: number;
  name?: string;
  version: string;
  updateTime?: string;
  source?: string;
  license?: string;
  files: RuntimeFileEntry[];
}

/**
 * The Base Library this repository vendors. ADR 005 pins 3.18.1 as the
 * *behaviour reference* for the independent runtime; the official tier boots an
 * actual artifact, and 2.25.3 is the version the extracted `.wxvpkg` the project
 * has measured against was built from.
 */
export const PINNED_BASE_LIBRARY_VERSION = "2.25.3";
export const RUNTIME_MANIFEST_NAME = "runtime-manifest.json";
export const RUNTIME_FORMAT = "qchat-wechat-runtime";

/** Root of this package (`packages/miniapp-wechat-runtime`). */
export const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Default install root observed on this machine. Overridable per call or env. */
export const DEFAULT_DEVTOOLS_ROOT = "D:\\WX DEV TOOL\\wechat-devtools-win";

/** The repo-packaged runtime directory for [version]. */
export function repoRuntimeDir(
  version: string = PINNED_BASE_LIBRARY_VERSION,
): string {
  const candidates = [
    // Running from the package source (tests, server, unbundled imports).
    path.join(PACKAGE_ROOT, "runtime", version),
    // A bundled sidecar ships the runtime next to its resources directory.
    path.join(PACKAGE_ROOT, "wechat-runtime", version),
  ];
  // Running the sidecar from the monorepo (for example `tauri dev`): walk up
  // from the module itself until the package checkout is found.
  for (const root of repoSearchRoots()) {
    candidates.push(
      path.join(root, "packages", "miniapp-wechat-runtime", "runtime", version),
    );
  }
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "WAService.js"))) return candidate;
  }
  return candidates[0];
}

/** Ancestor directories that may contain the monorepo checkout. */
function repoSearchRoots(): string[] {
  const roots: string[] = [];
  const configured = process.env.QCHAT_REPO_ROOT?.trim();
  if (configured) roots.push(configured);
  for (const start of [
    path.dirname(fileURLToPath(import.meta.url)),
    PACKAGE_ROOT,
  ]) {
    let dir = path.resolve(start);
    for (;;) {
      roots.push(dir);
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return unique(roots);
}

function unique(values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const normalized = path.normalize(value);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * Find `wcc.exe` / `wcsc.exe` inside a DevTools install.
 *
 * Search order: explicit argument, `QCHAT_WECHAT_DEVTOOLS`, then the default
 * install root. Returns `null` when the binaries are not present, so callers
 * (and tests) can skip cleanly instead of failing.
 */
export function findToolchain(explicitRoot?: string): WechatToolchain | null {
  const roots = unique([
    explicitRoot,
    process.env.QCHAT_WECHAT_DEVTOOLS,
    DEFAULT_DEVTOOLS_ROOT,
  ]);

  for (const root of roots) {
    const wcc = path.join(
      root,
      "tmp",
      "asar-full",
      "node_modules",
      "wcc-exec",
      "wcc.exe",
    );
    const wcsc = path.join(
      root,
      "tmp",
      "asar-full",
      "node_modules",
      "wcc-exec",
      "wcsc.exe",
    );
    if (existsSync(wcc) && existsSync(wcsc)) {
      return { devToolsRoot: root, wcc, wcsc };
    }
  }
  return null;
}

/**
 * Find a Base Library.
 *
 * Search order: explicit directory, `QCHAT_WECHAT_BASE_LIBRARY`, the
 * repo-packaged `runtime/2.25.3`, then a legacy `vendor/wechat-base/<version>`
 * folder. The repo runtime is checksum-verified, so a corrupted checkout fails
 * loudly instead of silently running a different base library.
 *
 * Returns `null` only when no candidate contains `WAService.js` and
 * `WAWebview.js`.
 */
export function findBaseLibrary(
  explicitDir?: string,
): WechatBaseLibrary | null {
  return resolveBaseLibrary(explicitDir);
}

/**
 * Resolve the Base Library a build or host should boot.
 *
 * Same order as [findBaseLibrary]. The explicit and environment directories are
 * treated as caller-managed extractions; the repo runtime is verified against
 * its `runtime-manifest.json`.
 */
export function resolveBaseLibrary(
  explicitDir?: string,
  options: { verify?: boolean } = {},
): WechatBaseLibrary | null {
  const repoDir = repoRuntimeDir();
  const candidates = unique([
    explicitDir,
    process.env.QCHAT_WECHAT_BASE_LIBRARY,
    repoDir,
    path.join(PACKAGE_ROOT, "vendor", "wechat-base", PINNED_BASE_LIBRARY_VERSION),
    path.join(PACKAGE_ROOT, "vendor", "wechat-base"),
  ]);

  const normalizedRepoDir = path.normalize(repoDir);
  for (const dir of candidates) {
    const service = path.join(dir, "WAService.js");
    const webview = path.join(dir, "WAWebview.js");
    if (!existsSync(service) || !existsSync(webview)) continue;

    let manifest: RuntimeManifest | undefined;
    if (path.normalize(dir) === normalizedRepoDir && options.verify !== false) {
      const verification = verifyRuntimeManifest(dir);
      if (!verification.ok) {
        throw new Error(
          `The repo-packaged Base Library ${PINNED_BASE_LIBRARY_VERSION} is ` +
            `corrupt: ${verification.message}`,
        );
      }
      manifest = verification.manifest;
    }

    const metadata = readBaseLibraryVersion(dir);
    return { dir, service, webview, ...metadata, manifest };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Parse and shape-check a runtime manifest. Returns null when malformed. */
export function parseRuntimeManifest(raw: unknown): RuntimeManifest | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.format !== "string") return null;
  if (typeof raw.formatVersion !== "number") return null;
  if (typeof raw.version !== "string") return null;
  if (!Array.isArray(raw.files)) return null;

  const files: RuntimeFileEntry[] = [];
  for (const entry of raw.files) {
    if (!isRecord(entry)) return null;
    const { name, role, bytes, sha256 } = entry;
    if (typeof name !== "string" || typeof role !== "string") return null;
    if (typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 0) {
      return null;
    }
    if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) {
      return null;
    }
    files.push({ name, role, bytes, sha256 });
  }

  return {
    format: raw.format,
    formatVersion: raw.formatVersion,
    name: typeof raw.name === "string" ? raw.name : undefined,
    version: raw.version,
    updateTime: typeof raw.updateTime === "string" ? raw.updateTime : undefined,
    source: typeof raw.source === "string" ? raw.source : undefined,
    license: typeof raw.license === "string" ? raw.license : undefined,
    files,
  };
}

/** Read `runtime-manifest.json` from [dir], or null when absent/malformed. */
export function readRuntimeManifest(dir: string): RuntimeManifest | null {
  const file = path.join(dir, RUNTIME_MANIFEST_NAME);
  if (!existsSync(file)) return null;
  try {
    return parseRuntimeManifest(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

/** SHA-256 of a file, lowercase hex. */
export function sha256File(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export type RuntimeVerification =
  | { ok: true; dir: string; manifest: RuntimeManifest }
  | { ok: false; dir: string; code: string; message: string; file?: string };

/**
 * Verify every file a runtime manifest lists: presence, byte size and SHA-256.
 *
 * The manifest is the contract between the vendored artifact and the host, so a
 * mismatch is a hard failure rather than a warning.
 */
export function verifyRuntimeManifest(
  dir: string,
  manifest: RuntimeManifest | null = readRuntimeManifest(dir),
): RuntimeVerification {
  if (!manifest) {
    return {
      ok: false,
      dir,
      code: "runtime-manifest-missing",
      message: `${RUNTIME_MANIFEST_NAME} is missing or malformed in ${dir}`,
    };
  }
  if (manifest.format !== RUNTIME_FORMAT) {
    return {
      ok: false,
      dir,
      code: "runtime-manifest-format",
      message: `unsupported runtime format "${manifest.format}"`,
    };
  }
  if (manifest.files.length === 0) {
    return {
      ok: false,
      dir,
      code: "runtime-manifest-empty",
      message: "runtime manifest lists no files",
    };
  }

  for (const entry of manifest.files) {
    if (
      entry.name !== path.basename(entry.name) ||
      entry.name.startsWith(".") ||
      entry.name.includes("/") ||
      entry.name.includes("\\")
    ) {
      return {
        ok: false,
        dir,
        code: "runtime-file-name",
        message: `illegal runtime file name "${entry.name}"`,
        file: entry.name,
      };
    }
    const file = path.join(dir, entry.name);
    if (!existsSync(file)) {
      return {
        ok: false,
        dir,
        code: "runtime-file-missing",
        message: `${entry.name} is missing`,
        file: entry.name,
      };
    }
    const bytes = fs.statSync(file).size;
    if (bytes !== entry.bytes) {
      return {
        ok: false,
        dir,
        code: "runtime-file-size",
        message: `${entry.name} is ${bytes} bytes, expected ${entry.bytes}`,
        file: entry.name,
      };
    }
    const digest = sha256File(file);
    if (digest !== entry.sha256) {
      return {
        ok: false,
        dir,
        code: "runtime-file-sha256",
        message: `${entry.name} has SHA-256 ${digest}, expected ${entry.sha256}`,
        file: entry.name,
      };
    }
  }

  return { ok: true, dir, manifest };
}

/**
 * Read the Base Library build metadata the DevTools derive from
 * `WAVersion.json` (also embedded as `r.version`/`r.updateTime` in
 * `WAService.js`). Missing or malformed metadata is not fatal.
 */
function readBaseLibraryVersion(
  dir: string,
): { version?: string; updateTime?: string } {
  const file = path.join(dir, "WAVersion.json");
  if (!existsSync(file)) return {};
  try {
    const json = JSON.parse(fs.readFileSync(file, "utf8")) as {
      version?: unknown;
      updateTime?: unknown;
    };
    return {
      version: typeof json.version === "string" ? json.version : undefined,
      updateTime:
        typeof json.updateTime === "string" ? json.updateTime : undefined,
    };
  } catch {
    return {};
  }
}
