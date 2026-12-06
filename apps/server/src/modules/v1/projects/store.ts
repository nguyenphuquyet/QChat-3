/**
 * Projects for `/api/v1` (M9 task 4).
 *
 * A project is one private source tree under an app: the developer's
 * `wxml`/`wxss`/`ts`/`vue` files, uploaded as a ZIP, from which builds are
 * compiled. It is not a package and it is never public. Builds (task 5) point
 * at a project and the source revision they compiled.
 *
 * Visibility follows the app: every member of the owning developer account may
 * read a project, every role except VIEWER may create, edit, delete or upload
 * source. The store is an interface so the routes can be tested without
 * PostgreSQL.
 */

import { canWriteApps } from "../shared/roles";
import { ApiError } from "../../../security/errors";

/** The caller's developer account, role and user id (for `createdBy`). */
export type ProjectCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type ProjectCallerResolver = (userId: string) => Promise<ProjectCaller>;

/** Lowercase, starts with a letter, at most 32 characters. */
export const PROJECT_SLUG = /^[a-z][a-z0-9-]{0,31}$/;

export type ProjectSourceView = {
  /** 0 when nothing has been uploaded yet; increments on every upload. */
  revision: number;
  sha256: string;
  bytes: number;
};

export type ProjectView = {
  id: string;
  appId: string;
  name: string;
  slug: string;
  description: string;
  /** Null until the first source upload. */
  source: ProjectSourceView | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectInput = {
  name: string;
  slug: string;
  description: string;
};

/** `slug` is immutable: builds and uploads reference the project by id, and a
 * rename would make two checkouts disagree about what the project is. */
export type ProjectPatch = Partial<Pick<ProjectView, "name" | "description">>;

export type SourceUpload = {
  bytes: Buffer;
  sha256: string;
};

/**
 * A compiled WeChat-native bundle uploaded by the IDE.
 *
 * Unlike a source upload, the bytes are already the runnable artifact: the IDE
 * compiled them with the official toolchain. The store writes a `SUCCEEDED`
 * build, its immutable package and the published version state in one
 * transaction, so a bundle can never be half-published.
 */
export type BundleUpload = {
  bytes: Buffer;
  sha256: string;
  /** Semver the bundle publishes; the package/version row uses it. */
  version: string;
  /** The validated `qchat-miniapp-bundle` manifest, stored verbatim. */
  manifest: unknown;
  /** `appId` the IDE embedded, or `""` when it did not. */
  appId: string;
  name: string;
  baseLibVersion: string;
};

export type BundlePublishView = {
  buildId: string;
  packageId: string;
  versionId: string;
  appId: string;
  version: string;
  sha256: string;
  bytes: number;
  format: "qchat-miniapp-bundle";
  baseLibVersion: string;
};

export interface ProjectStore {
  list(caller: ProjectCaller, appId: string): Promise<ProjectView[]>;
  create(
    caller: ProjectCaller,
    appId: string,
    input: ProjectInput,
  ): Promise<ProjectView>;
  get(caller: ProjectCaller, projectId: string): Promise<ProjectView>;
  update(
    caller: ProjectCaller,
    projectId: string,
    patch: ProjectPatch,
  ): Promise<ProjectView>;
  remove(caller: ProjectCaller, projectId: string): Promise<void>;
  putSource(
    caller: ProjectCaller,
    projectId: string,
    upload: SourceUpload,
  ): Promise<ProjectView>;
  putBundle(
    caller: ProjectCaller,
    projectId: string,
    upload: BundleUpload,
  ): Promise<BundlePublishView>;
}

export function requireProjectWriter(caller: ProjectCaller) {
  if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
}

/**
 * `sources/<appId>/<projectId>/r<revision>-<nonce>.zip`.
 *
 * The nonce makes every upload a new immutable object, so a failed or
 * conflicting write never overwrites the revision a build is reading. The
 * storage adapter validates the same shape before touching a file.
 */
export function sourceStorageKey(
  appId: string,
  projectId: string,
  revision: number,
  nonce: string,
) {
  return `sources/${appId}/${projectId}/r${revision}-${nonce}.zip`;
}

/**
 * `bundles/<appId>/<buildId>/<sha256>.zip`.
 *
 * The digest is part of the key, so the object is content addressed: a second
 * upload of the same bytes cannot overwrite a different build, and the storage
 * adapter validates the same shape before touching a file.
 */
export function bundleStorageKey(
  appId: string,
  buildId: string,
  sha256: string,
) {
  return `bundles/${appId}/${buildId}/${sha256}.zip`;
}
