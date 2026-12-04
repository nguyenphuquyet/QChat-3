import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  BatteryFull,
  Hammer,
  Info,
  Loader2,
  Moon,
  Play,
  RefreshCw,
  ScanEye,
  ShieldCheck,
  Signal,
  Smartphone,
  Square,
  Sun,
  Terminal,
  TriangleAlert,
  Waypoints,
  Wifi,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Permission, PermissionState, ResolvedTheme } from "@qchat/miniapp-contracts";
import { api } from "../lib/api";
import { runAction } from "../lib/feedback";
import { useStudio } from "../lib/store";
import { useI18n } from "../lib/useI18n";
import { cn, errorMessage } from "../lib/utils";
import { Spinner } from "./ui";

/** The simulator frame: the same iPhone 14-class screen the device preview uses. */
const DEVICE_WIDTH = 390;
const DEVICE_HEIGHT = 844;
const FRAME_PADDING = 3;
const FRAME_WIDTH = DEVICE_WIDTH + FRAME_PADDING * 2;
const FRAME_HEIGHT = DEVICE_HEIGHT + FRAME_PADDING * 2;

const MAX_LOGS = 200;
const MAX_PENDING = 120;
const DEFAULT_TOAST_MS = 2000;

type SimPhase = "idle" | "starting" | "running" | "stopped" | "error";
type LogLevel = "log" | "warn" | "error" | "info";

interface LogEntry {
  id: number;
  level: LogLevel;
  text: string;
}

interface PageInfo {
  pageId: string;
  route: string;
  css: string;
  theme: ResolvedTheme;
}

interface ToastState {
  text: string;
  icon: string;
}

interface LoadingState {
  title: string;
}

interface ModalState {
  id: string;
  title: string;
  content: string;
  showCancel: boolean;
  confirmText: string;
  cancelText: string;
}

interface SheetState {
  id: string;
  items: string[];
  alertText: string;
}

interface ApiCallView {
  id: string;
  method: string;
  params: Record<string, unknown>;
  durationMs: number;
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  permission?: string;
  at: number;
}

interface RenderView {
  pageId: string;
  route: string;
  kind: "render" | "patch";
  durationMs: number;
  nodes: number;
  ops: number;
  at: number;
}

interface RenderStatsView {
  renders: number;
  patches: number;
  lastRenderMs: number;
  totalRenderMs: number;
  lastPatchMs: number;
  totalPatchMs: number;
  lastNodes: number;
  lastOps: number;
}

interface InspectView {
  route: string | null;
  pageStack: string[];
  tree: unknown;
  data: Record<string, unknown>;
  stats: RenderStatsView;
  storage: Array<{ key: string; value: string }>;
  theme: ResolvedTheme;
}

type InspectTab = "tree" | "data" | "storage" | "api" | "render";

const MAX_API_LOG = 100;
const MAX_RENDER_LOG = 100;
const MAX_EVENT_LOG = 60;

const PERMISSION_STATES: readonly PermissionState[] = ["granted", "denied", "prompt", "revoked"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberField(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function themeOf(value: unknown): ResolvedTheme {
  return value === "dark" ? "dark" : "light";
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function permissionRecord(value: unknown): Record<string, PermissionState> {
  if (!isRecord(value)) return {};
  const record: Record<string, PermissionState> = {};
  for (const [key, state] of Object.entries(value)) {
    if (
      state === "granted" ||
      state === "denied" ||
      state === "prompt" ||
      state === "revoked" ||
      state === "unsupported"
    ) {
      record[key] = state;
    }
  }
  return record;
}

function StatusBar() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between px-7 pt-[13px] text-[12px] font-semibold text-white [mix-blend-mode:difference]">
      <span className="tracking-tight">9:41</span>
      <span className="flex items-center gap-1.5">
        <Signal size={12} strokeWidth={2.6} />
        <Wifi size={13} strokeWidth={2.4} />
        <BatteryFull size={16} strokeWidth={1.8} />
      </span>
    </div>
  );
}

function HomeIndicator() {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[7px] z-30 flex justify-center">
      <span className="h-[5px] w-[134px] rounded-full bg-white [mix-blend-mode:difference]" />
    </div>
  );
}

function PhoneShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="relative rounded-[44px] border border-white/[0.12] bg-studio-800 p-[3px]"
      data-keep-white
      data-keep-dark
    >
      <div className="relative overflow-hidden rounded-[41px] border border-black/50 bg-[#07090d]">
        <div className="absolute left-1/2 top-2 z-40 h-[24px] w-[96px] -translate-x-1/2 rounded-full bg-black">
          <span className="absolute right-3 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-studio-800" />
        </div>
        {children}
      </div>
    </div>
  );
}

function statusTone(phase: SimPhase): string {
  switch (phase) {
    case "running":
      return "bg-mint-400";
    case "starting":
      return "bg-amber-300";
    case "error":
      return "bg-rose-400";
    case "stopped":
      return "bg-studio-500";
    default:
      return "bg-studio-600";
  }
}

function statusLabelKey(phase: SimPhase): string {
  return `sim.status.${phase}`;
}

