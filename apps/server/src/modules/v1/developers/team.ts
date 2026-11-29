import { z } from "zod";

import { ApiError } from "../../../security/errors";
import { digest } from "../../../security/auth";
import type { V1Route } from "../shared/types";
import {
  API_KEY_SCOPES,
  INVITATION_TTL_MS,
  newApiKey,
  newInvitationToken,
} from "./keys";
import { canManageTeam, type DeveloperStore } from "./store";

const inviteBody = z
  .object({
    email: z.email(),
    role: z.enum(["ADMIN", "DEVELOPER", "VIEWER"]),
  })
  .strict();

const acceptBody = z
  .object({ token: z.string().min(32).max(200) })
  .strict();

const keyBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    scopes: z.array(z.enum(API_KEY_SCOPES)).min(1).max(API_KEY_SCOPES.length),
  })
  .strict();

async function manager(store: DeveloperStore, userId: string) {
  const identity = await store.ensure(userId, "");
  if (!canManageTeam(identity.role)) throw new ApiError(403, "FORBIDDEN");
  return identity;
}

/**
 * Team and API-key routes for the developer account (M9 task 3).
 *
 * Members can read the team; only OWNER and ADMIN may invite, remove, create,
 * rotate or revoke a key. A key secret is returned exactly once; the store only
 * keeps its hash. The OWNER role cannot be invited or removed, so an account
 * always has an owner.
 */
export function developerTeamRoutes(store: DeveloperStore): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "developers/me/members",
      access: "user",
      handler: async (ctx) => store.team(ctx.auth!.userId),
    },
    {
      method: "POST",
      pattern: "developers/me/members",
      access: "user",
      audit: {
        action: "developer.member.invite",
        target: (ctx) => String((ctx.body as { email?: string }).email ?? ""),
      },
      handler: async (ctx) => {
        const userId = ctx.auth!.userId;
        await manager(store, userId);
        const body = inviteBody.parse(ctx.body);
        const { token, tokenHash } = newInvitationToken();
        const invitation = await store.invite(userId, {
          email: body.email,
          role: body.role,
          tokenHash,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        });
        return { invitation, token };
      },
    },
    {
      method: "DELETE",
      pattern: "developers/me/members/:userId",
      access: "user",
      audit: {
        action: "developer.member.remove",
        target: (ctx) => ctx.params.userId,
      },
      handler: async (ctx) => {
        await manager(store, ctx.auth!.userId);
        await store.removeMember(ctx.auth!.userId, ctx.params.userId);
        return { ok: true };
      },
    },
    {
      method: "POST",
      pattern: "developers/invitations/accept",
      access: "user",
      audit: {
        action: "developer.invitation.accept",
        target: (ctx) => ctx.auth!.userId,
      },
      handler: async (ctx) => {
        const body = acceptBody.parse(ctx.body);
        return store.acceptInvitation(ctx.auth!.userId, digest(body.token));
      },
    },
    {
      method: "GET",
      pattern: "developers/me/api-keys",
      access: "user",
      handler: async (ctx) => {
        await manager(store, ctx.auth!.userId);
        return { items: await store.apiKeys(ctx.auth!.userId) };
      },
    },
    {
      method: "POST",
      pattern: "developers/me/api-keys",
      access: "user",
      audit: {
        action: "developer.api-key.create",
        target: (ctx) => String((ctx.body as { name?: string }).name ?? ""),
      },
      handler: async (ctx) => {
        const userId = ctx.auth!.userId;
        await manager(store, userId);
        const body = keyBody.parse(ctx.body);
        const generated = newApiKey();
        const key = await store.createApiKey(userId, {
          name: body.name,
          prefix: generated.prefix,
          secretHash: generated.secretHash,
          scopes: body.scopes,
        });
        return { key, secret: generated.secret };
      },
    },
    {
      method: "POST",
      pattern: "developers/me/api-keys/:id/rotate",
      access: "user",
      audit: {
        action: "developer.api-key.rotate",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const userId = ctx.auth!.userId;
        await manager(store, userId);
        const generated = newApiKey();
        const key = await store.rotateApiKey(userId, ctx.params.id, {
          prefix: generated.prefix,
          secretHash: generated.secretHash,
        });
        return { key, secret: generated.secret };
      },
    },
    {
      method: "DELETE",
      pattern: "developers/me/api-keys/:id",
      access: "user",
      audit: {
        action: "developer.api-key.revoke",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        await manager(store, ctx.auth!.userId);
        await store.revokeApiKey(ctx.auth!.userId, ctx.params.id);
        return { ok: true };
      },
    },
  ];
}
