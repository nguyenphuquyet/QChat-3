"use client";

/**
 * Transport and shared types for the admin console.
 *
 * Two proxies exist because the console spans two API generations:
 *
 * - `v1` talks to `/api/admin/v1/*` (the `/api/v1` operator routes: Mini Apps,
 *   audit, generic data browser);
 * - `legacy` talks to `/api/admin/legacy/*`, the cookie-aware bridge to the
 *   older business routes in `src/services/api.ts` (users, reports, payments).
 *
 * Neither hands the browser an access token: both exchange the httpOnly
 * `qchat_admin` cookie server-side.
 */

import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

const ERROR_TEXT: Record<string, string> = {
  UNAUTHORIZED: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  FORBIDDEN: "Tài khoản này không có quyền cho mục này.",
  VALIDATION_ERROR: "Một số trường không hợp lệ.",
  INVALID_CREDENTIALS: "Sai QChat ID hoặc mật khẩu.",
  ACCOUNT_DISABLED: "Tài khoản này đã bị vô hiệu hoá.",
  CSRF_REQUIRED: "Yêu cầu bị chặn. Hãy tải lại trang rồi thử lại.",
  APP_NOT_FOUND: "Không tìm thấy ứng dụng.",
  APP_NOT_PUBLISHED: "Chỉ ứng dụng đã phát hành mới có thể tạm ngưng.",
  APP_ALREADY_SUSPENDED: "Ứng dụng này đã bị tạm ngưng.",
  APP_ALREADY_REVOKED: "Ứng dụng này đã bị thu hồi.",
  APP_REVOKED: "Ứng dụng đã bị thu hồi và không thể đổi trạng thái.",
  KEY_NOT_FOUND: "Không tìm thấy API key.",
  KEY_ALREADY_REVOKED: "API key này đã bị thu hồi.",
  CRASH_NOT_FOUND: "Không tìm thấy báo cáo lỗi.",
  INVALID_RANGE: "Mốc đầu lớn hơn mốc cuối.",
  INVALID_EXPORT: "Bản xuất không thể phân trang hoặc xác minh.",
  MODEL_NOT_FOUND: "Không tìm thấy bảng dữ liệu.",
  FIELD_NOT_EDITABLE: "Trường này không cho phép sửa.",
  INVALID_KEY: "Khoá định danh dòng không hợp lệ.",
  READ_ONLY: "Bảng này chỉ được đọc.",
  CREATE_NOT_ALLOWED: "Bảng này không thể tạo dòng từ trình duyệt dữ liệu.",
  REQUIRED_FIELD: "Thiếu trường bắt buộc.",
  NOTHING_TO_UPDATE: "Không có gì thay đổi.",
  ADMIN_REQUIRED: "Chỉ quản trị viên đầy đủ mới đổi được quyền.",
  SELF_ROLE: "Không thể tự đổi quyền của chính mình.",
  SELF_LOCK: "Không thể tự vô hiệu hoá chính mình.",
  SELF_DELETE: "Không thể tự xoá chính mình.",
  LAST_ADMIN: "Đây là quản trị viên cuối cùng.",
  NOT_FOUND: "Không tìm thấy.",
  ALREADY_EXISTS: "Giá trị đã tồn tại.",
  UNKNOWN_PLATFORM: "Nền tảng không hợp lệ.",
  INVALID_URL: "URL không hợp lệ.",
  INSUFFICIENT_FUNDS: "Số dư không đủ.",
  ALREADY_RESOLVED: "Mục này đã được xử lý.",
};

export function message(error: unknown): string {
  if (error instanceof ApiError) return ERROR_TEXT[error.code] ?? error.code;
  if (error instanceof Error) return error.message;
  return "Đã xảy ra lỗi.";
}

