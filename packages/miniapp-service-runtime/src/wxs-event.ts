/**
 * WXS event delivery, shared by the device host and the service runtime.
 *
 * This module is deliberately free of Node.js built-ins: the device service-host
 * bundle imports it directly (`@qchat/miniapp-service-runtime/wxs-event`), so it
 * must not pull the barrel that also exports the Node engine.
 */

import type { ViewEvent, WxsInvoker } from "@qchat/miniapp-contracts";

/**
 * Deliver a `wxs:` view event to a WXS runtime. The handler receives
 * `(event, ownerInstance)`; `ownerInstance.callMethod(name, data)` is routed
 * back to the page's handler map. A runtime that predates `callEvent` gets the
 * event as the only argument.
 */
export function invokeWxsEvent(
  invoker: WxsInvoker,
  path: string,
  event: ViewEvent,
  callMethod: (name: string, data?: unknown) => void,
  log?: (message: string) => void,
): unknown {
  const context = { callMethod, ...(log ? { log } : {}) };
  return invoker.callEvent ? invoker.callEvent(path, event, context) : invoker.call(path, [event], context);
}

export function wxsEventDetail(data: unknown): Record<string, unknown> {
  if (typeof data === "object" && data !== null && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  return data === undefined ? {} : { value: data };
}
