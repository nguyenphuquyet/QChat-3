/**
 * The signing key registry (ADR 029).
 *
 * The signer process owns every private key. A key has a status:
 *
 *   ACTIVE   the only key that signs new packages
 *   RETIRED  was active once; it still verifies old packages but never signs
 *   REVOKED  must not be trusted; the signer refuses to use it
 *
 * Rotation activates a RETIRED key and retires the previous ACTIVE one.
 * Revocation is one-way. The registry never deletes a key: the record is what
 * an audit needs, and a host trust store can be told which ids to drop.
 *
 * The registry is pure state plus an injected `persist`; the process writes the
 * document atomically (mode 0600) so a rotation survives a restart.
 */

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";

export const SIGNER_KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** Manifests are small; a megabyte is generous and bounds the request. */
export const MAX_CANONICAL_BYTES = 1024 * 1024;

export type SignerKeyStatus = "ACTIVE" | "RETIRED" | "REVOKED";

/** The on-disk shape. `privateKey` is PKCS#8 PEM and never leaves the signer. */
export type SignerKeyDocument = {
  id: string;
  privateKey: string;
  status: SignerKeyStatus;
  createdAt: string;
  rotatedAt?: string | null;
  revokedAt?: string | null;
};

export type SignerKeyFile = { keys: SignerKeyDocument[] };

/** What a caller (and a host trust store) may see. */
export type SignerKeyView = {
  id: string;
  status: SignerKeyStatus;
  createdAt: string;
  rotatedAt: string | null;
  revokedAt: string | null;
  /** SPKI PEM. Public by design: this is what a host pins. */
  publicKey: string;
};

export type SignerSignature = {
  keyId: string;
  algorithm: "Ed25519";
  signature: Buffer;
};

export class SignerError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SignerError";
  }
}

