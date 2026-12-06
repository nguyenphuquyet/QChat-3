/**
 * Structural validation of an uploaded WeChat-native bundle (Slice 6).
 *
 * The IDE compiles with the official `wcc`/`wcsc` toolchain in
 * `@qchat/miniapp-wechat-runtime` and uploads the resulting ZIP. The server
 * never compiles: it reads the archive with the hardened ZIP reader, then hands
 * the extracted bytes to the dependency-free bundle contract so the digest the
 * IDE wrote is the digest the server stores and the phone verifies.
 *
 * `bundle-format.ts` is imported directly rather than through the package index:
 * it only touches `node:crypto`, so the Next/Turbopack build does not pull the
 * compiler (which spawns `wcc.exe`) into the request runtime.
 */

import { createHash } from "node:crypto";

import {
  BUNDLE_EXTENSIONS,
  checkBundle,
  type BundleManifest,
} from "../../../../packages/miniapp-wechat-runtime/src/bundle-format";
import { readZip, ZipError } from "./zip";

/** The request budget for one bundle; a compiled app is far smaller. */
export const MAX_BUNDLE_BYTES = 48 * 1024 * 1024;

const LIMITS = {
  maxEntries: 4096,
  maxEntryBytes: 32 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
  maxArchiveBytes: MAX_BUNDLE_BYTES,
};

export class BundleError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type InspectedBundle = {
  /** SHA-256 of the uploaded archive, the immutable object's identity. */
  sha256: string;
  bytes: number;
  files: number;
  manifest: BundleManifest;
  /** Publication metadata the IDE may have embedded. */
  appId: string | null;
  name: string | null;
  version: string | null;
  /** The Base Library the bundle was compiled against. */
  baseLibVersion: string;
  entryPage: string;
  pages: string[];
};

function fail(code: string): never {
  throw new BundleError(code);
}

function readArchive(bytes: Buffer) {
  try {
    return readZip(bytes, LIMITS, BUNDLE_EXTENSIONS);
  } catch (error) {
    if (error instanceof ZipError) fail(`BUNDLE_${error.code}`);
    throw error;
  }
}

/**
 * Validate an uploaded bundle and return everything the store persists.
 *
 * The three files both native hosts boot (`app-config.json`, `app-service.js`,
 * `app.wxml.js`) must be present, every artifact digest must match the bytes in
 * the archive, and the Base Library version must be a version the runtime can
 * report. A mismatch is a stable `BundleError` code, never a partial install.
 */
export function inspectBundle(bytes: Buffer): InspectedBundle {
  if (bytes.length === 0) fail("BUNDLE_EMPTY");
  if (bytes.length > MAX_BUNDLE_BYTES) fail("BUNDLE_TOO_LARGE");

  const entries = readArchive(bytes);
  const files = new Map(entries.map((entry) => [entry.name, entry.bytes]));

  const manifestBytes = files.get("manifest.json");
  if (!manifestBytes) fail("BUNDLE_MANIFEST_MISSING");
  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestBytes.toString("utf8"));
  } catch {
    fail("BUNDLE_MANIFEST_INVALID");
  }

  const result = checkBundle(parsed, (name) => files.get(name) ?? null);
  if (!result.ok) fail(result.code);
  const manifest = result.manifest;

  const version = manifest.baseLibrary.version;
  if (version !== null && !/^\d+\.\d+\.\d+$/.test(version))
    fail("BUNDLE_BASE_LIBRARY_INVALID");

  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    files: entries.length,
    manifest,
    appId: manifest.appId ?? null,
    name: manifest.name ?? null,
    version: manifest.version ?? null,
    baseLibVersion: version ?? "2.25.3",
    entryPage: manifest.entryPage,
    pages: manifest.pages,
  };
}
