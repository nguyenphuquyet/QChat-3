import {
  findBaseLibrary,
  findToolchain,
  type ServiceHost,
} from "../src/index.js";

export const toolchain = findToolchain();
export const baseLibrary = findBaseLibrary();

export const skip =
  toolchain && baseLibrary
    ? false
    : [
        !toolchain ? "DevTools compiler binaries missing" : null,
        !baseLibrary
          ? "official Base Library missing (set QCHAT_WECHAT_BASE_LIBRARY)"
          : null,
      ]
        .filter(Boolean)
        .join("; ");

export function waitFor<T>(
  probe: () => T | undefined,
  timeoutMs = 8000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const value = probe();
      if (value !== undefined) return resolve(value);
      if (Date.now() - started > timeoutMs) {
        return reject(new Error(`timed out after ${timeoutMs}ms`));
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

/** Perform the native handshake and open the first page. */
export function openEntryPage(
  host: ServiceHost,
  route: string,
  webviewId = 1,
): void {
  host.deliver("custom_event_jsbridge:SYNC", { id: 1, enableNTrans: false }, 1);
  host.deliverViewPublish(
    "vdSync",
    { data: [51], options: { timestamp: Date.now() } },
    webviewId,
  );
  host.deliver("onAppRoute", {
    path: route,
    webviewId,
    viewId: `p${webviewId}`,
    query: {},
    openType: "appLaunch",
    renderer: "webview",
    resizing: false,
    page: { window: {} },
  });
}
