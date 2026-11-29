/**
 * Generate one Ed25519 key record for the signer registry (ADR 029).
 *
 *   pnpm --filter @qchat/server signer:keygen prod-2 > key.json
 *
 * The record is written with status `RETIRED`: adding it to the key file and
 * restarting does not change which key signs. Activate it with
 * `POST /internal/keys/prod-2/rotate`, or make it `ACTIVE` in the file while
 * retiring the current one. The public key is printed on stderr so a host trust
 * store can pin it.
 */

import { generateKeyPairSync } from "node:crypto";

const id = process.argv[2]?.trim();
if (!id || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
  console.error("usage: pnpm --filter @qchat/server signer:keygen <keyId>");
  process.exit(1);
}

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const record = {
  id,
  privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  status: "RETIRED",
  createdAt: new Date().toISOString(),
  rotatedAt: null,
  revokedAt: null,
};

console.log(JSON.stringify(record, null, 2));
console.error(`# public key for ${id} (pin this in the host trust store):`);
console.error(publicKey.export({ type: "spki", format: "pem" }).toString());
