/**
 * Prisma implementation of `DeveloperAuth`.
 *
 * Login reuses `authRoute("login")`, so the password hash, disabled-account
 * check and rate limiting stay in one place. The only addition is the user
 * summary the IDE needs; the token pair is the same one the mobile app gets.
 */

import { ApiError } from "../../security/errors";
import { db } from "../../services/db";
import { authRoute } from "../auth";
import type { DeveloperAuth, DeveloperSession } from "./auth";

export const prismaDeveloperAuth: DeveloperAuth = {
  async login(identifier, password, deviceName): Promise<DeveloperSession> {
    const result = await authRoute("login", {
      identifier,
      password,
      deviceName,
    });
    if (!result || !("accessToken" in result))
      throw new ApiError(401, "INVALID_CREDENTIALS");
    const user = await db.user.findUnique({
      where: { id: result.userId },
      select: {
        nickname: true,
        qchatId: true,
        email: true,
        role: true,
        disabled: true,
      },
    });
    if (!user || user.disabled) throw new ApiError(403, "ACCOUNT_DISABLED");
    return {
      userId: result.userId,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: {
        nickname: user.nickname,
        qchatId: user.qchatId,
        email: user.email,
        role: user.role,
      },
    };
  },
  async revoke(sessionId) {
    await db.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
};
