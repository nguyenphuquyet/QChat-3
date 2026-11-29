/**
 * The signing service HTTP surface (ADR 029).
 *
 * Internal only: the worker is the only client. Every `/internal/*` route needs
 * `Authorization: Bearer <MINIAPP_SIGNER_TOKEN>`; `/health` is public so a
 * supervisor can probe the process without a credential.
 *
 *   POST /internal/sign                {canonical, keyId?} -> {keyId, algorithm, signature}
 *   POST /internal/keys/:id/rotate    activate a key
 *   POST /internal/keys/:id/revoke    refuse a key forever
 *   GET  /internal/keys               public keys and statuses
 *
 * The signer never sees the source tree and never stores a package. It signs
 * the canonical manifest bytes the worker sends and returns 64 bytes.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import {
  SignerError,
  tokenMatches,
  type KeyRegistry,
} from "./registry.js";

/** A manifest is far below this; the cap protects the process, not the format. */
export const SIGNER_BODY_LIMIT = 2 * 1024 * 1024;

export type SignerServerOptions = {
  registry: KeyRegistry;
  token: string;
  log?: (line: string) => void;
};

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(text)),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(text);
}

function fail(res: ServerResponse, error: unknown, log: SignerServerOptions["log"]): void {
  if (error instanceof SignerError) {
    send(res, error.status, { error: { code: error.code, message: error.message } });
    return;
  }
  log?.(`unexpected error: ${error instanceof Error ? error.name : "Unknown"}`);
  send(res, 500, { error: { code: "SIGNER_ERROR" } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const type = String(req.headers["content-type"] ?? "").toLowerCase();
  if (!type.startsWith("application/json"))
    throw new SignerError(415, "UNSUPPORTED_MEDIA_TYPE", "Send application/json.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > SIGNER_BODY_LIMIT)
      throw new SignerError(413, "BODY_TOO_LARGE", "The request body is too large.");
    chunks.push(bytes);
  }
  if (size === 0) throw new SignerError(400, "BODY_REQUIRED", "The request body is empty.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new SignerError(400, "INVALID_JSON", "The request body is not JSON.");
  }
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

async function sign(
  req: IncomingMessage,
  res: ServerResponse,
  registry: KeyRegistry,
): Promise<void> {
  const body = await readJson(req);
  if (!isRecord(body)) throw new SignerError(400, "VALIDATION_ERROR", "The body must be an object.");
  const canonical = body.canonical;
  if (typeof canonical !== "string" || canonical === "")
    throw new SignerError(400, "VALIDATION_ERROR", "canonical is required.");
  if (!BASE64.test(canonical))
    throw new SignerError(400, "VALIDATION_ERROR", "canonical must be base64.");
  const keyId = body.keyId;
  if (keyId !== undefined && (typeof keyId !== "string" || keyId === ""))
    throw new SignerError(400, "VALIDATION_ERROR", "keyId must be a non-empty string.");
  const signed = registry.sign(Buffer.from(canonical, "base64"), keyId);
  send(res, 200, {
    keyId: signed.keyId,
    algorithm: signed.algorithm,
    signature: signed.signature.toString("base64"),
  });
}

function keyIdFrom(pathname: string, action: "rotate" | "revoke"): string | null {
  const match = new RegExp(`^/internal/keys/([^/]+)/${action}$`).exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function createSignerServer(options: SignerServerOptions): Server {
  const { registry, token, log } = options;

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://signer");
      const pathname = url.pathname;

      if (req.method === "GET" && pathname === "/health") {
        send(res, 200, { ok: true, activeKeyId: registry.active()?.id ?? null });
        return;
      }

      if (!pathname.startsWith("/internal/")) {
        send(res, 404, { error: { code: "NOT_FOUND" } });
        return;
      }

      if (!tokenMatches(req.headers.authorization, token)) {
        send(res, 401, { error: { code: "UNAUTHORIZED" } });
        return;
      }

      if (req.method === "POST" && pathname === "/internal/sign") {
        await sign(req, res, registry);
        return;
      }

      const rotateId = keyIdFrom(pathname, "rotate");
      if (req.method === "POST" && rotateId) {
        req.resume();
        send(res, 200, { key: await registry.rotate(rotateId) });
        return;
      }

      const revokeId = keyIdFrom(pathname, "revoke");
      if (req.method === "POST" && revokeId) {
        req.resume();
        send(res, 200, { key: await registry.revoke(revokeId) });
        return;
      }

      if (req.method === "GET" && pathname === "/internal/keys") {
        send(res, 200, { keys: registry.list() });
        return;
      }

      send(res, 404, { error: { code: "NOT_FOUND" } });
    } catch (error) {
      fail(res, error, log);
    }
  });
}
