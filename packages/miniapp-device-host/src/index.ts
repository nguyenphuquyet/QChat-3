/**
 * QChat Mini App device service host.
 *
 * The TypeScript half of ADR 039. `src/entry.ts` is the bundle the mobile app
 * ships as `assets/miniapp/service-host.js`; `createDeviceHost` and the package
 * loader are exported so the Node tests can drive the same code without an
 * engine. Nothing here reads the filesystem or the network: the Dart host
 * passes the installed text files in, and answers host requests.
 */

export * from "./engine.js";
export * from "./package.js";
export * from "./host.js";
export * from "./timers.js";
