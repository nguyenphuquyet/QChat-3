/**
 * Structural validation of a private project source upload (M9 task 4).
 *
 * A project is the developer's own source tree, not a compiled package: it
 * carries `.wxml`/`.wxss`/`.ts`/`.vue` files, which the package reader
 * deliberately refuses. This module therefore reads the archive with the same
 * hardened ZIP reader and its own extension allow-list, and checks the project
 * manifest (`app.json`) far enough that a stored revision is a project:
 *
 * - exactly one `app.json`, at the archive root or inside one top-level folder;
 * - every other file lives under that same folder;
 * - `pages` is a non-empty list of safe routes;
 * - `subPackages`/`subpackages`, when present, use safe roots and routes.
 *
 * It does not compile anything and does not validate the full manifest
 * contract. The compiler (M9 task 5) is the authority for that, and it runs
 * outside the Next build where the whole contracts package is importable. The
 * rules shared with the host (`isSafeRoute`, `isSafePackagePath`) come from the
 * contracts package's dependency-free validator, so the two cannot drift.
 */

import { createHash } from "node:crypto";

import {
  isRecord,
  isSafePackagePath,
  isSafeRoute,
} from "../../../../packages/miniapp-contracts/src/validate";
import { readZip, ZipError } from "./zip";

/** The route caps mirror the contracts manifest so an upload cannot declare
 * more pages than the installer would accept. */
const MAX_PAGES = 64;
const MAX_SUBPACKAGES = 16;
const MAX_SUBPACKAGE_PAGES = 64;
const MAX_MANIFEST_BYTES = 256 * 1024;
const RESERVED_ROOTS = new Set(["build", "npm", "node_modules"]);

const LIMITS = {
  maxEntries: 4096,
  maxEntryBytes: 8 * 1024 * 1024,
  maxTotalBytes: 32 * 1024 * 1024,
  maxArchiveBytes: 8 * 1024 * 1024,
};

/// Source files a Mini App project can legitimately contain: the WeChat-style
/// tree, the framework sources the compiler accepts, and the assets they
/// reference. Executables, archives and server scripts stay refused.
const SOURCE_EXTENSIONS = new Set([
  "wxml",
  "wxss",
  "wxs",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "tsx",
  "vue",
  "css",
  "scss",
  "sass",
  "less",
  "styl",
  "stylus",
  "json",
  "jsonc",
  "html",
  "htm",
  "txt",
  "md",
  "markdown",
  "yaml",
  "yml",
  "svg",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "avif",
  "ico",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "wav",
  "ogg",
  "m4a",
  "mp4",
  "webm",
  "wasm",
]);

export class SourceError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type InspectedSource = {
  /** SHA-256 of the uploaded archive, the revision's identity. */
  sha256: string;
  bytes: number;
  files: number;
  /** `""` for a flat archive, otherwise the single top-level folder. */
  root: string;
  pages: number;
  subPackages: number;
};

type SourceArchive = {
  entries: { name: string; bytes: Buffer }[];
  root: string;
  pages: number;
  subPackages: number;
};

function fail(code: string): never {
  throw new SourceError(code);
}

/** Validate an archive once and return what both the upload route and the
 * worker need: the entries, the folder they share, and the parsed manifest. */
