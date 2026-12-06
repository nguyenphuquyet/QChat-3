/**
 * The public store for `/api/v1` (M9 task 9).
 *
 * The store is the user-facing read side of versions and releases: a listing of
 * published apps, one app's detail with the compatibility fields and the
 * permissions it declares, and a download resolved through the release's
 * rollout. It never returns a package that is not behind a `stable` release,
 * and it never exposes a storage key: a download is a short-lived signed URL,
 * the same one the package module issues (ADR 028).
 *
 * Access is a QChat session, not a developer session: a user does not need a
 * developer account to install an app. The listing hides `SUSPENDED` and
 * `REVOKED` apps; the detail and download routes answer `APP_NOT_FOUND` for
 * them, so the store never confirms that a hidden app exists.
 *
 * The compatibility fields (`minRuntimeVersion`, `pages`, `entry`) and the
 * permission disclosure come from the signed manifest, not from client input.
 * A manifest that no longer parses is a server error, not a silently skipped
 * app: the bytes are immutable and corrupt data must be visible.
 */

import { ApiError } from "../../../security/errors";

export type StoreCaller = {
  userId: string;
};

export type StoreLocation = {
  url: string;
  expiresAt: string;
};

export type StoreLocationResolver = (
  storageKey: string,
  origin: string,
) => Promise<StoreLocation>;

/** The manifest fields the store discloses before installation. */
export type StorePackageView = {
  /** Only `qchat-miniapp-bundle` is served after the Slice 6 cutover. */
  format: "qchat-miniapp-bundle";
  /** The Base Library the bundle was compiled against. */
  baseLibVersion: string;
  minRuntimeVersion: string;
  entry: string;
  pages: string[];
  permissions: string[];
};

export type StoreAppView = {
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  developerName: string;
  /** The current `stable` version. */
  version: string;
  minRuntimeVersion: string;
  permissions: string[];
  updatedAt: string;
};

export type StoreReleaseView = {
  channel: "stable";
  /** The release target; `version` below may differ during a rollout. */
  version: string;
  previousVersion: string | null;
  rolloutPercent: number;
  updatedAt: string;
};

export type StoreAppDetail = Omit<StoreAppView, "version"> & {
  supportUrl: string;
  privacyUrl: string;
  release: StoreReleaseView;
  /** The version this caller's rollout cohort receives. */
  version: string;
  cohort: "current" | "previous";
  package: StorePackageView;
  /** The exact route to call for the signed URL. */
  downloadPath: string;
};

export type StoreDownload = {
  appId: string;
  channel: "stable";
  version: string;
  cohort: "current" | "previous";
  sha256: string;
  bytes: number;
  package: StorePackageView;
  download: StoreLocation;
};

export interface StoreStore {
  list(): Promise<StoreAppView[]>;
  detail(appId: string, userId: string): Promise<StoreAppDetail>;
  download(
    appId: string,
    userId: string,
    origin: string,
  ): Promise<StoreDownload>;
}

export const storeDownloadPath = (appId: string) =>
  `/api/v1/store/apps/${encodeURIComponent(appId)}/download`;

/** The store only ever serves the stable channel. */
export const STORE_CHANNEL = "stable" as const;

export function notFound(): never {
  throw new ApiError(404, "APP_NOT_FOUND");
}