async function call<T>(
  prefix: string,
  path: string,
  init: RequestInit,
  unwrap: boolean,
): Promise<T> {
  const headers = new Headers(init.headers);
  const method = init.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") headers.set("x-qchat-csrf", "1");
  if (typeof init.body === "string")
    headers.set("content-type", "application/json");
  const response = await fetch(`${prefix}/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (response.status === 401)
    window.dispatchEvent(new Event("qchat:unauthorized"));
  const body = (await response.json().catch(() => null)) as {
    data?: T;
    error?: string | { code?: string };
  } | null;
  if (!response.ok) {
    const code =
      typeof body?.error === "string"
        ? body.error
        : (body?.error?.code ?? `HTTP_${response.status}`);
    throw new ApiError(code, response.status);
  }
  return (unwrap ? body?.data : (body as T)) as T;
}

export function v1<T>(path: string, init: RequestInit = {}) {
  return call<T>("/api/admin/v1", path, init, true);
}

export function legacy<T>(path: string, init: RequestInit = {}) {
  return call<T>("/api/admin/legacy", path, init, false);
}

export function params(
  entries: Record<string, string | number | undefined | null>,
) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(entries))
    if (value !== undefined && value !== null && value !== "")
      search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

export const ADMIN_SECTIONS = [
  "users",
  "miniapps",
  "payments",
  "reports",
  "feedback",
  "landing",
  "audit",
  "devices",
  "updates",
  "system",
] as const;

export type SectionId = (typeof ADMIN_SECTIONS)[number];

export const SECTION_LABEL: Record<SectionId, string> = {
  users: "Người dùng",
  miniapps: "Mini Apps",
  payments: "Thanh toán",
  reports: "Báo cáo",
  feedback: "Phản hồi",
  landing: "Trang giới thiệu",
  audit: "Nhật ký",
  devices: "Thiết bị",
  updates: "Cập nhật ứng dụng",
  system: "Hệ thống",
};

export type Session = {
  userId: string;
  nickname: string;
  qchatId: string;
  email: string;
  role: string;
  permissions: string[];
  fullAdmin: boolean;
};

export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

export type AdminApp = {
  id: string;
  appId: string;
  name: string;
  description: string;
  category: string;
  developerId: string;
  developerName: string;
  status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "REVOKED";
  statusReason: string;
  statusChangedAt: string | null;
  currentVersion: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  developerId: string;
  developerName: string;
  ownerName: string;
  createdAt: string;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  revokeReason: string;
};

export type CrashGroup = {
  appId: string;
  fingerprint: string;
  message: string;
  latestVersion: string;
  platform: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  latestId: string;
};

export type CrashList = {
  since: string;
  days: number;
  total: number;
  groups: CrashGroup[];
};

export type CrashReport = {
  id: string;
  appId: string;
  version: string;
  platform: string;
  message: string;
  stack: string;
  fingerprint: string;
  createdAt: string;
};

export type AuditRecord = {
  id: string;
  seq: number;
  actorId: string;
  role: string;
  action: string;
  targetId: string;
  requestId: string;
  method: string;
  path: string;
  createdAt: string;
  prevHash: string;
  hash: string;
};

export type AuditVerification = {
  checked: number;
  intact: boolean;
  firstBrokenSeq: number | null;
  headSeq: number | null;
};

export type AuditPage = {
  items: AuditRecord[];
  nextCursor: string | null;
  verification: AuditVerification | null;
};

/** `GET /api/admin/legacy/stats`. */
export type Stats = {
  users: number;
  usersToday: number;
  messages: number;
  conversations: number;
  disabledUsers: number;
  pendingReports: number;
  pendingFeedback: number;
  activeSessions: number;
  activity: { date: string; messages: number }[];
  storage: number;
  me: { userId: string; role: string; permissions: string[] };
};

export type UserRow = {
  id: string;
  qchatId: string;
  nickname: string;
  email: string;
  role: string;
  adminPermissions: string[];
  disabled: boolean;
  createdAt: string;
};

export type UserDetail = {
  user: UserRow;
  sessions: {
    id: string;
    deviceName: string;
    createdAt: string;
    expiresAt: string | null;
  }[];
  counts: {
    messages: number;
    moments: number;
    conversations: number;
    miniApps: number;
    media: number;
    reports: number;
  };
  wallet: { balance: number; bonusGranted: boolean } | null;
};

export type LegacyReport = {
  id: string;
  reporterId: string;
  targetId: string;
  reason: string;
  status: string;
  createdAt: string;
  conversation: {
    id: string;
    kind: string;
    title: string;
    createdAt: string;
    members: {
      role: string;
      user: { id: string; qchatId: string; nickname: string };
    }[];
    _count: { members: number };
  } | null;
  targetUser: {
    id: string;
    qchatId: string;
    nickname: string;
    email: string;
    disabled: boolean;
  } | null;
  reporter: {
    id: string;
    qchatId: string;
    nickname: string;
    email: string;
    disabled: boolean;
  } | null;
};

export type LegacyFeedback = {
  id: string;
  userId: string;
  content: string;
  status: string;
  createdAt: string;
  handledAt: string | null;
  user: {
    id: string;
    qchatId: string;
    nickname: string;
    email: string;
  } | null;
};

export type PaymentSummary = {
  summary: {
    totalBalance: number;
    wallets: number;
    transactions: number;
    volumeToday: number;
    pendingTransfers: number;
    pendingAmount: number;
  };
};

export type WalletRow = {
  userId: string;
  balance: number;
  bonusGranted: boolean;
  updatedAt: string;
  user: {
    id: string;
    qchatId: string;
    nickname: string;
    email: string;
    disabled: boolean;
  };
};

export type TransactionRow = {
  id: string;
  amount: number;
  kind: string;
  note: string;
  peerName: string;
  createdAt: string;
  wallet: {
    user: { id: string; qchatId: string; nickname: string; email: string };
  };
};

export type SiteLinkRow = {
  platform: "web" | "android" | "ios" | "github" | "ide";
  label: string;
  url: string;
  note: string;
  enabled: boolean;
};

export type DeviceRow = {
  id: string;
  platform: string;
  token: string;
  user: {
    id: string;
    qchatId: string;
    nickname: string;
    email: string;
  };
};

export type DeviceList = {
  items: DeviceRow[];
  total: number;
  android: number;
  ios: number;
  configured: boolean;
};

/** One row of `GET /api/admin/legacy/updates`. */
export type AppReleaseRow = {
  id: string;
  platform: "android" | "ios";
  version: string;
  build: number;
  url: string;
  notes: string;
  force: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Metadata returned by `GET /api/admin/v1/admin/data`. */
export type FieldMeta = {
  name: string;
  type: string;
  list: boolean;
  required: boolean;
  hasDefault: boolean;
  id: boolean;
  updatedAt: boolean;
};

export type ModelMeta = {
  model: string;
  label: string;
  section: SectionId;
  readOnly: boolean;
  canCreate: boolean;
  fields: FieldMeta[];
  keyFields: string[];
  keys: string[][];
};

export type WritableField = {
  name: string;
  type: string;
  list: boolean;
  required: boolean;
  hasDefault: boolean;
  enumValues: string[];
};

export type DataPage = {
  model: string;
  section: SectionId;
  readOnly: boolean;
  canCreate: boolean;
  fields: FieldMeta[];
  fieldsWritable: WritableField[];
  keys: string[][];
  keyFields: string[];
  rows: Record<string, unknown>[];
  total: number;
  take: number;
  skip: number;
};

/* ------------------------------------------------------------------ *
 * Formatting and loading
 * ------------------------------------------------------------------ */

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });
}

export function formatMoney(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("vi-VN");
}

export function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const short = (value: string | null | undefined, length = 12) =>
  value ? `${value.slice(0, length)}${value.length > length ? "…" : ""}` : "—";

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    load()
      .then((value) => {
        if (alive) setData(value);
      })
      .catch((cause) => {
        if (alive) setError(message(cause));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // The caller names its dependencies; a fresh closure every render would
    // reload forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { data, error, loading, reload };
}
