/**
 * Developer roles and capabilities, shared by the developer and app modules.
 *
 * They live here, not in `developers/store.ts`, because the app routes must
 * apply the same rule and ADR 007 forbids one domain module importing another.
 */

export const DEVELOPER_ROLES = ["OWNER", "ADMIN", "DEVELOPER", "VIEWER"] as const;
export type DeveloperRole = (typeof DEVELOPER_ROLES)[number];

export const canManageTeam = (role: string) =>
  role === "OWNER" || role === "ADMIN";

/** Every role except VIEWER may create or edit an app. */
export const canWriteApps = (role: string) => role !== "VIEWER";

/** Only the OWNER may give an app to another developer account. */
export const canTransferApps = (role: string) => role === "OWNER";

export const isDeveloperRole = (value: string): value is DeveloperRole =>
  (DEVELOPER_ROLES as readonly string[]).includes(value);
