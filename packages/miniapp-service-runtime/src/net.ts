/**
 * Raw TCP/UDP adapters (specification section 8, `wx.createTCPSocket` and
 * `wx.createUDPSocket`).
 *
 * The SDK owns the page-facing object and its listeners; the host owns the
 * actual socket. Every event crosses the same task channel the WebSocket task
 * uses, and binary payloads cross the device bridge as base64. Without an
 * adapter the create call answers `API_UNSUPPORTED`, never a fake socket.
 */

export interface TcpConnectRequest {
  address: string;
  port: number;
  timeoutMs: number;
}

export type TcpEvent =
  | { type: "connect" }
  | { type: "message"; message: Uint8Array }
  | { type: "close" }
  | { type: "error"; message: string };

export interface TcpConnection {
  write(data: Uint8Array): Promise<void> | void;
  close(): Promise<void> | void;
  /** Bind the live socket to the Wi-Fi network; absent means unsupported. */
  bindWifi?(): Promise<void> | void;
}

export interface TcpAdapter {
  connect(
    request: TcpConnectRequest,
    onEvent: (event: TcpEvent) => void,
  ): Promise<TcpConnection>;
}

export interface UdpBindRequest {
  address?: string;
  port: number;
  family?: "IPv4" | "IPv6";
}

export interface UdpEndpoint {
  address: string;
  port: number;
  family: string;
}

export type UdpEvent =
  | { type: "listening"; local: UdpEndpoint }
  | {
      type: "message";
      message: Uint8Array;
      remote: UdpEndpoint;
      local: UdpEndpoint;
    }
  | { type: "close" }
  | { type: "error"; message: string };

export interface UdpSocket {
  send(
    message: Uint8Array,
    address: string,
    port: number,
    setBroadcast: boolean,
  ): Promise<void> | void;
  connect(address: string, port: number): Promise<void> | void;
  setTTL(ttl: number): Promise<void> | void;
  close(): Promise<void> | void;
}

export interface UdpAdapter {
  bind(
    request: UdpBindRequest,
    onEvent: (event: UdpEvent) => void,
  ): Promise<UdpSocket>;
}