export function SimulatorPanel({ onClose }: { onClose: () => void }) {
  const project = useStudio((state) => state.project);
  const settings = useStudio((state) => state.settings);
  const lastBuildAt = useStudio((state) => state.lastBuildAt);
  const buildStatus = useStudio((state) => state.buildStatus);
  const buildProject = useStudio((state) => state.buildProject);
  const { t } = useI18n();

  const [phase, setPhase] = useState<SimPhase>("idle");
  const [errorText, setErrorText] = useState("");
  const [routes, setRoutes] = useState<string[]>([]);
  const [route, setRoute] = useState("");
  const [theme, setTheme] = useState<ResolvedTheme>("light");
  const [page, setPage] = useState<PageInfo | null>(null);
  const [permissions, setPermissions] = useState<Record<string, PermissionState>>({});
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [frameKey, setFrameKey] = useState(0);
  const [scale, setScale] = useState(0.68);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [loading, setLoading] = useState<LoadingState | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [inspect, setInspect] = useState<InspectView | null>(null);
  const [inspectTab, setInspectTab] = useState<InspectTab>("tree");
  const [apiLog, setApiLog] = useState<ApiCallView[]>([]);
  const [renderLog, setRenderLog] = useState<RenderView[]>([]);
  const [eventLog, setEventLog] = useState<Array<{ id: number; type: string; handler: string; at: number }>>([]);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const appIdRef = useRef("");
  const pageRef = useRef<PageInfo | null>(null);
  const currentPageIdRef = useRef<string | null>(null);
  const frameReadyRef = useRef(false);
  const pendingRef = useRef<string[]>([]);
  const logSeqRef = useRef(0);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const inspectTimerRef = useRef<number | undefined>(undefined);
  const eventSeqRef = useRef(0);
  const themeRef = useRef<ResolvedTheme>("light");
  const handleLineRef = useRef<(line: string) => void>(() => {});
  const onFrameReadyRef = useRef<() => void>(() => {});
  const startRef = useRef<() => Promise<void>>(async () => {});
  const tRef = useRef(t);

  tRef.current = t;
  themeRef.current = theme;

  const appendLog = useCallback((level: LogLevel, text: string) => {
    logSeqRef.current += 1;
    const entry: LogEntry = { id: logSeqRef.current, level, text };
    setLogs((previous) => [...previous.slice(-(MAX_LOGS - 1)), entry]);
  }, []);

  const postToFrame = useCallback((message: unknown) => {
    const frame = iframeRef.current;
    if (!frame?.contentWindow) return;
    frame.contentWindow.postMessage(message, "*");
  }, []);

  const send = useCallback((message: unknown) => {
    void api.sendSimulator(JSON.stringify(message)).catch((error: unknown) => {
      appendLog("error", errorMessage(error));
    });
  }, [appendLog]);

  /** Ask the sidecar for a snapshot, coalescing the bursts a tap produces. */
  const requestInspect = useCallback(() => {
    if (inspectTimerRef.current) window.clearTimeout(inspectTimerRef.current);
    inspectTimerRef.current = window.setTimeout(() => {
      inspectTimerRef.current = undefined;
      send({ kind: "inspect" });
    }, 120);
  }, [send]);

  const showToast = useCallback((next: ToastState, durationMs = DEFAULT_TOAST_MS) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(next);
    const delay = Math.min(Math.max(durationMs, 600), 10000);
    toastTimerRef.current = window.setTimeout(() => setToast(null), delay);
  }, []);

  const resetHostSurfaces = useCallback(() => {
    setToast(null);
    setLoading(null);
    setModal(null);
    setSheet(null);
  }, []);

  const start = useCallback(async () => {
    const current = useStudio.getState().project;
    if (!current?.mini) return;
    setPhase("starting");
    setErrorText("");
    setLogs([]);
    setInspect(null);
    setApiLog([]);
    setRenderLog([]);
    setEventLog([]);
    resetHostSurfaces();
    setPage(null);
    pageRef.current = null;
    appIdRef.current = "";
    currentPageIdRef.current = null;
    frameReadyRef.current = false;
    pendingRef.current = [];
    try {
      await api.stopSimulator();
      await api.startSimulator({
        project: current.path,
        node: useStudio.getState().settings.nodePath,
        theme: themeRef.current,
      });
    } catch (error) {
      setPhase("error");
      setErrorText(errorMessage(error));
    }
  }, [resetHostSurfaces]);

  startRef.current = start;

  const handleLine = useCallback(
    (line: string) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        return;
      }
      if (!isRecord(parsed) || typeof parsed.kind !== "string") return;

      switch (parsed.kind) {
        case "ready": {
          appIdRef.current = textOf(parsed.appId);
          const nextRoutes = stringList(parsed.routes);
          setRoutes(nextRoutes);
          const entry = textOf(parsed.entry);
          if (entry) setRoute(entry);
          setTheme(themeOf(parsed.theme));
          setPermissions(permissionRecord(parsed.permissions));
          setPhase("running");
          setErrorText("");
          return;
        }
        case "page": {
          const pageId = textOf(parsed.pageId);
          const nextRoute = textOf(parsed.route);
          if (!pageId || !nextRoute) return;
          const info: PageInfo = {
            pageId,
            route: nextRoute,
            css: textOf(parsed.css),
            theme: themeOf(parsed.theme),
          };
          pageRef.current = info;
          setPage(info);
          setRoute(nextRoute);
          if (pageId !== currentPageIdRef.current) {
            currentPageIdRef.current = pageId;
            frameReadyRef.current = false;
            pendingRef.current = [];
            setFrameKey((value) => value + 1);
          }
          return;
        }
        case "view": {
          if (parsed.pageId !== currentPageIdRef.current) return;
          const message = textOf(parsed.message);
          if (!message) return;
          if (!frameReadyRef.current) {
            if (pendingRef.current.length < MAX_PENDING) pendingRef.current.push(message);
            return;
          }
          postToFrame({ type: "qchat:receive", message });
          return;
        }
        case "log": {
          const level = parsed.level;
          appendLog(
            level === "warn" || level === "error" ? level : "log",
            textOf(parsed.text),
          );
          return;
        }
        case "host-event": {
          const event = textOf(parsed.event);
          const payload = isRecord(parsed.payload) ? parsed.payload : {};
          if (event === "host.toast") {
            if (payload.visible === false) {
              if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
              toastTimerRef.current = undefined;
              setToast(null);
              return;
            }
            const title = textOf(payload.title);
            if (title) {
              const duration = typeof payload.duration === "number" ? payload.duration : DEFAULT_TOAST_MS;
              showToast({ text: title, icon: textOf(payload.icon) }, duration);
            }
            return;
          }
          if (event === "host.loading") {
            setLoading(payload.visible === true ? { title: textOf(payload.title) } : null);
            return;
          }
          if (event === "host.modal") {
            const id = textOf(payload.id);
            if (!id) return;
            setModal({
              id,
              title: textOf(payload.title),
              content: textOf(payload.content),
              showCancel: payload.showCancel !== false,
              confirmText: textOf(payload.confirmText) || "OK",
              cancelText: textOf(payload.cancelText) || tRef.current("common.cancel"),
            });
            return;
          }
          if (event === "host.actionSheet") {
            const id = textOf(payload.id);
            if (!id) return;
            setSheet({
              id,
              items: stringList(payload.itemList),
              alertText: textOf(payload.alertText),
            });
            return;
          }
          appendLog("info", event);
          return;
        }
        case "permissions": {
          setPermissions(permissionRecord(parsed.permissions));
          return;
        }
        case "state": {
          const nextRoute = textOf(parsed.route);
          if (nextRoute) setRoute(nextRoute);
          setTheme(themeOf(parsed.theme));
          requestInspect();
          return;
        }
        case "event": {
          const event = isRecord(parsed.event) ? parsed.event : {};
          eventSeqRef.current += 1;
          const entry = {
            id: eventSeqRef.current,
            type: textOf(event.type) || "event",
            handler: textOf(event.handler),
            at: Date.now(),
          };
          setEventLog((previous) => [...previous.slice(-(MAX_EVENT_LOG - 1)), entry]);
          requestInspect();
          return;
        }
        case "api": {
          if (!isRecord(parsed.sample)) return;
          const sample = parsed.sample;
          const entry: ApiCallView = {
            id: textOf(sample.id),
            method: textOf(sample.method),
            params: isRecord(sample.params) ? sample.params : {},
            durationMs: typeof sample.durationMs === "number" ? sample.durationMs : 0,
            ok: sample.ok === true,
            at: typeof sample.at === "number" ? sample.at : Date.now(),
          };
          if (typeof sample.errorCode === "string") entry.errorCode = sample.errorCode;
          if (typeof sample.errorMessage === "string") entry.errorMessage = sample.errorMessage;
          if (typeof sample.permission === "string") entry.permission = sample.permission;
          setApiLog((previous) => [...previous.slice(-(MAX_API_LOG - 1)), entry]);
          requestInspect();
          return;
        }
        case "render": {
          if (!isRecord(parsed.sample)) return;
          const sample = parsed.sample;
          const entry: RenderView = {
            pageId: textOf(sample.pageId),
            route: textOf(sample.route),
            kind: sample.kind === "patch" ? "patch" : "render",
            durationMs: typeof sample.durationMs === "number" ? sample.durationMs : 0,
            nodes: typeof sample.nodes === "number" ? sample.nodes : 0,
            ops: typeof sample.ops === "number" ? sample.ops : 0,
            at: typeof sample.at === "number" ? sample.at : Date.now(),
          };
          setRenderLog((previous) => [...previous.slice(-(MAX_RENDER_LOG - 1)), entry]);
          return;
        }
        case "inspect": {
          const stats = isRecord(parsed.stats) ? parsed.stats : {};
          const storage = Array.isArray(parsed.storage)
            ? parsed.storage
                .filter(isRecord)
                .map((entry) => ({ key: textOf(entry.key), value: textOf(entry.value) }))
            : [];
          setInspect({
            route: typeof parsed.route === "string" ? parsed.route : null,
            pageStack: stringList(parsed.pageStack),
            tree: parsed.tree ?? null,
            data: isRecord(parsed.data) ? parsed.data : {},
            stats: {
              renders: numberField(stats.renders),
              patches: numberField(stats.patches),
              lastRenderMs: numberField(stats.lastRenderMs),
              totalRenderMs: numberField(stats.totalRenderMs),
              lastPatchMs: numberField(stats.lastPatchMs),
              totalPatchMs: numberField(stats.totalPatchMs),
              lastNodes: numberField(stats.lastNodes),
              lastOps: numberField(stats.lastOps),
            },
            storage,
            theme: themeOf(parsed.theme),
          });
          return;
        }
        case "error": {
          const message = textOf(parsed.message) || "The simulator reported an error.";
          appendLog("error", message);
          setErrorText(message);
          return;
        }
        case "exit": {
          const code = typeof parsed.code === "number" ? parsed.code : -1;
          setPhase((current) => (current === "stopped" ? current : code === 0 ? "stopped" : "error"));
          if (code !== 0) appendLog("error", tRef.current("sim.crashed", { code }));
          return;
        }
        default:
          return;
      }
    },
    [appendLog, postToFrame, requestInspect, showToast],
  );

  handleLineRef.current = handleLine;

  const onFrameReady = useCallback(() => {
    const info = pageRef.current;
    const appId = appIdRef.current;
    if (!info || !appId) return;
    frameReadyRef.current = true;
    postToFrame({
      type: "qchat:start",
      binding: { appId, sessionId: "simulator", pageId: info.pageId },
      css: info.css,
      theme: info.theme,
    });
    const queued = pendingRef.current;
    pendingRef.current = [];
    for (const message of queued) postToFrame({ type: "qchat:receive", message });
  }, [postToFrame]);

  onFrameReadyRef.current = onFrameReady;

  // Tauri events: one JSON object per stdout/stderr line.
  useEffect(() => {
    if (!api.isDesktop()) return;
    let disposed = false;
    const disposers: UnlistenFn[] = [];
    void (async () => {
      try {
        const unlistenMessage = await listen<string>("simulator-message", (event) => {
          handleLineRef.current(event.payload);
        });
        const unlistenStderr = await listen<string>("simulator-stderr", (event) => {
          const text = event.payload.trim();
          if (text) appendLog("error", text);
        });
        const unlistenExit = await listen<number>("simulator-exit", (event) => {
          const code = event.payload;
          setPhase((current) => (current === "stopped" ? current : code === 0 ? "stopped" : "error"));
          if (code !== 0) appendLog("error", tRef.current("sim.crashed", { code }));
        });
        if (disposed) {
          unlistenMessage();
          unlistenStderr();
          unlistenExit();
          return;
        }
        disposers.push(unlistenMessage, unlistenStderr, unlistenExit);
      } catch {
        // Events are unavailable outside a packaged/dev Tauri shell.
      }
    })();
    return () => {
      disposed = true;
      for (const dispose of disposers) dispose();
    };
  }, [appendLog]);

  // Iframe messages: view events go to the sidecar; the iframe never talks to it.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data: unknown = event.data;
      if (!isRecord(data) || typeof data.type !== "string") return;
      if (data.type === "qchat:iframe-ready") {
        onFrameReadyRef.current();
        return;
      }
      if (data.type === "qchat:view" && typeof data.message === "string") {
        if (currentPageIdRef.current === null) return;
        void api
          .sendSimulator(JSON.stringify({ kind: "view", message: data.message }))
          .catch((error: unknown) => appendLog("error", errorMessage(error)));
        return;
      }
      if (data.type === "qchat:error" && typeof data.error === "string") {
        appendLog("error", data.error);
        return;
      }
      if (data.type === "qchat:started" && typeof data.result === "string") {
        try {
          const result: unknown = JSON.parse(data.result);
          if (isRecord(result) && result.ok === false && isRecord(result.error)) {
            appendLog("error", textOf(result.error.message) || "The view did not start.");
          }
        } catch {
          // A non-JSON result is ignored; the view reports its own errors.
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [appendLog]);

  // Auto-start after a build, and restart when the project changes.
  useEffect(() => {
    if (!project?.mini || !api.isDesktop()) {
      setPhase("idle");
      return;
    }
    if (lastBuildAt === null) return;
    const timer = window.setTimeout(() => void startRef.current(), 150);
    return () => window.clearTimeout(timer);
  }, [project?.path, project?.mini, lastBuildAt]);

  // One simulator process per panel; leaving the panel stops it.
  useEffect(() => {
    return () => {
      if (api.isDesktop()) void api.stopSimulator();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (inspectTimerRef.current) window.clearTimeout(inspectTimerRef.current);
    };
  }, []);

  // Fit the 390 × 844 stage into whatever width the panel has.
  useEffect(() => {
    const element = shellRef.current;
    if (!element) return;
    const update = () => {
      const width = element.clientWidth;
      if (!width) return;
      setScale(Math.min(1, Math.max(0.32, (width - 4) / FRAME_WIDTH)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const navigate = (nextRoute: string) => {
    if (!nextRoute || nextRoute === route) return;
    setRoute(nextRoute);
    send({ kind: "navigate", route: nextRoute });
  };

  const changeTheme = (next: ResolvedTheme) => {
    setTheme(next);
    postToFrame({ type: "qchat:theme", theme: next });
    if (phase === "running") send({ kind: "theme", theme: next });
  };

  const changePermission = (permission: Permission, state: PermissionState) => {
    setPermissions((previous) => ({ ...previous, [permission]: state }));
    send({ kind: "permission", permission, state });
  };

  const answerModal = (confirm: boolean) => {
    if (!modal) return;
    send({ kind: "host-event", event: "host.modalResult", payload: { id: modal.id, confirm } });
    setModal(null);
  };

  const answerSheet = (tapIndex: number) => {
    if (!sheet) return;
    send({ kind: "host-event", event: "host.actionSheetResult", payload: { id: sheet.id, tapIndex } });
    setSheet(null);
  };

  if (!project?.mini) {
    return (
      <aside className="flex h-full min-h-0 flex-col bg-studio-950/45">
        <PanelHeader onClose={onClose} title={t("sim.title")} />
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded border border-white/10 bg-white/[0.04] text-studio-500">
            <Smartphone size={22} />
          </div>
          <div className="text-[11px] font-medium text-studio-300">{t("sim.noProject")}</div>
        </div>
      </aside>
    );
  }

  const desktop = api.isDesktop();
  const busy = phase === "starting";
  const built = lastBuildAt !== null;
  const permissionKeys = Object.keys(permissions);

  return (
    <aside className="flex h-full min-h-0 flex-col bg-studio-950/45">
      <PanelHeader onClose={onClose} title={t("sim.title")} />

      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[8.5px] font-semibold tracking-[0.16em] text-studio-500">
            <span className={cn("h-1.5 w-1.5 rounded-full", statusTone(phase))} />
            {t(statusLabelKey(phase))}
          </span>
          <div className="flex items-center gap-1">
            <button
              className="icon-btn h-6 w-6"
              title={theme === "dark" ? t("title.switchToLight") : t("title.switchToDark")}
              onClick={() => changeTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={12} /> : <Moon size={12} />}
            </button>
            <button
              className="icon-btn h-6 w-6"
              title={t("sim.restart")}
              onClick={() => void start()}
              disabled={busy}
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            </button>
            <button
              className="icon-btn h-6 w-6"
              title={t("sim.stop")}
              onClick={() => {
                setPhase("stopped");
                void api.stopSimulator();
              }}
              disabled={!desktop || phase === "idle" || phase === "stopped"}
            >
              <Square size={11} />
            </button>
          </div>
        </div>

        <div ref={shellRef} className="w-full">
          <div
            className="relative mx-auto"
            style={{ width: FRAME_WIDTH * scale, height: FRAME_HEIGHT * scale }}
          >
            <div
              className="absolute left-0 top-0"
              style={{
                width: FRAME_WIDTH,
                height: FRAME_HEIGHT,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            >
              <PhoneShell>
                <div
                  style={{ width: DEVICE_WIDTH, height: DEVICE_HEIGHT }}
                  className={cn("relative", theme === "dark" ? "bg-[#111318]" : "bg-white")}
                >
                  <iframe
                    key={frameKey}
                    ref={iframeRef}
                    src="/simulator/index.html"
                    title="QChat Simulator"
                    sandbox="allow-scripts allow-same-origin"
                    className="absolute inset-0 h-full w-full border-0"
                  />
                  <StatusBar />
                  <HomeIndicator />

                  {!desktop ? (
                    <Overlay theme={theme}>
                      <TriangleAlert size={22} className="text-rose-400" />
                      <div className="text-[12px] font-semibold text-studio-200">
                        {t("preview.needsDesktop")}
                      </div>
                    </Overlay>
                  ) : null}

                  {desktop && phase === "idle" ? (
                    <Overlay theme={theme}>
                      <Smartphone size={22} className="text-studio-500" />
                      <div className="text-[11px] font-medium text-studio-300">
                        {t("sim.buildFirst")}
                      </div>
                      <button
                        className="mt-1 flex items-center gap-1 rounded bg-accent-500 px-3 py-1.5 text-[10px] font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
                        onClick={() =>
                          void runAction(() => buildProject(), t("common.packageBuilt"))
                        }
                        disabled={buildStatus === "running"}
                      >
                        {buildStatus === "running" ? (
                          <Loader2 size={10} className="animate-spin" />
                        ) : (
                          <Hammer size={10} />
                        )}
                        {t("common.build")}
                      </button>
                    </Overlay>
                  ) : null}

                  {desktop && phase === "error" && !page ? (
                    <Overlay theme={theme}>
                      <TriangleAlert size={22} className="text-rose-400" />
                      <div className="text-[12px] font-semibold text-studio-200">
                        {t("sim.status.error")}
                      </div>
                      <div className="max-h-[200px] overflow-auto whitespace-pre-wrap break-words text-[9.5px] leading-4 text-studio-500">
                        {errorText}
                      </div>
                      <button
                        className="mt-1 rounded border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[10px] text-white/80"
                        onClick={() => void start()}
                      >
                        {t("sim.restart")}
                      </button>
                    </Overlay>
                  ) : null}

                  {desktop && phase === "starting" && !page ? (
                    <Overlay theme={theme}>
                      <Loader2 size={22} className="animate-spin text-accent-300" />
                      <span className="text-[11px] text-studio-300">{t("sim.status.starting")}</span>
                    </Overlay>
                  ) : null}

                  {loading ? (
                    <Overlay theme={theme}>
                      <Loader2 size={22} className="animate-spin text-accent-300" />
                      {loading.title ? (
                        <span className="text-[11px] text-studio-300">{loading.title}</span>
                      ) : null}
                    </Overlay>
                  ) : null}

                  {toast ? (
                    <div className="pointer-events-none absolute inset-x-0 bottom-[54px] z-40 flex justify-center px-6">
                      <div className="max-w-[280px] rounded bg-black/75 px-3 py-2 text-center text-[11px] leading-4 text-white shadow-lg">
                        {toast.text}
                      </div>
                    </div>
                  ) : null}

                  {modal ? (
                    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 px-6">
                      <div className="w-full max-w-[280px] rounded-xl bg-white p-4 text-[#111] shadow-2xl">
                        {modal.title ? (
                          <div className="text-[13px] font-semibold">{modal.title}</div>
                        ) : null}
                        {modal.content ? (
                          <div className="mt-1.5 whitespace-pre-wrap break-words text-[11px] leading-4 text-[#555]">
                            {modal.content}
                          </div>
                        ) : null}
                        <div className="mt-3 flex gap-2">
                          {modal.showCancel ? (
                            <button
                              className="flex-1 rounded border border-black/10 py-1.5 text-[11px] text-[#555]"
                              onClick={() => answerModal(false)}
                            >
                              {modal.cancelText}
                            </button>
                          ) : null}
                          <button
                            className="flex-1 rounded bg-[#1a7f5a] py-1.5 text-[11px] font-semibold text-white"
                            onClick={() => answerModal(true)}
                          >
                            {modal.confirmText}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {sheet ? (
                    <div
                      className="absolute inset-0 z-50 flex flex-col justify-end bg-black/40"
                      onClick={() => answerSheet(-1)}
                    >
                      <div
                        className="rounded-t-xl bg-white p-2 text-[#111]"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {sheet.alertText ? (
                          <div className="px-2 py-2 text-center text-[10px] text-[#777]">
                            {sheet.alertText}
                          </div>
                        ) : null}
                        {sheet.items.map((item, index) => (
                          <button
                            key={`${item}-${index}`}
                            className="w-full border-b border-black/[0.06] py-2 text-[12px] last:border-0"
                            onClick={() => answerSheet(index)}
                          >
                            {item}
                          </button>
                        ))}
                        <button
                          className="mt-1 w-full rounded bg-[#f2f2f2] py-2 text-[12px] text-[#555]"
                          onClick={() => answerSheet(-1)}
                        >
                          {t("common.cancel")}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </PhoneShell>
            </div>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5">
          <label className="sr-only" htmlFor="sim-route">
            {t("sim.route")}
          </label>
          <select
            id="sim-route"
            className="field h-6 min-w-0 flex-1 text-[9.5px]"
            value={route}
            onChange={(event) => navigate(event.target.value)}
            disabled={routes.length === 0 || phase !== "running"}
          >
            {routes.length === 0 ? <option value="">{t("sim.route")}</option> : null}
            {routes.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
          <span className="chip shrink-0 text-[8.5px]">{page ? page.pageId : "—"}</span>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[8.5px] text-studio-600">
            {errorText ? (
              <span className="text-rose-300/80">{errorText}</span>
            ) : (
              t("sim.subtitle")
            )}
          </span>
          {!built && phase !== "idle" ? (
            <span className="shrink-0 text-[8.5px] text-amber-300/80">{t("sim.buildFirst")}</span>
          ) : null}
        </div>

        <div className="mt-3 flex gap-1.5">
          <button
            className="flex h-7 flex-1 items-center justify-center gap-1 rounded bg-accent-500 text-[8.5px] font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
            onClick={() => void runAction(() => buildProject(), t("common.packageBuilt"))}
            disabled={buildStatus === "running"}
          >
            {buildStatus === "running" ? (
              <Loader2 size={9} className="animate-spin" />
            ) : (
              <Hammer size={9} />
            )}
            {t("common.build")}
          </button>
          <button
            className="flex h-7 items-center justify-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2 text-[8.5px] font-semibold text-white/70 disabled:opacity-50"
            onClick={() => void start()}
            disabled={!desktop || busy}
          >
            {busy ? <Loader2 size={8} className="animate-spin" /> : <Play size={8} />}
            {phase === "running" ? t("sim.restart") : t("sim.start")}
          </button>
        </div>

        <div className="mt-3">
          <button
            className="flex w-full items-center justify-between rounded border border-white/[0.06] bg-white/[0.02] px-2 py-1.5 text-[8.5px] text-studio-400"
            onClick={() => setConsoleOpen((open) => !open)}
          >
            <span className="flex items-center gap-1.5">
              <Terminal size={10} />
              {t("sim.console")}
              <span className="font-mono text-studio-600">{logs.length}</span>
            </span>
            <span className="text-studio-600">{consoleOpen ? "−" : "+"}</span>
          </button>
          {consoleOpen ? (
            <div className="mt-1 rounded border border-white/[0.06] bg-black/30 p-2">
              <div className="mb-1 flex items-center justify-end">
                <button
                  className="text-[8px] text-studio-500 hover:text-studio-300"
                  onClick={() => setLogs([])}
                >
                  {t("sim.clear")}
                </button>
              </div>
              {logs.length === 0 ? (
                <div className="py-1 text-center text-[8.5px] text-studio-600">
                  {t("sim.emptyConsole")}
                </div>
              ) : (
                <div className="max-h-[150px] space-y-0.5 overflow-auto font-mono text-[8.5px] leading-3.5">
                  {logs.slice(-60).map((entry) => (
                    <div
                      key={entry.id}
                      className={cn(
                        "break-words",
                        entry.level === "error" && "text-rose-300",
                        entry.level === "warn" && "text-amber-300",
                        entry.level === "info" && "text-sky-300",
                        entry.level === "log" && "text-studio-400",
                      )}
                    >
                      <span className="text-studio-600">{entry.level}</span> {entry.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="mt-3 rounded border border-white/[0.07] bg-white/[0.02] p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-studio-500">
              <ShieldCheck size={11} /> {t("sim.permissions")}
            </span>
            <span className="text-[8px] text-studio-600">{permissionKeys.length}</span>
          </div>
          {permissionKeys.length === 0 ? (
            <div className="mt-2 text-[9px] text-studio-600">{t("sim.noPermissions")}</div>
          ) : (
            <div className="mt-2 space-y-1.5">
              {permissionKeys.map((key) => {
                const permission = key as Permission;
                const current = permissions[key] ?? "prompt";
                return (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[9px] text-studio-300">
                        {t(`perms.${permission}`, undefined, permission)}
                      </div>
                      <div className="truncate font-mono text-[8px] text-studio-600">{permission}</div>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      {PERMISSION_STATES.map((state) => (
                        <button
                          key={state}
                          className={cn(
                            "rounded border px-1.5 py-0.5 text-[7.5px] transition",
                            current === state
                              ? state === "granted"
                                ? "border-mint-400/40 bg-mint-400/10 text-mint-300"
                                : state === "denied" || state === "revoked"
                                  ? "border-rose-400/40 bg-rose-400/10 text-rose-300"
                                  : "border-amber-300/40 bg-amber-300/10 text-amber-200"
                              : "border-white/[0.06] text-studio-600 hover:text-studio-400",
                          )}
                          onClick={() => changePermission(permission, state)}
                          title={t(`sim.permission.${state}`)}
                        >
                          {t(`sim.permission.${state}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <Inspector
          inspect={inspect}
          tab={inspectTab}
          onTab={setInspectTab}
          apiLog={apiLog}
          renderLog={renderLog}
          eventLog={eventLog}
          onRefresh={() => send({ kind: "inspect" })}
          onGrant={(permission) => changePermission(permission as Permission, "granted")}
        />

        <div className="mt-3 flex items-start gap-2 rounded border border-white/[0.06] bg-white/[0.02] p-2.5 text-[9px] leading-4 text-studio-500">
          <Info size={11} className="mt-0.5 shrink-0" />
          {t("sim.simulatorOnly")}
        </div>
      </div>

      <div className="flex h-7 shrink-0 items-center justify-between border-t border-white/[0.05] px-3 text-[8.5px] text-studio-600">
        <span className="truncate">
          {page ? `${page.route} · ${page.pageId}` : t("sim.status.idle")}
        </span>
        <span className="flex items-center gap-1">
          <span className={cn("h-1 w-1 rounded-full", statusTone(phase))} />
          {t(statusLabelKey(phase))}
        </span>
      </div>
    </aside>
  );
}

function Inspector({
  inspect,
  tab,
  onTab,
  apiLog,
  renderLog,
  eventLog,
  onRefresh,
  onGrant,
}: {
  inspect: InspectView | null;
  tab: InspectTab;
  onTab: (tab: InspectTab) => void;
  apiLog: ApiCallView[];
  renderLog: RenderView[];
  eventLog: Array<{ id: number; type: string; handler: string; at: number }>;
  onRefresh: () => void;
  onGrant: (permission: string) => void;
}) {
  const { t } = useI18n();
  const tabs: InspectTab[] = ["tree", "data", "storage", "api", "render"];
  const treeJson = inspect ? JSON.stringify(inspect.tree, null, 2) : "";
  const dataJson = inspect ? JSON.stringify(inspect.data, null, 2) : "";

  return (
    <div className="mt-3 rounded border border-white/[0.07] bg-white/[0.02]">
      <div className="flex items-center justify-between border-b border-white/[0.05] px-2 py-1.5">
        <span className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-studio-500">
          <ScanEye size={11} /> {t("sim.inspector")}
        </span>
        <div className="flex items-center gap-1">
          {inspect?.route ? (
            <span className="max-w-[130px] truncate font-mono text-[8px] text-studio-600">{inspect.route}</span>
          ) : null}
          <button className="icon-btn h-5 w-5" title={t("sim.inspect.refresh")} onClick={onRefresh}>
            <RefreshCw size={10} />
          </button>
        </div>
      </div>

      <div className="flex gap-0.5 px-1.5 pt-1.5">
        {tabs.map((entry) => (
          <button
            key={entry}
            className={cn(
              "flex items-center gap-1 rounded px-1.5 py-1 text-[8px] font-medium transition",
              tab === entry
                ? "bg-accent-500/15 text-accent-200"
                : "text-studio-600 hover:text-studio-300",
            )}
            onClick={() => onTab(entry)}
          >
            {t(`sim.inspect.${entry}`)}
            {entry === "api" && apiLog.length > 0 ? (
              <span className="font-mono text-[7px] text-studio-500">{apiLog.length}</span>
            ) : null}
            {entry === "render" && renderLog.length > 0 ? (
              <span className="font-mono text-[7px] text-studio-500">{renderLog.length}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="p-2">
        {tab === "tree" ? (
          treeJson ? (
            <pre className="max-h-[220px] overflow-auto rounded bg-black/30 p-2 font-mono text-[8px] leading-3.5 text-studio-300">
              {treeJson}
            </pre>
          ) : (
            <Empty text={t("sim.inspect.empty")} />
          )
        ) : null}

        {tab === "data" ? (
          dataJson && dataJson !== "{}" ? (
            <pre className="max-h-[220px] overflow-auto rounded bg-black/30 p-2 font-mono text-[8px] leading-3.5 text-studio-300">
              {dataJson}
            </pre>
          ) : (
            <Empty text={t("sim.inspect.empty")} />
          )
        ) : null}

        {tab === "storage" ? (
          inspect && inspect.storage.length > 0 ? (
            <div className="max-h-[220px] space-y-1 overflow-auto">
              {inspect.storage.map((entry) => (
                <div key={entry.key} className="rounded bg-black/25 px-2 py-1">
                  <div className="truncate font-mono text-[8px] text-accent-200/80">{entry.key}</div>
                  <pre className="mt-0.5 max-h-[70px] overflow-auto whitespace-pre-wrap break-words font-mono text-[8px] leading-3.5 text-studio-400">
                    {prettyValue(entry.value)}
                  </pre>
                </div>
              ))}
            </div>
          ) : (
            <Empty text={t("sim.inspect.empty")} />
          )
        ) : null}

        {tab === "api" ? (
          apiLog.length > 0 ? (
            <div className="max-h-[220px] space-y-0.5 overflow-auto font-mono text-[8px] leading-3.5">
              {[...apiLog].reverse().map((entry) => (
                <div key={`${entry.id}-${entry.at}`} className="rounded px-1.5 py-0.5 hover:bg-white/[0.03]">
                  <div className="flex items-center gap-1.5">
                    <span className={entry.ok ? "text-mint-300" : "text-rose-300"}>{entry.ok ? "ok" : "err"}</span>
                    <span className="min-w-0 flex-1 truncate text-studio-300">{entry.method}</span>
                    <span className="shrink-0 text-studio-600">{entry.durationMs.toFixed(1)}ms</span>
                  </div>
                  {entry.errorMessage ? (
                    <div className="break-words pl-4 text-rose-300/70">
                      {entry.errorCode} {entry.errorMessage}
                    </div>
                  ) : null}
                  {entry.permission ? (
                    <div className="mt-0.5 flex items-center gap-1 pl-4">
                      <span className="text-amber-200/80">
                        {t("sim.inspect.permissionDenied", { permission: entry.permission })}
                      </span>
                      <button
                        className="rounded border border-mint-400/40 px-1 py-0.5 text-[7px] text-mint-300 hover:bg-mint-400/10"
                        onClick={() => onGrant(entry.permission!)}
                      >
                        {t("sim.inspect.grant")}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <Empty text={t("sim.inspect.empty")} />
          )
        ) : null}

        {tab === "render" ? (
          <div>
            <div className="grid grid-cols-3 gap-1">
              <Stat label={t("sim.inspect.renders")} value={inspect ? String(inspect.stats.renders) : "—"} />
              <Stat label={t("sim.inspect.patches")} value={inspect ? String(inspect.stats.patches) : "—"} />
              <Stat label={t("sim.inspect.nodes")} value={inspect ? String(inspect.stats.lastNodes) : "—"} />
              <Stat
                label={t("sim.inspect.lastRender")}
                value={inspect ? `${inspect.stats.lastRenderMs.toFixed(1)}ms` : "—"}
              />
              <Stat
                label={t("sim.inspect.lastPatch")}
                value={inspect ? `${inspect.stats.lastPatchMs.toFixed(1)}ms` : "—"}
              />
              <Stat label={t("sim.inspect.ops")} value={inspect ? String(inspect.stats.lastOps) : "—"} />
            </div>
            {renderLog.length > 0 ? (
              <div className="mt-1.5 max-h-[120px] space-y-0.5 overflow-auto font-mono text-[8px] leading-3.5">
                {[...renderLog].reverse().map((entry) => (
                  <div key={`${entry.at}-${entry.kind}`} className="flex items-center gap-1.5 px-1">
                    <span className={entry.kind === "render" ? "text-sky-300" : "text-studio-500"}>
                      {entry.kind}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-studio-400">{entry.route}</span>
                    <span className="text-studio-600">{entry.durationMs.toFixed(1)}ms</span>
                    <span className="text-studio-600">
                      {entry.kind === "patch" ? `${entry.ops} ops` : `${entry.nodes} nodes`}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="mt-1.5 flex items-center gap-1 text-[8px] text-studio-600">
              <Waypoints size={9} /> {t("sim.inspect.events", { count: eventLog.length })}
              {eventLog.length > 0 ? (
                <span className="truncate font-mono">
                  {eventLog.slice(-3).map((entry) => entry.type).join(" · ")}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-black/25 px-1.5 py-1">
      <div className="truncate text-[7px] uppercase tracking-[0.08em] text-studio-600">{label}</div>
      <div className="font-mono text-[9px] text-studio-300">{value}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="py-2 text-center text-[8.5px] text-studio-600">{text}</div>;
}

function prettyValue(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function PanelHeader({ title, onClose }: { title: string; onClose: () => void }) {  const { t } = useI18n();
  return (
    <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.05] px-3">
      <div className="flex items-center gap-2">
        <Smartphone size={13} className="text-studio-400" />
        <span className="text-[10px] font-semibold tracking-[0.14em] text-studio-400">{title}</span>
        <span className="chip text-[8.5px]">QChat 1.0</span>
      </div>
      <button className="icon-btn h-6 w-6" onClick={onClose} title={t("preview.close")}>
        <X size={13} />
      </button>
    </div>
  );
}

function Overlay({ theme, children }: { theme: ResolvedTheme; children: React.ReactNode }) {
  return (
    <div
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 px-7 text-center"
      style={{ background: theme === "dark" ? "#111318" : "#ffffff" }}
    >
      {children}
    </div>
  );
}
