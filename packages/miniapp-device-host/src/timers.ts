/**
 * A timer queue for an engine that has none.
 *
 * QuickJS ships `Date` and `Promise` but no `setTimeout`, and the SDK captures
 * the timer functions when it installs, so the host must provide them *before*
 * `createSdkRuntime(...).install()` runs. The engine owns no clock: the Dart
 * side pumps `runDue(${now})` after the delay the command envelope reports.
 *
 * Node and JavaScriptCore already have timers. [installTimers] keeps the native
 * ones when they exist, so the host never replaces a working clock; only
 * QuickJS gets the queue. A callback that throws is reported through
 * [TimerQueueOptions.onError] and dropped, never retried.
 */

/** The pieces of a global object the queue can replace. */
export interface TimerTarget {
  setTimeout?: unknown;
  clearTimeout?: unknown;
  setInterval?: unknown;
  clearInterval?: unknown;
}

export interface TimerQueueOptions {
  /** Called with a timer callback's error; the timer is never retried. */
  onError?: (error: unknown) => void;
  /** Hard ceiling on pending timers; exceeding it throws. */
  maxTimers?: number;
}

export interface TimerRecord {
  due: number;
  repeat: number | null;
  handler: (...args: unknown[]) => void;
  args: unknown[];
}

export interface TimerQueue {
  setTimeout(handler: (...args: unknown[]) => void, ms?: unknown, ...args: unknown[]): number;
  clearTimeout(id?: unknown): void;
  setInterval(handler: (...args: unknown[]) => void, ms?: unknown, ...args: unknown[]): number;
  clearInterval(id?: unknown): void;
  /** Run every timer due at [nowMs]; returns how many callbacks ran. */
  runDue(nowMs: number): number;
  /** The earliest due time, or `null` when no timer is pending. */
  nextDue(): number | null;
  /** Drop every pending timer. */
  reset(): void;
}

const MIN_DELAY = 0;
const MAX_DELAY = 60_000;
const DEFAULT_MAX_TIMERS = 512;

function delay(value: unknown, minimum: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return minimum;
  return Math.min(MAX_DELAY, Math.max(minimum, Math.trunc(number)));
}

/** Build a bounded, single-threaded timer queue. Nothing here uses the wall clock. */
export function createTimerQueue(options: TimerQueueOptions = {}): TimerQueue {
  const maxTimers = options.maxTimers ?? DEFAULT_MAX_TIMERS;
  const timers = new Map<number, TimerRecord>();
  let sequence = 0;

  function schedule(
    handler: (...args: unknown[]) => void,
    ms: unknown,
    repeat: number | null,
    args: unknown[],
    minimum: number,
  ): number {
    if (typeof handler !== "function") {
      throw new TypeError("The timer handler must be a function.");
    }
    if (timers.size >= maxTimers) {
      throw new RangeError(`A Mini App may have at most ${maxTimers} pending timers.`);
    }
    sequence += 1;
    const id = sequence;
    const wait = delay(ms, minimum);
    timers.set(id, { due: Date.now() + wait, repeat: repeat === null ? null : wait, handler, args });
    return id;
  }

  function clear(id: unknown): void {
    const number = Number(id);
    if (!Number.isFinite(number)) return;
    timers.delete(number);
  }

  return {
    setTimeout(handler, ms, ...args) {
      return schedule(handler, ms, null, args, MIN_DELAY);
    },
    clearTimeout(id) {
      clear(id);
    },
    setInterval(handler, ms, ...args) {
      return schedule(handler, ms, delay(ms, 1), args, 1);
    },
    clearInterval(id) {
      clear(id);
    },
    runDue(nowMs) {
      const due: Array<[number, TimerRecord]> = [];
      for (const entry of timers) {
        if (entry[1].due <= nowMs) due.push(entry);
      }
      // Earliest first, then id, so two timers due together stay in creation order.
      due.sort((left, right) => left[1].due - right[1].due || left[0] - right[0]);
      let ran = 0;
      for (const [id, timer] of due) {
        // A callback may have cleared a later timer in this batch.
        if (!timers.has(id)) continue;
        if (timer.repeat === null) timers.delete(id);
        else timer.due = nowMs + timer.repeat;
        ran += 1;
        try {
          timer.handler(...timer.args);
        } catch (error) {
          options.onError?.(error);
        }
        // A runaway batch must not keep the engine inside one evaluation.
        if (ran >= maxTimers) break;
      }
      return ran;
    },
    nextDue() {
      let earliest: number | null = null;
      for (const timer of timers.values()) {
        if (earliest === null || timer.due < earliest) earliest = timer.due;
      }
      return earliest;
    },
    reset() {
      timers.clear();
    },
  };
}

let active: TimerQueue | null = null;

/**
 * Install the queue on [target] when it has no timers. Returns the queue it
 * installed, or `null` when the target already had a working clock. Calling it
 * again replaces the previous queue, so a second runtime starts clean.
 */
export function installTimers(
  target: TimerTarget = globalThis as TimerTarget,
  options: TimerQueueOptions = {},
): TimerQueue | null {
  active = null;
  if (
    typeof target.setTimeout === "function" &&
    typeof target.clearTimeout === "function" &&
    typeof target.setInterval === "function" &&
    typeof target.clearInterval === "function"
  ) {
    return null;
  }
  const queue = createTimerQueue(options);
  target.setTimeout = queue.setTimeout;
  target.clearTimeout = queue.clearTimeout;
  target.setInterval = queue.setInterval;
  target.clearInterval = queue.clearInterval;
  active = queue;
  return queue;
}

/** Run the installed queue's due timers; a no-op when the engine has a clock. */
export function runDueTimers(nowMs: number): number {
  return active === null ? 0 : active.runDue(nowMs);
}

/** The installed queue's earliest due time, or `null`. */
export function nextTimerDue(): number | null {
  return active === null ? null : active.nextDue();
}

/** Drop every pending timer in the installed queue. */
export function resetTimers(): void {
  active?.reset();
}