type LoadedKey = SignerKeyDocument & {
  privateKeyObject: KeyObject;
  publicKeyPem: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function iso(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    throw new SignerError(500, "SIGNER_KEY_INVALID", `${field} must be an ISO date.`);
  return value;
}

function loadKey(raw: unknown): LoadedKey {
  if (!isRecord(raw))
    throw new SignerError(500, "SIGNER_KEY_INVALID", "A key record must be an object.");
  const id = raw.id;
  if (typeof id !== "string" || !SIGNER_KEY_ID.test(id))
    throw new SignerError(500, "SIGNER_KEY_INVALID", "A key id is invalid.");
  const status = raw.status;
  if (status !== "ACTIVE" && status !== "RETIRED" && status !== "REVOKED")
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${id} has an unknown status.`);
  const privateKey = raw.privateKey;
  if (typeof privateKey !== "string" || privateKey.trim() === "")
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${id} has no private key.`);
  let privateKeyObject: KeyObject;
  try {
    privateKeyObject = createPrivateKey(privateKey);
  } catch {
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${id} is not a private key.`);
  }
  if (privateKeyObject.asymmetricKeyType !== "ed25519")
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${id} is not an Ed25519 key.`);
  const createdAt = iso(raw.createdAt, `Key ${id} createdAt`);
  if (!createdAt)
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${id} has no createdAt.`);
  const rotatedAt = iso(raw.rotatedAt, `Key ${id} rotatedAt`);
  const revokedAt = iso(raw.revokedAt, `Key ${id} revokedAt`);
  if (status === "REVOKED" && !revokedAt)
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Revoked key ${id} has no revokedAt.`);
  if (status !== "REVOKED" && revokedAt)
    throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${id} has a revokedAt but is not revoked.`);
  return {
    id,
    privateKey,
    status,
    createdAt,
    rotatedAt,
    revokedAt,
    privateKeyObject,
    publicKeyPem: createPublicKey(privateKeyObject)
      .export({ type: "spki", format: "pem" })
      .toString(),
  };
}

export type KeyRegistry = {
  /** Every key, oldest first; public material only. */
  list(): SignerKeyView[];
  active(): SignerKeyView | null;
  /** Sign `canonical` with the active key, or with `keyId` when given. */
  sign(canonical: Uint8Array, keyId?: string): SignerSignature;
  /** Make `id` the active key; the previous active key is retired. */
  rotate(id: string): Promise<SignerKeyView>;
  /** Refuse `id` forever. Revoking the active key leaves no active key. */
  revoke(id: string): Promise<SignerKeyView>;
  /** The document to persist; private keys included. */
  document(): SignerKeyFile;
};

export type KeyRegistryOptions = {
  /** The parsed key file. */
  document: unknown;
  /** Write the new document; must be atomic and 0600. */
  persist?: (document: SignerKeyFile) => Promise<void>;
  now?: () => Date;
};

function view(key: LoadedKey): SignerKeyView {
  return {
    id: key.id,
    status: key.status,
    createdAt: key.createdAt,
    rotatedAt: key.rotatedAt ?? null,
    revokedAt: key.revokedAt ?? null,
    publicKey: key.publicKeyPem,
  };
}

export function createKeyRegistry(options: KeyRegistryOptions): KeyRegistry {
  if (!isRecord(options.document) || !Array.isArray(options.document.keys))
    throw new SignerError(500, "SIGNER_KEY_INVALID", "The key file must be {keys: [...]}.");
  const keys = new Map<string, LoadedKey>();
  for (const raw of options.document.keys) {
    const key = loadKey(raw);
    if (keys.has(key.id))
      throw new SignerError(500, "SIGNER_KEY_INVALID", `Key ${key.id} is listed twice.`);
    keys.set(key.id, key);
  }
  if (keys.size === 0)
    throw new SignerError(500, "SIGNER_KEY_INVALID", "The key file has no keys.");
  const actives = [...keys.values()].filter((key) => key.status === "ACTIVE");
  if (actives.length > 1)
    throw new SignerError(500, "SIGNER_KEY_INVALID", "More than one key is ACTIVE.");

  const now = options.now ?? (() => new Date());

  const activeKey = (): LoadedKey | null =>
    [...keys.values()].find((key) => key.status === "ACTIVE") ?? null;

  const documentOf = (source: Map<string, LoadedKey>): SignerKeyFile => ({
    keys: [...source.values()].map((key) => ({
      id: key.id,
      privateKey: key.privateKey,
      status: key.status,
      createdAt: key.createdAt,
      rotatedAt: key.rotatedAt ?? null,
      revokedAt: key.revokedAt ?? null,
    })),
  });

  /** Mutate a copy, persist, then swap: a failed write leaves the old state. */
  const commit = async (mutate: (draft: Map<string, LoadedKey>) => void) => {
    const draft = new Map<string, LoadedKey>();
    for (const [id, key] of keys) draft.set(id, { ...key });
    mutate(draft);
    const document = documentOf(draft);
    try {
      await options.persist?.(document);
    } catch {
      throw new SignerError(503, "SIGNER_STORE_FAILED", "The key registry could not be written.");
    }
    keys.clear();
    for (const [id, key] of draft) keys.set(id, key);
  };

  return {
    list: () =>
      [...keys.values()]
        .sort((left, right) =>
          left.createdAt === right.createdAt
            ? left.id.localeCompare(right.id)
            : left.createdAt.localeCompare(right.createdAt),
        )
        .map(view),

    active: () => {
      const key = activeKey();
      return key ? view(key) : null;
    },

    sign(canonical, keyId) {
      const key = keyId ? keys.get(keyId) : activeKey();
      if (!key) {
        throw keyId
          ? new SignerError(404, "SIGNING_KEY_UNKNOWN", `No signing key ${keyId}.`)
          : new SignerError(503, "NO_ACTIVE_KEY", "No signing key is active.");
      }
      if (key.status !== "ACTIVE")
        throw new SignerError(409, "SIGNING_KEY_NOT_ACTIVE", `Key ${key.id} is ${key.status}.`);
      if (canonical.length === 0)
        throw new SignerError(400, "SIGNING_PAYLOAD_REQUIRED", "There is nothing to sign.");
      if (canonical.length > MAX_CANONICAL_BYTES)
        throw new SignerError(413, "SIGNING_PAYLOAD_TOO_LARGE", "The manifest is too large to sign.");
      return {
        keyId: key.id,
        algorithm: "Ed25519",
        signature: cryptoSign(null, canonical, key.privateKeyObject),
      };
    },

    async rotate(id) {
      const target = keys.get(id);
      if (!target)
        throw new SignerError(404, "SIGNING_KEY_UNKNOWN", `No signing key ${id}.`);
      if (target.status === "REVOKED")
        throw new SignerError(409, "SIGNING_KEY_REVOKED", `Key ${id} is revoked.`);
      if (target.status === "ACTIVE") return view(target);
      const at = now().toISOString();
      await commit((draft) => {
        for (const key of draft.values()) {
          if (key.status === "ACTIVE") {
            key.status = "RETIRED";
            key.rotatedAt = at;
          }
        }
        const next = draft.get(id)!;
        next.status = "ACTIVE";
        next.rotatedAt = at;
      });
      return view(keys.get(id)!);
    },

    async revoke(id) {
      const target = keys.get(id);
      if (!target)
        throw new SignerError(404, "SIGNING_KEY_UNKNOWN", `No signing key ${id}.`);
      if (target.status === "REVOKED") return view(target);
      const at = now().toISOString();
      await commit((draft) => {
        const key = draft.get(id)!;
        key.status = "REVOKED";
        key.revokedAt = at;
      });
      return view(keys.get(id)!);
    },

    document: () => documentOf(keys),
  };
}

/**
 * Constant-time bearer comparison. Both sides are hashed first so a length
 * difference cannot be observed through `timingSafeEqual`.
 */
export function tokenMatches(header: string | undefined, token: string): boolean {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  const given = createHash("sha256").update(header.slice(7), "utf8").digest();
  const expected = createHash("sha256").update(token, "utf8").digest();
  return timingSafeEqual(given, expected);
}
