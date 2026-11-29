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

export type DeveloperMemberView = {
  userId: string;
  role: DeveloperRole;
  nickname: string;
  qchatId: string;
  email: string;
  createdAt: string;
};

export type DeveloperInvitationView = {
  id: string;
  email: string;
  role: DeveloperRole;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type DeveloperTeam = {
  role: DeveloperRole;
  members: DeveloperMemberView[];
  invitations: DeveloperInvitationView[];
};

export type ApiKeyView = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
};

export type ApiKeyInput = {
  name: string;
  prefix: string;
  secretHash: string;
  scopes: string[];
};

export interface DeveloperStore {
  /** Create the account and its OWNER membership on first access. */
  ensure(userId: string, displayName: string): Promise<DeveloperIdentity>;
  update(
    userId: string,
    patch: DeveloperProfilePatch,
  ): Promise<DeveloperIdentity>;
  find(userId: string): Promise<DeveloperIdentity | null>;
  team(userId: string): Promise<DeveloperTeam>;
  invite(
    userId: string,
    input: { email: string; role: DeveloperRole; tokenHash: string; expiresAt: Date },
  ): Promise<DeveloperInvitationView>;
  removeMember(userId: string, targetUserId: string): Promise<void>;
  acceptInvitation(userId: string, tokenHash: string): Promise<DeveloperIdentity>;
  apiKeys(userId: string): Promise<ApiKeyView[]>;
  createApiKey(userId: string, input: ApiKeyInput): Promise<ApiKeyView>;
  rotateApiKey(
    userId: string,
    keyId: string,
    input: { prefix: string; secretHash: string },
  ): Promise<ApiKeyView>;
  revokeApiKey(userId: string, keyId: string): Promise<void>;
}

export const canManageTeam = (role: DeveloperRole) =>
  role === "OWNER" || role === "ADMIN";

export const canWriteApps = (role: DeveloperRole) =>
  role !== "VIEWER";

export const isDeveloperRole = (value: string): value is DeveloperRole =>
  (DEVELOPER_ROLES as readonly string[]).includes(value);
