/**
 * The IDE's typed `/api/v1` client (M10 task 7).
 *
 * Every call crosses the Tauri boundary into `src-tauri/src/v1.rs`: Rust owns
 * the HTTP client, the access token and the OS credential store, so the WebView
 * never sees a refresh secret and never needs CORS. This module only names the
 * endpoints, unwraps the `{ data, requestId }` envelope and normalises the error
 * Rust rejects with into one `V1Error` shape for the UI.
 *
 * The endpoints here are the ones Studio needs to bind a folder, ship a build,
 * publish it to a channel and hand the phone a dev-channel preview link:
 * developer session, apps, projects, source upload, builds, the signed package
 * download, versions and releases. Telemetry and admin stay on the web
 * Developer Center (ADR 035).
 */

import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./api";

/** The account label persisted by the IDE. Never contains a token. */
export interface StudioAccount {
  server: string;
  userId: string;
  nickname: string;
  qchatId: string;
  email: string;
  role: string;
  developerRole: string;
}

/** What Rust returns for `v1_restore`: the identity the stored secret restores. */
export interface StudioSessionInfo {
  server: string;
  userId: string;
}

/** Mirrors the v1 error envelope plus the transport status Rust attaches. */
export interface V1Error {
  code: string;
  message: string;
  status: number;
  requestId?: string;
  details?: unknown;
}

export interface DeveloperApp {
  id: string;
  appId: string;
  name: string;
  description: string;
  status: string;
  currentVersion: string | null;
  requestedPermissions: string[];
  updatedAt: string;
}

export interface ProjectSource {
  /** 0 until the first upload, then increments once per upload. */
  revision: number;
  sha256: string;
  bytes: number;
}

export interface DeveloperProject {
  id: string;
  appId: string;
  name: string;
  slug: string;
  description: string;
  source: ProjectSource | null;
  createdAt: string;
  updatedAt: string;
}

export type BuildStatus =
  | "QUEUED"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

export interface DeveloperBuild {
  id: string;
  appId: string;
  projectId: string;
  version: string;
  sourceRevision: number;
  status: BuildStatus;
  attempts: number;
  cancelRequested: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: { code: string; message: string } | null;
  artifact: { sha256: string; bytes: number } | null;
}

export interface PackageLocation {
  url: string;
  expiresAt: string;
}

export interface DeveloperPackage {
  id: string;
  appId: string;
  buildId: string;
  version: string;
  sha256: string;
  bytes: number;
  manifest: unknown;
  createdAt: string;
  download: PackageLocation;
}

/**
 * Channels the server accepts (ADR 030). `dev` is the device-preview channel:
 * the phone opens `qchat://miniapp/<appId>?channel=dev`; the store projection
 * only ever reads `stable`.
 */
export const RELEASE_CHANNELS = ["stable", "beta", "canary", "dev"] as const;
export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];

export type ReleaseAction = "PUBLISH" | "ROLLOUT" | "ROLLBACK";

/** The compact version a release points at. */
export interface ReleaseVersionRef {
  id: string;
  version: string;
  status: string;
}

/** A version is the publication state of a successful build (ADR 030). */
export interface DeveloperVersion {
  id: string;
  appId: string;
  packageId: string;
  version: string;
  status: "PUBLISHED" | "REVOKED";
  releaseNotes: string;
  sha256: string;
  bytes: number;
  /** Channels whose current release serves this version. */
  channels: string[];
  publishedAt: string;
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string;
}

