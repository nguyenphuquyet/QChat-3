/**
 * Telemetry contract. The host reports a small, fixed set of lifecycle events
 * and a crash report; the server aggregates them per app. The event names are
 * the ones the legacy host already sends, so a package's telemetry keeps
 * working while the new runtime replaces the old one.
 *
 * A new event name is a contract change: bump `TELEMETRY_VERSION` and add the
 * ADR that justifies it. The server validates against this list and never
 * accepts an arbitrary string.
 */

export const TELEMETRY_VERSION = 1 as const;

export const TELEMETRY_EVENTS = [
  "open",
  "launch_success",
  "launch_failure",
  "download_failure",
  "update_failure",
  "runtime_error",
] as const;

export type TelemetryEvent = (typeof TELEMETRY_EVENTS)[number];

/** Package version string cap, shared with the manifest. */
export const MAX_TELEMETRY_VERSION_LENGTH = 32;
/** Error code cap; codes come from the shared error registry. */
export const MAX_TELEMETRY_ERROR_CODE = 80;
/** A single event cannot claim more than ten minutes of work. */
export const MAX_TELEMETRY_DURATION_MS = 600_000;

/** A crash message is a short summary, not a log dump. */
export const MAX_CRASH_MESSAGE = 500;
/** The stack is capped so one report cannot exhaust the body limit. */
export const MAX_CRASH_STACK = 16 * 1024;
/** `android`, `ios`, `web`, or a host build identifier. */
export const MAX_CRASH_PLATFORM = 32;

export function isTelemetryEvent(value: unknown): value is TelemetryEvent {
  return (
    typeof value === "string" &&
    (TELEMETRY_EVENTS as readonly string[]).includes(value)
  );
}
