/**
 * Runtime compatibility for `/api/v1` (M9 task 10).
 *
 * The endpoint answers one question: which runtime versions does the platform
 * serve, and does a given host runtime version match one of them? The entry is
 * derived from the contracts package (`RUNTIME_VERSION`, the contract versions
 * and the package/bridge limits), never from a second hand-written list.
 *
 * It deliberately does **not** publish the WeChat feature matrix. That matrix
 * is measured evidence with linked tests (`docs/compatibility.md`) and
 * `STATUS.md` §20.1 forbids re-declaring contract data in the server; a second
 * copy would drift from the tests that justify each row. The response points at
 * the matrix instead of paraphrasing it.
 *
 * Only one runtime version exists today, so the matrix has one entry. An older
 * or newer valid version is a successful check with `supported: false`; a
 * malformed version is a validation error.
 */

import {
  BRIDGE_PROTOCOL,
  BRIDGE_VERSION,
  CONTRACT_VERSION,
  MAX_BRIDGE_MESSAGE_BYTES,
  MAX_PACKAGE_PAGES,
  MAX_PAGE_STACK,
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  RUNTIME_VERSION,
} from "../../../../../../packages/miniapp-contracts/src/version";
import { PERMISSIONS_VERSION } from "../../../../../../packages/miniapp-contracts/src/permissions";
import { isSemver } from "../../../../../../packages/miniapp-contracts/src/validate";

/** The contracts and the runtime are pre-release; `docs/compatibility.md` §1.0. */
export const RUNTIME_STATUS = "Experimental" as const;

/** ADR 005 pins the WeChat reference the matrix compares against. */
export const PINNED_REFERENCE = "WeChat base library v3.18.1 (2026-11-17)";

export const MATRIX_PATH = "docs/compatibility.md";

export type RuntimeEntry = {
  runtimeVersion: string;
  status: typeof RUNTIME_STATUS;
  contracts: {
    contract: number;
    bridge: number;
    packageFormat: number;
    permissions: number;
  };
  package: {
    format: typeof PACKAGE_FORMAT;
    formatVersion: number;
  };
  bridge: {
    protocol: string;
    version: number;
    maxMessageBytes: number;
  };
  limits: {
    maxPages: number;
    maxPageStack: number;
  };
};

export type CompatibilityMatrix = {
  /** The runtime version a host should report. */
  current: string;
  /** The oldest runtime version the platform still serves. */
  minimum: string;
  pinnedReference: string;
  matrix: string;
  entries: RuntimeEntry[];
};

export type RuntimeReason = "current" | "older" | "newer" | "unknown";

export type RuntimeCompatibility = {
  requested: string;
  runtimeVersion: string;
  supported: boolean;
  reason: RuntimeReason;
  minimum: string;
  /** The entry that matches `requested`, or null when nothing does. */
  entry: RuntimeEntry | null;
};

export interface CompatibilityStore {
  matrix(): CompatibilityMatrix;
  resolve(runtimeVersion: string): RuntimeCompatibility;
}

function entry(): RuntimeEntry {
  return {
    runtimeVersion: RUNTIME_VERSION,
    status: RUNTIME_STATUS,
    contracts: {
      contract: CONTRACT_VERSION,
      bridge: BRIDGE_VERSION,
      packageFormat: PACKAGE_FORMAT_VERSION,
      permissions: PERMISSIONS_VERSION,
    },
    package: {
      format: PACKAGE_FORMAT,
      formatVersion: PACKAGE_FORMAT_VERSION,
    },
    bridge: {
      protocol: BRIDGE_PROTOCOL,
      version: BRIDGE_VERSION,
      maxMessageBytes: MAX_BRIDGE_MESSAGE_BYTES,
    },
    limits: {
      maxPages: MAX_PACKAGE_PAGES,
      maxPageStack: MAX_PAGE_STACK,
    },
  };
}

function triple(value: string): number[] {
  return value
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10));
}

/** Compare the numeric part of two semver strings; prerelease is not ordered. */
function compare(left: string, right: string): number {
  const a = triple(left);
  const b = triple(right);
  for (let index = 0; index < 3; index += 1) {
    const x = a[index] ?? 0;
    const y = b[index] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export function contractCompatibilityStore(): CompatibilityStore {
  const current = entry();
  const matrix: CompatibilityMatrix = {
    current: RUNTIME_VERSION,
    minimum: RUNTIME_VERSION,
    pinnedReference: PINNED_REFERENCE,
    matrix: MATRIX_PATH,
    entries: [current],
  };

  return {
    matrix: () => matrix,

    resolve(runtimeVersion) {
      // The router validates the path parameter; this guard keeps the pure
      // function safe when it is called directly.
      if (!isSemver(runtimeVersion)) {
        return {
          requested: runtimeVersion,
          runtimeVersion: RUNTIME_VERSION,
          supported: false,
          reason: "unknown",
          minimum: RUNTIME_VERSION,
          entry: null,
        };
      }
      if (runtimeVersion === RUNTIME_VERSION) {
        return {
          requested: runtimeVersion,
          runtimeVersion: RUNTIME_VERSION,
          supported: true,
          reason: "current",
          minimum: RUNTIME_VERSION,
          entry: current,
        };
      }
      const order = compare(runtimeVersion, RUNTIME_VERSION);
      return {
        requested: runtimeVersion,
        runtimeVersion: RUNTIME_VERSION,
        supported: false,
        reason: order < 0 ? "older" : order > 0 ? "newer" : "unknown",
        minimum: RUNTIME_VERSION,
        entry: null,
      };
    },
  };
}
