import { createHash } from "node:crypto";

/**
 * The published `qchat-miniapp-bundle` manifest contract.
 *
 * This module is deliberately dependency-free apart from `node:crypto`: the
 * server imports it from its Next runtime and must not pull in the compiler
 * (which spawns `wcc.exe`) just to validate an upload. `bundle.ts` re-exports
 * everything here, so callers still import from the package root.
 */

export const BUNDLE_FORMAT = "qchat-miniapp-bundle";
export const BUNDLE_FORMAT_VERSION = 1;

export interface FileDigest {
  bytes: number;
  sha256: string;
}

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  formatVersion: number;
  createdAt: string;
  /** Set by the IDE/server when the bundle is published. */
  appId?: string;
  name?: string;
  version?: string;
  entryPage: string;
  pages: string[];
  components: string[];
  wxs: string[];
  baseLibrary: {
    version: string | null;
    updateTime: string | null;
    service: FileDigest & { name: string };
    webview: FileDigest & { name: string };
  };
  toolchain: {
    devToolsRoot: string;
    wcc: FileDigest & { name: string };
    wcsc: FileDigest & { name: string };
    wxssVersion: string | null;
  };
  artifacts: Record<string, FileDigest>;
}

/** A bundle that does not match the published `qchat-miniapp-bundle` contract. */
export class BundleManifestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BundleManifestError";
  }
}

function invalid(code: string, message: string): never {
  throw new BundleManifestError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDigest(value: unknown): value is FileDigest {
  return (
    isRecord(value) &&
    typeof value.sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(value.sha256) &&
    typeof value.bytes === "number" &&
    Number.isInteger(value.bytes) &&
    value.bytes >= 0
  );
}

function isRoute(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512)
    return false;
  if (value.startsWith("/") || value.includes("\\")) return false;
  return value
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * Validate the shape of a bundle manifest.
 *
 * This only checks the JSON contract; it never reads a file. Use
 * {@link verifyBundleManifest} to also prove that the artifacts on disk are the
 * ones the manifest describes.
 */
export function parseBundleManifest(value: unknown): BundleManifest {
  if (!isRecord(value))
    invalid("BUNDLE_MANIFEST_INVALID", "manifest is not an object");
  if (value.format !== BUNDLE_FORMAT)
    invalid("BUNDLE_MANIFEST_INVALID", `not a ${BUNDLE_FORMAT} manifest`);
  if (value.formatVersion !== BUNDLE_FORMAT_VERSION)
    invalid(
      "BUNDLE_FORMAT_UNSUPPORTED",
      `unsupported bundle format version ${String(value.formatVersion)}`,
    );
  if (
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt))
  )
    invalid("BUNDLE_MANIFEST_INVALID", "createdAt must be an ISO timestamp");

  const entryPage = value.entryPage;
  if (!isRoute(entryPage))
    invalid("BUNDLE_MANIFEST_INVALID", "entryPage must be a safe route");
  const pages = value.pages;
  if (!Array.isArray(pages) || pages.length === 0)
    invalid("BUNDLE_MANIFEST_INVALID", "pages must be a non-empty array");
  if (!pages.every(isRoute))
    invalid("BUNDLE_MANIFEST_INVALID", "every page must be a safe route");
  if (new Set(pages).size !== pages.length)
    invalid("BUNDLE_MANIFEST_INVALID", "a page is declared twice");
  if (!pages.includes(entryPage))
    invalid("BUNDLE_MANIFEST_INVALID", "entryPage is not one of the pages");

  for (const key of ["components", "wxs"] as const) {
    const list = value[key];
    if (!Array.isArray(list) || !list.every((item) => typeof item === "string"))
      invalid("BUNDLE_MANIFEST_INVALID", `${key} must be a string array`);
  }

  const base = value.baseLibrary;
  if (!isRecord(base)) invalid("BUNDLE_MANIFEST_INVALID", "baseLibrary is missing");
  if (base.version !== null && typeof base.version !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "baseLibrary.version must be a string");
  if (base.updateTime !== null && typeof base.updateTime !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "baseLibrary.updateTime must be a string");
  for (const key of ["service", "webview"] as const) {
    const entry = base[key];
    if (!isRecord(entry) || typeof entry.name !== "string" || !isDigest(entry))
      invalid("BUNDLE_MANIFEST_INVALID", `baseLibrary.${key} is not a digest`);
  }

  const toolchain = value.toolchain;
  if (!isRecord(toolchain) || typeof toolchain.devToolsRoot !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "toolchain is missing");
  for (const key of ["wcc", "wcsc"] as const) {
    const entry = toolchain[key];
    if (!isRecord(entry) || typeof entry.name !== "string" || !isDigest(entry))
      invalid("BUNDLE_MANIFEST_INVALID", `toolchain.${key} is not a digest`);
  }
  if (toolchain.wxssVersion !== null && typeof toolchain.wxssVersion !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "toolchain.wxssVersion must be a string");

  const artifacts = value.artifacts;
  if (!isRecord(artifacts))
    invalid("BUNDLE_MANIFEST_INVALID", "artifacts is missing");
  let total = 0;
  for (const [name, digest] of Object.entries(artifacts)) {
    if (!isRoute(name))
      invalid("BUNDLE_MANIFEST_INVALID", `artifact path is unsafe: ${name}`);
    if (name === "manifest.json")
      invalid("BUNDLE_MANIFEST_INVALID", "manifest.json must not list itself");
    if (!isDigest(digest))
      invalid("BUNDLE_MANIFEST_INVALID", `artifact digest is invalid: ${name}`);
    total += digest.bytes;
  }
  if (total > 64 * 1024 * 1024)
    invalid("BUNDLE_TOO_LARGE", "the bundle lists more than 64 MiB of artifacts");

  if (value.appId !== undefined && typeof value.appId !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "appId must be a string");
  if (value.name !== undefined && typeof value.name !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "name must be a string");
  if (value.version !== undefined && typeof value.version !== "string")
    invalid("BUNDLE_MANIFEST_INVALID", "version must be a string");

  return value as unknown as BundleManifest;
}

