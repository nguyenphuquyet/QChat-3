/**
 * The signing service process (ADR 029).
 *
 *   MINIAPP_SIGNER_TOKEN      shared secret for the worker (required)
 *   MINIAPP_SIGNER_KEYS_FILE  JSON key registry (required, 0600)
 *   MINIAPP_SIGNER_HOST       bind address, default 127.0.0.1
 *   MINIAPP_SIGNER_PORT       port, default 4310
 *
 * Start it next to the worker, never inside Next:
 *
 *   pnpm --filter @qchat/server signer
 *
 * A process without a valid registry or token exits instead of running with no
 * key: a signer that answers `NO_ACTIVE_KEY` for every build is a deployment
 * bug, and the log should say so at startup, not on the first build.
 */

import { readFile, rename, writeFile } from "node:fs/promises";

import { createKeyRegistry, type SignerKeyFile } from "./registry.js";
import { createSignerServer } from "./server.js";

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function port(env: Record<string, string | undefined>): number {
  const raw = env.MINIAPP_SIGNER_PORT?.trim() || "4310";
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535)
    throw new Error("MINIAPP_SIGNER_PORT must be a port number.");
  return value;
}

async function persistKeys(path: string, document: SignerKeyFile): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path);
}

async function main(): Promise<void> {
  const token = required(process.env, "MINIAPP_SIGNER_TOKEN");
  if (token.length < 16)
    throw new Error("MINIAPP_SIGNER_TOKEN must be at least 16 characters.");
  const keysFile = required(process.env, "MINIAPP_SIGNER_KEYS_FILE");
  const host = process.env.MINIAPP_SIGNER_HOST?.trim() || "127.0.0.1";
  const listenPort = port(process.env);

  let document: unknown;
  try {
    document = JSON.parse(await readFile(keysFile, "utf8"));
  } catch {
    throw new Error(`The key registry could not be read: ${keysFile}.`);
  }

  const registry = createKeyRegistry({
    document,
    persist: (next) => persistKeys(keysFile, next),
  });
  const server = createSignerServer({
    registry,
    token,
    log: (line) => console.error(`[signer] ${line}`),
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, host, () => resolve());
  });

  const active = registry.active();
  console.log(
    `[signer] listening on http://${host}:${listenPort} with ${
      active ? `active key ${active.id}` : "no active key"
    }; ${registry.list().length} key(s) registered`,
  );
  if (!active)
    console.warn("[signer] no key is ACTIVE: every build will fail until one is rotated in.");

  const stop = (signal: string) => {
    console.log(`[signer] ${signal}: closing`);
    server.close(() => process.exit(0));
  };
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));
}

main().catch((error: unknown) => {
  console.error(`[signer] fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
