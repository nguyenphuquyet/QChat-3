/**
 * Developer session routes for `/api/v1` (M9 task 3).
 *
 * A developer session is a normal QChat session; there is no second password
 * store and no second token format. The IDE and CI receive the access and
 * refresh tokens in JSON, the Developer Center keeps its httpOnly cookie flow
 * until it moves to `/api/v1` in task 13, and both share `UserSession` and
 * `authenticate`.
 */

import { z } from "zod";

import type { DeveloperStore } from "./developers/store";
import type { V1Route } from "./shared/types";

export type DeveloperSession = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  user: {
    nickname: string;
    qchatId: string;
    email: string;
    role: string;
  };
};

/** Injected so the routes are testable without argon2, PostgreSQL or JWT. */
export interface DeveloperAuth {
  login(
    identifier: string,
    password: string,
    deviceName: string,
  ): Promise<DeveloperSession>;
  /** Exchange a refresh secret for a new access token; the secret stays stable. */
  refresh(refreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    userId: string;
  }>;
  revoke(sessionId: string): Promise<void>;
}

const loginBody = z
  .object({
    identifier: z.string().trim().min(1).max(254),
    password: z.string().min(1).max(128),
    deviceName: z.string().trim().min(1).max(60).default("QChat Developer"),
  })
  .strict();

const refreshBody = z
  .object({ refreshToken: z.string().min(32).max(200) })
  .strict();

export function developerAuthRoutes(
  auth: DeveloperAuth,
  store: DeveloperStore,
): V1Route[] {
  return [
    {
      method: "POST",
      pattern: "auth/developer/session",
      access: "public",
      limit: 20,
      handler: async (ctx) => {
        const body = loginBody.parse(ctx.body);
        const session = await auth.login(
          body.identifier,
          body.password,
          body.deviceName,
        );
        const identity = await store.ensure(
          session.userId,
          session.user.nickname,
        );
        return {
          userId: session.userId,
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          user: session.user,
          developer: identity.developer,
          role: identity.role,
        };
      },
    },
    {
      method: "POST",
      pattern: "auth/developer/refresh",
      access: "public",
      limit: 20,
      handler: async (ctx) => {
        const body = refreshBody.parse(ctx.body);
        return auth.refresh(body.refreshToken);
      },
    },
    {
      method: "DELETE",
      pattern: "auth/developer/session",
      access: "user",
      audit: {
        action: "developer.session.revoke",
        target: (ctx) => ctx.auth!.sessionId,
      },
      handler: async (ctx) => {
        await auth.revoke(ctx.auth!.sessionId);
        return { ok: true };
      },
    },
    {
      method: "GET",
      pattern: "auth/developer/me",
      access: "user",
      handler: async (ctx) => {
        const identity = await store.ensure(ctx.auth!.userId, "");
        return {
          userId: ctx.auth!.userId,
          sessionId: ctx.auth!.sessionId,
          role: ctx.auth!.role,
          developer: identity.developer,
          developerRole: identity.role,
        };
      },
    },
  ];
}
