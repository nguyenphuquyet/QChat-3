/**
 * Login adapter (specification section 8, `wx.login`).
 *
 * WeChat's `wx.login` returns a WeChat code; QChat never uses WeChat
 * credentials. The QChat design (STATUS section 16.1) is a short-lived,
 * single-use code that the QChat server exchanges for a per-app user id. That
 * exchange endpoint is M9/M10 backend work, so the adapter is a seam: the
 * runtime forwards the request, the host returns a code, and without an adapter
 * `wx.login` answers `API_UNSUPPORTED` instead of returning a session
 * credential.
 */

export interface LoginRequest {
  timeoutMs: number;
}

export interface LoginResult {
  /** Short-lived, single-use code; never a QChat session token. */
  code: string;
}

export interface LoginAdapter {
  code(request: LoginRequest): Promise<LoginResult>;
}
