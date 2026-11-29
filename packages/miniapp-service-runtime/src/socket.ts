/**
 * WebSocket adapter (specification section 8, `wx.connectSocket`).
 *
 * `wx.connectSocket` returns a task object in the SDK; the host opens the
 * connection, forwards every event to that task and closes it on demand. The
 * URL policy (WSS only, domain allowlist) stays in the API host. Without an
 * adapter the API answers `API_UNSUPPORTED`.
 */

export interface SocketOpenRequest {
  url: string;
  header: Readonly<Record<string, string>>;
  protocols: readonly string[];
  timeoutMs: number;
  maxMessageBytes: number;
}

export type SocketEvent =
  | { type: "open" }
  | { type: "message"; data: string; isBinary: boolean }
  | { type: "close"; code: number; reason: string }
  | { type: "error"; message: string };

export interface SocketConnection {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface SocketAdapter {
  open(request: SocketOpenRequest, onEvent: (event: SocketEvent) => void): Promise<SocketConnection>;
}
