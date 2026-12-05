/**
 * Host-side `wx.*` API implementation (specification section 8, MVP).
 *
 * The engine sends one typed request; this module validates it, applies the
 * policy and answers by id. It owns no engine and no UI: navigation goes through
 * the page stack, storage through the host adapter, network through the injected
 * transport, and UI through typed host events. A missing adapter is
 * `API_UNSUPPORTED`, never a silent fallback.
 */

import {
  API_REGISTRY,
  ERROR_CODES,
  IMPLICIT_PERMISSIONS,
  SYSTEM_INFO_FIELDS,
  apiByName,
  miniAppError,
  type ColorScheme,
  type ErrorCode,
  type MiniAppError,
  type Permission,
  type PermissionState,
  type ResolvedTheme,
  type RuntimeIdentity,
  type ViewCommand,
  type ViewCommandReply,
} from "@qchat/miniapp-contracts";
import { errorFromAdapter } from "./adapter-error.js";
import type {
  AudioAdapter,
  AudioEventName,
  AudioHandle,
  AudioOptionRequest,
  AudioPlayRequest,
} from "./audio.js";
import type { ClipboardAdapter } from "./clipboard.js";
import type { LocationAdapter, ScannerAdapter } from "./device.js";
import type {
  FileDigestInfo,
  FileStat,
  FileSystemAdapter,
  FileSystemSyncAdapter,
  SavedFileInfo,
  ZipEntryRequest,
  ZipEntryTable,
} from "./file-system.js";
import type { LoginAdapter } from "./login.js";
import type { MediaAdapter, MediaKind, MediaSize, MediaSource } from "./media.js";
import type { NavigationController } from "./navigation.js";
import type {
  TcpAdapter,
  TcpConnection,
  UdpAdapter,
  UdpSocket,
} from "./net.js";
import { NetworkAdapterError, type NetworkAdapter } from "./network.js";
import type { MdnsAdapter, LocalServiceEvent } from "./mdns.js";
import type { SdkBridgeRequest, SyncApiResult } from "./sdk-runtime.js";
import type { SocketAdapter, SocketConnection } from "./socket.js";
import { utf8Bytes, type StorageAdapter } from "./storage.js";
import type { ThemeControl } from "./theme-control.js";
import type { TransferAdapter } from "./transfer.js";

/** The two platform settings screens the basic APIs can open. */
export type SettingsTarget = "appAuthorize" | "systemBluetooth";

/** Host settings-screen bridge; absent means both settings APIs are unsupported. */
export interface SettingsAdapter {
  open(target: SettingsTarget): Promise<void> | void;
}

export const DEFAULT_STORAGE_QUOTA_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_VALUE_BYTES = 1024 * 1024;
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
export const HOST_TOAST_EVENT = "host.toast" as const;
export const HOST_LOADING_EVENT = "host.loading" as const;
export const HOST_MODAL_EVENT = "host.modal" as const;
export const HOST_MODAL_RESULT_EVENT = "host.modalResult" as const;
export const HOST_NAVIGATION_BAR_EVENT = "host.navigationBar" as const;
export const HOST_NAVIGATION_BAR_TITLE_EVENT = "host.navigationBarTitle" as const;
export const HOST_NAVIGATION_LOADING_EVENT = "host.navigationBarLoading" as const;
export const HOST_TAB_BAR_EVENT = "host.tabBar" as const;
export const HOST_BACKGROUND_EVENT = "host.background" as const;
export const HOST_ACTION_SHEET_EVENT = "host.actionSheet" as const;
export const HOST_ACTION_SHEET_RESULT_EVENT = "host.actionSheetResult" as const;

const MEDIA_KINDS: readonly MediaKind[] = ["image", "video"];
const MEDIA_SOURCES: readonly MediaSource[] = ["album", "camera"];
const MEDIA_SIZES: readonly MediaSize[] = ["original", "compressed"];
const SCAN_TYPES = ["barCode", "qrCode", "datamatrix", "pdf417"] as const;
const BORDER_STYLES = new Set(["black", "white"]);
const TASK_OPS = new Set(["abort", "send", "close"]);

const METHODS = new Set(["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "PATCH"]);
const FORBIDDEN_HEADERS = new Set(["cookie", "set-cookie", "host", "connection", "content-length", "transfer-encoding"]);
const TOAST_ICONS = new Set(["success", "error", "loading", "none"]);

export interface ApiHostOptions {
  identity: RuntimeIdentity;
  navigation: NavigationController;
  /** Routes declared by the package; only these can open. */
  routes: readonly string[];
  /** Tab pages declared by `app.json`; empty means there is no tab bar. */
  tabPages?: readonly string[];
  /** Sends a response back into the engine for one request id. */
  respond: (id: string, response: SyncApiResult) => void;
  /** Durable storage; absent means `wx.*Storage*` is unsupported. */
  storage?: StorageAdapter;
  /** Network transport; absent means `wx.request` is unsupported. */
  network?: NetworkAdapter;
  /** HTTPS hostnames this app may call; empty rejects every request. */
  domains?: readonly string[];
  storageQuotaBytes?: number;
  maxResponseBytes?: number;
  requestTimeoutMs?: number;
  /** Fields the host measured; `theme` is always the resolved theme. */
  systemInfo?: Readonly<Record<string, unknown>>;
  /** Device switches the host measured (`bluetoothEnabled`, `wifiEnabled`, ...). */
  systemSetting?: Readonly<Record<string, unknown>>;
  /** Battery state the host measured; absent means the sync API is unsupported. */
  batteryInfo?: Readonly<Record<string, unknown>>;
  /** Current connection type; absent falls back to `systemInfo.networkType`. */
  networkType?: () => string;
  /** Launch options the host passed to `App.onLaunch`. */
  launchOptions?: Readonly<Record<string, unknown>>;
  /** Capsule rectangle the host measured; absent means the sync API is unsupported. */
  menuButton?: Readonly<Record<string, number>>;
  /** Resolved theme of the current page. */
  theme: () => ResolvedTheme;
  /** Permission state of this app; prompted permissions are denied when absent. */
  permission?: (permission: Permission) => PermissionState;
  /** Runtime color-scheme switch; absent means `qchat.setColorScheme` is unsupported. */
  themeControl?: ThemeControl;
  /** Host clipboard; absent means both clipboard APIs are unsupported. */
  clipboard?: ClipboardAdapter;
  /** Host media picker; absent means both media APIs are unsupported. */
  media?: MediaAdapter;
  /** Host scanner; absent means `wx.scanCode` is unsupported. */
  scanner?: ScannerAdapter;
  /** Host location provider; absent means `wx.getLocation` is unsupported. */
  location?: LocationAdapter;
  /** Upload/download transport; absent means both APIs are unsupported. */
  transfer?: TransferAdapter;
  /** WebSocket transport; absent means `wx.connectSocket` is unsupported. */
  sockets?: SocketAdapter;
  /** Raw TCP transport; absent means `wx.createTCPSocket` is unsupported. */
  tcp?: TcpAdapter;
  /** UDP transport; absent means `wx.createUDPSocket` is unsupported. */
  udp?: UdpAdapter;
  /** mDNS resolver; absent means both local service discovery APIs are unsupported. */
  mdns?: MdnsAdapter;
  /** Audio player; absent means the audio APIs are unsupported. */
  audio?: AudioAdapter;
  /** File-system adapter; absent means the async file APIs are unsupported. */
  files?: FileSystemAdapter;
  /** Synchronous file-system adapter; absent means every `*Sync` call is unsupported. */
  filesSync?: FileSystemSyncAdapter;
  /** QChat login code provider; absent means `wx.login` is unsupported. */
  login?: LoginAdapter;
  /** Platform settings screens; absent means both settings APIs are unsupported. */
  settings?: SettingsAdapter;
  /** Sends one command into the WebView; absent means canvas/camera/map are unsupported. */
  onViewCommand?: (command: ViewCommand) => Promise<ViewCommandReply>;
  /** Delivers a task event (progress, socket event) into the engine. */
  notifyTask?: (taskId: string, event: string, data: Record<string, unknown>) => void;
  /** Delivers one mDNS discovery event into the engine. */
  notifyLocalService?: (event: string, data: Record<string, unknown>) => void;
  /** Typed host events (toast, loading, modal, bars, action sheet). */
  emit?: (event: string, payload: Record<string, unknown>) => void;
  now?: () => number;
}

export interface ApiHost {
  /** Dispatch one validated request from the SDK. */
  handle(request: SdkBridgeRequest): void;
  /** Answer a synchronous API; called from inside the engine call. */
  handleSync(method: string, params: Record<string, unknown>): SyncApiResult;
  /** Consume a host event, e.g. the result of `wx.showModal`. */
  handleHostEvent(value: unknown): MiniAppError | null;
  /** Requests waiting for a host result (a modal). */
  pending(): number;
  /** Fail everything still waiting. */
  close(): void;
}

function failure(code: ErrorCode, message?: string): SyncApiResult {
  return { ok: false, error: { code, message: message ?? ERROR_CODES[code].message } };
}

function success(result: Record<string, unknown> = {}): SyncApiResult {
  return { ok: true, result };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
}

/** Optional text: absent is `fallback`, an empty string stays empty. */
function readText(value: unknown, max: number, fallback = ""): string | null {
  if (value === undefined) return fallback;
  return typeof value === "string" && value.length <= max ? value : null;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readInteger(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) return null;
  return value;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 is how a binary chunk crosses the JSON bridge to the page. */
function base64Encode(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]!;
    const second = index + 1 < bytes.length ? bytes[index + 1]! : 0;
    const third = index + 2 < bytes.length ? bytes[index + 2]! : 0;
    out += BASE64_ALPHABET[first >> 2];
    out += BASE64_ALPHABET[((first & 0x03) << 4) | (second >> 4)];
    out += index + 1 < bytes.length ? BASE64_ALPHABET[((second & 0x0f) << 2) | (third >> 6)] : "=";
    out += index + 2 < bytes.length ? BASE64_ALPHABET[third & 0x3f] : "=";
  }
  return out;
}

/** The page sends a binary TCP/UDP payload as base64, like a chunk. */
function base64Decode(text: string): Uint8Array | null {
  if (text.length === 0 || text.length % 4 !== 0) return null;
  const bytes: number[] = [];
  for (let index = 0; index < text.length; index += 4) {
    let bits = 0;
    let padding = 0;
    for (let offset = 0; offset < 4; offset += 1) {
      const char = text[index + offset]!;
      if (char === "=") {
        if (offset < 2 || index + offset < text.length - 2) return null;
        padding += 1;
        bits <<= 6;
        continue;
      }
      if (padding > 0) return null;
      const value = BASE64_ALPHABET.indexOf(char);
      if (value === -1) return null;
      bits = (bits << 6) | value;
    }
    bytes.push((bits >> 16) & 0xff);
    if (padding < 2) bytes.push((bits >> 8) & 0xff);
    if (padding < 1) bytes.push(bits & 0xff);
  }
  return Uint8Array.from(bytes);
}

/** `key` rules shared by every storage API. */
export function validateStorageKey(value: unknown): string | null {
  const key = readString(value, 256);
  if (key === null) return null;
  if (/[\u0000-\u001f\u007f]/.test(key)) return null;
  return key;
}

export interface ParsedRoute {
  route: string;
  query: Record<string, string>;
}

/**
 * Parse a navigation URL. Only declared package routes are accepted; a scheme,
 * a fragment, `..`, a backslash or an empty route is rejected.
 */
export function parseRouteUrl(
  raw: unknown,
  declared: ReadonlySet<string>,
): { ok: true; value: ParsedRoute } | { ok: false; error: MiniAppError } {
  const invalid = (): { ok: false; error: MiniAppError } => ({
    ok: false,
    error: miniAppError("NAVIGATION_INVALID_ROUTE", undefined, { url: typeof raw === "string" ? raw.slice(0, 256) : "" }),
  });
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return invalid();
  if (/[\u0000-\u001f\u007f\\#]/.test(raw) || raw.includes("..")) return invalid();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return invalid();

  const withoutSlash = raw.startsWith("/") ? raw.slice(1) : raw;
  const mark = withoutSlash.indexOf("?");
  const route = mark === -1 ? withoutSlash : withoutSlash.slice(0, mark);
  const queryText = mark === -1 ? "" : withoutSlash.slice(mark + 1);
  if (!/^[A-Za-z0-9_][A-Za-z0-9_./-]{0,255}$/.test(route)) return invalid();
  if (!declared.has(route)) return invalid();

  const query: Record<string, string> = {};
  if (queryText.length > 0) {
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(queryText);
    } catch {
      return invalid();
    }
    let count = 0;
    for (const [key, value] of params) {
      count += 1;
      if (count > 32 || key.length === 0 || key.length > 128 || value.length > 512) return invalid();
      if (Object.prototype.hasOwnProperty.call(query, key)) return invalid();
      query[key] = value;
    }
  }
  return { ok: true, value: { route, query } };
}

/** Exact hostname, or a `*.example.com` entry that matches a real subdomain. */
export function hostnameAllowed(hostname: string, domains: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return domains.some((entry) => {
    const pattern = entry.toLowerCase();
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1);
      return host.length > suffix.length && host.endsWith(suffix);
    }
    return host === pattern;
  });
}

