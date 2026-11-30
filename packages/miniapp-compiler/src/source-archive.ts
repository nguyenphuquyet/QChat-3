/**
 * Deterministic source archive for project uploads (M10 task 7).
 *
 * The server pins a build to the SHA-256 of the uploaded archive, so uploading
 * an unchanged folder must produce the same bytes every time. This writer
 * therefore:
 *
 * - walks the package directory in sorted order and writes entries sorted by
 *   path;
 * - stores every entry uncompressed (method 0) and with a zero DOS timestamp,
 *   so no zlib or platform clock can change the bytes;
 * - skips VCS/dependency/build folders (`.git`, `node_modules`, `.qchat`, ...)
 *   and OS noise (`.DS_Store`, `Thumbs.db`, `desktop.ini`);
 * - refuses symlinks, unsafe paths and a folder without a root `app.json`.
 *
 * The ZIP container itself is the compiler's `makeZip`, the same writer the
 * signed package uses, so the server's hardened reader accepts both.
 */

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { isSafePackagePath } from "@qchat/miniapp-contracts";

import { crc32, makeZip, type ZipEntry } from "./package.js";

export interface SourceArchiveLimits {
  /** Files in the archive; defaults to 4000. */
  maxFiles?: number;
  /** One file's bytes; defaults to 8 MB. */
  maxFileBytes?: number;
  /** Whole archive bytes, matching the server's upload limit; defaults to 8 MB. */
  maxArchiveBytes?: number;
}

export interface SourceArchiveFile {
  path: string;
  bytes: number;
}

export interface SourceArchive {
  root: string;
  files: SourceArchiveFile[];
  bytes: Uint8Array;
  /** SHA-256 of `bytes`, hex. */
  sha256: string;
  size: number;
  rawBytes: number;
}

export interface SourceArchiveError {
  code: string;
  message: string;
}

export type SourceArchiveResult =
  | { ok: true; archive: SourceArchive }
  | { ok: false; error: SourceArchiveError };

const DEFAULT_LIMITS: Required<SourceArchiveLimits> = {
  maxFiles: 4000,
  maxFileBytes: 8 * 1024 * 1024,
  maxArchiveBytes: 8 * 1024 * 1024,
};

const SKIP_DIRECTORIES = new Set([
  ".git",
  ".qchat",
  "node_modules",
  ".svn",
  ".hg",
  ".next",
  ".turbo",
  ".dart_tool",
  "target",
  "__pycache__",
  ".idea",
  ".gradle",
  "Pods",
]);

const SKIP_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

class SourceArchiveFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Collected {
  path: string;
  bytes: Buffer;
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

function walk(
  directory: string,
  prefix: string,
  collected: Collected[],
  limits: Required<SourceArchiveLimits>,
): void {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort(byName)) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink()) {
      throw new SourceArchiveFailure(
        "SOURCE_SYMLINK",
        `The source folder contains a symlink (${relative}); upload real files instead.`,
      );
    }
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      walk(join(directory, entry.name), relative, collected, limits);
      continue;
    }
    if (!entry.isFile()) continue;
    if (SKIP_FILES.has(entry.name)) continue;
    if (!isSafePackagePath(relative)) {
      throw new SourceArchiveFailure(
        "SOURCE_UNSAFE_PATH",
        `The source folder contains a path the server would refuse: ${JSON.stringify(relative)}.`,
      );
    }
    const bytes = readFileSync(join(directory, entry.name));
    if (bytes.length > limits.maxFileBytes) {
      throw new SourceArchiveFailure(
        "SOURCE_FILE_TOO_LARGE",
        `${relative} is larger than the ${limits.maxFileBytes} byte per-file limit.`,
      );
    }
    collected.push({ path: relative, bytes });
    if (collected.length > limits.maxFiles) {
      throw new SourceArchiveFailure(
        "SOURCE_TOO_MANY_FILES",
        `The source folder has more than ${limits.maxFiles} files.`,
      );
    }
  }
}

/**
 * Build the deterministic archive for `root`. Never throws: every refusal is a
 * typed error the sidecar can print.
 */
export function createSourceArchive(
  root: string,
  options: { limits?: SourceArchiveLimits } = {},
): SourceArchiveResult {
  const projectRoot = resolve(root);
  const limits: Required<SourceArchiveLimits> = {
    ...DEFAULT_LIMITS,
    ...options.limits,
  };
  try {
    let stats;
    try {
      stats = statSync(projectRoot);
    } catch {
      throw new SourceArchiveFailure(
        "SOURCE_NOT_FOUND",
        `The project folder does not exist: ${projectRoot}`,
      );
    }
    if (!stats.isDirectory()) {
      throw new SourceArchiveFailure(
        "SOURCE_NOT_FOUND",
        `The project path is not a folder: ${projectRoot}`,
      );
    }

    const collected: Collected[] = [];
    walk(projectRoot, "", collected, limits);
    if (!collected.some((file) => file.path === "app.json")) {
      throw new SourceArchiveFailure(
        "SOURCE_MISSING_MANIFEST",
        "The project folder has no app.json at its root.",
      );
    }
    collected.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

    const entries: ZipEntry[] = collected.map((file) => ({
      name: file.path,
      bytes: file.bytes,
      method: 0,
      crc: crc32(file.bytes),
    }));
    const bytes = makeZip(entries);
    if (bytes.length > limits.maxArchiveBytes) {
      throw new SourceArchiveFailure(
        "SOURCE_TOO_LARGE",
        `The source archive is ${bytes.length} bytes; the limit is ${limits.maxArchiveBytes}.`,
      );
    }

    const rawBytes = collected.reduce((total, file) => total + file.bytes.length, 0);
    return {
      ok: true,
      archive: {
        root: projectRoot,
        files: collected.map((file) => ({ path: file.path, bytes: file.bytes.length })),
        bytes,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        size: bytes.length,
        rawBytes,
      },
    };
  } catch (cause) {
    if (cause instanceof SourceArchiveFailure) {
      return { ok: false, error: { code: cause.code, message: cause.message } };
    }
    return {
      ok: false,
      error: {
        code: "SOURCE_ARCHIVE_FAILED",
        message: cause instanceof Error ? cause.message : String(cause),
      },
    };
  }
}
