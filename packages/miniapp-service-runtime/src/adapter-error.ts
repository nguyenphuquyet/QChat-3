/**
 * Adapter failures (specification section 8).
 *
 * A host adapter may reject with an `ApiAdapterError` to choose the code the
 * Mini App sees; anything else becomes the API's documented fallback code. The
 * message is passed through, so a permission dialog, a cancelled picker and a
 * device failure stay distinguishable without inventing a code per device.
 */

import { ERROR_CODES, isErrorCode, type ErrorCode, type MiniAppError } from "@qchat/miniapp-contracts";

export class ApiAdapterError extends Error {
  constructor(
    readonly code: ErrorCode,
    message?: string,
  ) {
    super(message ?? ERROR_CODES[code].message);
    this.name = "ApiAdapterError";
  }
}

/** Map a rejected adapter promise onto the error the API answers with. */
export function errorFromAdapter(cause: unknown, fallback: ErrorCode = "API_FAILED"): MiniAppError {
  if (cause instanceof ApiAdapterError) {
    return { code: cause.code, message: cause.message };
  }
  if (typeof cause === "object" && cause !== null) {
    const record = cause as Record<string, unknown>;
    if (isErrorCode(record.code) && typeof record.message === "string" && record.message.length > 0) {
      return { code: record.code, message: record.message.slice(0, 2048) };
    }
  }
  const message = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  return {
    code: fallback,
    message: message.length > 0 ? message.slice(0, 2048) : ERROR_CODES[fallback].message,
  };
}
