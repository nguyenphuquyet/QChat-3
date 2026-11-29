/**
 * Developer account data for `/api/v1` (M9 task 3).
 *
 * A QChat user owns at most one developer account. The account is created on
 * first access and the owner is its first `OWNER` member, so every later route
 * has one membership to check. The store is an interface because the handlers
 * must be testable without PostgreSQL: the Prisma adapter and the in-memory
 * test store implement the same rules.
 */

export const DEVELOPER_ROLES = ["OWNER", "ADMIN", "DEVELOPER", "VIEWER"] as const;
export type DeveloperRole = (typeof DEVELOPER_ROLES)[number];

export type DeveloperProfile = {
  id: string;
  userId: string;
  displayName: string;
  contactEmail: string;
  website: string;
  country: string;
  status: string;
  createdAt: string;
};

export type DeveloperIdentity = {
  developer: DeveloperProfile;
  role: DeveloperRole;
};

export type DeveloperProfilePatch = Partial<
  Pick<
    DeveloperProfile,
    "displayName" | "contactEmail" | "website" | "country"
  >
>;

export interface DeveloperStore {
  /** Create the account and its OWNER membership on first access. */
  ensure(userId: string, displayName: string): Promise<DeveloperIdentity>;
  update(
    userId: string,
    patch: DeveloperProfilePatch,
  ): Promise<DeveloperIdentity>;
  find(userId: string): Promise<DeveloperIdentity | null>;
}

export const canManageTeam = (role: DeveloperRole) =>
  role === "OWNER" || role === "ADMIN";

export const canWriteApps = (role: DeveloperRole) =>
  role !== "VIEWER";

export const isDeveloperRole = (value: string): value is DeveloperRole =>
  (DEVELOPER_ROLES as readonly string[]).includes(value);