export type BundleArtifactReader = (
  path: string,
) => Buffer | Uint8Array | null;

/** The three files both native hosts boot before they run user code. */
export const REQUIRED_BUNDLE_ARTIFACTS = [
  "app-config.json",
  "app-service.js",
  "app.wxml.js",
] as const;

/** The extensions a bundle archive may contain. */
export const BUNDLE_EXTENSIONS: ReadonlySet<string> = new Set([
  "json",
  "js",
  "mjs",
  "wxml",
  "wxss",
  "wxs",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "ttf",
  "otf",
  "woff",
  "woff2",
  "mp3",
  "wav",
  "mp4",
  "webm",
]);

/**
 * Prove that a bundle manifest matches the bytes a caller will install.
 *
 * `read` returns the artifact named by a manifest key (or `null` when absent).
 * Every recorded digest is recomputed and the files the native hosts boot are
 * required. Throws `BundleManifestError` with a stable code so the server and
 * the IDE report the same failure.
 */
export function verifyBundleManifest(
  manifest: BundleManifest,
  read: BundleArtifactReader,
): void {
  for (const name of REQUIRED_BUNDLE_ARTIFACTS) {
    if (!manifest.artifacts[name])
      invalid("BUNDLE_ARTIFACT_MISSING", `the manifest does not list ${name}`);
  }

  let total = 0;
  for (const [name, expected] of Object.entries(manifest.artifacts)) {
    const bytes = read(name);
    if (bytes === null)
      invalid("BUNDLE_ARTIFACT_MISSING", `the bundle is missing ${name}`);
    if (bytes.length !== expected.bytes)
      invalid(
        "BUNDLE_HASH_MISMATCH",
        `${name} is ${bytes.length} bytes, the manifest says ${expected.bytes}`,
      );
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== expected.sha256)
      invalid("BUNDLE_HASH_MISMATCH", `${name} does not match its SHA-256`);
    total += bytes.length;
  }
  if (total > 64 * 1024 * 1024)
    invalid("BUNDLE_TOO_LARGE", "the bundle exceeds 64 MiB");
}

/** A bundle manifest error or an I/O problem, as the HTTP layer sees it. */
export type BundleVerificationResult =
  | { ok: true; manifest: BundleManifest }
  | { ok: false; code: string; message: string };

/** Non-throwing wrapper around {@link verifyBundleManifest}. */
export function checkBundle(
  manifest: unknown,
  read: BundleArtifactReader,
): BundleVerificationResult {
  try {
    const parsed = parseBundleManifest(manifest);
    verifyBundleManifest(parsed, read);
    return { ok: true, manifest: parsed };
  } catch (error) {
    if (error instanceof BundleManifestError)
      return { ok: false, code: error.code, message: error.message };
    return {
      ok: false,
      code: "BUNDLE_INVALID",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
