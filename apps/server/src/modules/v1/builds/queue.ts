/**
 * The build queue (M9 task 5).
 *
 * Redis holds only ids. The row is the job: status, attempts, logs and the
 * artifact all live in PostgreSQL, so a Redis flush loses scheduling, not
 * history, and the worker's sweeper can re-enqueue a `QUEUED` row that was
 * never claimed.
 *
 * FIFO: `enqueue` pushes on the left, `claim` pops from the right. A job the
 * worker could not start is `release`d on the right, so it is claimed again
 * before newer work. Duplicate ids are harmless: the worker skips a claimed
 * build whose status is no longer `QUEUED`.
 */

import type Redis from "ioredis";

export const BUILD_QUEUE_KEY = "miniapp:builds:queue";

export interface BuildQueue {
  enqueue(buildId: string): Promise<void>;
  /** Block up to `waitSeconds` for the next id, or `null` on timeout. */
  claim(waitSeconds: number): Promise<string | null>;
  release(buildId: string): Promise<void>;
}

export function redisBuildQueue(client: Redis): BuildQueue {
  return {
    async enqueue(buildId) {
      await client.lpush(BUILD_QUEUE_KEY, buildId);
    },
    async claim(waitSeconds) {
      const result = await client.brpop(
        BUILD_QUEUE_KEY,
        Math.max(1, Math.ceil(waitSeconds)),
      );
      return result ? result[1] : null;
    },
    async release(buildId) {
      await client.rpush(BUILD_QUEUE_KEY, buildId);
    },
  };
}
