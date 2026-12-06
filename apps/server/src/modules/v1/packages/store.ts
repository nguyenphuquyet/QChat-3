/**
 * Packages for `/api/v1` (M9 task 6).
 *
 * A package is the immutable bundle a successful upload produced. The
 * `PUT /projects/:id/bundle` handler writes it once, in the same transaction
 * that creates the `SUCCEEDED` build; the API only reads it. There is
 * deliberately no update or delete route: the bytes live under a digest key,
 * and the verified manifest is the authority for what the package contains.
 *
 * The download is a short-lived signed location, not a public object URL. The
 * storage key never reaches the client.
 */

export type PackageCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type PackageCallerResolver = (userId: string) => Promise<PackageCaller>;

export type PackageView = {
  id: string;
  appId: string;
  buildId: string;
  version: string;
  /** SHA-256 of the bundle ZIP; also recorded inside the manifest. */
  sha256: string;
  bytes: number;
  manifest: unknown;
  createdAt: string;
};

/** The row plus the storage key, which only the route may turn into a URL. */
export type PackageRecord = PackageView & { storageKey: string };

export type PackageLocation = {
  url: string;
  expiresAt: string;
};

export type PackageLocationResolver = (
  storageKey: string,
  origin: string,
) => Promise<PackageLocation>;

export interface PackageStore {
  /** The package a build produced, or `null` while the build has none. */
  byBuild(
    caller: PackageCaller,
    buildId: string,
  ): Promise<PackageRecord | null>;
  get(caller: PackageCaller, packageId: string): Promise<PackageRecord>;
}
