/**
 * Bundle entry point: the one global the Dart host touches.
 *
 * Evaluating this bundle installs `globalThis.__qchatDeviceHost` with a single
 * `command(json)` function. The first command must be `boot`; it carries the
 * package files and the session identity, and creates the host. Every later
 * command returns the envelope `host.ts` documents.
 *
 * The protocol is JSON-only on purpose. `QjsRuntime.eval` returns the JSON form
 * of the last expression, so the Dart side never needs a native host object, a
 * callback handle or a second channel.
 */

import { miniAppError } from "@qchat/miniapp-contracts";
import { createDeviceHost, type DeviceEnvelope, type DeviceHost, type DeviceHostConfig } from "./host.js";

/** Bumped when the command surface changes; the Dart host checks it. */
export const DEVICE_HOST_PROTOCOL = 1;

interface DeviceHostGlobal {
  version: number;
  command(json: unknown): DeviceEnvelope;
}

let host: DeviceHost | null = null;

function failure(code: "BRIDGE_INVALID_MESSAGE" | "RUNTIME_CRASH", message: string): DeviceEnvelope {
  return { ok: false, messages: [], nextTimer: null, error: miniAppError(code, message) };
}

function command(json: unknown): DeviceEnvelope {
  if (typeof json !== "string") {
    return failure("BRIDGE_INVALID_MESSAGE", "The device host command must be a JSON string.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return failure("BRIDGE_INVALID_MESSAGE", "The device host command is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return failure("BRIDGE_INVALID_MESSAGE", "The device host command must be an object.");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.name !== "string" || record.name.length === 0 || record.name.length > 64) {
    return failure("BRIDGE_INVALID_MESSAGE", "The device host command has no name.");
  }

  if (host === null) {
    if (record.name !== "boot") {
      return failure("RUNTIME_CRASH", "The device host has not booted.");
    }
    try {
      host = createDeviceHost(record.payload as DeviceHostConfig);
    } catch (cause) {
      return failure("RUNTIME_CRASH", cause instanceof Error ? cause.message.slice(0, 2048) : String(cause).slice(0, 2048));
    }
    return host.command("boot");
  }

  return host.command(record.name, record.payload);
}

const scope = globalThis as unknown as { __qchatDeviceHost?: DeviceHostGlobal };

scope.__qchatDeviceHost = { version: DEVICE_HOST_PROTOCOL, command };