export function createApiHost(options: ApiHostOptions): ApiHost {
  const { identity, navigation, respond, storage, network, theme } = options;
  const declared = new Set(options.routes);
  const tabs = new Set(options.tabPages ?? []);
  const quota = options.storageQuotaBytes ?? DEFAULT_STORAGE_QUOTA_BYTES;
  const maxResponse = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const requestTimeout = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const domains = options.domains ?? [];
  const modals = new Map<string, string>();
  let modalSeq = 0;
  const sheets = new Map<string, string>();
  let sheetSeq = 0;
  const tcpConnections = new Map<string, TcpConnection | null>();
  const udpSockets = new Map<string, UdpSocket | null>();
  const audioContexts = new Map<string, AudioHandle>();
  let localServiceDiscovery: { serviceType: string } | null = null;
  interface TaskEntry {
    kind: "request" | "upload" | "download" | "socket";
    controller: AbortController;
    connection?: SocketConnection;
    requestId?: string;
    method?: string;
    /** Set when `qchat.task` aborted the task so the call settles once. */
    cancelled?: boolean;
  }
  const tasks = new Map<string, TaskEntry>();
  let commandSeq = 0;

  function viewCommand(
    tag: ViewCommand["tag"],
    target: string,
    command: string,
    params: Record<string, unknown>,
  ): Promise<ViewCommandReply> {
    commandSeq += 1;
    const commandId = `c${commandSeq}`;
    if (!options.onViewCommand) {
      return Promise.resolve({
        commandId,
        ok: false,
        error: { code: "API_UNSUPPORTED", message: "The host has no view command channel." },
      });
    }
    let pending: Promise<ViewCommandReply>;
    try {
      pending = options.onViewCommand({ commandId, tag, target, command, params });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return Promise.resolve({ commandId, ok: false, error: { code: "API_FAILED", message: message.slice(0, 2048) } });
    }
    return new Promise<ViewCommandReply>((resolve) => {
      const timer = setTimeout(() => {
        resolve({
          commandId,
          ok: false,
          error: { code: "BRIDGE_TIMEOUT", message: "The view did not answer the command." },
        });
      }, requestTimeout);
      pending.then(
        (reply) => {
          clearTimeout(timer);
          resolve(reply);
        },
        (cause) => {
          clearTimeout(timer);
          const message = cause instanceof Error ? cause.message : String(cause);
          resolve({ commandId, ok: false, error: { code: "API_FAILED", message: message.slice(0, 2048) } });
        },
      );
    });
  }

  function answerCommand(
    id: string,
    method: string,
    pending: Promise<ViewCommandReply>,
    mapResult?: (result: Record<string, unknown>) => Record<string, unknown>,
  ): void {
    void pending.then((reply) => {
      if (reply.ok) {
        const result = reply.result ?? {};
        answer(id, method, success(mapResult ? mapResult(result) : result));
        return;
      }
      const raw = reply.error?.code;
      const code = raw && Object.prototype.hasOwnProperty.call(ERROR_CODES, raw) ? (raw as ErrorCode) : "API_FAILED";
      answer(id, method, failure(code, reply.error?.message ?? "The view rejected the command."));
    });
  }

  /**
   * Prompted permissions are denied unless the host grants them; implicit ones
   * (network, storage) are part of install consent. There is no silent prompt.
   */
  function permissionFailure(permission: Permission | null): SyncApiResult | null {
    if (!permission) return null;
    const state: PermissionState = options.permission
      ? options.permission(permission)
      : (IMPLICIT_PERMISSIONS as readonly string[]).includes(permission)
        ? "granted"
        : "prompt";
    if (state === "granted") return null;
    return failure("API_PERMISSION_DENIED", `The Mini App has not been granted "${permission}" (${state}).`);
  }

  // The API host answers only registered methods; this set is derived, never
  // hand-written, so an unregistered name can never reach a handler.
  const known = new Set(API_REGISTRY.map((api) => api.name));

  function answer(id: string, method: string, response: SyncApiResult): void {
    if (!response.ok) {
      const error = response.error;
      respond(id, { ok: false, error: { ...error, errMsg: `${method}:fail ${error.message}` } });
      return;
    }
    const result = response.result;
    if (isRecord(result)) {
      respond(id, { ok: true, result: { ...result, errMsg: `${method}:ok` } });
    } else {
      respond(id, { ok: true, result: result ?? { errMsg: `${method}:ok` } });
    }
  }

  function routeFor(params: Record<string, unknown>, kind: "open" | "redirect" | "reLaunch" | "switchTab"): {
    route?: string;
    query?: Record<string, string>;
    error?: SyncApiResult;
  } {
    const parsed = parseRouteUrl(params.url, declared);
    if (!parsed.ok) return { error: { ok: false, error: parsed.error } };
    if (kind === "switchTab" && Object.keys(parsed.value.query).length > 0) {
      return { error: failure("NAVIGATION_INVALID_ROUTE", "switchTab does not accept a query.") };
    }
    if (kind === "switchTab" && !tabs.has(parsed.value.route)) {
      return { error: failure("NAVIGATION_NO_TAB_BAR") };
    }
    return { route: parsed.value.route, query: parsed.value.query };
  }

  function navigate(id: string, method: string, kind: "open" | "redirect" | "reLaunch" | "switchTab", params: Record<string, unknown>): void {
    const target = routeFor(params, kind);
    if (target.error) {
      answer(id, method, target.error);
      return;
    }
    const result = navigation.to(kind, target.route!, target.query);
    if (!result.ok) {
      answer(id, method, { ok: false, error: result.error ?? miniAppError("API_FAILED") });
      return;
    }
    answer(id, method, success());
  }

  function storageUsage(): number {
    if (!storage) return 0;
    return storage.entries().reduce((total, [key, value]) => total + utf8Bytes(key) + utf8Bytes(value), 0);
  }

  function encodeValue(value: unknown): string | SyncApiResult {
    if (value === undefined) return failure("API_INVALID_ARGUMENT", "data must be JSON-serialisable.");
    let encoded: string | undefined;
    try {
      encoded = JSON.stringify(value);
    } catch {
      return failure("API_INVALID_ARGUMENT", "data must be JSON-serialisable.");
    }
    if (encoded === undefined) return failure("API_INVALID_ARGUMENT", "data must be JSON-serialisable.");
    if (utf8Bytes(encoded) > DEFAULT_MAX_VALUE_BYTES) {
      return failure("STORAGE_QUOTA_EXCEEDED", "A single value may not exceed 1 MB.");
    }
    return encoded;
  }

  function setStorageValue(key: string, value: unknown): SyncApiResult {
    if (!storage) return failure("API_UNSUPPORTED", "The host has no storage adapter.");
    const encoded = encodeValue(value);
    if (typeof encoded !== "string") return encoded;
    const previous = storage.read(key);
    const used = storageUsage() - (previous === null ? 0 : utf8Bytes(key) + utf8Bytes(previous));
    if (used + utf8Bytes(key) + utf8Bytes(encoded) > quota) {
      return failure("STORAGE_QUOTA_EXCEEDED");
    }
    storage.write(key, encoded);
    return success();
  }

  function readStorageValue(key: string): { ok: true; found: boolean; value: unknown } | { ok: false; error: SyncApiResult } {
    if (!storage) return { ok: false, error: failure("API_UNSUPPORTED", "The host has no storage adapter.") };
    const raw = storage.read(key);
    if (raw === null) return { ok: true, found: false, value: "" };
    try {
      return { ok: true, found: true, value: JSON.parse(raw) as unknown };
    } catch {
      return { ok: false, error: failure("STORAGE_CORRUPT") };
    }
  }

  function systemInformation(): Record<string, unknown> {
    const info: Record<string, unknown> = {};
    for (const field of SYSTEM_INFO_FIELDS) {
      if (field === "theme") continue;
      if (options.systemInfo && Object.prototype.hasOwnProperty.call(options.systemInfo, field)) {
        info[field] = options.systemInfo[field];
      }
    }
    info.theme = theme();
    info.SDKVersion = identity.baseLibraryVersion;
    return info;
  }

  /** `wx.getDeviceInfo`: only the fields the host actually measured. */
  function deviceInformation(): Record<string, unknown> {
    const source = options.systemInfo ?? {};
    const result: Record<string, unknown> = {};
    for (const field of ["brand", "model", "system", "platform", "pixelRatio", "abi", "benchmarkLevel", "cpuType", "deviceAbi", "memorySize"]) {
      if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
    }
    return result;
  }

  /** `wx.getAppBaseInfo`: runtime identity plus the resolved language/theme. */
  function appBaseInformation(): Record<string, unknown> {
    const source = options.systemInfo ?? {};
    const result: Record<string, unknown> = {
      SDKVersion: identity.baseLibraryVersion,
      version: identity.appVersion,
      theme: theme(),
      enableDebug: false,
      host: "QChat",
    };
    if (Object.prototype.hasOwnProperty.call(source, "language")) result.language = source.language;
    return result;
  }

  /** `wx.getStorageInfo(Sync)`: size is KiB, as WeChat reports it. */
  function storageInformation(): SyncApiResult {
    if (!storage) return failure("API_UNSUPPORTED", "The host has no storage adapter.");
    const entries = storage.entries();
    let bytes = 0;
    const keys: string[] = [];
    for (const [key, value] of entries) {
      keys.push(key);
      bytes += utf8Bytes(key) + utf8Bytes(value);
    }
    return success({
      keys,
      currentSize: Math.min(quota, Math.ceil(bytes / 1024)),
      limitSize: Math.floor(quota / 1024),
    });
  }

  function permissionValue(permission: Permission): string {
    const state = options.permission?.(permission) ?? (IMPLICIT_PERMISSIONS.includes(permission) ? "granted" : "prompt");
    if (state === "granted") return "authorized";
    if (state === "denied" || state === "revoked") return "denied";
    return "not determined";
  }

  function authorizeSetting(): Record<string, unknown> {
    return {
      albumAuthorized: permissionValue("photoLibrary"),
      cameraAuthorized: permissionValue("camera"),
      locationAuthorized: permissionValue("location"),
      microphoneAuthorized: permissionValue("microphone"),
      notificationAuthorized: "not determined",
      locationReducedAccuracy: false,
      locationAccuracy: "full",
    };
  }

  function systemSettingInformation(): Record<string, unknown> {
    const source = options.systemSetting ?? {};
    const result: Record<string, unknown> = {};
    for (const field of ["bluetoothEnabled", "locationEnabled", "wifiEnabled", "deviceOrientation"] as const) {
      if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
    }
    return result;
  }

  function batteryInformation(): SyncApiResult {
    if (!options.batteryInfo) return failure("API_UNSUPPORTED", "The host has no battery information.");
    const level = options.batteryInfo.level;
    const isCharging = options.batteryInfo.isCharging;
    if (typeof level !== "number" || typeof isCharging !== "boolean") {
      return failure("API_UNSUPPORTED", "The host has no battery information.");
    }
    return success({ level, isCharging });
  }

  function currentNetworkType(): string {
    if (options.networkType) return options.networkType();
    const value = options.systemInfo?.networkType;
    return typeof value === "string" ? value : "unknown";
  }

  function settingInformation(): Record<string, unknown> {
    const authSetting: Record<string, boolean> = {};
    const scopes: ReadonlyArray<readonly [Permission, string]> = [
      ["camera", "scope.camera"],
      ["photoLibrary", "scope.album"],
      ["microphone", "scope.record"],
      ["location", "scope.userLocation"],
    ];
    for (const [permission, scope] of scopes) {
      const value = permissionValue(permission);
      if (value === "authorized") authSetting[scope] = true;
      else if (value === "denied") authSetting[scope] = false;
    }
    return { authSetting };
  }

  async function requestApi(id: string, method: string, params: Record<string, unknown>): Promise<void> {
    if (!network) {
      answer(id, method, failure("API_UNSUPPORTED", "The host has no network adapter."));
      return;
    }
    const rawUrl = readString(params.url, 2048);
    if (rawUrl === null) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "url must be a non-empty string."));
      return;
    }
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      answer(id, method, failure("API_INVALID_ARGUMENT", "url is not a valid URL."));
      return;
    }
    if (url.protocol !== "https:") {
      answer(id, method, failure("NETWORK_HTTPS_REQUIRED"));
      return;
    }
    if (url.username !== "" || url.password !== "" || (url.port !== "" && url.port !== "443")) {
      answer(id, method, failure("NETWORK_DOMAIN_REJECTED", "Credentials and non-default ports are not allowed."));
      return;
    }
    if (!hostnameAllowed(url.hostname, domains)) {
      answer(id, method, failure("NETWORK_DOMAIN_REJECTED"));
      return;
    }

    const methodName = typeof params.method === "string" ? params.method.toUpperCase() : "GET";
    if (!METHODS.has(methodName)) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "Unsupported HTTP method."));
      return;
    }
    if (params.responseType !== undefined && params.responseType !== "text") {
      answer(id, method, failure("API_UNSUPPORTED", "Only a text response is supported in the MVP."));
      return;
    }

    const header: Record<string, string> = {};
    if (params.header !== undefined) {
      if (!isRecord(params.header)) {
        answer(id, method, failure("API_INVALID_ARGUMENT", "header must be an object."));
        return;
      }
      const names = Object.keys(params.header);
      if (names.length > 50) {
        answer(id, method, failure("API_INVALID_ARGUMENT", "Too many request headers."));
        return;
      }
      let bytes = 0;
      for (const name of names) {
        const lower = name.toLowerCase();
        const value = params.header[name];
        if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(name) || typeof value !== "string" || value.length > 1024) {
          answer(id, method, failure("API_INVALID_ARGUMENT", "Invalid request header."));
          return;
        }
        if (FORBIDDEN_HEADERS.has(lower)) {
          answer(id, method, failure("API_INVALID_ARGUMENT", "This header is controlled by the host."));
          return;
        }
        bytes += utf8Bytes(name) + utf8Bytes(value);
        if (bytes > 8 * 1024) {
          answer(id, method, failure("API_INVALID_ARGUMENT", "Request headers are too large."));
          return;
        }
        header[name] = value;
      }
    }

    let body: string | undefined;
    if (params.data !== undefined) {
      if (methodName === "GET" || methodName === "HEAD") {
        if (isRecord(params.data)) {
          for (const [key, value] of Object.entries(params.data)) {
            if (value === undefined || value === null) continue;
            url.searchParams.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
          }
        } else if (params.data !== null) {
          url.searchParams.set("data", String(params.data));
        }
      } else if (typeof params.data === "string") {
        body = params.data;
      } else {
        try {
          body = JSON.stringify(params.data);
        } catch {
          answer(id, method, failure("API_INVALID_ARGUMENT", "data must be JSON-serialisable."));
          return;
        }
        if (!Object.keys(header).some((name) => name.toLowerCase() === "content-type")) {
          header["content-type"] = "application/json";
        }
      }
    }

    const timeoutMs = params.timeout === undefined ? requestTimeout : readInteger(params.timeout, 1, 60_000);
    if (timeoutMs === null) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "timeout must be 1-60000 ms."));
      return;
    }
    const taskId = params.taskId === undefined ? null : taskIdOf(params.taskId);
    if (params.taskId !== undefined && taskId === null) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "taskId is invalid."));
      return;
    }
    const controller = new AbortController();
    const entry: TaskEntry = { kind: "request", controller, requestId: id, method };
    if (taskId !== null) tasks.set(taskId, entry);
    const notify = (event: string, data: Record<string, unknown>): void => {
      if (taskId !== null && !entry.cancelled) notifyTask(taskId, event, data);
    };
    const enableChunked = params.enableChunked === true;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        network.request({
          url: url.toString(),
          method: methodName,
          header,
          body,
          timeoutMs,
          maxBytes: maxResponse,
          signal: controller.signal,
          onHeaders: (header) => notify("headersReceived", { header }),
          onChunk: enableChunked ? (chunk) => notify("chunkReceived", { data: base64Encode(chunk) }) : undefined,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new NetworkAdapterError("NETWORK_TIMEOUT", "The request timed out.")), timeoutMs);
        }),
      ]);
      if (entry.cancelled) return;
      if (utf8Bytes(response.body) > maxResponse) {
        answer(id, method, failure("NETWORK_RESPONSE_TOO_LARGE"));
        return;
      }
      const contentType = Object.entries(response.header).find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "";
      const dataType = typeof params.dataType === "string" ? params.dataType : "json";
      let data: unknown = response.body;
      if (dataType === "json" && /json/i.test(contentType)) {
        try {
          data = JSON.parse(response.body) as unknown;
        } catch {
          data = response.body;
        }
      }
      answer(id, method, success({ data, statusCode: response.statusCode, header: response.header }));
    } catch (cause) {
      // An abort already answered the original call; a second answer would be an
      // unknown id at the page.
      if (entry.cancelled) return;
      if (cause instanceof NetworkAdapterError) {
        answer(id, method, failure(cause.code));
      } else {
        answer(id, method, failure("API_FAILED", String(cause).slice(0, 512)));
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (taskId !== null && tasks.get(taskId) === entry) tasks.delete(taskId);
    }
  }

  function hostSurface(): SyncApiResult | null {
    return options.emit ? null : failure("API_UNSUPPORTED", "The host has no UI surface.");
  }

  function readColor(value: unknown): string | null {
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null;
  }

  function readList<T extends string>(value: unknown, allowed: readonly T[], max: number): T[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > max) return null;
    const out: T[] = [];
    for (const item of value) {
      if (typeof item !== "string" || !(allowed as readonly string[]).includes(item) || out.includes(item as T)) return null;
      out.push(item as T);
    }
    return out;
  }

  function readHeaders(value: unknown): { header?: Record<string, string>; error?: SyncApiResult } {
    const header: Record<string, string> = {};
    if (value === undefined) return { header };
    if (!isRecord(value)) return { error: failure("API_INVALID_ARGUMENT", "header must be an object.") };
    const names = Object.keys(value);
    if (names.length > 50) return { error: failure("API_INVALID_ARGUMENT", "Too many request headers.") };
    let bytes = 0;
    for (const name of names) {
      const text = value[name];
      if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(name) || typeof text !== "string" || text.length > 1024) {
        return { error: failure("API_INVALID_ARGUMENT", "Invalid request header.") };
      }
      if (FORBIDDEN_HEADERS.has(name.toLowerCase())) {
        return { error: failure("API_INVALID_ARGUMENT", "This header is controlled by the host.") };
      }
      bytes += utf8Bytes(name) + utf8Bytes(text);
      if (bytes > 8 * 1024) return { error: failure("API_INVALID_ARGUMENT", "Request headers are too large.") };
      header[name] = text;
    }
    return { header };
  }

  function networkUrl(value: unknown, protocol: "https:" | "wss:"): { url?: URL; error?: SyncApiResult } {
    const raw = readString(value, 2048);
    if (raw === null) return { error: failure("API_INVALID_ARGUMENT", "url must be a non-empty string.") };
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return { error: failure("API_INVALID_ARGUMENT", "url is not a valid URL.") };
    }
    if (url.protocol !== protocol) {
      return {
        error: failure(
          "NETWORK_HTTPS_REQUIRED",
          protocol === "wss:" ? "Only WSS connections are allowed." : "Only HTTPS requests are allowed.",
        ),
      };
    }
    if (url.username !== "" || url.password !== "" || (url.port !== "" && url.port !== "443")) {
      return { error: failure("NETWORK_DOMAIN_REJECTED", "Credentials and non-default ports are not allowed.") };
    }
    if (!hostnameAllowed(url.hostname, domains)) return { error: failure("NETWORK_DOMAIN_REJECTED") };
    return { url };
  }

  function setNavigationBarTitle(id: string, method: string, params: Record<string, unknown>): void {
    const title = readString(params.title, 256);
    if (title === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "title must be a non-empty string."));
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_NAVIGATION_BAR_TITLE_EVENT, { title });
    return answer(id, method, success());
  }

  function setNavigationBarLoading(id: string, method: string, visible: boolean): void {
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_NAVIGATION_LOADING_EVENT, { visible });
    return answer(id, method, success());
  }

  function setNavigationBarColor(id: string, method: string, params: Record<string, unknown>): void {
    const frontColor = readColor(params.frontColor);
    const backgroundColor = readColor(params.backgroundColor);
    if (frontColor === null || backgroundColor === null) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "frontColor and backgroundColor must be #RRGGBB."));
    }
    let duration = 0;
    let timingFunction = "linear";
    if (params.animation !== undefined) {
      if (!isRecord(params.animation)) return answer(id, method, failure("API_INVALID_ARGUMENT", "animation must be an object."));
      if (params.animation.duration !== undefined) {
        const parsed = readInteger(params.animation.duration, 0, 1000);
        if (parsed === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "animation.duration must be 0-1000 ms."));
        duration = parsed;
      }
      if (params.animation.timingFunction !== undefined) {
        const allowed = ["linear", "easeIn", "easeOut", "easeInOut"];
        if (typeof params.animation.timingFunction !== "string" || !allowed.includes(params.animation.timingFunction)) {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "animation.timingFunction is not supported."));
        }
        timingFunction = params.animation.timingFunction;
      }
    }
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_NAVIGATION_BAR_EVENT, { frontColor, backgroundColor, duration, timingFunction });
    return answer(id, method, success());
  }

  function setBackgroundColor(id: string, method: string, params: Record<string, unknown>): void {
    const color = readColor(params.backgroundColor);
    if (color === null) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "backgroundColor must be #RRGGBB."));
    }
    const payload: Record<string, unknown> = { backgroundColor: color };
    for (const name of ["backgroundColorTop", "backgroundColorBottom"] as const) {
      if (params[name] === undefined) continue;
      const value = readColor(params[name]);
      if (value === null) return answer(id, method, failure("API_INVALID_ARGUMENT", `${name} must be #RRGGBB.`));
      payload[name] = value;
    }
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_BACKGROUND_EVENT, payload);
    return answer(id, method, success());
  }

  function setBackgroundTextStyle(id: string, method: string, params: Record<string, unknown>): void {
    if (params.textStyle !== "dark" && params.textStyle !== "light") {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "textStyle must be dark or light."));
    }
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_BACKGROUND_EVENT, { textStyle: params.textStyle });
    return answer(id, method, success());
  }

  function setTabBarStyle(id: string, method: string, params: Record<string, unknown>): void {
    if (tabs.size === 0) return answer(id, method, failure("NAVIGATION_NO_TAB_BAR"));
    const style: Record<string, unknown> = {};
    for (const name of ["color", "selectedColor", "backgroundColor"] as const) {
      if (params[name] === undefined) continue;
      const color = readColor(params[name]);
      if (color === null) return answer(id, method, failure("API_INVALID_ARGUMENT", `${name} must be #RRGGBB.`));
      style[name] = color;
    }
    if (params.borderStyle !== undefined) {
      if (typeof params.borderStyle !== "string" || !BORDER_STYLES.has(params.borderStyle)) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "borderStyle must be black or white."));
      }
      style.borderStyle = params.borderStyle;
    }
    if (Object.keys(style).length === 0) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "At least one tab bar style field is required."));
    }
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_TAB_BAR_EVENT, style);
    return answer(id, method, success());
  }

  /**
   * The tab-bar control APIs. They change the bar the WebView draws, so every
   * call ends in one `host.tabBar` event; the device host intercepts them
   * earlier and pushes a chrome snapshot instead.
   */
  function tabBarIndex(value: unknown): number | null {
    return readInteger(value, 0, 15);
  }

  function tabBarAssetPath(value: unknown): string | null {
    if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
    if (/[\u0000-\u001f\u007f]/.test(value) || value.includes("..")) return null;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith("/")) return null;
    return value;
  }

  function tabBarSurface(id: string, method: string, payload: Record<string, unknown>): void {
    if (tabs.size === 0) return answer(id, method, failure("NAVIGATION_NO_TAB_BAR"));
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    options.emit?.(HOST_TAB_BAR_EVENT, payload);
    return answer(id, method, success());
  }

  function setTabBarVisible(id: string, method: string, params: Record<string, unknown>, visible: boolean): void {
    tabBarSurface(id, method, { visible, animation: params.animation !== false });
  }

  function setTabBarItem(id: string, method: string, params: Record<string, unknown>): void {
    const index = tabBarIndex(params.index);
    if (index === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "index must be 0-15."));
    const item: Record<string, unknown> = {};
    if (params.text !== undefined) {
      const text = readString(params.text, 128);
      if (text === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "text must be 1-128 characters."));
      item.text = text;
    }
    for (const name of ["iconPath", "selectedIconPath"] as const) {
      if (params[name] === undefined) continue;
      if (params[name] === "") {
        item[name] = "";
        continue;
      }
      const path = tabBarAssetPath(params[name]);
      if (path === null) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", `${name} must be a package-relative path.`));
      }
      item[name] = path;
    }
    if (Object.keys(item).length === 0) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "At least one tab item field is required."));
    }
    tabBarSurface(id, method, { index, ...item });
  }

  function setTabBarBadge(id: string, method: string, params: Record<string, unknown>): void {
    const index = tabBarIndex(params.index);
    if (index === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "index must be 0-15."));
    const text = params.text;
    if (typeof text !== "string" || text.length === 0 || text.length > 4 || /[\u0000-\u001f\u007f]/.test(text)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "text must be 1-4 characters."));
    }
    tabBarSurface(id, method, { index, badge: text });
  }

  function removeTabBarBadge(id: string, method: string, params: Record<string, unknown>): void {
    const index = tabBarIndex(params.index);
    if (index === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "index must be 0-15."));
    tabBarSurface(id, method, { index, badge: null });
  }

  function setTabBarRedDot(id: string, method: string, params: Record<string, unknown>, redDot: boolean): void {
    const index = tabBarIndex(params.index);
    if (index === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "index must be 0-15."));
    tabBarSurface(id, method, redDot ? { index, redDot: true, badge: null } : { index, redDot: false });
  }

  function showActionSheet(id: string, method: string, params: Record<string, unknown>): void {
    const items = params.itemList;
    if (!Array.isArray(items) || items.length === 0 || items.length > 6) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "itemList must contain 1-6 labels."));
    }
    const itemList: string[] = [];
    for (const item of items) {
      if (typeof item !== "string" || item.length === 0 || item.length > 64) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "Every itemList label must be 1-64 characters."));
      }
      itemList.push(item);
    }
    const payload: Record<string, unknown> = { itemList };
    if (params.itemColor !== undefined) {
      const color = readColor(params.itemColor);
      if (color === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "itemColor must be #RRGGBB."));
      payload.itemColor = color;
    }
    if (params.alertText !== undefined) {
      const alertText = readText(params.alertText, 128);
      if (alertText === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "alertText is too long."));
      payload.alertText = alertText;
    }
    const surface = hostSurface();
    if (surface) return answer(id, method, surface);
    sheetSeq += 1;
    const sheetId = `a${sheetSeq}`;
    sheets.set(sheetId, id);
    options.emit?.(HOST_ACTION_SHEET_EVENT, { id: sheetId, ...payload });
  }

  function clipboardWrite(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.clipboard) return answer(id, method, failure("API_UNSUPPORTED", "The host has no clipboard adapter."));
    const text = readText(params.data, 64 * 1024);
    if (text === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "data must be a string of at most 64 KB."));
    Promise.resolve(options.clipboard.write(text)).then(
      () => answer(id, method, success()),
      (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause) }),
    );
  }

  function clipboardRead(id: string, method: string): void {
    if (!options.clipboard) return answer(id, method, failure("API_UNSUPPORTED", "The host has no clipboard adapter."));
    Promise.resolve(options.clipboard.read()).then(
      (text) => answer(id, method, success({ data: typeof text === "string" ? text : "" })),
      (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause) }),
    );
  }

  function chooseMedia(id: string, method: string, params: Record<string, unknown>, api: "wx.chooseImage" | "wx.chooseMedia"): void {
    if (!options.media) return answer(id, method, failure("API_UNSUPPORTED", "The host has no media picker."));
    const count = params.count === undefined ? 9 : readInteger(params.count, 1, 9);
    if (count === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "count must be 1-9."));
    const kinds: MediaKind[] | null =
      api === "wx.chooseImage"
        ? ["image"]
        : params.mediaType === undefined
          ? ["image"]
          : readList(params.mediaType, MEDIA_KINDS, 2);
    if (kinds === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "mediaType must list image and/or video."));
    const sources: MediaSource[] | null =
      params.sourceType === undefined ? ["album", "camera"] : readList(params.sourceType, MEDIA_SOURCES, 2);
    if (sources === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "sourceType must list album and/or camera."));
    const sizes: MediaSize[] | null =
      params.sizeType === undefined ? ["original", "compressed"] : readList(params.sizeType, MEDIA_SIZES, 2);
    if (sizes === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "sizeType must list original and/or compressed."));
    const maxDurationSeconds = params.maxDuration === undefined ? 10 : readInteger(params.maxDuration, 1, 60);
    if (maxDurationSeconds === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "maxDuration must be 1-60 seconds."));
    if (params.camera !== undefined && params.camera !== "back" && params.camera !== "front") {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "camera must be back or front."));
    }
    // A camera-only pick needs the camera permission; the album needs the
    // photo library. Both are prompted permissions the host must grant.
    if (sources.length === 1 && sources[0] === "camera") {
      const denied = permissionFailure("camera");
      if (denied) return answer(id, method, denied);
    }
    options.media.choose({ api, count, kinds, sources, sizes, maxDurationSeconds, camera: params.camera === "front" ? "front" : "back" }).then(
      (files) => {
        const picked: Record<string, unknown>[] = [];
        for (const file of files.slice(0, count)) {
          if (typeof file.path !== "string" || file.path.length === 0 || file.path.length > 1024) continue;
          const entry: Record<string, unknown> = {
            path: file.path,
            size: typeof file.size === "number" && file.size >= 0 ? file.size : 0,
            type: file.kind === "video" ? "video" : "image",
          };
          if (typeof file.width === "number") entry.width = file.width;
          if (typeof file.height === "number") entry.height = file.height;
          if (typeof file.duration === "number") entry.duration = file.duration;
          picked.push(entry);
        }
        if (picked.length === 0) return answer(id, method, failure("API_CANCELLED", "No file was picked."));
        if (api === "wx.chooseImage") {
          answer(id, method, success({ tempFilePaths: picked.map((file) => file.path), tempFiles: picked }));
        } else {
          const type = picked[0]?.type === "video" ? "video" : "image";
          answer(id, method, success({ tempFiles: picked, type }));
        }
      },
      (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
    );
  }

  function scanCode(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.scanner) return answer(id, method, failure("API_UNSUPPORTED", "The host has no scanner."));
    if (params.onlyFromCamera !== undefined && typeof params.onlyFromCamera !== "boolean") {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "onlyFromCamera must be a boolean."));
    }
    const scanTypes = params.scanType === undefined ? [...SCAN_TYPES] : readList(params.scanType, SCAN_TYPES, SCAN_TYPES.length);
    if (scanTypes === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "scanType contains an unsupported value."));
    options.scanner.scan({ onlyFromCamera: params.onlyFromCamera === true, scanTypes }).then(
      (result) => {
        if (typeof result.result !== "string" || typeof result.scanType !== "string") {
          return answer(id, method, failure("API_FAILED", "The scanner returned an invalid result."));
        }
        const payload: Record<string, unknown> = { result: result.result.slice(0, 4096), scanType: result.scanType.slice(0, 64) };
        if (typeof result.charSet === "string") payload.charSet = result.charSet.slice(0, 32);
        if (typeof result.path === "string") payload.path = result.path.slice(0, 1024);
        answer(id, method, success(payload));
      },
      (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
    );
  }

  function getLocation(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.location) return answer(id, method, failure("API_UNSUPPORTED", "The host has no location provider."));
    const type = params.type === undefined ? "wgs84" : params.type;
    if (type !== "wgs84" && type !== "gcj02") return answer(id, method, failure("API_INVALID_ARGUMENT", "type must be wgs84 or gcj02."));
    if (params.isHighAccuracy !== undefined && typeof params.isHighAccuracy !== "boolean") {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "isHighAccuracy must be a boolean."));
    }
    let highAccuracyExpireMs: number | undefined;
    if (params.highAccuracyExpireTime !== undefined) {
      const parsed = readInteger(params.highAccuracyExpireTime, 3000, 30_000);
      if (parsed === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "highAccuracyExpireTime must be 3000-30000 ms."));
      highAccuracyExpireMs = parsed;
    }
    options.location
      .get({
        type,
        highAccuracy: params.isHighAccuracy === true,
        ...(highAccuracyExpireMs !== undefined ? { highAccuracyExpireMs } : {}),
      })
      .then(
        (result) => {
          if (!Number.isFinite(result.latitude) || !Number.isFinite(result.longitude)) {
            return answer(id, method, failure("API_FAILED", "The location provider returned an invalid fix."));
          }
          const payload: Record<string, unknown> = { latitude: result.latitude, longitude: result.longitude };
          for (const field of ["speed", "accuracy", "altitude", "verticalAccuracy", "horizontalAccuracy"] as const) {
            const value = result[field];
            if (typeof value === "number" && Number.isFinite(value)) payload[field] = value;
          }
          answer(id, method, success(payload));
        },
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
  }

  function taskIdOf(value: unknown): string | null {
    return typeof value === "string" && /^[udwr][0-9]{1,6}$/.test(value) ? value : null;
  }

  function notifyTask(taskId: string, event: string, data: Record<string, unknown>): void {
    options.notifyTask?.(taskId, event, data);
  }

  function uploadFile(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.transfer) return answer(id, method, failure("API_UNSUPPORTED", "The host has no upload transport."));
    const target = networkUrl(params.url, "https:");
    if (target.error) return answer(id, method, target.error);
    const filePath = readString(params.filePath, 1024);
    if (filePath === null || filePath.startsWith("/") || filePath.includes("..") || filePath.includes("\\") || !/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(filePath)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "filePath must be a package-relative path."));
    }
    const name = readString(params.name, 128);
    if (name === null || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(name)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "name must be a multipart field name."));
    }
    const header = readHeaders(params.header);
    if (header.error) return answer(id, method, header.error);
    const formData: Record<string, string> = {};
    if (params.formData !== undefined) {
      if (!isRecord(params.formData) || Object.keys(params.formData).length > 32) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "formData must be an object with at most 32 fields."));
      }
      for (const [key, value] of Object.entries(params.formData)) {
        if (key.length === 0 || key.length > 64 || typeof value !== "string" || value.length > 1024) {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "Invalid formData entry."));
        }
        formData[key] = value;
      }
    }
    const taskId = taskIdOf(params.taskId);
    if (taskId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "taskId is invalid."));
    const timeoutMs = params.timeout === undefined ? requestTimeout : readInteger(params.timeout, 1, 60_000);
    if (timeoutMs === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "timeout must be 1-60000 ms."));
    const controller = new AbortController();
    tasks.set(taskId, { kind: "upload", controller, requestId: id, method });
    options.transfer
      .upload(
        { url: target.url!.toString(), filePath, name, header: header.header ?? {}, formData, timeoutMs, maxBytes: maxResponse },
        {
          signal: controller.signal,
          onHeaders: (header) => notifyTask(taskId, "headersReceived", { header }),
          onProgress: (progress) => {
            notifyTask(taskId, "progress", {
              progress: progress.progress,
              totalBytesSent: progress.totalBytesSent,
              totalBytesExpectedToSend: progress.totalBytesExpectedToSend,
            });
          },
        },
      )
      .then(
        (result) => {
          if (!tasks.delete(taskId)) return;
          answer(id, method, success({ data: result.data, statusCode: result.statusCode }));
        },
        (cause) => {
          if (!tasks.delete(taskId)) return;
          answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
        },
      );
  }

  function downloadFile(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.transfer) return answer(id, method, failure("API_UNSUPPORTED", "The host has no download transport."));
    const target = networkUrl(params.url, "https:");
    if (target.error) return answer(id, method, target.error);
    const header = readHeaders(params.header);
    if (header.error) return answer(id, method, header.error);
    const taskId = taskIdOf(params.taskId);
    if (taskId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "taskId is invalid."));
    const timeoutMs = params.timeout === undefined ? requestTimeout : readInteger(params.timeout, 1, 60_000);
    if (timeoutMs === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "timeout must be 1-60000 ms."));
    const controller = new AbortController();
    tasks.set(taskId, { kind: "download", controller, requestId: id, method });
    options.transfer
      .download(
        { url: target.url!.toString(), header: header.header ?? {}, timeoutMs, maxBytes: maxResponse },
        {
          signal: controller.signal,
          onHeaders: (header) => notifyTask(taskId, "headersReceived", { header }),
          onProgress: (progress) => {
            notifyTask(taskId, "progress", {
              progress: progress.progress,
              totalBytesWritten: progress.totalBytesSent,
              totalBytesExpectedToWrite: progress.totalBytesExpectedToSend,
            });
          },
        },
      )
      .then(
        (result) => {
          if (!tasks.delete(taskId)) return;
          answer(id, method, success({ tempFilePath: result.tempFilePath, statusCode: result.statusCode }));
        },
        (cause) => {
          if (!tasks.delete(taskId)) return;
          answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
        },
      );
  }

  function connectSocket(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.sockets) return answer(id, method, failure("API_UNSUPPORTED", "The host has no WebSocket transport."));
    const target = networkUrl(params.url, "wss:");
    if (target.error) return answer(id, method, target.error);
    const header = readHeaders(params.header);
    if (header.error) return answer(id, method, header.error);
    const protocols = params.protocols === undefined ? [] : params.protocols;
    if (!Array.isArray(protocols) || protocols.length > 8 || protocols.some((item) => typeof item !== "string" || item.length === 0 || item.length > 64)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "protocols must list at most 8 subprotocol names."));
    }
    const taskId = taskIdOf(params.taskId);
    if (taskId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "taskId is invalid."));
    const timeoutMs = params.timeout === undefined ? requestTimeout : readInteger(params.timeout, 1, 60_000);
    if (timeoutMs === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "timeout must be 1-60000 ms."));
    const controller = new AbortController();
    tasks.set(taskId, { kind: "socket", controller });
    options.sockets
      .open(
        { url: target.url!.toString(), header: header.header ?? {}, protocols: protocols as string[], timeoutMs, maxMessageBytes: maxResponse },
        (event) => {
          if (!tasks.has(taskId)) return;
          if (event.type === "message") {
            notifyTask(taskId, "message", { data: event.data, isBinary: event.isBinary });
            return;
          }
          if (event.type === "close") {
            tasks.delete(taskId);
            notifyTask(taskId, "close", { code: event.code, reason: event.reason });
            return;
          }
          if (event.type === "error") {
            tasks.delete(taskId);
            notifyTask(taskId, "error", { message: event.message });
            return;
          }
          notifyTask(taskId, "open", {});
        },
      )
      .then(
        (connection) => {
          const entry = tasks.get(taskId);
          if (!entry) {
            connection.close(1000, "page closed");
            return;
          }
          entry.connection = connection;
          answer(id, method, success());
        },
        (cause) => {
          if (!tasks.delete(taskId)) return;
          answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
        },
      );
  }

  function taskOperation(id: string, method: string, params: Record<string, unknown>): void {
    const taskId = taskIdOf(params.taskId);
    if (taskId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "taskId is invalid."));
    if (typeof params.op !== "string" || !TASK_OPS.has(params.op)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "op must be abort, send or close."));
    }
    const entry = tasks.get(taskId);
    if (!entry) return answer(id, method, failure("API_INVALID_ARGUMENT", "The task is not running."));
    if (params.op === "abort") {
      entry.cancelled = true;
      tasks.delete(taskId);
      entry.controller.abort();
      if (entry.requestId !== undefined && entry.method !== undefined) {
        answer(entry.requestId, entry.method, failure("API_CANCELLED", "The task was aborted."));
      }
      return answer(id, method, success());
    }
    if (entry.kind !== "socket" || !entry.connection) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "Only a socket task accepts send or close."));
    }
    if (params.op === "send") {
      if (typeof params.data !== "string" || params.data.length > 1024 * 1024) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "data must be a string of at most 1 MB."));
      }
      try {
        entry.connection.send(params.data);
      } catch (cause) {
        return answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
      }
      return answer(id, method, success());
    }
    const code = params.code === undefined ? 1000 : readInteger(params.code, 1000, 4999);
    if (code === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "code must be 1000-4999."));
    const reason = params.reason === undefined ? "" : readText(params.reason, 123);
    if (reason === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "reason is too long."));
    try {
      entry.connection.close(code, reason);
    } catch (cause) {
      return answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
    }
    tasks.delete(taskId);
    return answer(id, method, success());
  }

  function createTCPSocket(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.tcp) return answer(id, method, failure("API_UNSUPPORTED", "The host has no TCP transport."));
    const socketId = typeof params.socketId === "string" && /^t[0-9]{1,6}$/.test(params.socketId) ? params.socketId : null;
    if (socketId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "socketId is invalid."));
    if (tcpConnections.has(socketId)) return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket already exists."));
    tcpConnections.set(socketId, null);
    return answer(id, method, success());
  }

  function tcpOperation(id: string, method: string, params: Record<string, unknown>): void {
    const socketId = typeof params.socketId === "string" && /^t[0-9]{1,6}$/.test(params.socketId) ? params.socketId : null;
    if (socketId === null || !tcpConnections.has(socketId)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket does not exist."));
    }
    const op = params.op;
    if (op === "connect") {
      if (!options.tcp) return answer(id, method, failure("API_UNSUPPORTED", "The host has no TCP transport."));
      const address = readString(params.address, 255);
      if (address === null || /\s/.test(address) || address.includes("://")) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "address must be a host name or address."));
      }
      const port = readInteger(params.port, 1, 65_535);
      if (port === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "port must be 1-65535."));
      const timeoutMs = params.timeout === undefined ? requestTimeout : readInteger(params.timeout, 1, 60_000);
      if (timeoutMs === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "timeout must be 1-60000 ms."));
      if (tcpConnections.get(socketId)) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket is already connected."));
      }
      options.tcp
        .connect({ address, port, timeoutMs }, (event) => {
          if (!tcpConnections.has(socketId)) return;
          if (event.type === "message") {
            notifyTask(socketId, "message", { message: base64Encode(event.message) });
            return;
          }
          if (event.type === "close") {
            tcpConnections.delete(socketId);
            notifyTask(socketId, "close", {});
            return;
          }
          if (event.type === "error") {
            notifyTask(socketId, "error", { message: event.message });
            return;
          }
          notifyTask(socketId, "connect", {});
        })
        .then(
          (connection) => {
            if (!tcpConnections.has(socketId)) {
              void connection.close();
              return;
            }
            tcpConnections.set(socketId, connection);
            answer(id, method, success());
          },
          (cause) => {
            tcpConnections.delete(socketId);
            answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
          },
        );
      return;
    }
    if (op === "write") {
      const connection = tcpConnections.get(socketId);
      if (!connection) return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket is not connected."));
      const bytes = typeof params.data === "string" ? base64Decode(params.data) : null;
      if (bytes === null || bytes.length === 0 || bytes.length > 1024 * 1024) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "data must be base64 bytes of 1 byte to 1 MB."));
      }
      Promise.resolve(connection.write(bytes)).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (op === "bindWifi") {
      // Binding a live socket to the Wi-Fi network is a platform capability;
      // a host without the native hook reports it instead of pretending.
      const connection = tcpConnections.get(socketId);
      if (!connection) return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket is not connected."));
      if (!connection.bindWifi) {
        return answer(id, method, failure("API_UNSUPPORTED", "This host cannot bind a socket to Wi-Fi."));
      }
      Promise.resolve(connection.bindWifi()).then(
        () => {
          if (!tcpConnections.has(socketId)) return;
          notifyTask(socketId, "bindWifi", {});
          answer(id, method, success());
        },
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (op === "close") {
      const connection = tcpConnections.get(socketId) ?? null;
      tcpConnections.delete(socketId);
      if (!connection) return answer(id, method, success());
      Promise.resolve(connection.close()).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    return answer(id, method, failure("API_INVALID_ARGUMENT", "op must be connect, write or close."));
  }

  function createUDPSocket(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.udp) return answer(id, method, failure("API_UNSUPPORTED", "The host has no UDP transport."));
    const socketId = typeof params.socketId === "string" && /^p[0-9]{1,6}$/.test(params.socketId) ? params.socketId : null;
    if (socketId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "socketId is invalid."));
    if (udpSockets.has(socketId)) return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket already exists."));
    udpSockets.set(socketId, null);
    return answer(id, method, success());
  }

  function udpOperation(id: string, method: string, params: Record<string, unknown>): void {
    const socketId = typeof params.socketId === "string" && /^p[0-9]{1,6}$/.test(params.socketId) ? params.socketId : null;
    if (socketId === null || !udpSockets.has(socketId)) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket does not exist."));
    }
    const op = params.op;
    if (op === "bind") {
      if (!options.udp) return answer(id, method, failure("API_UNSUPPORTED", "The host has no UDP transport."));
      if (udpSockets.get(socketId)) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket is already bound."));
      }
      const address = params.address === undefined ? "0.0.0.0" : readString(params.address, 255);
      if (address === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "address must be a string."));
      const port = params.port === undefined ? 0 : readInteger(params.port, 0, 65_535);
      if (port === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "port must be 0-65535."));
      const family = params.family === undefined ? undefined : params.family;
      if (family !== undefined && family !== "IPv4" && family !== "IPv6") {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "family must be IPv4 or IPv6."));
      }
      options.udp
        .bind({ address, port, family }, (event) => {
          if (!udpSockets.has(socketId)) return;
          if (event.type === "listening") {
            notifyTask(socketId, "listening", {
              address: event.local.address,
              port: event.local.port,
              family: event.local.family,
            });
            return;
          }
          if (event.type === "message") {
            notifyTask(socketId, "message", {
              message: base64Encode(event.message),
              remoteInfo: event.remote,
              localInfo: event.local,
            });
            return;
          }
          if (event.type === "close") {
            udpSockets.delete(socketId);
            notifyTask(socketId, "close", {});
            return;
          }
          notifyTask(socketId, "error", { message: event.message });
        })
        .then(
          (socket) => {
            if (!udpSockets.has(socketId)) {
              void socket.close();
              return;
            }
            udpSockets.set(socketId, socket);
            answer(id, method, success({ address, port, family: family ?? "IPv4" }));
          },
          (cause) => {
            udpSockets.delete(socketId);
            answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
          },
        );
      return;
    }
    const socket = udpSockets.get(socketId);
    if (!socket) return answer(id, method, failure("API_INVALID_ARGUMENT", "The socket is not bound."));
    if (op === "connect") {
      const address = readString(params.address, 255);
      if (address === null || /\s/.test(address) || address.includes("://")) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "address must be a host name or address."));
      }
      const port = readInteger(params.port, 1, 65_535);
      if (port === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "port must be 1-65535."));
      Promise.resolve(socket.connect(address, port)).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (op === "send") {
      const address = params.address === undefined ? "" : readString(params.address, 255);
      if (address === null || (address.length > 0 && (/\s/.test(address) || address.includes("://")))) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "address must be a host name or address."));
      }
      const port = params.port === undefined ? 0 : readInteger(params.port, 0, 65_535);
      if (port === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "port must be 0-65535."));
      const bytes = typeof params.message === "string" ? base64Decode(params.message) : null;
      if (bytes === null || bytes.length === 0 || bytes.length > 65_507) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "message must be base64 bytes of 1 byte to 65507 bytes."));
      }
      const setBroadcast = params.setBroadcast === true;
      Promise.resolve(socket.send(bytes, address, port, setBroadcast)).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (op === "setTTL") {
      const ttl = readInteger(params.ttl, 1, 255);
      if (ttl === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "ttl must be 1-255."));
      Promise.resolve(socket.setTTL(ttl)).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (op === "close") {
      udpSockets.delete(socketId);
      Promise.resolve(socket.close()).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    return answer(id, method, failure("API_INVALID_ARGUMENT", "op must be bind, connect, send, setTTL or close."));
  }

  // ------------------------------------------------------------ file system ----
  const OPEN_FLAGS = new Set(["r", "r+", "w", "w+", "a", "a+", "wx", "wx+", "ax", "ax+", "rs", "rs+"]);
  const MAX_PATH_LENGTH = 1024;
  const MAX_FILE_BYTES = DEFAULT_MAX_RESPONSE_BYTES;
  const MAX_FILE_OFFSET = 1024 * 1024 * 1024;

  function fileStatResult(stat: FileStat): Record<string, unknown> {
    return {
      mode: stat.mode,
      size: stat.size,
      lastAccessedTime: stat.lastAccessedTime,
      lastModifiedTime: stat.lastModifiedTime,
    };
  }

  function savedFileResult(info: SavedFileInfo): Record<string, unknown> {
    return { filePath: info.filePath, size: info.size, createTime: info.createTime };
  }

  function filePath(value: unknown, name = "filePath"): { path: string } | { error: SyncApiResult } {
    const path = readString(value, MAX_PATH_LENGTH);
    if (path === null || path.includes("\u0000")) {
      return { error: failure("API_INVALID_ARGUMENT", `${name} must be a non-empty path.`) };
    }
    return { path };
  }

  function fileOffset(value: unknown, name: string, fallback: number): number | null {
    if (value === undefined) return fallback;
    return readInteger(value, 0, MAX_FILE_OFFSET);
  }

  /** Raw bytes a write op carries; the SDK base64-encodes the page's value. */
  function fileBytes(value: unknown): Uint8Array | null {
    if (typeof value !== "string") return null;
    if (value.length === 0) return new Uint8Array(0);
    const decoded = base64Decode(value);
    if (decoded === null || decoded.length > MAX_FILE_BYTES) return null;
    return decoded;
  }

  function fileAnswerBytes(bytes: Uint8Array, extra: Record<string, unknown> = {}): SyncApiResult {
    return success({ ...extra, dataBase64: base64Encode(bytes) });
  }

  /**
   * Dispatch one `qchat.audio` request. The SDK owns the page-facing object and
   * its property bag; this layer validates the values and drives one host
   * player per context. Events go back through the task channel, so a failed
   * play reaches `onError` instead of resolving into silence.
   */
  function audioOperation(id: string, method: string, params: Record<string, unknown>): void {
    const audio = options.audio;
    if (!audio) return answer(id, method, failure("API_UNSUPPORTED", "The host has no audio player."));
    const op = params.op;
    const contextId = typeof params.contextId === "string" && /^[ab][0-9]{1,6}$/.test(params.contextId)
      ? params.contextId
      : null;
    if (contextId === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "contextId is invalid."));

    const emit = (event: AudioEventName, data: Record<string, unknown>): void => {
      if (!audioContexts.has(contextId)) return;
      notifyTask(contextId, event, data);
    };
    const handle = audioContexts.get(contextId) ?? null;

    if (op === "open") {
      if (handle) return answer(id, method, success());
      const background = params.background === true;
      Promise.resolve(audio.open(contextId, background, emit)).then(
        (created) => {
          audioContexts.set(contextId, created);
          answer(id, method, success());
        },
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (handle === null) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "The audio context does not exist."));
    }
    if (op === "destroy") {
      audioContexts.delete(contextId);
      Promise.resolve()
        .then(() => handle.destroy())
        .then(
          () => answer(id, method, success()),
          (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
        );
      return;
    }
    if (op === "pause" || op === "stop") {
      Promise.resolve()
        .then(() => (op === "pause" ? handle.pause() : handle.stop()))
        .then(
          () => answer(id, method, success()),
          (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
        );
      return;
    }
    if (op === "seek") {
      const position = params.position;
      if (typeof position !== "number" || !Number.isFinite(position) || position < 0 || position > 86_400) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "position must be a non-negative number of seconds."));
      }
      Promise.resolve()
        .then(() => handle.seek(position))
        .then(
          () => answer(id, method, success()),
          (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
        );
      return;
    }
    if (op === "play") {
      const src = readString(params.src, 65_536) ?? readText(params.src, 65_536);
      if (src === null || src.length === 0) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "src must be a non-empty path or URL."));
      }
      const startTime = params.startTime === undefined ? 0 : params.startTime;
      if (typeof startTime !== "number" || !Number.isFinite(startTime) || startTime < 0 || startTime > 86_400) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "startTime must be non-negative seconds."));
      }
      const volume = params.volume === undefined ? 1 : params.volume;
      if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "volume must be between 0 and 1."));
      }
      const playbackRate = params.playbackRate === undefined ? 1 : params.playbackRate;
      if (
        typeof playbackRate !== "number" ||
        !Number.isFinite(playbackRate) ||
        playbackRate < 0.5 ||
        playbackRate > 2
      ) {
        return answer(id, method, failure("API_INVALID_ARGUMENT", "playbackRate must be between 0.5 and 2."));
      }
      const request: AudioPlayRequest = {
        src,
        startTime,
        loop: params.loop === true,
        volume,
        playbackRate,
        obeyMuteSwitch: params.obeyMuteSwitch !== false,
        background: params.background === true,
      };
      Promise.resolve()
        .then(() => handle.play(request))
        .then(
          () => answer(id, method, success()),
          (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
        );
      return;
    }
    return answer(id, method, failure("API_INVALID_ARGUMENT", "op must be open, play, pause, stop, seek or destroy."));
  }

  function setInnerAudioOption(id: string, method: string, params: Record<string, unknown>): void {
    const audio = options.audio;
    if (!audio?.setOption) {
      return answer(id, method, failure("API_UNSUPPORTED", "The host cannot configure inner audio."));
    }
    const request: AudioOptionRequest = {};
    for (const field of ["mixWithOther", "obeyMuteSwitch", "speakerOn"] as const) {
      const value = params[field];
      if (value !== undefined && typeof value !== "boolean") {
        return answer(id, method, failure("API_INVALID_ARGUMENT", `${field} must be a boolean.`));
      }
      if (typeof value === "boolean") request[field] = value;
    }
    Promise.resolve()
      .then(() => audio.setOption!(request))
      .then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
  }

  function availableAudioSources(id: string, method: string): void {
    const audio = options.audio;
    if (!audio?.sources) {
      return answer(id, method, failure("API_UNSUPPORTED", "The host cannot report audio sources."));
    }
    Promise.resolve()
      .then(() => audio.sources!())
      .then(
        (sources) => {
          const list = Array.from(sources).filter((source) => typeof source === "string" && source.length <= 64);
          answer(id, method, success({ audioSources: list }));
        },
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
  }

  /**
   * Dispatch one `qchat.fs` request. The SDK built the operation name and the
   * page-facing argument shapes; this layer validates the values, applies the
   * host adapter and converts binary data to base64 for the JSON bridge.
   */
  function fileOperation(id: string, method: string, params: Record<string, unknown>): void {
    const files = options.files;
    const op = params.op;
    const unavailable = (): void =>
      answer(id, method, failure("API_UNSUPPORTED", "The host has no file-system adapter."));
    if (typeof op !== "string") {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "op must be a file operation."));
    }
    if (op === "openDocument") {
      const path = filePath(params.filePath);
      if ("error" in path) return answer(id, method, path.error);
      if (!files?.openDocument) {
        return answer(id, method, failure("API_UNSUPPORTED", "The host has no document viewer."));
      }
      const fileType = params.fileType === undefined ? undefined : readText(params.fileType, 32);
      if (fileType === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "fileType is too long."));
      const showMenu = params.showMenu === undefined ? undefined : params.showMenu === true;
      Promise.resolve(files.openDocument(path.path, fileType, showMenu)).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (op === "saveFileToDisk") {
      const path = filePath(params.filePath);
      if ("error" in path) return answer(id, method, path.error);
      if (!files?.saveFileToDisk) {
        return answer(id, method, failure("API_UNSUPPORTED", "saveFileToDisk is only available on desktop."));
      }
      Promise.resolve(files.saveFileToDisk(path.path)).then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
      return;
    }
    if (!files) return unavailable();

    const respondAdapter = (run: () => Promise<SyncApiResult> | SyncApiResult): void => {
      Promise.resolve()
        .then(run)
        .then(
          (result) => answer(id, method, result),
          (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
        );
    };

    switch (op) {
      case "access": {
        const path = filePath(params.path, "path");
        if ("error" in path) return answer(id, method, path.error);
        respondAdapter(async () => {
          await files.access(path.path);
          return success();
        });
        return;
      }
      case "appendFile":
      case "writeFile": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        const data = fileBytes(params.dataBase64);
        if (data === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "data is not valid bytes."));
        respondAdapter(async () => {
          if (op === "appendFile") await files.appendFile(path.path, data);
          else await files.writeFile(path.path, data);
          return success();
        });
        return;
      }
      case "close": {
        const fd = readInteger(params.fd, 0, 2 ** 31);
        if (fd === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer."));
        respondAdapter(async () => {
          await files.close(fd);
          return success();
        });
        return;
      }
      case "copyFile":
      case "rename": {
        const src = filePath(op === "rename" ? params.oldPath : params.srcPath, op === "rename" ? "oldPath" : "srcPath");
        if ("error" in src) return answer(id, method, src.error);
        const dest = filePath(op === "rename" ? params.newPath : params.destPath, op === "rename" ? "newPath" : "destPath");
        if ("error" in dest) return answer(id, method, dest.error);
        respondAdapter(async () => {
          if (op === "rename") await files.rename(src.path, dest.path);
          else await files.copyFile(src.path, dest.path);
          return success();
        });
        return;
      }
      case "fstat":
      case "stat": {
        const statRespond = (stat: FileStat): SyncApiResult => success({ stat: fileStatResult(stat) });
        if (op === "fstat") {
          const fd = readInteger(params.fd, 0, 2 ** 31);
          if (fd === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer."));
          respondAdapter(async () => statRespond(await files.fstat(fd)));
        } else {
          const path = filePath(params.path, "path");
          if ("error" in path) return answer(id, method, path.error);
          const recursive = params.recursive === true;
          respondAdapter(async () => statRespond(await files.stat(path.path, recursive)));
        }
        return;
      }
      case "ftruncate":
      case "truncate": {
        const length = readInteger(params.length, 0, MAX_FILE_OFFSET);
        if (length === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "length must be a non-negative integer."));
        if (op === "ftruncate") {
          const fd = readInteger(params.fd, 0, 2 ** 31);
          if (fd === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer."));
          respondAdapter(async () => {
            await files.ftruncate(fd, length);
            return success();
          });
        } else {
          const path = filePath(params.filePath);
          if ("error" in path) return answer(id, method, path.error);
          respondAdapter(async () => {
            await files.truncate(path.path, length);
            return success();
          });
        }
        return;
      }
      case "getFileInfo": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        const algorithm = params.digestAlgorithm === undefined ? undefined : readText(params.digestAlgorithm, 32);
        if (algorithm === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "digestAlgorithm is too long."));
        respondAdapter(async () => {
          const info: FileDigestInfo = await files.getFileInfo(path.path, algorithm || undefined);
          return success(info.digest === undefined ? { size: info.size } : { size: info.size, digest: info.digest });
        });
        return;
      }
      case "getSavedFileList": {
        respondAdapter(async () => {
          const list = await files.getSavedFileList();
          return success({ fileList: list.map(savedFileResult) });
        });
        return;
      }
      case "getSavedFileInfo": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        respondAdapter(async () => {
          const info = await files.getSavedFileInfo(path.path);
          if (info === null) throw Object.assign(new Error("The saved file does not exist."), { code: "API_FAILED" });
          return success({ size: info.size, createTime: info.createTime });
        });
        return;
      }
      case "mkdir": {
        const path = filePath(params.dirPath, "dirPath");
        if ("error" in path) return answer(id, method, path.error);
        const recursive = params.recursive === true;
        respondAdapter(async () => {
          await files.mkdir(path.path, recursive);
          return success();
        });
        return;
      }
      case "open": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        const flag = readString(params.flag, 8);
        if (flag === null || !OPEN_FLAGS.has(flag)) {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "flag is not a supported open mode."));
        }
        respondAdapter(async () => success({ fd: await files.open(path.path, flag) }));
        return;
      }
      case "read": {
        const fd = readInteger(params.fd, 0, 2 ** 31);
        const offset = fileOffset(params.offset, "offset", 0);
        const length = readInteger(params.length, 0, MAX_FILE_BYTES);
        const position = params.position === undefined ? undefined : fileOffset(params.position, "position", 0);
        if (fd === null || offset === null || length === null || position === null) {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "fd, offset, length and position are invalid."));
        }
        respondAdapter(async () => {
          const result = await files.read(fd, new Uint8Array(offset + length), offset, length, position);
          return fileAnswerBytes(result.buffer.slice(offset, offset + result.bytesRead), { bytesRead: result.bytesRead });
        });
        return;
      }
      case "readCompressedFile": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        const algorithm = readString(params.compressionAlgorithm, 16);
        if (algorithm === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "compressionAlgorithm is required."));
        respondAdapter(async () => fileAnswerBytes(await files.readCompressedFile(path.path, algorithm)));
        return;
      }
      case "readFile": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        const position = fileOffset(params.position, "position", 0);
        const length = fileOffset(params.length, "length", 0);
        if (position === null || length === null) {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "position or length is invalid."));
        }
        respondAdapter(async () =>
          fileAnswerBytes(await files.readFile(path.path, position, length === 0 ? undefined : length)),
        );
        return;
      }
      case "readdir": {
        const path = filePath(params.dirPath, "dirPath");
        if ("error" in path) return answer(id, method, path.error);
        respondAdapter(async () => success({ files: await files.readdir(path.path) }));
        return;
      }
      case "readZipEntry": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        const raw = params.entries;
        let entries: "all" | ZipEntryRequest[];
        if (raw === "all") {
          entries = "all";
        } else if (Array.isArray(raw) && raw.length > 0 && raw.length <= 2048) {
          const parsed: ZipEntryRequest[] = [];
          for (const item of raw) {
            if (!isRecord(item)) return answer(id, method, failure("API_INVALID_ARGUMENT", "entries must be objects."));
            const entryPath = readString(item.path, MAX_PATH_LENGTH);
            if (entryPath === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "an entry has no path."));
            const position = fileOffset(item.position, "position", 0);
            const length = fileOffset(item.length, "length", 0);
            if (position === null || length === null) {
              return answer(id, method, failure("API_INVALID_ARGUMENT", "an entry position or length is invalid."));
            }
            const entry: ZipEntryRequest = { path: entryPath };
            if (item.encoding !== undefined) {
              const encoding = readText(item.encoding, 32);
              if (encoding === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "an entry encoding is invalid."));
              entry.encoding = encoding;
            }
            if (position !== 0) entry.position = position;
            if (length !== 0) entry.length = length;
            parsed.push(entry);
          }
          entries = parsed;
        } else {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "entries must be \"all\" or an array."));
        }
        respondAdapter(async () => {
          const table: ZipEntryTable = await files.readZipEntry(path.path, entries);
          const out: Record<string, unknown> = {};
          for (const [entryPath, value] of Object.entries(table)) {
            out[entryPath] = {
              dataBase64: base64Encode(value.data),
              ...(value.errMsg === undefined ? {} : { errMsg: value.errMsg }),
            };
          }
          return success({ entries: out });
        });
        return;
      }
      case "removeSavedFile": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        respondAdapter(async () => {
          await files.removeSavedFile(path.path);
          return success();
        });
        return;
      }
      case "rmdir": {
        const path = filePath(params.dirPath, "dirPath");
        if ("error" in path) return answer(id, method, path.error);
        const recursive = params.recursive === true;
        respondAdapter(async () => {
          await files.rmdir(path.path, recursive);
          return success();
        });
        return;
      }
      case "saveFile": {
        const path = filePath(params.tempFilePath, "tempFilePath");
        if ("error" in path) return answer(id, method, path.error);
        respondAdapter(async () => success({ savedFilePath: (await files.saveFile(path.path)).savedFilePath }));
        return;
      }
      case "unlink": {
        const path = filePath(params.filePath);
        if ("error" in path) return answer(id, method, path.error);
        respondAdapter(async () => {
          await files.unlink(path.path);
          return success();
        });
        return;
      }
      case "unzip": {
        const zip = filePath(params.zipFilePath, "zipFilePath");
        if ("error" in zip) return answer(id, method, zip.error);
        const target = filePath(params.targetPath, "targetPath");
        if ("error" in target) return answer(id, method, target.error);
        respondAdapter(async () => {
          await files.unzip(zip.path, target.path);
          return success();
        });
        return;
      }
      case "write": {
        const fd = readInteger(params.fd, 0, 2 ** 31);
        if (fd === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer."));
        const data = fileBytes(params.dataBase64);
        if (data === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "data is not valid bytes."));
        const offset = fileOffset(params.offset, "offset", 0);
        const length = readInteger(params.length, 0, data.length);
        const position = params.position === undefined ? undefined : fileOffset(params.position, "position", 0);
        if (offset === null || length === null || position === null || offset + length > data.length) {
          return answer(id, method, failure("API_INVALID_ARGUMENT", "offset, length or position is invalid."));
        }
        respondAdapter(async () => {
          const result = await files.write(fd, data, offset, length, position);
          return success({ bytesWritten: result.bytesWritten });
        });
        return;
      }
      default:
        return answer(id, method, failure("API_INVALID_ARGUMENT", "Unknown file operation."));
    }
  }

  /** The synchronous twin, answered only by a host that provides `filesSync`. */
  function fileSyncOperation(method: string, params: Record<string, unknown>): SyncApiResult {
    const files = options.filesSync;
    const op = params.op;
    if (!files) return failure("API_UNSUPPORTED", "The host cannot run file operations synchronously.");
    if (typeof op !== "string") return failure("API_INVALID_ARGUMENT", "op must be a file operation.");
    const path = (value: unknown, name = "filePath"): string | SyncApiResult => {
      const parsed = filePath(value, name);
      return "error" in parsed ? parsed.error : parsed.path;
    };
    const bytes = (): Uint8Array | SyncApiResult => {
      const data = fileBytes(params.dataBase64);
      return data === null ? failure("API_INVALID_ARGUMENT", "data is not valid bytes.") : data;
    };
    try {
      switch (op) {
        case "accessSync": {
          const value = path(params.path, "path");
          if (typeof value !== "string") return value;
          files.accessSync(value);
          return success();
        }
        case "appendFileSync":
        case "writeFileSync": {
          const value = path(params.filePath);
          if (typeof value !== "string") return value;
          const data = bytes();
          if (!(data instanceof Uint8Array)) return data;
          if (op === "appendFileSync") files.appendFileSync(value, data);
          else files.writeFileSync(value, data);
          return success();
        }
        case "closeSync": {
          const fd = readInteger(params.fd, 0, 2 ** 31);
          if (fd === null) return failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer.");
          files.closeSync(fd);
          return success();
        }
        case "copyFileSync":
        case "renameSync": {
          const src = path(op === "renameSync" ? params.oldPath : params.srcPath, op === "renameSync" ? "oldPath" : "srcPath");
          if (typeof src !== "string") return src;
          const dest = path(op === "renameSync" ? params.newPath : params.destPath, op === "renameSync" ? "newPath" : "destPath");
          if (typeof dest !== "string") return dest;
          if (op === "renameSync") files.renameSync(src, dest);
          else files.copyFileSync(src, dest);
          return success();
        }
        case "fstatSync":
        case "statSync": {
          const stat = op === "fstatSync"
            ? (() => {
                const fd = readInteger(params.fd, 0, 2 ** 31);
                return fd === null ? null : files.fstatSync(fd);
              })()
            : (() => {
                const value = path(params.path, "path");
                return typeof value === "string" ? files.statSync(value, params.recursive === true) : null;
              })();
          if (stat === null) return failure("API_INVALID_ARGUMENT", "fstatSync/statSync arguments are invalid.");
          return success({ stat: fileStatResult(stat) });
        }
        case "ftruncateSync":
        case "truncateSync": {
          const length = readInteger(params.length, 0, MAX_FILE_OFFSET);
          if (length === null) return failure("API_INVALID_ARGUMENT", "length must be a non-negative integer.");
          if (op === "ftruncateSync") {
            const fd = readInteger(params.fd, 0, 2 ** 31);
            if (fd === null) return failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer.");
            files.ftruncateSync(fd, length);
          } else {
            const value = path(params.filePath);
            if (typeof value !== "string") return value;
            files.truncateSync(value, length);
          }
          return success();
        }
        case "mkdirSync": {
          const value = path(params.dirPath, "dirPath");
          if (typeof value !== "string") return value;
          files.mkdirSync(value, params.recursive === true);
          return success();
        }
        case "openSync": {
          const value = path(params.filePath);
          if (typeof value !== "string") return value;
          const flag = readString(params.flag, 8);
          if (flag === null || !OPEN_FLAGS.has(flag)) {
            return failure("API_INVALID_ARGUMENT", "flag is not a supported open mode.");
          }
          return success({ fd: files.openSync(value, flag) });
        }
        case "readSync": {
          const fd = readInteger(params.fd, 0, 2 ** 31);
          const offset = fileOffset(params.offset, "offset", 0);
          const length = readInteger(params.length, 0, MAX_FILE_BYTES);
          const position = params.position === undefined ? undefined : fileOffset(params.position, "position", 0);
          if (fd === null || offset === null || length === null || position === null) {
            return failure("API_INVALID_ARGUMENT", "fd, offset, length and position are invalid.");
          }
          const result = files.readSync(fd, new Uint8Array(offset + length), offset, length, position);
          return fileAnswerBytes(result.buffer.slice(offset, offset + result.bytesRead), { bytesRead: result.bytesRead });
        }
        case "readCompressedFileSync": {
          const value = path(params.filePath);
          if (typeof value !== "string") return value;
          const algorithm = readString(params.compressionAlgorithm, 16);
          if (algorithm === null) return failure("API_INVALID_ARGUMENT", "compressionAlgorithm is required.");
          return fileAnswerBytes(files.readCompressedFileSync(value, algorithm));
        }
        case "readFileSync": {
          const value = path(params.filePath);
          if (typeof value !== "string") return value;
          const position = fileOffset(params.position, "position", 0);
          const length = fileOffset(params.length, "length", 0);
          if (position === null || length === null) return failure("API_INVALID_ARGUMENT", "position or length is invalid.");
          return fileAnswerBytes(files.readFileSync(value, position, length === 0 ? undefined : length));
        }
        case "readdirSync": {
          const value = path(params.dirPath, "dirPath");
          if (typeof value !== "string") return value;
          return success({ files: files.readdirSync(value) });
        }
        case "rmdirSync": {
          const value = path(params.dirPath, "dirPath");
          if (typeof value !== "string") return value;
          files.rmdirSync(value, params.recursive === true);
          return success();
        }
        case "saveFileSync": {
          const value = path(params.tempFilePath, "tempFilePath");
          if (typeof value !== "string") return value;
          return success({ savedFilePath: files.saveFileSync(value).savedFilePath });
        }
        case "unlinkSync": {
          const value = path(params.filePath);
          if (typeof value !== "string") return value;
          files.unlinkSync(value);
          return success();
        }
        case "writeSync": {
          const fd = readInteger(params.fd, 0, 2 ** 31);
          if (fd === null) return failure("API_INVALID_ARGUMENT", "fd must be a non-negative integer.");
          const data = bytes();
          if (!(data instanceof Uint8Array)) return data;
          const offset = fileOffset(params.offset, "offset", 0);
          const length = readInteger(params.length, 0, data.length);
          const position = params.position === undefined ? undefined : fileOffset(params.position, "position", 0);
          if (offset === null || length === null || position === null || offset + length > data.length) {
            return failure("API_INVALID_ARGUMENT", "offset, length or position is invalid.");
          }
          return success({ bytesWritten: files.writeSync(fd, data, offset, length, position).bytesWritten });
        }
        default:
          return failure("API_INVALID_ARGUMENT", "Unknown file operation.");
      }
    } catch (cause) {
      return { ok: false, error: errorFromAdapter(cause, "API_FAILED") };
    }
  }

  function localServiceEvent(event: LocalServiceEvent): void {
    if (event.type === "stop") {
      if (localServiceDiscovery === null) return;
      localServiceDiscovery = null;
      options.notifyLocalService?.("stop", {});
      return;
    }
    if (event.type === "found") {
      options.notifyLocalService?.("found", {
        serviceType: event.serviceType,
        serviceName: event.serviceName,
        ip: event.ip,
        port: event.port,
      });
      return;
    }
    options.notifyLocalService?.(event.type, {
      serviceType: event.serviceType,
      serviceName: event.serviceName,
    });
  }

  function startLocalServiceDiscovery(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.mdns) {
      return answer(id, method, failure("API_UNSUPPORTED", "The host has no mDNS resolver."));
    }
    if (localServiceDiscovery !== null) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "scan task already exist."));
    }
    const serviceType = readString(params.serviceType, 255);
    if (serviceType === null) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "serviceType is empty."));
    }
    localServiceDiscovery = { serviceType };
    options.mdns.start(serviceType, localServiceEvent).then(
      () => answer(id, method, success()),
      (cause) => {
        if (localServiceDiscovery?.serviceType === serviceType) localServiceDiscovery = null;
        answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") });
      },
    );
  }

  function stopLocalServiceDiscovery(id: string, method: string): void {
    if (!options.mdns) {
      return answer(id, method, failure("API_UNSUPPORTED", "The host has no mDNS resolver."));
    }
    if (localServiceDiscovery === null) {
      return answer(id, method, failure("API_INVALID_ARGUMENT", "task not found."));
    }
    localServiceDiscovery = null;
    Promise.resolve(options.mdns.stop()).then(
      () => {
        // The adapter normally reports stop through its event sink; a plain
        // adapter that only resolves still has to deliver the documented event.
        options.notifyLocalService?.("stop", {});
        answer(id, method, success());
      },
      (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
    );
  }

  function loginApi(id: string, method: string, params: Record<string, unknown>): void {
    if (!options.login) {
      return answer(id, method, failure("API_UNSUPPORTED", "This host has no QChat login exchange."));
    }
    const timeoutMs = params.timeout === undefined ? requestTimeout : readInteger(params.timeout, 1, 60_000);
    if (timeoutMs === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "timeout must be 1-60000 ms."));
    options.login.code({ timeoutMs }).then(
      (result) => {
        if (typeof result.code !== "string" || result.code.length === 0 || result.code.length > 512) {
          return answer(id, method, failure("API_FAILED", "The login exchange returned no code."));
        }
        answer(id, method, success({ code: result.code }));
      },
      (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
    );
  }

  function setColorScheme(id: string, method: string, params: Record<string, unknown>): void {
    const scheme = params.colorScheme;
    if (scheme !== "light" && scheme !== "dark" && scheme !== "auto") {
      return answer(id, method, failure("THEME_INVALID_VALUE"));
    }
    if (!options.themeControl) {
      return answer(id, method, failure("API_UNSUPPORTED", "The host cannot change the color scheme at run time."));
    }
    const result = options.themeControl.setColorScheme(scheme as ColorScheme);
    answer(id, method, result.ok ? success({ theme: result.theme }) : { ok: false, error: result.error });
  }

  function showModal(id: string, method: string, params: Record<string, unknown>): void {
    const title = readText(params.title, 64);
    const content = readText(params.content, 512);
    if (title === null || content === null) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "title or content is too long."));
      return;
    }
    modalSeq += 1;
    const modalId = `m${modalSeq}`;
    modals.set(modalId, id);
    options.emit?.(HOST_MODAL_EVENT, {
      id: modalId,
      title,
      content,
      showCancel: readBoolean(params.showCancel, true),
      confirmText: readText(params.confirmText, 8, "OK") ?? "OK",
      cancelText: readText(params.cancelText, 8, "Cancel") ?? "Cancel",
    });
  }

  function queryView(id: string, method: string, params: Record<string, unknown>): void {
    const viewport = params.viewport === true;
    const selector = readString(params.selector, 512);
    // `selectViewport()` deliberately has no selector; it asks for the page
    // viewport itself, which WeChat reports with the same field set.
    if (!viewport && (selector === null || selector.length === 0)) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "selector must be a non-empty string."));
      return;
    }
    const fields = isRecord(params.fields) ? params.fields : {};
    answerCommand(
      id,
      method,
      viewCommand("query", "", "select", {
        selector: selector ?? "",
        all: params.all === true,
        viewport,
        fields,
      }),
    );
  }

  function canvasView(id: string, method: string, params: Record<string, unknown>): void {
    const target =
      typeof params.target === "string"
        ? params.target
        : typeof params.canvasId === "string"
          ? params.canvasId
          : "";
    if (target.length === 0) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "target or canvasId is required."));
      return;
    }
    if (params.export !== undefined) {
      if (!isRecord(params.export)) {
        answer(id, method, failure("API_INVALID_ARGUMENT", "export must be an object."));
        return;
      }
      answerCommand(id, method, viewCommand("canvas", target, "export", params.export));
      return;
    }
    if (!Array.isArray(params.actions)) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "actions must be an array."));
      return;
    }
    if (params.actions.length > 4096) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "too many canvas actions."));
      return;
    }
    answerCommand(id, method, viewCommand("canvas", target, "draw", { actions: params.actions }));
  }

  function cameraView(id: string, method: string, params: Record<string, unknown>): void {
    const target = typeof params.cameraId === "string" ? params.cameraId : "";
    const quality = typeof params.quality === "string" ? params.quality : "normal";
    answerCommand(id, method, viewCommand("camera", target, "takePhoto", { quality }));
  }

  function mapView(id: string, method: string, params: Record<string, unknown>): void {
    const target = readString(params.mapId, 128);
    const command = readString(params.command, 32);
    if (target === null || target.length === 0 || command === null || command.length === 0) {
      answer(id, method, failure("API_INVALID_ARGUMENT", "mapId and command are required."));
      return;
    }
    const args = isRecord(params.params) ? params.params : {};
    answerCommand(id, method, viewCommand("map", target, command, args));
  }

  function openSettings(id: string, method: string, target: SettingsTarget): void {
    if (!options.settings) {
      answer(id, method, failure("API_UNSUPPORTED", "The host has no settings-screen bridge."));
      return;
    }
    Promise.resolve()
      .then(() => options.settings!.open(target))
      .then(
        () => answer(id, method, success()),
        (cause) => answer(id, method, { ok: false, error: errorFromAdapter(cause, "API_FAILED") }),
      );
  }

  return {
    handle(request) {
      const { id, method, params } = request;
      if (!/^s[0-9]{1,9}$/.test(id)) return;
      if (!known.has(method)) {
        respond(id, { ok: false, error: { code: "BRIDGE_UNKNOWN_METHOD", message: "The bridge method is not registered.", errMsg: `${method}:fail unknown method` } });
        return;
      }
      const denied = permissionFailure(apiByName(method)?.permission ?? null);
      if (denied) return answer(id, method, denied);

      switch (method) {
        case "wx.navigateTo":
          return navigate(id, method, "open", params);
        case "wx.redirectTo":
          return navigate(id, method, "redirect", params);
        case "wx.reLaunch":
          return navigate(id, method, "reLaunch", params);
        case "wx.switchTab":
          return navigate(id, method, "switchTab", params);
        case "wx.navigateBack": {
          const delta = params.delta === undefined ? 1 : readInteger(params.delta, 1, 100);
          if (delta === null) {
            answer(id, method, failure("API_INVALID_ARGUMENT", "delta must be an integer from 1 to 100."));
            return;
          }
          const result = navigation.back(delta);
          answer(id, method, result.ok ? success({ pageId: result.pageId }) : { ok: false, error: result.error ?? miniAppError("API_FAILED") });
          return;
        }
        case "wx.setStorage": {
          const key = validateStorageKey(params.key);
          if (key === null) return answer(id, method, failure("STORAGE_KEY_INVALID"));
          return answer(id, method, setStorageValue(key, params.data));
        }
        case "wx.getStorage": {
          const key = validateStorageKey(params.key);
          if (key === null) return answer(id, method, failure("STORAGE_KEY_INVALID"));
          const value = readStorageValue(key);
          if (!value.ok) return answer(id, method, value.error);
          if (!value.found) return answer(id, method, failure("API_FAILED", "The key does not exist."));
          return answer(id, method, success({ data: value.value }));
        }
        case "wx.removeStorage": {
          const key = validateStorageKey(params.key);
          if (key === null) return answer(id, method, failure("STORAGE_KEY_INVALID"));
          if (!storage) return answer(id, method, failure("API_UNSUPPORTED", "The host has no storage adapter."));
          storage.remove(key);
          return answer(id, method, success());
        }
        case "wx.clearStorage": {
          if (!storage) return answer(id, method, failure("API_UNSUPPORTED", "The host has no storage adapter."));
          storage.clear();
          return answer(id, method, success());
        }
        case "wx.request":
          void requestApi(id, method, params);
          return;
        case "wx.getSystemInfo":
        case "wx.getSystemInfoAsync":
          return answer(id, method, success(systemInformation()));
        case "wx.getStorageInfo":
          return answer(id, method, storageInformation());
        case "wx.getNetworkType":
          return answer(id, method, success({ networkType: currentNetworkType() }));
        case "wx.getBatteryInfo": {
          const battery = batteryInformation();
          return answer(id, method, battery);
        }
        case "wx.getSetting":
          return answer(id, method, success(settingInformation()));
        case "wx.checkSession":
          return answer(id, method, success());
        case "wx.openAppAuthorizeSetting":
          return openSettings(id, method, "appAuthorize");
        case "wx.openSystemBluetoothSetting":
          return openSettings(id, method, "systemBluetooth");
        case "wx.preloadWebview":
          // The session WebView is created before page code runs, so there is
          // no second WebView to create; the call reports the real state.
          return answer(id, method, success());
        case "qchat.page": {
          const command = readString(params.command, 32);
          if (command === null) {
            return answer(id, method, failure("API_INVALID_ARGUMENT", "command must be a non-empty string."));
          }
          const args = isRecord(params.params) ? params.params : {};
          return answerCommand(id, method, viewCommand("page", "", command, args));
        }
        case "wx.showToast": {
          const title = readString(params.title, 128);
          if (title === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "title is required."));
          const icon = typeof params.icon === "string" && TOAST_ICONS.has(params.icon) ? params.icon : "success";
          const duration = params.duration === undefined ? 1500 : readInteger(params.duration, 0, 10_000);
          if (duration === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "duration must be 0-10000 ms."));
          options.emit?.(HOST_TOAST_EVENT, { title, icon, duration });
          return answer(id, method, success());
        }
        case "wx.hideToast":
          options.emit?.(HOST_TOAST_EVENT, { visible: false });
          return answer(id, method, success());
        case "wx.showModal":
          return showModal(id, method, params);
        case "wx.showLoading": {
          const title = readString(params.title, 64);
          if (title === null) return answer(id, method, failure("API_INVALID_ARGUMENT", "title is required."));
          options.emit?.(HOST_LOADING_EVENT, { visible: true, title, mask: readBoolean(params.mask, false) });
          return answer(id, method, success());
        }
        case "wx.hideLoading":
          options.emit?.(HOST_LOADING_EVENT, { visible: false });
          return answer(id, method, success());
        case "wx.setNavigationBarTitle":
          return setNavigationBarTitle(id, method, params);
        case "wx.setNavigationBarColor":
          return setNavigationBarColor(id, method, params);
        case "wx.setBackgroundColor":
          return setBackgroundColor(id, method, params);
        case "wx.setBackgroundTextStyle":
          return setBackgroundTextStyle(id, method, params);
        case "wx.showNavigationBarLoading":
          return setNavigationBarLoading(id, method, true);
        case "wx.hideNavigationBarLoading":
          return setNavigationBarLoading(id, method, false);
        case "wx.setTabBarStyle":
          return setTabBarStyle(id, method, params);
        case "wx.showTabBar":
          return setTabBarVisible(id, method, params, true);
        case "wx.hideTabBar":
          return setTabBarVisible(id, method, params, false);
        case "wx.setTabBarItem":
          return setTabBarItem(id, method, params);
        case "wx.setTabBarBadge":
          return setTabBarBadge(id, method, params);
        case "wx.removeTabBarBadge":
          return removeTabBarBadge(id, method, params);
        case "wx.showTabBarRedDot":
          return setTabBarRedDot(id, method, params, true);
        case "wx.hideTabBarRedDot":
          return setTabBarRedDot(id, method, params, false);
        case "wx.showActionSheet":
          return showActionSheet(id, method, params);
        case "wx.setClipboardData":
          return clipboardWrite(id, method, params);
        case "wx.getClipboardData":
          return clipboardRead(id, method);
        case "wx.chooseImage":
          return chooseMedia(id, method, params, "wx.chooseImage");
        case "wx.chooseMedia":
          return chooseMedia(id, method, params, "wx.chooseMedia");
        case "wx.scanCode":
          return scanCode(id, method, params);
        case "wx.getLocation":
          return getLocation(id, method, params);
        case "wx.uploadFile":
          return uploadFile(id, method, params);
        case "wx.downloadFile":
          return downloadFile(id, method, params);
        case "wx.connectSocket":
          return connectSocket(id, method, params);
        case "wx.createTCPSocket":
          return createTCPSocket(id, method, params);
        case "wx.createUDPSocket":
          return createUDPSocket(id, method, params);
        case "qchat.tcp":
          return tcpOperation(id, method, params);
        case "qchat.udp":
          return udpOperation(id, method, params);
        case "qchat.task":
          return taskOperation(id, method, params);
        case "qchat.audio":
          return audioOperation(id, method, params);
        case "wx.setInnerAudioOption":
          return setInnerAudioOption(id, method, params);
        case "wx.getAvailableAudioSources":
          return availableAudioSources(id, method);
        case "qchat.fs":
          return fileOperation(id, method, params);
        case "wx.startLocalServiceDiscovery":
          return startLocalServiceDiscovery(id, method, params);
        case "wx.stopLocalServiceDiscovery":
          return stopLocalServiceDiscovery(id, method);
        case "wx.login":
          return loginApi(id, method, params);
        case "qchat.setColorScheme":
          return setColorScheme(id, method, params);
        case "qchat.query":
          return queryView(id, method, params);
        case "qchat.canvas":
          return canvasView(id, method, params);
        case "qchat.camera":
          return cameraView(id, method, params);
        case "qchat.map":
          return mapView(id, method, params);
        default:
          return answer(id, method, failure("API_UNSUPPORTED"));
      }
    },

    handleSync(method, params) {
      const denied = permissionFailure(apiByName(method)?.permission ?? null);
      if (denied) return denied;
      switch (method) {
        case "wx.setStorageSync": {
          const key = validateStorageKey(params.key);
          if (key === null) return failure("STORAGE_KEY_INVALID");
          return setStorageValue(key, params.data);
        }
        case "wx.getStorageSync": {
          const key = validateStorageKey(params.key);
          if (key === null) return failure("STORAGE_KEY_INVALID");
          const value = readStorageValue(key);
          return value.ok ? { ok: true, result: value.value } : value.error;
        }
        case "wx.removeStorageSync": {
          const key = validateStorageKey(params.key);
          if (key === null) return failure("STORAGE_KEY_INVALID");
          if (!storage) return failure("API_UNSUPPORTED", "The host has no storage adapter.");
          storage.remove(key);
          return success();
        }
        case "wx.clearStorageSync": {
          if (!storage) return failure("API_UNSUPPORTED", "The host has no storage adapter.");
          storage.clear();
          return success();
        }
        case "wx.getSystemInfoSync":
          return { ok: true, result: systemInformation() };
        case "wx.getDeviceInfo":
          return { ok: true, result: deviceInformation() };
        case "wx.getAppBaseInfo":
          return { ok: true, result: appBaseInformation() };
        case "wx.getAccountInfoSync":
          return {
            ok: true,
            result: {
              miniProgram: {
                appId: identity.appId,
                envVersion: "release",
                version: identity.appVersion,
              },
            },
          };
        case "wx.getAppAuthorizeSetting":
          return { ok: true, result: authorizeSetting() };
        case "wx.getSystemSetting":
          return { ok: true, result: systemSettingInformation() };
        case "wx.getStorageInfoSync":
          return storageInformation();
        case "wx.getBatteryInfoSync":
          return batteryInformation();
        case "wx.getWindowInfo": {
          const info = systemInformation();
          const safeArea = isRecord(info.safeArea) ? info.safeArea : {};
          return {
            ok: true,
            result: {
              pixelRatio: typeof info.pixelRatio === "number" ? info.pixelRatio : 1,
              screenWidth: typeof info.screenWidth === "number" ? info.screenWidth : 0,
              screenHeight: typeof info.screenHeight === "number" ? info.screenHeight : 0,
              windowWidth: typeof info.windowWidth === "number" ? info.windowWidth : 0,
              windowHeight: typeof info.windowHeight === "number" ? info.windowHeight : 0,
              statusBarHeight: typeof info.statusBarHeight === "number" ? info.statusBarHeight : 0,
              screenTop: typeof info.screenTop === "number" ? info.screenTop : 0,
              safeArea,
            },
          };
        }
        case "wx.getMenuButtonBoundingClientRect": {
          // The host measures the capsule once and passes the rectangle in; the
          // runtime never guesses a layout. Absent means the host has no capsule
          // (desktop simulator), so the API is unsupported rather than wrong.
          if (!options.menuButton) return failure("API_UNSUPPORTED", "The host has no menu button.");
          const rect: Record<string, number> = {};
          for (const field of ["width", "height", "top", "right", "bottom", "left"] as const) {
            const value = options.menuButton[field];
            if (typeof value !== "number" || !Number.isFinite(value)) {
              return failure("API_UNSUPPORTED", "The host has no menu button.");
            }
            rect[field] = value;
          }
          return { ok: true, result: rect };
        }
        case "qchat.fs":
          return fileSyncOperation(method, params);
        default:
          return failure("API_UNSUPPORTED");
      }
    },

    handleHostEvent(value) {
      if (!isRecord(value) || typeof value.event !== "string" || !isRecord(value.payload)) {
        return miniAppError("BRIDGE_INVALID_MESSAGE", "Unknown host event.");
      }
      const payload = value.payload;
      if (value.event === HOST_ACTION_SHEET_RESULT_EVENT) {
        const sheetId = readString(payload.id, 32);
        const tapIndex = readInteger(payload.tapIndex, -1, 5);
        if (sheetId === null || tapIndex === null) {
          return miniAppError("BRIDGE_INVALID_MESSAGE", "An action-sheet result needs an id and tapIndex.");
        }
        const requestId = sheets.get(sheetId);
        if (requestId === undefined) return miniAppError("BRIDGE_INVALID_MESSAGE", "No action sheet waits for this id.");
        sheets.delete(sheetId);
        answer(
          requestId,
          "wx.showActionSheet",
          tapIndex < 0 ? failure("API_CANCELLED", "The action sheet was dismissed.") : success({ tapIndex }),
        );
        return null;
      }
      if (value.event !== HOST_MODAL_RESULT_EVENT) {
        return miniAppError("BRIDGE_INVALID_MESSAGE", "Unknown host event.");
      }
      const modalId = readString(payload.id, 32);
      if (modalId === null || typeof payload.confirm !== "boolean") {
        return miniAppError("BRIDGE_INVALID_MESSAGE", "A modal result needs an id and confirm.");
      }
      const requestId = modals.get(modalId);
      if (requestId === undefined) return miniAppError("BRIDGE_INVALID_MESSAGE", "No modal waits for this id.");
      modals.delete(modalId);
      const result: Record<string, unknown> = { confirm: payload.confirm, cancel: payload.confirm === false };
      if (typeof payload.content === "string") result.content = payload.content.slice(0, 512);
      answer(requestId, "wx.showModal", success(result));
      return null;
    },

    pending() {
      return modals.size + sheets.size + tasks.size;
    },

    close() {
      for (const [modalId, requestId] of modals) {
        modals.delete(modalId);
        answer(requestId, "wx.showModal", failure("BRIDGE_PAGE_CLOSED"));
      }
      for (const [sheetId, requestId] of sheets) {
        sheets.delete(sheetId);
        answer(requestId, "wx.showActionSheet", failure("BRIDGE_PAGE_CLOSED"));
      }
      for (const [contextId, handle] of audioContexts) {
        audioContexts.delete(contextId);
        try {
          void Promise.resolve(handle.destroy()).catch(() => {});
        } catch {
          // A player that is already gone needs no destroy.
        }
      }
      for (const [taskId, entry] of tasks) {
        tasks.delete(taskId);
        entry.controller.abort();
        if (entry.connection) {
          try {
            entry.connection.close(1000, "page closed");
          } catch {
            // A connection that is already gone needs no close.
          }
        }
        if (entry.requestId !== undefined && entry.method !== undefined) {
          answer(entry.requestId, entry.method, failure("BRIDGE_PAGE_CLOSED"));
        }
      }
    },
  };
}