function readSourceArchive(bytes: Buffer): SourceArchive {
  if (bytes.length === 0) fail("SOURCE_EMPTY");
  if (bytes.length > LIMITS.maxArchiveBytes) fail("SOURCE_TOO_LARGE");

  let entries;
  try {
    entries = readZip(bytes, LIMITS, SOURCE_EXTENSIONS);
  } catch (error) {
    if (error instanceof ZipError) fail(`SOURCE_${error.code}`);
    throw error;
  }

  const manifests = entries.filter(
    (entry) => entry.name === "app.json" || entry.name.endsWith("/app.json"),
  );
  if (manifests.length === 0) fail("SOURCE_MANIFEST_MISSING");
  if (manifests.length > 1) fail("SOURCE_MANIFEST_AMBIGUOUS");
  const manifest = manifests[0];
  const root = manifest.name.slice(0, -"app.json".length);
  if (root && (!root.endsWith("/") || root.slice(0, -1).includes("/")))
    fail("SOURCE_ROOT_MISMATCH");
  for (const entry of entries) {
    if (root && !entry.name.startsWith(root)) fail("SOURCE_ROOT_MISMATCH");
  }

  if (manifest.bytes.length > MAX_MANIFEST_BYTES) fail("SOURCE_MANIFEST_TOO_LARGE");
  let config: unknown;
  try {
    config = JSON.parse(manifest.bytes.toString("utf8"));
  } catch {
    fail("SOURCE_MANIFEST_INVALID");
  }
  if (!isRecord(config)) fail("SOURCE_MANIFEST_INVALID");

  const pages = config.pages;
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_PAGES)
    fail("SOURCE_MANIFEST_INVALID");
  const seen = new Set<string>();
  for (const page of pages) {
    if (!isSafeRoute(page) || page.includes("..")) fail("SOURCE_MANIFEST_INVALID");
    if (seen.has(page)) fail("SOURCE_MANIFEST_INVALID");
    seen.add(page);
  }

  const subPackages = config.subPackages ?? config.subpackages;
  let packageCount = 0;
  if (subPackages !== undefined && subPackages !== null) {
    if (!Array.isArray(subPackages) || subPackages.length > MAX_SUBPACKAGES)
      fail("SOURCE_MANIFEST_INVALID");
    const roots = new Set<string>();
    for (const entry of subPackages) {
      if (!isRecord(entry)) fail("SOURCE_MANIFEST_INVALID");
      const packageRoot = entry.root;
      if (
        typeof packageRoot !== "string" ||
        packageRoot.length > 128 ||
        !isSafePackagePath(packageRoot)
      )
        fail("SOURCE_MANIFEST_INVALID");
      if (
        packageRoot === "app" ||
        packageRoot.startsWith("app/") ||
        RESERVED_ROOTS.has(packageRoot.split("/")[0])
      )
        fail("SOURCE_MANIFEST_INVALID");
      for (const other of roots) {
        if (
          packageRoot.startsWith(`${other}/`) ||
          other.startsWith(`${packageRoot}/`)
        )
          fail("SOURCE_MANIFEST_INVALID");
      }
      roots.add(packageRoot);

      const routes = entry.pages;
      if (
        !Array.isArray(routes) ||
        routes.length === 0 ||
        routes.length > MAX_SUBPACKAGE_PAGES
      )
        fail("SOURCE_MANIFEST_INVALID");
      for (const route of routes) {
        if (!isSafeRoute(route) || route.includes(".."))
          fail("SOURCE_MANIFEST_INVALID");
        if (!isSafeRoute(`${packageRoot}/${route}`)) fail("SOURCE_MANIFEST_INVALID");
      }
      packageCount += 1;
    }
  }

  return { entries, root, pages: pages.length, subPackages: packageCount };
}

export function inspectSource(bytes: Buffer): InspectedSource {
  const archive = readSourceArchive(bytes);
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    files: archive.entries.length,
    root: archive.root,
    pages: archive.pages,
    subPackages: archive.subPackages,
  };
}

/**
 * The archive as a flat file map with the shared top-level folder removed, so
 * `app.json` is always at the root. The worker writes these files to a
 * temporary directory and compiles them; nothing here is extracted to a path
 * taken from the archive.
 */
export function extractSource(bytes: Buffer): {
  root: string;
  files: Map<string, Buffer>;
} {
  const archive = readSourceArchive(bytes);
  const files = new Map<string, Buffer>();
  for (const entry of archive.entries) {
    files.set(entry.name.slice(archive.root.length), entry.bytes);
  }
  return { root: archive.root, files };
}
