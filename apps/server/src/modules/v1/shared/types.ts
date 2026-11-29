/**
 * Types for the `/api/v1` modular monolith (ADR 007).
 *
 * A route declares its method, its path pattern, who may call it and what must
 * be audited. The router owns matching, body parsing, authentication, rate
 * limiting and the response envelope; a domain module only implements the
 * handler.
 */

export type V1Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * `public` routes may be called without a session (store, compatibility,
 * telemetry). `user` routes need a QChat session. `operator` routes need a
 * session with at least one management section; the handler checks the exact
 * section. A Mini App's package identity is checked by its own module, not by
 * the router.
 */
export type V1Access = "public" | "user" | "operator";

export type V1Auth = {
  userId: string;
  sessionId: string;
  role: string;
  permissions: string[];
};

export type V1Context = {
  method: V1Method;
  /** Path segments after `/api/v1`; empty for the service descriptor. */
  path: string[];
  /** Values captured from `:name` pattern segments. */
  params: Record<string, string>;
  url: URL;
  /** Request headers; a raw download needs `Origin` for its CORS answer. */
  headers: Headers;
  body: unknown;
  /** Null only for a `public` route called without a token. */
  auth: V1Auth | null;
  requestId: string;
};

export type V1Handler = (ctx: V1Context) => Promise<unknown | Response>;

export type V1Route = {
  method: V1Method;
  /** `""` for `/api/v1`, `apps/:appId/builds` for a nested path. */
  pattern: string;
  access: V1Access;
  /** Requests per minute for one caller; the router default is 180. */
  limit?: number;
  /**
   * A raw upload instead of JSON. `POST`/`PUT`/`PATCH` otherwise parse a JSON
   * object capped at 128 KB; a binary route names the one media type it accepts
   * and its own cap, so the generic parser never guesses.
   */
  body?: {
    kind: "binary";
    mediaType: string;
    maxBytes: number;
  };
  /** Recorded after a successful mutation, never on a read. */
  audit?: {
    action: string;
    target: (ctx: V1Context) => string;
  };
  handler: V1Handler;
};

export type V1AuditEntry = {
  actorId: string;
  action: string;
  targetId: string;
};

/** Request context recorded beside the entry, not part of its identity. */
export type V1AuditContext = {
  role: string;
  requestId: string;
  method: string;
  path: string;
};

/** Injected so the router is testable without PostgreSQL, Redis or a key. */
export type V1Deps = {
  authenticate(token: string): Promise<V1Auth>;
  rateLimit(key: string, limit: number): Promise<void>;
  isManager(auth: V1Auth): boolean;
  audit(entry: V1AuditEntry, context: V1AuditContext): Promise<void>;
};