export interface DeveloperRelease {
  id: string;
  appId: string;
  channel: ReleaseChannel;
  version: ReleaseVersionRef;
  /** Serves `100 - rolloutPercent` of users, and is the rollback target. */
  previousVersion: ReleaseVersionRef | null;
  rolloutPercent: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReleaseEvent {
  id: string;
  channel: string;
  action: ReleaseAction;
  versionId: string;
  fromVersionId: string | null;
  rolloutPercent: number;
  actorId: string;
  note: string;
  createdAt: string;
}

export interface ReleaseHistory {
  items: DeveloperRelease[];
  /** The last 50 events, newest first. */
  events: ReleaseEvent[];
}

export interface PublishReleaseInput {
  channel: ReleaseChannel;
  versionId: string;
  /** Defaults to 100 on the server. Below 100 needs a previous version. */
  rolloutPercent?: number;
  /** The `updatedAt` last seen; a stale value is `RELEASE_CONFLICT`. */
  expectedUpdatedAt?: string;
  note?: string;
}

export interface SourceArchive {
  path: string;
  bytes: number;
  sha256: string;
  files: number;
}

export interface DownloadResult {
  path: string;
  bytes: number;
}

interface Envelope<T> {
  data: T;
  requestId: string;
}

function desktopOnly(): never {
  throw {
    code: "DESKTOP_ONLY",
    message:
      "The cloud panel needs the desktop app. Run `corepack pnpm tauri dev` inside apps/miniapp-ide.",
    status: 0,
  } satisfies V1Error;
}

function requireDesktop(): void {
  if (!isTauri()) desktopOnly();
}

/** Normalise anything Tauri (or a bug) rejects with into one `V1Error`. */
export function toV1Error(error: unknown): V1Error {
  if (typeof error === "object" && error !== null) {
    const value = error as Record<string, unknown>;
    if (typeof value.code === "string" && typeof value.message === "string") {
      return {
        code: value.code,
        message: value.message,
        status: typeof value.status === "number" ? value.status : 0,
        ...(typeof value.requestId === "string"
          ? { requestId: value.requestId }
          : {}),
        ...(value.details !== undefined ? { details: value.details } : {}),
      };
    }
    if (error instanceof Error) {
      return { code: "UNEXPECTED_ERROR", message: error.message, status: 0 };
    }
  }
  if (typeof error === "string") {
    return { code: "UNEXPECTED_ERROR", message: error, status: 0 };
  }
  return {
    code: "UNEXPECTED_ERROR",
    message: "The request failed without an error message.",
    status: 0,
  };
}

/** A short, translatable-by-the-caller summary of a v1 failure. */
export function describeV1Error(error: unknown): string {
  const value = toV1Error(error);
  const prefix = value.code === "UNEXPECTED_ERROR" ? "" : `${value.code}: `;
  return value.requestId
    ? `${prefix}${value.message} (${value.requestId})`
    : `${prefix}${value.message}`;
}

function unwrap<T>(body: unknown): T {
  if (typeof body === "object" && body !== null && "data" in body) {
    return (body as Envelope<T>).data;
  }
  throw {
    code: "INVALID_RESPONSE",
    message: "The server returned an unexpected response.",
    status: 502,
  } satisfies V1Error;
}

async function login(
  server: string,
  identifier: string,
  password: string,
): Promise<StudioAccount> {
  requireDesktop();
  return invoke<StudioAccount>("v1_login", { server, identifier, password });
}

async function restore(server: string): Promise<StudioSessionInfo | null> {
  requireDesktop();
  return invoke<StudioSessionInfo | null>("v1_restore", { server });
}

async function logout(server: string): Promise<void> {
  requireDesktop();
  return invoke<void>("v1_logout", { server });
}

async function request<T>(
  server: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  requireDesktop();
  const result = await invoke<unknown>("v1_request", {
    server,
    method,
    path,
    body: body ?? null,
  });
  return unwrap<T>(result);
}

async function uploadSource(
  server: string,
  projectId: string,
  archivePath: string,
): Promise<DeveloperProject> {
  requireDesktop();
  const result = await invoke<unknown>("v1_upload_source", {
    server,
    projectId,
    archivePath,
  });
  return unwrap<DeveloperProject>(result);
}

async function download(
  server: string,
  url: string,
  destination: string,
): Promise<DownloadResult> {
  requireDesktop();
  return invoke<DownloadResult>("v1_download", { server, url, destination });
}

/* -------------------------------------------------------------------------- */
/* Endpoints                                                                   */
/* -------------------------------------------------------------------------- */

export async function listApps(server: string): Promise<DeveloperApp[]> {
  const result = await request<{ items: DeveloperApp[] }>(
    server,
    "GET",
    "/api/v1/apps",
  );
  return result.items;
}

export async function listProjects(
  server: string,
  appId: string,
): Promise<DeveloperProject[]> {
  const result = await request<{ items: DeveloperProject[] }>(
    server,
    "GET",
    `/api/v1/apps/${encodeURIComponent(appId)}/projects`,
  );
  return result.items;
}

export async function createProject(
  server: string,
  appId: string,
  input: { name: string; slug: string; description?: string },
): Promise<DeveloperProject> {
  return request<DeveloperProject>(
    server,
    "POST",
    `/api/v1/apps/${encodeURIComponent(appId)}/projects`,
    {
      name: input.name,
      slug: input.slug,
      description: input.description ?? "",
    },
  );
}

export async function getProject(
  server: string,
  projectId: string,
): Promise<DeveloperProject> {
  return request<DeveloperProject>(
    server,
    "GET",
    `/api/v1/projects/${encodeURIComponent(projectId)}`,
  );
}

export async function listBuilds(
  server: string,
  projectId: string,
): Promise<DeveloperBuild[]> {
  const result = await request<{ items: DeveloperBuild[] }>(
    server,
    "GET",
    `/api/v1/projects/${encodeURIComponent(projectId)}/builds`,
  );
  return result.items;
}

export async function createBuild(
  server: string,
  projectId: string,
  version: string,
): Promise<DeveloperBuild> {
  return request<DeveloperBuild>(
    server,
    "POST",
    `/api/v1/projects/${encodeURIComponent(projectId)}/builds`,
    { version },
  );
}

export async function getBuild(
  server: string,
  buildId: string,
): Promise<DeveloperBuild> {
  return request<DeveloperBuild>(
    server,
    "GET",
    `/api/v1/builds/${encodeURIComponent(buildId)}`,
  );
}

/**
 * The package a succeeded build produced. The server answers
 * `PACKAGE_NOT_FOUND` (404) while the build has none, which the caller treats
 * as "not ready", not as a failure.
 */
export async function getBuildPackage(
  server: string,
  buildId: string,
): Promise<DeveloperPackage> {
  return request<DeveloperPackage>(
    server,
    "GET",
    `/api/v1/builds/${encodeURIComponent(buildId)}/package`,
  );
}

/** Versions come from successful builds; there is no create route. */
export async function listVersions(
  server: string,
  appId: string,
): Promise<DeveloperVersion[]> {
  const result = await request<{ items: DeveloperVersion[] }>(
    server,
    "GET",
    `/api/v1/apps/${encodeURIComponent(appId)}/versions`,
  );
  return result.items;
}

export async function listReleases(
  server: string,
  appId: string,
): Promise<ReleaseHistory> {
  return request<ReleaseHistory>(
    server,
    "GET",
    `/api/v1/apps/${encodeURIComponent(appId)}/releases`,
  );
}

export async function publishRelease(
  server: string,
  appId: string,
  input: PublishReleaseInput,
): Promise<DeveloperRelease> {
  return request<DeveloperRelease>(
    server,
    "POST",
    `/api/v1/apps/${encodeURIComponent(appId)}/releases`,
    {
      channel: input.channel,
      versionId: input.versionId,
      ...(input.rolloutPercent === undefined
        ? {}
        : { rolloutPercent: input.rolloutPercent }),
      ...(input.expectedUpdatedAt
        ? { expectedUpdatedAt: input.expectedUpdatedAt }
        : {}),
      note: input.note ?? "",
    },
  );
}

/** A rollback takes no version: the release's own previous version returns. */
export async function rollbackRelease(
  server: string,
  releaseId: string,
  note = "",
): Promise<DeveloperRelease> {
  return request<DeveloperRelease>(
    server,
    "POST",
    `/api/v1/releases/${encodeURIComponent(releaseId)}/rollback`,
    { note },
  );
}

/**
 * The phone deep link for the dev channel. The IDE only produces the link; the
 * phone install and the link being opened are `BLOCKED` on a device (ADR 037).
 */
export function devChannelLink(appId: string): string {
  return `qchat://miniapp/${encodeURIComponent(appId)}?channel=dev`;
}

/** Absolute URL for a signed download, tolerating a server-relative one. */
export function absoluteDownloadUrl(
  server: string,
  location: PackageLocation,
): string {
  if (/^https?:\/\//i.test(location.url)) return location.url;
  return `${server.replace(/\/+$/, "")}${location.url.startsWith("/") ? "" : "/"}${location.url}`;
}

/** Stop polling a build that the worker has finished with. */
export function isBuildDone(build: DeveloperBuild): boolean {
  return (
    build.status === "SUCCEEDED" ||
    build.status === "FAILED" ||
    build.status === "CANCELLED"
  );
}

export const v1 = {
  login,
  restore,
  logout,
  request,
  uploadSource,
  download,
  listApps,
  listProjects,
  createProject,
  getProject,
  listBuilds,
  createBuild,
  getBuild,
  getBuildPackage,
  listVersions,
  listReleases,
  publishRelease,
  rollbackRelease,
  devChannelLink,
  absoluteDownloadUrl,
  isBuildDone,
};

export type { Envelope };
