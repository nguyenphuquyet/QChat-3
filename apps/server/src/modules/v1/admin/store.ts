/**
 * Operator controls for `/api/v1` (M9 task 14).
 *
 * The admin module acts on data owned by other modules — an app belongs to a
 * developer account, a key belongs to a developer — but it does not import
 * them (ADR 007). It reads the same tables through its own store interface,
 * which also keeps the operator queries (all accounts, filters, reasons)
 * separate from the developer-scoped ones.
 *
 * The module is deliberately narrow:
 *
 *   GET  /admin/apps                      find an app
 *   POST /admin/apps/:appId/suspend       PUBLISHED -> SUSPENDED
 *   POST /admin/apps/:appId/revoke        any -> REVOKED (final)
 *   GET  /admin/keys                      find a developer API key
 *   POST /admin/keys/:id/revoke           revoke one key
 *   GET  /admin/crashes                   grouped crashes across apps
 *   GET  /admin/crashes/:id               one report with its stack
 *
 * Audit search is `GET /audit` (task 12), not a second copy here.
 */

import type { AppStatus } from "../shared/app-status";

/** An app as an operator sees it: the developer and the status reason too. */
export type AdminAppView = {
  id: string;
  appId: string;
  name: string;
  description: string;
  category: string;
  developerId: string;
  developerName: string;
  status: AppStatus;
  statusReason: string;
  statusChangedAt: string | null;
  currentVersion: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminAppFilter = {
  query?: string;
  status?: AppStatus;
  limit: number;
  offset: number;
};

export type AdminAppPage = {
  items: AdminAppView[];
  total: number;
  limit: number;
  offset: number;
};

export type AdminKeyStatus = "ACTIVE" | "REVOKED";

export type AdminKeyView = {
  id: string;
  name: string;
  /** `qck_<12 hex>`; the secret and its hash are never returned. */
  prefix: string;
  scopes: string[];
  developerId: string;
  developerName: string;
  ownerName: string;
  createdAt: string;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  revokeReason: string;
};

export type AdminKeyFilter = {
  query?: string;
  status?: AdminKeyStatus;
  limit: number;
  offset: number;
};

export type AdminKeyPage = {
  items: AdminKeyView[];
  total: number;
  limit: number;
  offset: number;
};

export type AdminCrashGroup = {
  appId: string;
  fingerprint: string;
  message: string;
  latestVersion: string;
  platform: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  latestId: string;
};

export type AdminCrashList = {
  since: string;
  days: number;
  total: number;
  groups: AdminCrashGroup[];
};

export type AdminCrashFilter = {
  days: number;
  /** Narrow to one app; the app id, not the row id. */
  appId?: string;
  limit: number;
};

export type AdminCrashReport = {
  id: string;
  appId: string;
  version: string;
  platform: string;
  message: string;
  stack: string;
  fingerprint: string;
  createdAt: string;
};

export interface AdminStore {
  listApps(filter: AdminAppFilter): Promise<AdminAppPage>;
  suspendApp(appId: string, reason: string): Promise<AdminAppView>;
  revokeApp(appId: string, reason: string): Promise<AdminAppView>;
  listKeys(filter: AdminKeyFilter): Promise<AdminKeyPage>;
  revokeKey(keyId: string, reason: string): Promise<AdminKeyView>;
  listCrashes(filter: AdminCrashFilter): Promise<AdminCrashList>;
  getCrash(crashId: string): Promise<AdminCrashReport>;
}
