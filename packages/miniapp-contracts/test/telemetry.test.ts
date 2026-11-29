import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_CRASH_MESSAGE,
  MAX_CRASH_STACK,
  MAX_TELEMETRY_DURATION_MS,
  TELEMETRY_EVENTS,
  TELEMETRY_VERSION,
  isTelemetryEvent,
} from "../src/index.js";

test("the telemetry contract lists the six lifecycle events", () => {
  assert.equal(TELEMETRY_VERSION, 1);
  assert.deepEqual([...TELEMETRY_EVENTS], [
    "open",
    "launch_success",
    "launch_failure",
    "download_failure",
    "update_failure",
    "runtime_error",
  ]);
  for (const event of TELEMETRY_EVENTS) assert.equal(isTelemetryEvent(event), true);
  assert.equal(isTelemetryEvent("page_view"), false);
  assert.equal(isTelemetryEvent(""), false);
});

test("the crash and duration limits are the documented caps", () => {
  assert.equal(MAX_CRASH_MESSAGE, 500);
  assert.equal(MAX_CRASH_STACK, 16 * 1024);
  assert.equal(MAX_TELEMETRY_DURATION_MS, 600_000);
});
