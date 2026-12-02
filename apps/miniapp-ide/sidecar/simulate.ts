/**
 * Desktop simulator sidecar for QChat Mini App Studio.
 *
 * The simulator is a real run of the real runtimes, split the same way the
 * device splits them:
 *
 * - this Node process hosts the Service Runtime (`@qchat/miniapp-service-runtime`
 *   on the Node `vm` engine) and the WXML compiler;
 * - the Studio iframe hosts the View Runtime (`@qchat/miniapp-view-web`) and
 *   draws the tree with a real DOM.
 *
 * The two sides speak the same bridge envelopes the Android and iOS hosts use.
 * The sidecar never touches the iframe directly: it prints JSON lines on stdout
 * and reads JSON lines on stdin, and Rust relays both directions.
 *
 * It is labelled **Simulator** everywhere in the Studio UI. It is not device
 * evidence: WebView quirks, the OS keyboard, safe areas and the real network
 * policy are out of scope (ADR 037 §5).
 *
 * Protocol
 * --------
 * stdout (one JSON object per line):
 *   { kind: "ready", appId, version, routes, entry, theme, permissions }
 *   { kind: "page", pageId, route, css, theme }          // before the first render
 *   { kind: "view", pageId, message }                    // a bridge envelope string
 *   { kind: "log", level, text }                         // package console
 *   { kind: "host-event", event, payload }               // toast / modal / loading
 *   { kind: "state", route, pageStack, data, theme }     // after a launch/event
 *   { kind: "event", event }                             // one view event (bridge log)
 *   { kind: "api", sample }                              // one API call (inspector)
 *   { kind: "render", sample }                           // one render or patch
 *   { kind: "inspect", tree, data, stats, storage, ... } // inspector snapshot
 *   { kind: "permissions", permissions }
 *   { kind: "error", message }
 *   { kind: "exit", code }
 *
 * stdin (one JSON object per line):
 *   { kind: "view", message }                            // envelope from the iframe
 *   { kind: "host-event", event, payload }               // a modal/action-sheet result
 *   { kind: "navigate", route, query? }
 *   { kind: "theme", theme }
 *   { kind: "permission", permission, state }
 *   { kind: "inspect" }                                  // ask for a snapshot
 *   { kind: "stop" }
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import {
  BRIDGE_VERSION,
  IMPLICIT_PERMISSIONS,
  PERMISSIONS,
  VIEW_COMMAND_REPLY_HANDLER,
  isAppId,
  isRecord,
  parseBridgeMessage,
  type BridgeBinding,
  type Permission,
  type PermissionState,
  type RenderNode,
  type RenderOp,
  type ResolvedTheme,
  type ViewCommand,
  type ViewCommandReply,
  type ViewEvent,
} from "@qchat/miniapp-contracts";
import {
  SampleError,
  createSampleHost,
  loadInstalledPackage,
  type ApiCallSample,
  type HostView,
  type RenderSample,
  type RenderStats,
  type SampleHost,
} from "@qchat/miniapp-test-harness";

const SESSION_ID = "simulator";
const MAX_CONSOLE_BYTES = 4096;

/** The same structural surface `@qchat/miniapp-service-runtime` expects. */
interface FileStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
  clear(): void;
  entries(): ReadonlyArray<readonly [string, string]>;
}

