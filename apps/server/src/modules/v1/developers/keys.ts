/**
 * API-key and invitation secrets for the developer account.
 *
 * Only the SHA-256 hash is stored. A key is shown once, at creation or
 * rotation; after that the database can verify a presented key but cannot
 * reveal it. The prefix is public and unique so a lookup does not scan every
 * row, and it is long enough to identify a key in the UI without exposing the
 * secret.
 */

import { randomBytes } from "node:crypto";

import { digest, secretToken } from "../../../security/auth";

export const API_KEY_SCOPES = [
  "apps:read",
  "apps:write",
  "builds:write",
  "releases:write",
  "analytics:read",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export type NewApiKey = {
  prefix: string;
  secret: string;
  secretHash: string;
};

export function newApiKey(): NewApiKey {
  const prefix = `qck_${randomBytes(6).toString("hex")}`;
  const secret = `${prefix}.${secretToken()}`;
  return { prefix, secret, secretHash: digest(secret) };
}

export function newInvitationToken(): {
  token: string;
  tokenHash: string;
} {
  const token = secretToken();
  return { token, tokenHash: digest(token) };
}

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
