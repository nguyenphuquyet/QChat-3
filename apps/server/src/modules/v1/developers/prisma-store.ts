/**
 * Prisma implementation of `DeveloperStore`.
 *
 * The account and its OWNER membership are created together in one
 * transaction. A concurrent first request can lose the unique race on
 * `Developer.userId`; the loser re-reads the winner instead of failing, which
 * keeps `GET /developers/me` idempotent.
 */

import { Prisma } from "@prisma/client";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  canManageTeam,
  type DeveloperIdentity,
  type DeveloperProfile,
  type DeveloperProfilePatch,
  type DeveloperRole,
  type DeveloperStore,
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

export const prismaDeveloperStore: DeveloperStore = {
  ensure,
  async update(userId: string, patch: DeveloperProfilePatch) {
    const identity = await ensure(userId, "");
    if (!canManageTeam(identity.role))
      throw new ApiError(403, "FORBIDDEN");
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
};