/** Per-app storage that survives a simulator restart, kept inside the project. */
class JsonFileStorage implements FileStorage {
  private readonly map = new Map<string, string>();
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
    try {
      const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (isRecord(raw)) {
        for (const [key, value] of Object.entries(raw)) {
          if (typeof value === "string") this.map.set(key, value);
        }
      }
    } catch {
      // First run, or a corrupt file: start empty instead of failing to open.
    }
  }

  read(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.map.set(key, value);
    this.flush();
  }

  remove(key: string): void {
    this.map.delete(key);
    this.flush();
  }

  clear(): void {
    this.map.clear();
    this.flush();
  }

  entries(): ReadonlyArray<readonly [string, string]> {
    return [...this.map.entries()];
  }

  private flush(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(Object.fromEntries(this.map), null, 2)}\n`, "utf8");
  }
}

export interface SimulatorInput {
  project: string;
  /** Defaults to `<project>/.qchat/build`. */
  out?: string;
  /** Entry route; defaults to the first page in `app.json`. */
  route?: string;
  theme?: ResolvedTheme;
  /** Defaults to `<project>/.qchat/simulator`. */
  storage?: string;
}

export interface SimulatorInfo {
  appId: string;
  version: string;
  routes: string[];
  entry: string;
  theme: ResolvedTheme;
  permissions: Record<string, PermissionState>;
}

type OutMessage =
  | ({ kind: "ready" } & SimulatorInfo)
  | { kind: "page"; pageId: string; route: string; css: string; theme: ResolvedTheme }
  | { kind: "view"; pageId: string; message: string }
  | { kind: "log"; level: "log" | "warn" | "error"; text: string }
  | { kind: "host-event"; event: string; payload: Record<string, unknown> }
  | {
      kind: "state";
      route: string | null;
      pageStack: string[];
      data: Record<string, unknown>;
      theme: ResolvedTheme;
    }
  | { kind: "event"; event: ViewEvent }
  | { kind: "api"; sample: ApiCallSample }
  | { kind: "render"; sample: RenderSample }
  | {
      kind: "inspect";
      route: string | null;
      pageStack: string[];
      tree: RenderNode | null;
      data: Record<string, unknown>;
      stats: RenderStats;
      storage: Array<{ key: string; value: string }>;
      theme: ResolvedTheme;
    }
  | { kind: "permissions"; permissions: Record<string, PermissionState> }
  | { kind: "error"; message: string }
  | { kind: "exit"; code: number };

export interface SimulatorHandle {
  readonly info: SimulatorInfo;
  /** Handle one stdin object; unknown kinds are ignored. */
  handle(message: unknown): void;
  /** Close the host and report an exit. */
  stop(code?: number): void;
}

function emit(message: OutMessage): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

function isTheme(value: unknown): value is ResolvedTheme {
  return value === "light" || value === "dark";
}

function consoleText(args: readonly unknown[]): string {
  const text = args
    .map((value) => {
      if (typeof value === "string") return value;
      if (value instanceof Error) return `${value.name}: ${value.message}`;
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    })
    .join(" ");
  return text.length > MAX_CONSOLE_BYTES ? `${text.slice(0, MAX_CONSOLE_BYTES)}…` : text;
}

function manifestValue(manifest: Record<string, unknown>, key: string): string {
  const value = manifest[key];
  return typeof value === "string" ? value : "";
}

function readManifest(out: string): Record<string, unknown> {
  const file = join(out, "manifest.json");
  if (!existsSync(file)) {
    throw new SampleError("Build the project before opening the simulator: .qchat/build/manifest.json is missing.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new SampleError("The built manifest is not valid JSON. Build again.");
  }
  if (!isRecord(parsed)) throw new SampleError("The built manifest is not an object. Build again.");
  return parsed;
}

function bundlePathFor(project: string, out: string): string {
  const relativePath = relative(project, join(out, "view.json"));
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
    throw new SampleError("The simulator only reads a view bundle inside the project folder.");
  }
  return relativePath.split(sep).join("/");
}

function datasetOf(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const dataset: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") dataset[key] = entry;
  }
  return dataset;
}

function viewEventOf(payload: Record<string, unknown>): ViewEvent {
  return {
    handler: typeof payload.handler === "string" ? payload.handler : "",
    type: typeof payload.type === "string" ? payload.type : "",
    detail: isRecord(payload.detail) ? payload.detail : {},
    dataset: datasetOf(payload.dataset),
    catch: payload.catch === true,
    timeStamp: typeof payload.timeStamp === "number" ? payload.timeStamp : Date.now(),
  };
}

/**
 * Start a simulator session. Throws only for startup failures; once a host is
 * created, every runtime failure is reported as an `error` line.
 */
export function startSimulator(input: SimulatorInput): SimulatorHandle {
  const project = resolve(input.project);
  const out = resolve(input.out ?? join(project, ".qchat", "build"));
  const manifest = readManifest(out);
  const appId = manifestValue(manifest, "appId");
  if (!isAppId(appId)) {
    throw new SampleError("The built manifest has no valid appId. Bind the project and build again.");
  }
  const version = manifestValue(manifest, "version") || "0.0.0-local";
  const declared = Array.isArray(manifest.permissions)
    ? manifest.permissions.filter(isPermission)
    : [];

  const bundlePath = bundlePathFor(project, out);
  const sample = loadInstalledPackage(project, bundlePath);
  const routes = [...sample.pages.keys()];
  const entry = typeof input.route === "string" && sample.pages.has(input.route)
    ? input.route
    : sample.app.pages[0] ?? routes[0];
  if (!entry) throw new SampleError("The package declares no pages.");

  const theme: ResolvedTheme = input.theme === "dark" ? "dark" : "light";
  const storage = new JsonFileStorage(
    join(input.storage ?? join(project, ".qchat", "simulator"), "storage.json"),
  );

  const permissionState = new Map<Permission, PermissionState>();
  for (const permission of declared) {
    permissionState.set(
      permission,
      (IMPLICIT_PERMISSIONS as readonly string[]).includes(permission) ? "granted" : "prompt",
    );
  }
  const permissions = (): Record<string, PermissionState> => {
    const record: Record<string, PermissionState> = {};
    for (const permission of declared) record[permission] = permissionOf(permission);
    return record;
  };
  function permissionOf(permission: Permission): PermissionState {
    const state = permissionState.get(permission);
    if (state) return state;
    return (IMPLICIT_PERMISSIONS as readonly string[]).includes(permission) ? "granted" : "prompt";
  }

  let currentPageId: string | null = null;
  let sequence = 0;
  let stopping = false;
  const pendingCommands = new Map<string, (reply: ViewCommandReply) => void>();

  const bindingFor = (pageId: string): BridgeBinding => ({
    appId,
    sessionId: SESSION_ID,
    pageId,
  });

  function sendView(event: string, payload: Record<string, unknown>, pageId = currentPageId): void {
    if (pageId === null) return;
    emit({
      kind: "view",
      pageId,
      message: JSON.stringify({
        v: BRIDGE_VERSION,
        kind: "event",
        appId,
        sessionId: SESSION_ID,
        pageId,
        event,
        payload,
      }),
    });
  }

  const view: HostView = {
    render(pageId, route, tree: RenderNode, resolved: ResolvedTheme) {
      if (pageId !== currentPageId) {
        currentPageId = pageId;
        sequence = 0;
        const page = sample.pages.get(route);
        emit({ kind: "page", pageId, route, css: page?.css ?? "", theme: resolved });
      }
      sequence += 1;
      sendView("view.render", {
        pageId,
        seq: sequence,
        update: { kind: "tree", tree, theme: resolved },
      });
    },
    patch(pageId, _route, ops: readonly RenderOp[], resolved: ResolvedTheme) {
      if (pageId !== currentPageId) return;
      sequence += 1;
      sendView("view.render", {
        pageId,
        seq: sequence,
        update: { kind: "ops", ops, theme: resolved },
      });
    },
    setTheme(resolved) {
      sendView("view.theme", { theme: resolved });
    },
    command(command: ViewCommand) {
      return new Promise<ViewCommandReply>((resolve) => {
        if (currentPageId === null) {
          resolve({
            commandId: command.commandId,
            ok: false,
            error: { code: "API_UNSUPPORTED", message: "No page is open in the view." },
          });
          return;
        }
        const timer = setTimeout(() => {
          pendingCommands.delete(command.commandId);
          resolve({
            commandId: command.commandId,
            ok: false,
            error: { code: "BRIDGE_TIMEOUT", message: "The simulator view did not answer the command." },
          });
        }, 10_000);
        pendingCommands.set(command.commandId, (reply) => {
          clearTimeout(timer);
          resolve(reply);
        });
        sendView("view.command", command as unknown as Record<string, unknown>);
      });
    },
    notify(command: ViewCommand) {
      // A host command with no reply: the <navigator> result travels this way so
      // it never waits for a `view.command` answer that does not exist.
      sendView("view.command", command as unknown as Record<string, unknown>);
    },
    destroy() {
      for (const [commandId, resolve] of pendingCommands) {
        resolve({ commandId, ok: false, error: { code: "RUNTIME_CRASH", message: "The view was destroyed." } });
      }
      pendingCommands.clear();
      if (currentPageId !== null) sendView("view.destroy", {}, currentPageId);
      currentPageId = null;
    },
  };

  const host: SampleHost = createSampleHost(sample, {
    hostTheme: theme,
    storage,
    permission: permissionOf,
    view,
    onConsole(level, args) {
      emit({ kind: "log", level, text: consoleText(args) });
    },
    onHostEvent(event) {
      emit({ kind: "host-event", event: event.event, payload: event.payload });
    },
    onApi(sample) {
      emit({ kind: "api", sample });
    },
    onRender(sample) {
      emit({ kind: "render", sample });
    },
  });

  function emitState(): void {
    emit({
      kind: "state",
      route: host.route(),
      pageStack: host.pageStack(),
      data: host.data(),
      theme: host.theme() ?? theme,
    });
  }

  /** The inspector reads the same host the view draws: no second runtime. */
  function emitInspect(): void {
    emit({
      kind: "inspect",
      route: host.route(),
      pageStack: host.pageStack(),
      tree: host.tree(),
      data: host.data(),
      stats: host.renderStats(),
      storage: storage.entries().map(([key, value]) => ({ key, value })),
      theme: host.theme() ?? theme,
    });
  }

  function fail(cause: unknown): void {
    emit({ kind: "error", message: cause instanceof Error ? cause.message : String(cause) });
  }

  function handle(message: unknown): void {
    if (stopping || !isRecord(message) || typeof message.kind !== "string") return;
    try {
      switch (message.kind) {
        case "view": {
          if (typeof message.message !== "string") return;
          let parsed: unknown;
          try {
            parsed = JSON.parse(message.message);
          } catch {
            return;
          }
          if (!isRecord(parsed) || typeof parsed.pageId !== "string") return;
          const result = parseBridgeMessage(parsed, bindingFor(parsed.pageId));
          if (!result.ok) return;
          const envelope = result.message;
          if (envelope.kind !== "event") return;
          if (envelope.event === "view.event") {
            const payload = envelope.payload as Record<string, unknown>;
            // A command reply is a reserved event; consume it and never route
            // it to a page handler.
            if (payload.handler === VIEW_COMMAND_REPLY_HANDLER) {
              const detail = isRecord(payload.detail) ? payload.detail : {};
              if (typeof detail.commandId === "string") {
                const resolve = pendingCommands.get(detail.commandId);
                if (resolve) {
                  pendingCommands.delete(detail.commandId);
                  resolve(detail as unknown as ViewCommandReply);
                }
              }
              return;
            }
            const event = viewEventOf(payload);
            emit({ kind: "event", event });
            host.dispatch(event);
            emitState();
          } else if (envelope.event === "view.error") {
            const payload = envelope.payload as Record<string, unknown>;
            emit({
              kind: "error",
              message: typeof payload.message === "string" ? payload.message : "The view reported an error.",
            });
          }
          return;
        }
        case "host-event": {
          const result = host.hostEvent({ event: message.event, payload: message.payload });
          if (!result.ok) emit({ kind: "error", message: result.message ?? "The host event was rejected." });
          emitState();
          return;
        }
        case "navigate": {
          if (typeof message.route !== "string") return;
          const query = isRecord(message.query)
            ? Object.fromEntries(
                Object.entries(message.query).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
              )
            : {};
          host.navigate(message.route, query);
          emitState();
          return;
        }
        case "theme": {
          if (!isTheme(message.theme)) return;
          host.setHostTheme(message.theme);
          emitState();
          return;
        }
        case "permission": {
          if (!isPermission(message.permission)) return;
          const state = message.state;
          if (state !== "granted" && state !== "denied" && state !== "prompt" && state !== "revoked") return;
          permissionState.set(message.permission, state);
          emit({ kind: "permissions", permissions: permissions() });
          emitInspect();
          return;
        }
        case "inspect":
          emitInspect();
          return;
        case "stop":
          stop(0);
          return;
        default:
          return;
      }
    } catch (cause) {
      fail(cause);
    }
  }

  function stop(code = 0): void {
    if (stopping) return;
    stopping = true;
    try {
      host.close();
    } catch {
      // The host is already gone; the exit line still matters.
    }
    const line = `${JSON.stringify({ kind: "exit", code } satisfies OutMessage)}\n`;
    process.stdout.write(line, () => process.exit(code));
    setTimeout(() => process.exit(code), 500).unref();
  }

  emit({
    kind: "ready",
    appId,
    version,
    routes,
    entry,
    theme,
    permissions: permissions(),
  });
  host.launch(entry, {});
  emitState();
  emitInspect();

  return {
    info: { appId, version, routes, entry, theme, permissions: permissions() },
    handle,
    stop,
  };
}

interface CliArgs {
  project?: string;
  out?: string;
  route?: string;
  theme?: ResolvedTheme;
  storage?: string;
  help: boolean;
}

function parseArgs(argv: readonly string[]): CliArgs {
  const args: CliArgs = { help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${flag} needs a value.`);
      index += 1;
      return value;
    };
    switch (flag) {
      case "--project":
      case "--dir":
        args.project = next();
        break;
      case "--out":
        args.out = next();
        break;
      case "--route":
        args.route = next();
        break;
      case "--theme": {
        const value = next();
        if (!isTheme(value)) throw new Error("--theme must be light or dark.");
        args.theme = value;
        break;
      }
      case "--storage":
        args.storage = next();
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${flag}`);
    }
  }
  return args;
}

const USAGE = `Usage: simulate.mjs --project <dir> [options]

Options:
  --out <dir>        build directory (default: <project>/.qchat/build)
  --route <route>    entry page (default: the first page in app.json)
  --theme <theme>    light or dark (default: light)
  --storage <dir>    simulator storage (default: <project>/.qchat/simulator)
  --help             show this text

Reads one JSON command per line on stdin and writes JSON lines on stdout.`;

function main(argv: readonly string[]): number {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`${message}\n`);
    emit({ kind: "error", message });
    emit({ kind: "exit", code: 2 });
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!args.project) {
    const message = "The --project argument is required.";
    process.stderr.write(`${message}\n`);
    emit({ kind: "error", message });
    emit({ kind: "exit", code: 2 });
    return 2;
  }

  let handle: SimulatorHandle;
  try {
    handle = startSimulator({
      project: args.project,
      ...(args.out ? { out: args.out } : {}),
      ...(args.route ? { route: args.route } : {}),
      ...(args.theme ? { theme: args.theme } : {}),
      ...(args.storage ? { storage: args.storage } : {}),
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`${message}\n`);
    emit({ kind: "error", message });
    emit({ kind: "exit", code: 1 });
    return 1;
  }

  const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });
  reader.on("line", (line) => {
    const trimmed = line.trim();
    if (trimmed === "") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      emit({ kind: "error", message: "The simulator received a line that is not JSON." });
      return;
    }
    handle.handle(parsed);
  });
  reader.on("close", () => handle.stop(0));
  return 0;
}

const invoked = process.argv[1];
if (invoked && import.meta.url === pathToFileURL(invoked).href) {
  process.exitCode = main(process.argv.slice(2));
}
