/** Small, dependency-free validators shared by the host, the compiler and tests. */

export type UnknownRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown, max = 4096): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

export function isString(value: unknown, max = 4096): value is string {
  return typeof value === "string" && value.length <= max;
}

export function isInteger(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function hasOnlyKeys(value: UnknownRecord, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

export function hasEveryKey(value: UnknownRecord, required: readonly string[]): boolean {
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function isSemver(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && SEMVER.test(value);
}

export function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/**
 * A package path is relative, uses `/`, has no empty, `.` or `..` segment, no
 * backslash, no drive letter, no NUL and no leading slash.
 */
export function isSafePackagePath(value: unknown): value is string {
  if (!isNonEmptyString(value, 512)) return false;
  if (value.startsWith("/") || value.includes("\\") || value.includes("\0")) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  const segments = value.split("/");
  if (segments.length === 0) return false;
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** `wx:key`-safe route: no leading slash, no `..`, no query or hash. */
export function isSafeRoute(value: unknown): value is string {
  return isSafePackagePath(value) && !value.includes("?") && !value.includes("#") && !value.endsWith(".json");
}

/**
 * An app id is a stable, lowercase identity: one or more dot/dash separated
 * segments, no spaces. It lives here, in a dependency-free module, so the
 * server can import the rule without pulling in the whole manifest graph.
 */
export const APP_ID_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+){1,7}$/;

export function isAppId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 128 && APP_ID_PATTERN.test(value);
}

/**
 * UTF-8 byte length of a string.
 *
 * QuickJS and bare JavaScriptCore have no `TextEncoder`, so the device host
 * cannot use the WHATWG API: a missing global used to turn every size check
 * into a thrown `ReferenceError`, and `jsonBytes` masked it as `Infinity`,
 * which rejected every successful view command reply. This loop counts the
 * encoded bytes itself and matches `TextEncoder` exactly, including the
 * 3-byte U+FFFD replacement for an unpaired surrogate.
 */
export function utf8Length(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = index + 1 < value.length ? value.charCodeAt(index + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}
