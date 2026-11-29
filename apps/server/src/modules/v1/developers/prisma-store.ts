/**
 * Prisma implementation of `DeveloperStore`.
 *
 * The account and its OWNER membership are created together in one
 * transaction. A concurrent first request can lose the unique race on
 * `Developer.userId`; the loser re-reads the winner instead of failing, which
 * keeps `GET /developers/me` idempotent.
 *
 * Role checks are repeated here even though the route handlers already check
 * them: the store is the last line before a write, and a future caller must not
 * be able to bypass the rule by calling it directly.
 */

import { Prisma } from "@prisma/client";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  canManageTeam,
  type ApiKeyInput,
  type ApiKeyView,
  type DeveloperIdentity,
  type DeveloperInvitationView,
  type DeveloperMemberView,
  type DeveloperProfile,
  type DeveloperProfilePatch,
  type DeveloperRole,
  type DeveloperStore,
  type DeveloperTeam,
} from "./store";

type DeveloperRow = {
  id: string;
  userId: string;
  displayName: string;
  contactEmail: string;
  website: string;
  country: string;
  status: string;
  createdAt: Date;
};

function profile(row: DeveloperRow): DeveloperProfile {
  return {
    id: row.id,
    userId: row.userId,
    displayName: row.displayName,
    contactEmail: row.contactEmail,
    website: row.website,
    country: row.country,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

type MemberRow = {
  userId: string;
  role: string;
  createdAt: Date;
  user: { nickname: string; qchatId: string; email: string };
};

function memberView(row: MemberRow): DeveloperMemberView {
  return {
    userId: row.userId,
    role: row.role as DeveloperRole,
    nickname: row.user.nickname,
    qchatId: row.user.qchatId,
    email: row.user.email,
    createdAt: row.createdAt.toISOString(),
  };
}

type InvitationRow = {
  id: string;
  email: string;
  role: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

function invitationView(row: InvitationRow): DeveloperInvitationView {
  return {
    id: row.id,
    email: row.email,
    role: row.role as DeveloperRole,
    expiresAt: row.expiresAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: Date;
  lastUsedAt: Date | null;
  rotatedAt: Date | null;
  revokedAt: Date | null;
};

function keyView(row: KeyRow): ApiKeyView {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    rotatedAt: row.rotatedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

async function membership(userId: string) {
  return db.developerMember.findFirst({
    where: { userId },
    include: { developer: true },
  });
}

async function ensure(
  userId: string,
  displayName: string,
): Promise<DeveloperIdentity> {
  const existing = await membership(userId);
  if (existing)
    return {
      developer: profile(existing.developer),
      role: existing.role as DeveloperRole,
    };

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { nickname: true, email: true },
  });
  if (!user) throw new ApiError(404, "NOT_FOUND");

  try {
    return await db.$transaction(async (tx) => {
      const developer = await tx.developer.create({
        data: {
          userId,
          displayName: displayName || user.nickname,
          contactEmail: user.email,
        },
      });
      const member = await tx.developerMember.create({
        data: { developerId: developer.id, userId, role: "OWNER" },
      });
      return {
        developer: profile(developer),
        role: member.role as DeveloperRole,
      };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const winner = await membership(userId);
      if (winner)
        return {
          developer: profile(winner.developer),
          role: winner.role as DeveloperRole,
        };
    }
    throw error;
  }
}

async function actor(userId: string) {
  const identity = await ensure(userId, "");
  return identity;
}

function requireManager(identity: DeveloperIdentity) {
  if (!canManageTeam(identity.role)) throw new ApiError(403, "FORBIDDEN");
}

export const prismaDeveloperStore: DeveloperStore = {
  ensure,
  async update(userId: string, patch: DeveloperProfilePatch) {
    const identity = await actor(userId);
    requireManager(identity);
    const developer = await db.developer.update({
      where: { id: identity.developer.id },
      data: patch,
    });
    return { developer: profile(developer), role: identity.role };
  },
  async find(userId: string) {
    const row = await membership(userId);
    if (!row) return null;
    return {
      developer: profile(row.developer),
      role: row.role as DeveloperRole,
    };
  },

  async team(userId: string): Promise<DeveloperTeam> {
    const identity = await actor(userId);
    const [members, invitations] = await Promise.all([
      db.developerMember.findMany({
        where: { developerId: identity.developer.id },
        include: { user: { select: { nickname: true, qchatId: true, email: true } } },
        orderBy: { createdAt: "asc" },
      }),
      db.developerInvitation.findMany({
        where: {
          developerId: identity.developer.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return {
      role: identity.role,
      members: members.map(memberView),
      invitations: invitations.map(invitationView),
    };
  },

  async invite(userId, input) {
    const identity = await actor(userId);
    requireManager(identity);
    if (input.role === "OWNER")
      throw new ApiError(400, "OWNER_ROLE_RESERVED");
    const email = input.email.trim().toLowerCase();
    const existing = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      const already = await db.developerMember.findUnique({
        where: {
          developerId_userId: {
            developerId: identity.developer.id,
            userId: existing.id,
          },
        },
      });
      if (already) throw new ApiError(409, "ALREADY_EXISTS");
    }
    const invitation = await db.developerInvitation.create({
      data: {
        developerId: identity.developer.id,
        email,
        role: input.role,
        tokenHash: input.tokenHash,
        createdBy: userId,
        expiresAt: input.expiresAt,
      },
    });
    return invitationView(invitation);
  },

  async removeMember(userId, targetUserId) {
    const identity = await actor(userId);
    requireManager(identity);
    if (targetUserId === userId) throw new ApiError(400, "CANNOT_REMOVE_SELF");
    const target = await db.developerMember.findUnique({
      where: {
        developerId_userId: {
          developerId: identity.developer.id,
          userId: targetUserId,
        },
      },
    });
    if (!target) throw new ApiError(404, "NOT_FOUND");
    if (target.role === "OWNER") throw new ApiError(403, "OWNER_PROTECTED");
    await db.developerMember.delete({ where: { id: target.id } });
  },

  async acceptInvitation(userId, tokenHash) {
    const invitation = await db.developerInvitation.findUnique({
      where: { tokenHash },
    });
    if (
      !invitation ||
      invitation.revokedAt ||
      invitation.acceptedAt ||
      invitation.expiresAt <= new Date()
    )
      throw new ApiError(400, "INVALID_INVITATION");
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase())
      throw new ApiError(403, "INVITATION_EMAIL_MISMATCH");

    return db.$transaction(async (tx) => {
      const developer = await tx.developer.findUnique({
        where: { id: invitation.developerId },
      });
      if (!developer) throw new ApiError(404, "NOT_FOUND");
      await tx.developerMember.upsert({
        where: {
          developerId_userId: {
            developerId: invitation.developerId,
            userId,
          },
        },
        create: {
          developerId: invitation.developerId,
          userId,
          role: invitation.role,
        },
        update: {},
      });
      await tx.developerInvitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date(), acceptedBy: userId },
      });
      const member = await tx.developerMember.findUniqueOrThrow({
        where: {
          developerId_userId: {
            developerId: invitation.developerId,
            userId,
          },
        },
      });
      return {
        developer: profile(developer),
        role: member.role as DeveloperRole,
      };
    });
  },

  async apiKeys(userId) {
    const identity = await actor(userId);
    requireManager(identity);
    const keys = await db.developerApiKey.findMany({
      where: { developerId: identity.developer.id },
      orderBy: { createdAt: "desc" },
    });
    return keys.map(keyView);
  },

  async createApiKey(userId, input: ApiKeyInput) {
    const identity = await actor(userId);
    requireManager(identity);
    const key = await db.developerApiKey.create({
      data: {
        developerId: identity.developer.id,
        name: input.name,
        prefix: input.prefix,
        secretHash: input.secretHash,
        scopes: input.scopes,
        createdBy: userId,
      },
    });
    return keyView(key);
  },

  async rotateApiKey(userId, keyId, input) {
    const identity = await actor(userId);
    requireManager(identity);
    const current = await db.developerApiKey.findFirst({
      where: {
        id: keyId,
        developerId: identity.developer.id,
        revokedAt: null,
      },
    });
    if (!current) throw new ApiError(404, "NOT_FOUND");
    return db.$transaction(async (tx) => {
      await tx.developerApiKey.update({
        where: { id: current.id },
        data: { revokedAt: new Date(), rotatedAt: new Date() },
      });
      const next = await tx.developerApiKey.create({
        data: {
          developerId: identity.developer.id,
          name: current.name,
          prefix: input.prefix,
          secretHash: input.secretHash,
          scopes: current.scopes,
          createdBy: userId,
        },
      });
      return keyView(next);
    });
  },

  async revokeApiKey(userId, keyId) {
    const identity = await actor(userId);
    requireManager(identity);
    const result = await db.developerApiKey.updateMany({
      where: {
        id: keyId,
        developerId: identity.developer.id,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) throw new ApiError(404, "NOT_FOUND");
  },
};
