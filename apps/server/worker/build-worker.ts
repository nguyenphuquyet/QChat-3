/**
 * The build worker process (ADR 027).
 *
 *   pnpm --filter @qchat/server worker
 *
 * A separate process from the API on purpose: it holds the signing key, reads
 * untrusted archives and runs CPU-heavy compiles. It claims ids from the same
 * Redis list the API enqueues to, compiles one at a time, and writes the result
 * back to the row.
 *
 * The process never exits because one build failed; it exits when the queue is
 * unavailable only after logging, and it stops cleanly on SIGINT/SIGTERM after
 * the current build (releasing a claimed id it has not started).
 */

import Redis from "ioredis";

import { redisBuildQueue } from "../src/modules/v1/builds/queue";
import { db } from "../src/services/db";
import { putArtifact, readSource } from "../src/services/miniapp-storage";
import { signingKeyFromEnv } from "./compile";
import { childCompileRunner } from "./compile-runner";
import { runBuild, type RunBuildDeps } from "./run-build";
import { prismaWorkerStore } from "./store";

const QUEUE_WAIT_SECONDS = 5;
const SWEEP_INTERVAL_MS = 60_000;
/** A QUEUED row untouched for this long is assumed to have lost its queue
 * entry and is enqueued again. Duplicate ids are harmless. */
const STALE_QUEUED_MS = 120_000;
/** No build may outlive its timeout, so a RUNNING row this old has no worker. */
const STALE_RUNNING_MS = 600_000;
const CANCEL_POLL_MS = 2_000;
const LOG_LIMIT = 32 * 1024;
const QUEUE_RETRY_MS = 5_000;

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

const timeoutMs = envMs("MINIAPP_BUILD_TIMEOUT_MS", 120_000);

const signing = signingKeyFromEnv();
if (!signing)
  console.error(
    "build worker: MINIAPP_BUILD_KEY_ID and MINIAPP_BUILD_PRIVATE_KEY are not set; every build will fail with SIGNING_KEY_MISSING",
  );
else console.log(`build worker: signing with key ${signing.keyId}`);

const redis = new Redis(
  process.env.REDIS_URL ?? "redis://localhost:6379",
  { maxRetriesPerRequest: 2 },
);
// ioredis emits `error` on every reconnect; log the code once per event and let
// `claim` decide what to do. Without a listener the event is reported as
// unhandled, which reads like a crash in the process log.
redis.on("error", (error: NodeJS.ErrnoException) => {
  console.error("build worker: redis error", {
    code: error.code ?? "UNKNOWN",
  });
});
const queue = redisBuildQueue(redis);
const store = prismaWorkerStore();

const deps: RunBuildDeps = {
  store,
  compile: childCompileRunner(),
  readSource,
  putArtifact,
  signing: signing
    ? { keyId: signing.keyId, privateKeyPem: signing.privateKeyPem }
    : null,
  timeoutMs,
  cancelPollMs: CANCEL_POLL_MS,
  logLimit: LOG_LIMIT,
};

let running = true;
let sweeping = false;

function stop(signal: string): void {
  if (!running) return;
  console.log(`build worker: ${signal}, stopping after the current build`);
  running = false;
  // Unblock a pending BRPOP; the claim is caught and the loop exits.
  redis.disconnect();
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

async function sweep(): Promise<void> {
  if (sweeping) return;
  sweeping = true;
  try {
    const queued = await store.staleQueued(new Date(Date.now() - STALE_QUEUED_MS));
    for (const id of queued) {
      try {
        await queue.enqueue(id);
      } catch {
        // The next pass will try again; the row is still QUEUED.
      }
    }
    if (queued.length > 0)
      console.log(`build worker: re-enqueued ${queued.length} stale job(s)`);

    const lost = await store.staleRunning(
      new Date(Date.now() - Math.max(STALE_RUNNING_MS, timeoutMs * 3)),
    );
    if (lost > 0)
      console.error(`build worker: marked ${lost} lost build(s) FAILED`);
  } catch (error) {
    console.error("build worker: sweep failed", {
      type: error instanceof Error ? error.name : "Unknown",
    });
  } finally {
    sweeping = false;
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  console.log(
    `build worker: started (timeout ${timeoutMs} ms, queue ${process.env.REDIS_URL ?? "redis://localhost:6379"})`,
  );
  let lastSweep = 0;

  while (running) {
    if (Date.now() - lastSweep >= SWEEP_INTERVAL_MS) {
      lastSweep = Date.now();
      await sweep();
    }

    let id: string | null = null;
    try {
      id = await queue.claim(QUEUE_WAIT_SECONDS);
    } catch (error) {
      if (!running) break;
      console.error("build worker: queue unavailable", {
        type: error instanceof Error ? error.name : "Unknown",
      });
      await wait(QUEUE_RETRY_MS);
      continue;
    }
    if (!id) continue;

    if (!running) {
      await queue.release(id).catch(() => {});
      break;
    }

    try {
      const result = await runBuild(id, deps);
      console.log(`build worker: ${id} ${result}`);
    } catch (error) {
      // runBuild records its own failures; this is a store or storage outage.
      console.error("build worker: build crashed", {
        buildId: id,
        type: error instanceof Error ? error.name : "Unknown",
      });
    }
  }

  redis.disconnect();
  await db.$disconnect().catch(() => {});
  console.log("build worker: stopped");
}

main().catch(async (error) => {
  console.error("build worker: fatal", error);
  redis.disconnect();
  await db.$disconnect().catch(() => {});
  process.exit(1);
});
