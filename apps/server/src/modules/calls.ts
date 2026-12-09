import { SignJWT } from "jose";
import { db } from "../services/db";
import { ApiError } from "../security/errors";

/**
 * LiveKit credentials for one call.
 *
 * Media no longer travels peer-to-peer: every voice and video call joins a
 * LiveKit room named `call-<callId>` on the VPS media server. The app never
 * holds the LiveKit API secret; it asks this endpoint for a short-lived JWT
 * scoped to the room it may join. Signalling (ringing, accept, reject, call
 * logs) still runs over socket.io, so the room only exists for the media.
 */
const TOKEN_TTL_SECONDS = 60 * 60 * 2;

function livekitConfig() {
  const key = process.env.LIVEKIT_API_KEY?.trim() || "";
  const secret = process.env.LIVEKIT_API_SECRET?.trim() || "";
  const url = process.env.LIVEKIT_URL?.trim() || "";
  if (!key || !secret || !url) {
    throw new ApiError(503, "CALLS_UNAVAILABLE");
  }
  return { key, secret, url };
}

/** The LiveKit room a call's media lives in. */
export const callRoom = (callId: string) => `call-${callId}`;

/**
 * `GET /calls/token?callId=` mints a room-scoped LiveKit JWT.
 *
 * The call row is the source of truth: only its caller and callee may join,
 * and only while it is still ringing or active. A stale or foreign call id is
 * rejected before any credential is signed.
 */
export async function callsRoute(
  userId: string,
  method: string,
  path: string[],
  url: URL,
) {
  if (method === "GET" && path[1] === "token") {
    const callId = url.searchParams.get("callId")?.trim() || "";
    if (!callId) throw new ApiError(400, "VALIDATION_ERROR");
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        callId,
      )
    ) {
      throw new ApiError(400, "VALIDATION_ERROR");
    }
    const call = await db.callSession.findUnique({ where: { id: callId } });
    if (
      !call ||
      ![call.callerId, call.calleeId].includes(userId) ||
      !["RINGING", "ACTIVE"].includes(call.status)
    ) {
      throw new ApiError(403, "CALL_FORBIDDEN");
    }
    const { key, secret, url: endpoint } = livekitConfig();
    const room = callRoom(call.id);
    const token = await new SignJWT({
      name: userId,
      video: {
        room,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
      },
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(key)
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
      .sign(new TextEncoder().encode(secret));
    return { url: endpoint, room, token };
  }
  return undefined;
}
