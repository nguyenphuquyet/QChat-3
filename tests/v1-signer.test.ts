import assert from "node:assert/strict";
import { generateKeyPairSync, verify as cryptoVerify } from "node:crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { httpSigner, SignerError } from "../apps/server/src/services/miniapp-signer";
import {
  createKeyRegistry,
  SignerError as RegistryError,
  type KeyRegistry,
  type SignerKeyDocument,
  type SignerKeyFile,
} from "../apps/server/signer/registry";
import { createSignerServer } from "../apps/server/signer/server";

const TOKEN = "signer-test-token-0123456789";
const NOW = "2026-11-29T00:00:00.000Z";

function pair(): { privateKey: string; publicKey: string } {
  const keys = generateKeyPairSync("ed25519");
  return {
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    publicKey: keys.publicKey.export({ type: "spki", format: "pem" }) as string,
  };
}

const first = pair();
const second = pair();

function record(
  id: string,
  key: { privateKey: string },
  status: SignerKeyDocument["status"] = "RETIRED",
  extra: Partial<SignerKeyDocument> = {},
): SignerKeyDocument {
  return {
    id,
    privateKey: key.privateKey,
    status,
    createdAt: NOW,
    rotatedAt: null,
    revokedAt: status === "REVOKED" ? NOW : null,
    ...extra,
  };
}

function registryOf(keys: SignerKeyDocument[], persist?: (file: SignerKeyFile) => Promise<void>): KeyRegistry {
  return createKeyRegistry({
    document: { keys },
    ...(persist ? { persist } : {}),
    now: () => new Date("2026-11-29T12:00:00.000Z"),
  });
}

function reason(fn: () => unknown): RegistryError {
  try {
    fn();
  } catch (error) {
    if (error instanceof RegistryError) return error;
    throw error;
  }
  throw new Error("expected the registry to throw");
}

async function failure(promise: Promise<unknown>): Promise<RegistryError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RegistryError) return error;
    throw error;
  }
  throw new Error("expected the registry to reject");
}

