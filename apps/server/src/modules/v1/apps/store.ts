/**
 * Apps for `/api/v1` (M9 task 4).
 *
 * An app is the public identity (`appId`) that packages and store listings
 * point at; projects and builds hang off it. The `MiniApp` table already holds
 * the app row, so this module adapts it instead of adding a second one.
 *
 * Visibility follows the developer account: every member may read, every role
 * except VIEWER may create or edit, and only the OWNER may transfer or delete
 * an app. The store is an interface so the routes can be tested without
 * PostgreSQL.
 */

import type { AppStatus } from "../shared/app-status";

export {
  APP_STATUSES,
  canTransitionAppStatus,
  isAppStatus,
  type AppStatus,
} from "../shared/app-status";

export type AppView = {
  id: string;
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  developerId: string;
  developerName: string;
  contactEmail: string;
  supportUrl: string;
  privacyUrl: string;
  status: AppStatus;
  /** Why an operator last suspended or revoked the app; empty otherwise. */
  statusReason: string;
  statusChangedAt: string | null;
  currentVersion: string | null;
  requestedPermissions: string[];
  createdAt: string;
  updatedAt: string;
};

/** The caller's developer account and role, resolved once per request. */
export type AppCaller = {
  developerId: string;
  displayName: string;
  contactEmail: string;
  role: string;
};

export type CallerResolver = (userId: string) => Promise<AppCaller>;

export type AppInput = {
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  requestedPermissions: string[];
};

export type AppPatch = Partial<
  Pick<
    AppView,
    | "name"
    | "description"
    | "iconUrl"
    | "category"
    | "supportUrl"
    | "privacyUrl"
    | "contactEmail"
  >
>;

export interface AppStore {
  list(caller: AppCaller): Promise<AppView[]>;
  create(caller: AppCaller, input: AppInput): Promise<AppView>;
  get(caller: AppCaller, appId: string): Promise<AppView>;
  update(caller: AppCaller, appId: string, patch: AppPatch): Promise<AppView>;
  transfer(caller: AppCaller, appId: string, email: string): Promise<AppView>;
  /** Delete the app and everything hanging off it (owner only). */
  remove(caller: AppCaller, appId: string): Promise<void>;
}
