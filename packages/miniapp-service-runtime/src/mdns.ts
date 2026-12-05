/**
 * mDNS service discovery adapter (specification section 8,
 * `wx.startLocalServiceDiscovery`).
 *
 * The SDK owns the page-facing listeners; the host owns the multicast socket
 * and the DNS-SD resolver. Discovery is a single runner: a second start before
 * the first stops answers `fail`, exactly like WeChat's `scan task already
 * exist`. Without an adapter both calls answer `API_UNSUPPORTED`, never a fake
 * success.
 */

export type LocalServiceEvent =
  | { type: "found"; serviceType: string; serviceName: string; ip: string; port: number }
  | { type: "lost"; serviceType: string; serviceName: string }
  | { type: "resolveFail"; serviceType: string; serviceName: string }
  | { type: "stop" };

export interface MdnsAdapter {
  /**
   * Start discovering one service type, for example `_http._tcp.`. The adapter
   * reports every change through `onEvent` until `stop()` resolves.
   */
  start(serviceType: string, onEvent: (event: LocalServiceEvent) => void): Promise<void>;
  stop(): Promise<void>;
}