async function start(registry: KeyRegistry) {
  const server = createSignerServer({ registry, token: TOKEN });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/* --------------------------------------------------------------- the registry */

test("the registry lists public keys and never a private key", () => {
  const registry = registryOf([
    record("prod-1", first, "ACTIVE"),
    record("prod-0", second, "RETIRED", { createdAt: "2026-01-01T00:00:00.000Z" }),
  ]);
  const list = registry.list();
  assert.deepEqual(list.map((key) => key.id), ["prod-0", "prod-1"]);
  assert.equal(list[1].status, "ACTIVE");
  assert.equal(list[1].publicKey.trim(), first.publicKey.trim());
  assert.equal("privateKey" in list[1], false);
  assert.equal(registry.active()?.id, "prod-1");
  assert.match(registry.document().keys[1].privateKey, /PRIVATE KEY/);
});

test("an invalid key file is refused at construction", () => {
  const cases: SignerKeyDocument[][] = [
    [record("prod-1", first, "ACTIVE"), record("prod-1", second, "RETIRED")],
    [record("prod-1", first, "ACTIVE"), record("prod-2", second, "ACTIVE")],
    [record("prod 1", first, "ACTIVE")],
    [record("prod-1", first, "BROKEN" as SignerKeyDocument["status"])],
    [record("prod-1", first, "REVOKED", { revokedAt: null })],
    [record("prod-1", first, "ACTIVE", { revokedAt: NOW })],
    [record("prod-1", first, "ACTIVE", { createdAt: "yesterday" })],
    [{ ...record("prod-1", first, "ACTIVE"), privateKey: "not a key" }],
  ];
  for (const keys of cases) {
    assert.throws(() => registryOf(keys), RegistryError);
  }
  assert.throws(
    () => createKeyRegistry({ document: { keys: [] } }),
    /no keys/,
  );
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  assert.throws(
    () =>
      registryOf([
        record("prod-1", {
          privateKey: rsa.privateKey.export({ type: "pkcs8", format: "pem" }) as string,
        }, "ACTIVE"),
      ]),
    /Ed25519/,
  );
});

test("the active key signs and the signature verifies", () => {
  const registry = registryOf([record("prod-1", first, "ACTIVE")]);
  const canonical = Buffer.from('{"appId":"acme.notes"}', "utf8");
  const signed = registry.sign(canonical);
  assert.equal(signed.keyId, "prod-1");
  assert.equal(signed.algorithm, "Ed25519");
  assert.equal(signed.signature.length, 64);
  assert.equal(
    cryptoVerify(null, canonical, first.publicKey, signed.signature),
    true,
  );
});

test("only an active key signs, and the payload is bounded", () => {
  const registry = registryOf([
    record("prod-1", first, "RETIRED"),
    record("prod-2", second, "ACTIVE"),
  ]);

  assert.equal(registry.sign(Buffer.from("x")).keyId, "prod-2");
  assert.equal(reason(() => registry.sign(Buffer.from("x"), "prod-1")).code, "SIGNING_KEY_NOT_ACTIVE");
  assert.equal(reason(() => registry.sign(Buffer.from("x"), "missing")).status, 404);
  assert.equal(reason(() => registry.sign(Buffer.from("x"), "missing")).code, "SIGNING_KEY_UNKNOWN");
  assert.equal(reason(() => registry.sign(Buffer.alloc(0))).code, "SIGNING_PAYLOAD_REQUIRED");
  assert.equal(
    reason(() => registry.sign(Buffer.alloc(1024 * 1024 + 1))).code,
    "SIGNING_PAYLOAD_TOO_LARGE",
  );
});

test("rotation retires the previous active key and persists", async () => {
  let saved: SignerKeyFile | null = null;
  const registry = registryOf(
    [record("prod-1", first, "ACTIVE"), record("prod-2", second)],
    async (file) => {
      saved = file;
    },
  );

  const rotated = await registry.rotate("prod-2");
  assert.equal(rotated.id, "prod-2");
  assert.equal(rotated.status, "ACTIVE");
  assert.equal(rotated.rotatedAt, "2026-11-29T12:00:00.000Z");
  assert.equal(registry.active()?.id, "prod-2");
  assert.equal(registry.list().find((key) => key.id === "prod-1")?.status, "RETIRED");
  assert.equal(saved!.keys.find((key) => key.id === "prod-2")?.status, "ACTIVE");

  // Signing follows the rotation, and the old key no longer signs.
  assert.equal(registry.sign(Buffer.from("x")).keyId, "prod-2");
  assert.equal(reason(() => registry.sign(Buffer.from("x"), "prod-1")).status, 409);

  // Rotating the active key again is a no-op.
  const again = await registry.rotate("prod-2");
  assert.equal(again.status, "ACTIVE");
  assert.equal((await failure(registry.rotate("missing"))).code, "SIGNING_KEY_UNKNOWN");
});

test("revocation is one-way and leaves no active key", async () => {
  let saved: SignerKeyFile | null = null;
  const registry = registryOf([record("prod-1", first, "ACTIVE")], async (file) => {
    saved = file;
  });

  const revoked = await registry.revoke("prod-1");
  assert.equal(revoked.status, "REVOKED");
  assert.equal(revoked.revokedAt, "2026-11-29T12:00:00.000Z");
  assert.equal(registry.active(), null);
  assert.equal(reason(() => registry.sign(Buffer.from("x"))).code, "NO_ACTIVE_KEY");
  assert.equal(saved!.keys[0].status, "REVOKED");

  // Revoking twice is idempotent; a revoked key cannot be rotated back.
  assert.equal((await registry.revoke("prod-1")).status, "REVOKED");
  assert.equal((await failure(registry.rotate("prod-1"))).code, "SIGNING_KEY_REVOKED");
});

test("a failed write leaves the registry unchanged", async () => {
  const registry = registryOf(
    [record("prod-1", first, "ACTIVE"), record("prod-2", second)],
    async () => {
      throw new Error("disk full");
    },
  );
  await assert.rejects(
    () => registry.rotate("prod-2"),
    (error: unknown) => error instanceof RegistryError && error.code === "SIGNER_STORE_FAILED",
  );
  assert.equal(registry.active()?.id, "prod-1");
  assert.equal(registry.list().find((key) => key.id === "prod-2")?.status, "RETIRED");
});

/* -------------------------------------------------------------------- the HTTP */

test("health is public and reports the active key", async () => {
  const server = await start(registryOf([record("prod-1", first, "ACTIVE")]));
  try {
    const response = await fetch(`${server.url}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, activeKeyId: "prod-1" });
  } finally {
    await server.close();
  }
});

test("every internal route needs the bearer token", async () => {
  const server = await start(registryOf([record("prod-1", first, "ACTIVE")]));
  try {
    const anonymous = await fetch(`${server.url}/internal/keys`);
    assert.equal(anonymous.status, 401);
    assert.equal((await anonymous.json()).error.code, "UNAUTHORIZED");

    const wrong = await fetch(`${server.url}/internal/keys`, {
      headers: { authorization: "Bearer nope" },
    });
    assert.equal(wrong.status, 401);

    const authorized = await fetch(`${server.url}/internal/keys`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(authorized.status, 200);
    const body = await authorized.json();
    assert.equal(body.keys[0].id, "prod-1");
    assert.equal(body.keys[0].status, "ACTIVE");
    assert.equal("privateKey" in body.keys[0], false);
  } finally {
    await server.close();
  }
});

test("a manifest is signed over HTTP and verifies", async () => {
  const server = await start(registryOf([record("prod-1", first, "ACTIVE")]));
  try {
    const canonical = Buffer.from('{"appId":"acme.notes","version":"1.0.0"}', "utf8");
    const response = await fetch(`${server.url}/internal/sign`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ canonical: canonical.toString("base64") }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.keyId, "prod-1");
    assert.equal(body.algorithm, "Ed25519");
    assert.equal(
      cryptoVerify(null, canonical, first.publicKey, Buffer.from(body.signature, "base64")),
      true,
    );
  } finally {
    await server.close();
  }
});

test("bad requests are refused with specific codes", async () => {
  const server = await start(registryOf([record("prod-1", first, "ACTIVE")]));
  const post = (body: string, type = "application/json") =>
    fetch(`${server.url}/internal/sign`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": type },
      body,
    });
  try {
    const wrongType = await post("{}", "text/plain");
    assert.equal(wrongType.status, 415);
    assert.equal((await wrongType.json()).error.code, "UNSUPPORTED_MEDIA_TYPE");

    const malformed = await post("{");
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).error.code, "INVALID_JSON");

    const empty = await post(JSON.stringify({}));
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).error.code, "VALIDATION_ERROR");

    const notBase64 = await post(JSON.stringify({ canonical: "!!!" }));
    assert.equal(notBase64.status, 400);

    const unknown = await post(JSON.stringify({ canonical: "eA==", keyId: "missing" }));
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).error.code, "SIGNING_KEY_UNKNOWN");

    const tooLarge = await post(
      JSON.stringify({ canonical: Buffer.alloc(1024 * 1024 + 1).toString("base64") }),
    );
    assert.equal(tooLarge.status, 413);
    assert.equal((await tooLarge.json()).error.code, "SIGNING_PAYLOAD_TOO_LARGE");

    const missing = await fetch(`${server.url}/internal/nope`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(missing.status, 404);
  } finally {
    await server.close();
  }
});

test("rotation and revocation are reachable over HTTP", async () => {
  const server = await start(
    registryOf([record("prod-1", first, "ACTIVE"), record("prod-2", second)]),
  );
  const post = (path: string) =>
    fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
  try {
    const rotated = await post("/internal/keys/prod-2/rotate");
    assert.equal(rotated.status, 200);
    assert.equal((await rotated.json()).key.status, "ACTIVE");

    const revoked = await post("/internal/keys/prod-1/revoke");
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json()).key.status, "REVOKED");

    const health = await fetch(`${server.url}/health`);
    assert.deepEqual(await health.json(), { ok: true, activeKeyId: "prod-2" });

    const again = await post("/internal/keys/prod-1/rotate");
    assert.equal(again.status, 409);
    assert.equal((await again.json()).error.code, "SIGNING_KEY_REVOKED");
  } finally {
    await server.close();
  }
});

/* -------------------------------------------------------------- the worker client */

test("the worker client signs through the service and reports failures", async () => {
  const registry = registryOf([record("prod-1", first, "ACTIVE")]);
  const server = await start(registry);
  try {
    const signer = httpSigner({ url: server.url, token: TOKEN, timeoutMs: 2_000 });
    const canonical = Buffer.from("manifest", "utf8");
    const signed = await signer.sign(canonical);
    assert.equal(signed.keyId, "prod-1");
    assert.equal(cryptoVerify(null, canonical, first.publicKey, signed.signature), true);

    const refused = httpSigner({ url: server.url, token: "wrong", timeoutMs: 2_000 });
    await assert.rejects(
      () => refused.sign(canonical),
      (error: unknown) => error instanceof SignerError && error.code === "UNAUTHORIZED",
    );

    await registry.revoke("prod-1");
    await assert.rejects(
      () => signer.sign(canonical),
      (error: unknown) => error instanceof SignerError && error.code === "NO_ACTIVE_KEY",
    );
  } finally {
    await server.close();
  }

  const down = httpSigner({ url: "http://127.0.0.1:1", token: TOKEN, timeoutMs: 500 });
  await assert.rejects(
    () => down.sign(Buffer.from("x")),
    (error: unknown) => error instanceof SignerError && error.code === "SIGNING_UNAVAILABLE",
  );
});
