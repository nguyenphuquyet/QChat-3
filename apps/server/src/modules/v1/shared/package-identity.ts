/**
 * Package identity for telemetry and crash ingestion (M9 task 11).
 *
 * A report claims `(appId, version, sha256)`. The server accepts it only when
 * that exact package exists: the app row is found, the `(appId, version)`
 * package row exists, and its digest matches. The digest is the same value the
 * store returns with a download (ADR 031), so an honest host already has it.
 *
 * This is an integrity check, not an authorization boundary: a signed-in user
 * can read a public digest from the store. It keeps a stale or mistyped report
 * out of an app's dashboard; the per-app authorization on the read side is
 * what protects the data.
 */

import { ApiError } from "../../../security/errors";

export type PackageIdentityRow =
  | { id: string; package: { sha256: string } | null }
  | null;

/**
 * `row` is the app with the package for the reported version, or null when the
 * app does not exist. Returns the app's internal id.
 */
export function checkPackageIdentity(
  row: PackageIdentityRow,
  sha256: string,
): string {
  if (!row) throw new ApiError(404, "APP_NOT_FOUND");
  if (!row.package) throw new ApiError(404, "PACKAGE_NOT_FOUND");
  if (row.package.sha256 !== sha256)
    throw new ApiError(400, "PACKAGE_IDENTITY_MISMATCH");
  return row.id;
}
