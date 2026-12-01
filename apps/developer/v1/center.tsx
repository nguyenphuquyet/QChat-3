"use client";

import {
  Activity,
  AlertTriangle,
  Boxes,
  Check,
  Download,
  FileArchive,
  LayoutDashboard,
  Loader2,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  dateLocale,
  DEFAULT_LANG,
  fill,
  LANG_STORAGE_KEY,
  LangContext,
  LANGS,
  translate,
  useI18n,
  type Lang,
} from "./i18n";

/* ------------------------------------------------------------------ *
 * Types: the shapes the `/api/v1` handlers return.
 * ------------------------------------------------------------------ */

type Session = {
  userId: string;
  nickname: string;
  qchatId: string;
  email: string;
  role: string;
  reviewer: boolean;
};

type Identity = {
  developer: {
    id: string;
    userId: string;
    displayName: string;
    contactEmail: string;
    website: string;
    country: string;
    status: string;
    createdAt: string;
  };
  role: "OWNER" | "ADMIN" | "DEVELOPER" | "VIEWER";
};

type AppView = {
  id: string;
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  developerId: string;
  developerName: string;
  contactEmail: string;
  supportUrl: string;
  privacyUrl: string;
  status: string;
  statusReason: string;
  statusChangedAt: string | null;
  currentVersion: string | null;
  requestedPermissions: string[];
  createdAt: string;
  updatedAt: string;
};

type ProjectView = {
  id: string;
  appId: string;
  name: string;
  slug: string;
  description: string;
  source: { revision: number; sha256: string; bytes: number } | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

type BuildView = {
  id: string;
  appId: string;
  projectId: string;
  version: string;
  sourceRevision: number;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  attempts: number;
  cancelRequested: boolean;
  requestedBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: { code: string; message: string } | null;
  artifact: { sha256: string; bytes: number } | null;
};

type BuildDetail = BuildView & { diagnostics: unknown[]; log: string };

type VersionView = {
  id: string;
  appId: string;
  packageId: string;
  version: string;
  status: "PUBLISHED" | "REVOKED";
  releaseNotes: string;
  sha256: string;
  bytes: number;
  keyId: string;
  channels: string[];
  publishedAt: string;
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string;
};

type ReleaseVersionRef = { id: string; version: string; status: string };

type ReleaseView = {
  id: string;
  appId: string;
  channel: "stable" | "beta" | "canary" | "dev";
  version: ReleaseVersionRef;
  previousVersion: ReleaseVersionRef | null;
  rolloutPercent: number;
  createdAt: string;
  updatedAt: string;
};

type ReleaseEvent = {
  id: string;
  channel: string;
  action: "PUBLISH" | "ROLLOUT" | "ROLLBACK";
  versionId: string;
  fromVersionId: string | null;
  rolloutPercent: number;
  actorId: string;
  note: string;
  createdAt: string;
};

type ReleaseHistory = { items: ReleaseView[]; events: ReleaseEvent[] };

type PermissionsView = {
  appId: string;
  declared: string[];
  released: string[] | null;
  pending: { added: string[]; removed: string[] };
  affects: "next-build";
  catalogVersion: number;
};

type CatalogEntry = {
  id: string;
  implicit: boolean;
  prompted: boolean;
  systemPermission: string | null;
};

type Catalog = {
  version: number;
  permissions: CatalogEntry[];
  implicit: string[];
  prompted: string[];
  states: string[];
};

type AnalyticsSummary = {
  appId: string;
  since: string;
  days: number;
  events: { event: string; count: number }[];
  versions: { version: string; opens: number }[];
  errors: { errorCode: string; count: number; lastSeenAt: string }[];
  daily: { date: string; opens: number; events: number }[];
};

type CrashGroup = {
  fingerprint: string;
  message: string;
  latestVersion: string;
  platform: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  latestId: string;
};

type CrashList = {
  appId: string;
  since: string;
  days: number;
  total: number;
  groups: CrashGroup[];
};

type CrashReport = {
  id: string;
  appId: string;
  version: string;
  platform: string;
  message: string;
  stack: string;
  fingerprint: string;
  createdAt: string;
};

/* ------------------------------------------------------------------ *
 * Transport
 * ------------------------------------------------------------------ */

class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

const ERROR_TEXT: Record<string, string> = {
  UNAUTHORIZED: "Your session expired. Sign in again.",
  FORBIDDEN: "Your role cannot perform this action.",
  VALIDATION_ERROR: "Some fields are invalid.",
  INVALID_CREDENTIALS: "Incorrect QChat ID or password.",
  ACCOUNT_DISABLED: "This account is disabled.",
  APP_NOT_FOUND: "App not found.",
  APP_ID_TAKEN: "That app id is already taken.",
  PROJECT_NOT_FOUND: "Project not found.",
  BUILD_NOT_FOUND: "Build not found.",
  PACKAGE_NOT_FOUND: "This build has no package.",
  VERSION_NOT_FOUND: "Version not found.",
  RELEASE_NOT_FOUND: "Release not found.",
  CRASH_NOT_FOUND: "Crash report not found.",
  UNKNOWN_PERMISSION: "One of the permissions is not in the catalog.",
  NOTHING_TO_UPDATE: "Nothing changed.",
  RELEASE_CONFLICT:
    "Someone published to this channel first. Refresh and retry.",
  RELEASE_UNCHANGED:
    "That release already serves this version at this rollout.",
  ROLLOUT_REQUIRES_PREVIOUS: "A partial rollout needs a previous version.",
  VERSION_REVOKED: "That version is revoked.",
  VERSION_IN_RELEASE: "A channel still serves this version.",
  APP_SUSPENDED: "The app is suspended.",
  APP_REVOKED: "The app is revoked.",
  QUEUE_UNAVAILABLE: "The build queue is unavailable.",
  CSRF_REQUIRED: "The request was blocked. Reload and retry.",
};

function message(error: unknown): string {
  if (error instanceof ApiError) return ERROR_TEXT[error.code] ?? error.code;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}

/// Every call goes through the v1 proxy: the httpOnly refresh cookie is
/// exchanged server-side, so no access token ever reaches this code (ADR 022).
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = init.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") headers.set("x-qchat-csrf", "1");
  if (typeof init.body === "string")
    headers.set("content-type", "application/json");
  const response = await fetch(`/api/developer/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (response.status === 401)
    window.dispatchEvent(new Event("qchat:unauthorized"));
  const body = (await response.json().catch(() => null)) as {
    data?: T;
    error?: { code?: string };
  } | null;
  if (!response.ok)
    throw new ApiError(
      body?.error?.code ?? `HTTP_${response.status}`,
      response.status,
    );
  return body?.data as T;
}

/* ------------------------------------------------------------------ *
 * Formatting and small UI
 * ------------------------------------------------------------------ */

function formatDate(
  value: string | null | undefined,
  lang: Lang = DEFAULT_LANG,
) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString(dateLocale(lang), {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

/** Stable hue per app, used by the icon fallback. */
function hueOf(value: string) {
  let hue = 0;
  for (let index = 0; index < value.length; index += 1) {
    hue = (hue * 31 + value.charCodeAt(index)) % 360;
  }
  return hue;
}

/**
 * The app icon, falling back to a tinted initial when there is no `iconUrl` or
 * the URL does not load (the same behaviour as the mobile store tile).
 */
function AppIcon({
  app,
  size = 36,
}: {
  app: { name: string; appId: string; iconUrl?: string };
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  const source = app.iconUrl?.trim() ?? "";

  useEffect(() => {
    setBroken(false);
  }, [source]);

  const initial = (app.name || app.appId).trim().charAt(0).toUpperCase() || "?";

  if (source && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={source}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        className="shrink-0 rounded-xl border border-[#e0e8e5] object-cover"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-xl font-extrabold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.42),
        background: `hsl(${hueOf(app.appId)} 42% 38%)`,
      }}
    >
      {initial}
    </span>
  );
}

/** EN/VI switch; the choice is stored in `localStorage` by the caller. */
function LangToggle({
  lang,
  onChange,
  className = "",
}: {
  lang: Lang;
  onChange: (lang: Lang) => void;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t("Language")}
      className={`inline-flex items-center gap-0.5 rounded-lg border border-[#d9e4e0] bg-white p-0.5 ${className}`}
    >
      {LANGS.map((value) => (
        <button
          key={value}
          type="button"
          onClick={() => onChange(value)}
          aria-pressed={value === lang}
          className={`rounded-md px-2 py-1 text-[11px] font-bold uppercase tracking-wide transition ${
            value === lang
              ? "bg-[#0f766e] text-white"
              : "text-[#4b655e] hover:bg-[#f2f7f5]"
          }`}
        >
          {value}
        </button>
      ))}
    </div>
  );
}

function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

const short = (value: string | null | undefined, length = 12) =>
  value ? `${value.slice(0, length)}${value.length > length ? "…" : ""}` : "—";

const inputClass =
  "w-full rounded-lg border border-[#d9e4e0] bg-white px-3 py-2 text-sm text-[#192d29] outline-none transition placeholder:text-[#9aada7] focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/15";

function Btn({
  children,
  onClick,
  type = "button",
  variant = "ghost",
  disabled,
  title,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "ghost" | "danger";
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "bg-[#0f766e] text-white hover:bg-[#0b5f59]"
      : variant === "danger"
        ? "border border-[#f3c9c4] bg-[#fdf3f2] text-[#b42318] hover:bg-[#fbe7e4]"
        : "border border-[#d9e4e0] bg-white text-[#24443c] hover:bg-[#f2f7f5]";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:cursor-wait disabled:opacity-55 ${styles} ${className}`}
    >
      {children}
    </button>
  );
}

function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-[#e0e8e5] bg-white p-5 shadow-[0_1px_2px_rgba(16,42,36,0.04)] ${className}`}
    >
      {children}
    </section>
  );
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-[#4b655e]">
      {label}
      {children}
      {hint ? (
        <span className="text-[11px] font-normal text-[#7c918b]">{hint}</span>
      ) : null}
    </label>
  );
}

type Tone = "green" | "red" | "amber" | "blue" | "gray";

const TONES: Record<Tone, string> = {
  green: "border-[#b9e3cd] bg-[#eefaf3] text-[#146c43]",
  red: "border-[#f3c9c4] bg-[#fdf3f2] text-[#b42318]",
  amber: "border-[#f2ddb0] bg-[#fdf8ec] text-[#8a5a00]",
  blue: "border-[#c6dcef] bg-[#eff6fc] text-[#1d5a8a]",
  gray: "border-[#dde5e2] bg-[#f5f8f7] text-[#51665f]",
};

function Badge({
  children,
  tone = "gray",
}: {
  children: ReactNode;
  tone?: Tone;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold tracking-wide ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

function statusTone(status: string): Tone {
  switch (status) {
    case "PUBLISHED":
    case "SUCCEEDED":
      return "green";
    case "FAILED":
    case "REVOKED":
      return "red";
    case "RUNNING":
      return "blue";
    case "QUEUED":
    case "SUSPENDED":
      return "amber";
    default:
      return "gray";
  }
}

function Loading() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-[#6b827b]">
      <Loader2 className="h-4 w-4 animate-spin" /> {t("Loading…")}
    </div>
  );
}

function ErrorLine({
  message: text,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#f3c9c4] bg-[#fdf3f2] px-4 py-3 text-sm text-[#8f1d14]">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{t(text)}</span>
      {onRetry ? (
        <Btn onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> {t("Retry")}
        </Btn>
      ) : null}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-[#d9e4e0] px-4 py-6 text-center text-sm text-[#7c918b]">
      {children}
    </p>
  );
}

function SectionHead({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-extrabold tracking-wide text-[#192d29]">
          {title}
        </h3>
        {hint ? <p className="mt-0.5 text-xs text-[#7c918b]">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

function Kv({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-bold uppercase tracking-wide text-[#8aa09a]">
        {label}
      </dt>
      <dd className="mt-0.5 break-words text-sm text-[#2a4a42]">{children}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Data loading
 * ------------------------------------------------------------------ */

function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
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
    // `load` is intentionally not a dependency: the caller names what it
    // depends on, and a new closure every render would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { data, error, loading, reload };
}

/* ------------------------------------------------------------------ *
 * Center
 * ------------------------------------------------------------------ */

export default function DeveloperCenter() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [apps, setApps] = useState<AppView[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<{
    text: string;
    tone: "ok" | "error";
  } | null>(null);
  const [lang, setLang] = useState<Lang>(DEFAULT_LANG);

  // Read the stored preference after mount, so the first paint matches the
  // server HTML instead of hydrating a different language.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (stored === "vi" || stored === "en") setLang(stored);
    } catch {
      /* storage can be blocked; the Vietnamese default is fine */
    }
  }, []);

  const changeLang = useCallback((next: Lang) => {
    setLang(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const t = useCallback(
    (text: string, values?: Record<string, string | number>) => {
      const translated = translate(lang, text);
      return values ? fill(translated, values) : translated;
    },
    [lang],
  );

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 4500);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch("/api/developer/session", {
          cache: "no-store",
        });
        setSession(response.ok ? ((await response.json()) as Session) : null);
      } catch {
        setSession(null);
      }
    })();
  }, []);

  useEffect(() => {
    const expired = () => {
      setSession(null);
      setIdentity(null);
      setApps([]);
      setSelected(null);
    };
    window.addEventListener("qchat:unauthorized", expired);
    return () => window.removeEventListener("qchat:unauthorized", expired);
  }, []);

  const reloadApps = useCallback(async () => {
    const list = await api<{ items: AppView[] }>("apps");
    setApps(list.items);
    return list.items;
  }, []);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    (async () => {
      try {
        const [me, list] = await Promise.all([
          api<Identity>("developers/me"),
          api<{ items: AppView[] }>("apps"),
        ]);
        if (!alive) return;
        setIdentity(me);
        setApps(list.items);
        setSelected((current) => current ?? list.items[0]?.appId ?? null);
      } catch (error) {
        if (alive) notify(t(message(error)), "error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [session?.userId, notify, t]);

  async function signOut() {
    await fetch("/api/developer/session", { method: "DELETE" }).catch(() => {});
    setSession(null);
    setIdentity(null);
    setApps([]);
    setSelected(null);
  }

  function removeApp(appId: string) {
    const remaining = apps.filter((entry) => entry.appId !== appId);
    setApps(remaining);
    if (selected === appId) setSelected(remaining[0]?.appId ?? null);
    notify(t("App deleted."));
  }

  if (session === undefined)
    return (
      <LangContext.Provider value={lang}>
        <main className="grid min-h-screen place-items-center bg-[#f5f7f8]">
          <Loading />
        </main>
      </LangContext.Provider>
    );

  if (session === null)
    return (
      <LangContext.Provider value={lang}>
        <SignIn
          lang={lang}
          onLang={changeLang}
          onSignedIn={(value) => {
            setSession(value);
            setSelected(null);
          }}
        />
      </LangContext.Provider>
    );

  const app = apps.find((entry) => entry.appId === selected) ?? null;

  return (
    <LangContext.Provider value={lang}>
      <div className="min-h-screen bg-[#f5f7f8] text-[#192d29]">
        {toast ? (
          <div
            role="status"
            className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-semibold shadow-lg ${
              toast.tone === "error"
                ? "border-[#f3c9c4] bg-[#fdf3f2] text-[#8f1d14]"
                : "border-[#b9e3cd] bg-[#eefaf3] text-[#146c43]"
            }`}
          >
            {toast.text}
          </div>
        ) : null}

        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 md:flex-row">
          <aside className="flex w-full shrink-0 flex-col gap-4 md:w-72">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#0f766e] text-white">
                <Boxes className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-extrabold leading-tight">
                  QChat Developer
                </p>
                <p className="truncate text-xs text-[#6b827b]">
                  {identity?.developer.displayName || session.nickname}
                </p>
              </div>
            </div>

            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#8aa09a]">
                  {t("Apps")}
                </span>
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-bold text-[#0f766e] hover:bg-[#eef7f4]"
                >
                  <Plus className="h-3.5 w-3.5" /> {t("New")}
                </button>
              </div>
              <div className="flex max-h-[42vh] flex-col gap-1 overflow-y-auto md:max-h-[52vh]">
                {apps.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-[#7c918b]">
                    {t("No apps yet.")}
                  </p>
                ) : (
                  apps.map((entry) => (
                    <button
                      key={entry.appId}
                      type="button"
                      onClick={() => {
                        setSelected(entry.appId);
                        setCreating(false);
                      }}
                      className={`flex items-center gap-2 rounded-lg px-2 py-2 text-left transition ${
                        entry.appId === selected && !creating
                          ? "bg-[#eaf6f2] text-[#0b5f59]"
                          : "text-[#2a4a42] hover:bg-[#f4f8f6]"
                      }`}
                    >
                      <AppIcon app={entry} size={30} />
                      <span className="ml-1 min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {entry.name}
                        </span>
                        <span className="block truncate text-[11px] text-[#7c918b]">
                          {entry.appId}
                        </span>
                      </span>
                      <span
                        title={entry.status}
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          entry.status === "PUBLISHED"
                            ? "bg-[#16a34a]"
                            : entry.status === "SUSPENDED"
                              ? "bg-[#d97706]"
                              : entry.status === "REVOKED"
                                ? "bg-[#dc2626]"
                                : "bg-[#9aada7]"
                        }`}
                      />
                    </button>
                  ))
                )}
              </div>
            </Card>

            <Card className="p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {session.nickname}
                  </p>
                  <p className="truncate text-[11px] text-[#7c918b]">
                    {session.email || session.qchatId}
                  </p>
                </div>
                <Badge tone={session.role === "ADMIN" ? "blue" : "gray"}>
                  {identity?.role ?? session.role}
                </Badge>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#eef3f1] pt-3">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#8aa09a]">
                  {t("Language")}
                </span>
                <LangToggle lang={lang} onChange={changeLang} />
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#d9e4e0] px-3 py-1.5 text-sm font-semibold text-[#24443c] hover:bg-[#f2f7f5]"
              >
                <LogOut className="h-3.5 w-3.5" /> {t("Sign out")}
              </button>
            </Card>
          </aside>

          <main className="min-w-0 flex-1">
            {creating ? (
              <CreateApp
                onCancel={() => setCreating(false)}
                onCreated={async (created) => {
                  await reloadApps();
                  setSelected(created.appId);
                  setCreating(false);
                  notify(t("Created {name}.", { name: created.name }));
                }}
                notify={notify}
              />
            ) : app && identity ? (
              <Workspace
                app={app}
                role={identity.role}
                notify={notify}
                onDeleted={removeApp}
                onChanged={(updated) =>
                  setApps((current) =>
                    current.map((entry) =>
                      entry.appId === updated.appId ? updated : entry,
                    ),
                  )
                }
              />
            ) : (
              <Card>
                <div className="flex flex-col items-start gap-3 py-10">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#eaf6f2] text-[#0f766e]">
                    <Boxes className="h-6 w-6" />
                  </span>
                  <h2 className="text-xl font-extrabold">
                    {t("No app selected")}
                  </h2>
                  <p className="max-w-md text-sm text-[#6b827b]">
                    {t(
                      "Create an app to add a project, upload source, run a build and publish a release to a channel.",
                    )}
                  </p>
                  <Btn variant="primary" onClick={() => setCreating(true)}>
                    <Plus className="h-4 w-4" /> {t("Create an app")}
                  </Btn>
                </div>
              </Card>
            )}
          </main>
        </div>
      </div>
    </LangContext.Provider>
  );
}

/* ------------------------------------------------------------------ *
 * Sign-in
 * ------------------------------------------------------------------ */

function SignIn({
  lang,
  onLang,
  onSignedIn,
}: {
  lang: Lang;
  onLang: (lang: Lang) => void;
  onSignedIn: (session: Session) => void;
}) {
  const { t } = useI18n();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/developer/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok)
        throw new ApiError(body.error ?? "SERVICE_ERROR", response.status);
      onSignedIn(body as Session);
    } catch (cause) {
      setError(t(message(cause)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f5f7f8] px-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-[#e0e8e5] bg-white p-7 shadow-[0_10px_30px_rgba(16,42,36,0.07)]"
      >
        <div className="flex items-start justify-between">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#0f766e] text-white">
            <Boxes className="h-5 w-5" />
          </span>
          <LangToggle lang={lang} onChange={onLang} />
        </div>
        <h1 className="mt-4 text-xl font-extrabold">{t("Developer Center")}</h1>
        <p className="mt-1 text-sm text-[#6b827b]">
          {t("Sign in with your QChat account to build and release Mini Apps.")}
        </p>
        <div className="mt-5 flex flex-col gap-3">
          <Field label={t("QChat ID or email")}>
            <input
              className={inputClass}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              autoComplete="username"
              required
            />
          </Field>
          <Field label={t("Password")}>
            <input
              className={inputClass}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
        </div>
        {error ? (
          <p className="mt-3 rounded-lg border border-[#f3c9c4] bg-[#fdf3f2] px-3 py-2 text-sm text-[#8f1d14]">
            {error}
          </p>
        ) : null}
        <Btn
          type="submit"
          variant="primary"
          disabled={busy}
          className="mt-4 w-full justify-center"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t("Sign in")}
        </Btn>
      </form>
    </main>
  );
}

/* ------------------------------------------------------------------ *
 * Create app
 * ------------------------------------------------------------------ */

function CreateApp({
  onCancel,
  onCreated,
  notify,
}: {
  onCancel: () => void;
  onCreated: (app: AppView) => Promise<void> | void;
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const { t } = useI18n();
  const [appId, setAppId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("utilities");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await api<AppView>("apps", {
        method: "POST",
        body: JSON.stringify({ appId, name, description, category }),
      });
      await onCreated(created);
    } catch (cause) {
      setError(t(message(cause)));
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <SectionHead
        title={t("New app")}
        hint={t(
          "The app id is permanent and follows the reverse-domain pattern, e.g. acme.notes.",
        )}
        action={
          <Btn onClick={onCancel}>
            <X className="h-3.5 w-3.5" /> {t("Cancel")}
          </Btn>
        }
      />
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field
          label={t("App id")}
          hint={t("lowercase letters, digits, dots or dashes")}
        >
          <input
            className={inputClass}
            value={appId}
            onChange={(event) => setAppId(event.target.value)}
            placeholder="acme.notes"
            pattern="[a-z][a-z0-9]*([.-][a-z0-9]+){1,7}"
            required
          />
        </Field>
        <Field label={t("Name")}>
          <input
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={64}
            required
          />
        </Field>
        <Field label={t("Category")} hint={t("lowercase slug")}>
          <input
            className={inputClass}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            pattern="[a-z0-9-]{1,32}"
            required
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("Description")}>
            <textarea
              className={`${inputClass} min-h-20`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={512}
            />
          </Field>
        </div>
        {error ? (
          <p className="text-sm text-[#8f1d14] sm:col-span-2">{error}</p>
        ) : null}
        <div className="sm:col-span-2">
          <Btn type="submit" variant="primary" disabled={busy}>
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {t("Create app")}
          </Btn>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 * Workspace
 * ------------------------------------------------------------------ */

type Tab =
  | "overview"
  | "projects"
  | "builds"
  | "versions"
  | "releases"
  | "permissions"
  | "analytics"
  | "crashes";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "projects", label: "Projects" },
  { id: "builds", label: "Builds" },
  { id: "versions", label: "Versions" },
  { id: "releases", label: "Releases" },
  { id: "permissions", label: "Permissions" },
  { id: "analytics", label: "Analytics" },
  { id: "crashes", label: "Crashes" },
];

function Workspace({
  app,
  role,
  notify,
  onChanged,
  onDeleted,
}: {
  app: AppView;
  role: Identity["role"];
  notify: (text: string, tone?: "ok" | "error") => void;
  onChanged: (app: AppView) => void;
  onDeleted: (appId: string) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("overview");
  const [projectId, setProjectId] = useState<string | null>(null);
  const canWrite = role !== "VIEWER";

  useEffect(() => {
    setTab("overview");
    setProjectId(null);
  }, [app.appId]);

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AppIcon app={app} size={48} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-extrabold">{app.name}</h1>
                <Badge tone={statusTone(app.status)}>{app.status}</Badge>
                {!canWrite ? <Badge tone="gray">{t("read-only")}</Badge> : null}
              </div>
              <p className="mt-0.5 text-xs text-[#6b827b]">
                {app.appId} · {app.category} ·{" "}
                {app.currentVersion ?? t("no release")}
              </p>
              {app.statusReason ? (
                <p className="mt-1 rounded-lg border border-[#f2ddb0] bg-[#fdf8ec] px-2 py-1 text-xs text-[#8a5a00]">
                  {app.status}: {app.statusReason}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#6b827b]">
            <ShieldCheck className="h-4 w-4 text-[#0f766e]" />
            {app.requestedPermissions.length === 1
              ? t("{count} permission declared", {
                  count: app.requestedPermissions.length,
                })
              : t("{count} permissions declared", {
                  count: app.requestedPermissions.length,
                })}
          </div>
        </div>
      </Card>

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-[#e0e8e5] bg-white p-1">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setTab(entry.id)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
              tab === entry.id
                ? "bg-[#0f766e] text-white"
                : "text-[#4b655e] hover:bg-[#f2f7f5]"
            }`}
          >
            {t(entry.label)}
          </button>
        ))}
      </nav>

      {tab === "overview" ? (
        <OverviewTab
          app={app}
          canWrite={canWrite}
          isOwner={role === "OWNER"}
          notify={notify}
          onChanged={onChanged}
          onDeleted={onDeleted}
        />
      ) : null}
      {tab === "projects" ? (
        <ProjectsTab
          app={app}
          canWrite={canWrite}
          notify={notify}
          onBuilds={(id) => {
            setProjectId(id);
            setTab("builds");
          }}
        />
      ) : null}
      {tab === "builds" ? (
        <BuildsTab
          app={app}
          canWrite={canWrite}
          notify={notify}
          projectId={projectId}
          setProjectId={setProjectId}
        />
      ) : null}
      {tab === "versions" ? (
        <VersionsTab app={app} canWrite={canWrite} notify={notify} />
      ) : null}
      {tab === "releases" ? (
        <ReleasesTab app={app} canWrite={canWrite} notify={notify} />
      ) : null}
      {tab === "permissions" ? (
        <PermissionsTab app={app} canWrite={canWrite} notify={notify} />
      ) : null}
      {tab === "analytics" ? <AnalyticsTab app={app} /> : null}
      {tab === "crashes" ? <CrashesTab app={app} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Overview
 * ------------------------------------------------------------------ */

function OverviewTab({
  app,
  canWrite,
  isOwner,
  notify,
  onChanged,
  onDeleted,
}: {
  app: AppView;
  canWrite: boolean;
  isOwner: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
  onChanged: (app: AppView) => void;
  onDeleted: (appId: string) => void;
}) {
  const { lang, t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: app.name,
    description: app.description,
    category: app.category,
    contactEmail: app.contactEmail,
    supportUrl: app.supportUrl,
    privacyUrl: app.privacyUrl,
    iconUrl: app.iconUrl,
  });

  useEffect(() => {
    setEditing(false);
    setError("");
    setForm({
      name: app.name,
      description: app.description,
      category: app.category,
      contactEmail: app.contactEmail,
      supportUrl: app.supportUrl,
      privacyUrl: app.privacyUrl,
      iconUrl: app.iconUrl,
    });
  }, [app]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const updated = await api<AppView>(`apps/${app.appId}`, {
        method: "PATCH",
        body: JSON.stringify(form),
      });
      onChanged(updated);
      setEditing(false);
      notify(t("App updated."));
    } catch (cause) {
      setError(t(message(cause)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <SectionHead
          title={t("App details")}
          hint={t(
            "The app id is immutable; name, category and links are editable.",
          )}
          action={
            canWrite ? (
              <Btn onClick={() => setEditing((value) => !value)}>
                {editing ? <X className="h-3.5 w-3.5" /> : null}
                {editing ? t("Cancel") : t("Edit")}
              </Btn>
            ) : null
          }
        />
        {editing ? (
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Name")}>
              <input
                className={inputClass}
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                maxLength={64}
                required
              />
            </Field>
            <Field label={t("Category")}>
              <input
                className={inputClass}
                value={form.category}
                onChange={(event) =>
                  setForm({ ...form, category: event.target.value })
                }
                pattern="[a-z0-9-]{1,32}"
                required
              />
            </Field>
            <Field label={t("Icon URL")}>
              <div className="flex items-center gap-2">
                <input
                  className={inputClass}
                  value={form.iconUrl}
                  onChange={(event) =>
                    setForm({ ...form, iconUrl: event.target.value })
                  }
                  placeholder="https://…/icon.png"
                />
                <AppIcon app={{ ...app, iconUrl: form.iconUrl }} size={36} />
              </div>
            </Field>
            <Field label={t("Contact email")}>
              <input
                className={inputClass}
                type="email"
                value={form.contactEmail}
                onChange={(event) =>
                  setForm({ ...form, contactEmail: event.target.value })
                }
              />
            </Field>
            <Field label={t("Support URL")}>
              <input
                className={inputClass}
                value={form.supportUrl}
                onChange={(event) =>
                  setForm({ ...form, supportUrl: event.target.value })
                }
              />
            </Field>
            <Field label={t("Privacy URL")}>
              <input
                className={inputClass}
                value={form.privacyUrl}
                onChange={(event) =>
                  setForm({ ...form, privacyUrl: event.target.value })
                }
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label={t("Description")}>
                <textarea
                  className={`${inputClass} min-h-24`}
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                  maxLength={512}
                />
              </Field>
            </div>
            {error ? (
              <p className="text-sm text-[#8f1d14] sm:col-span-2">{error}</p>
            ) : null}
            <div className="sm:col-span-2">
              <Btn type="submit" variant="primary" disabled={busy}>
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                {t("Save")}
              </Btn>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[#4b655e]">
              {app.description || t("No description yet.")}
            </p>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Kv label={t("App id")}>{app.appId}</Kv>
              <Kv label={t("Category")}>{app.category}</Kv>
              <Kv label={t("Contact")}>{app.contactEmail || "—"}</Kv>
              <Kv label={t("Support")}>{app.supportUrl || "—"}</Kv>
              <Kv label={t("Privacy")}>{app.privacyUrl || "—"}</Kv>
              <Kv label={t("Developer")}>
                {app.developerName || app.developerId}
              </Kv>
              <Kv label={t("Created")}>{formatDate(app.createdAt, lang)}</Kv>
              <Kv label={t("Updated")}>{formatDate(app.updatedAt, lang)}</Kv>
            </dl>
          </div>
        )}
      </Card>

      <div className="flex flex-col gap-4">
        <Card>
          <SectionHead title={t("Publication")} />
          <dl className="flex flex-col gap-3">
            <Kv label={t("Status")}>
              <Badge tone={statusTone(app.status)}>{app.status}</Badge>
            </Kv>
            <Kv label={t("Current version")}>{app.currentVersion ?? "—"}</Kv>
            <Kv label={t("Declared permissions")}>
              {app.requestedPermissions.length > 0
                ? app.requestedPermissions.join(", ")
                : t("None")}
            </Kv>
          </dl>
        </Card>
        <Card>
          <SectionHead title={t("Next steps")} />
          <ol className="flex flex-col gap-2 text-sm text-[#4b655e]">
            <li>{t("1. Create a project and upload its source zip.")}</li>
            <li>{t("2. Start a build and read its log.")}</li>
            <li>{t("3. Publish the built version to a channel.")}</li>
          </ol>
        </Card>
        {isOwner ? (
          <DeleteAppCard app={app} notify={notify} onDeleted={onDeleted} />
        ) : null}
      </div>
    </div>
  );
}

function DeleteAppCard({
  app,
  notify,
  onDeleted,
}: {
  app: AppView;
  notify: (text: string, tone?: "ok" | "error") => void;
  onDeleted: (appId: string) => void;
}) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmed = typed.trim() === app.appId;

  useEffect(() => {
    setTyped("");
    setError("");
  }, [app.appId]);

  async function remove() {
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      await api<void>(`apps/${app.appId}`, { method: "DELETE" });
      onDeleted(app.appId);
    } catch (cause) {
      const text = t(message(cause));
      setError(text);
      notify(text, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-[#f3c9c4] bg-[#fffafa]">
      <SectionHead
        title={t("Danger zone")}
        hint={t(
          "Deleting the app removes its projects, builds, versions, releases and telemetry. This cannot be undone.",
        )}
      />
      <div className="flex flex-col gap-2">
        <Field label={t("Type {appId} to confirm", { appId: app.appId })}>
          <input
            className={inputClass}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={app.appId}
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        {error ? <p className="text-sm text-[#8f1d14]">{error}</p> : null}
        <Btn
          variant="danger"
          onClick={() => void remove()}
          disabled={busy || !confirmed}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
          {busy ? t("Deleting…") : t("Delete app")}
        </Btn>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 * Projects
 * ------------------------------------------------------------------ */

function ProjectsTab({
  app,
  canWrite,
  notify,
  onBuilds,
}: {
  app: AppView;
  canWrite: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
  onBuilds: (projectId: string) => void;
}) {
  const { t } = useI18n();
  const projects = useAsync(
    () => api<{ items: ProjectView[] }>(`apps/${app.appId}/projects`),
    [app.appId],
  );
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api<ProjectView>(`apps/${app.appId}/projects`, {
        method: "POST",
        body: JSON.stringify({ name, slug, description }),
      });
      setName("");
      setSlug("");
      setDescription("");
      projects.reload();
      notify(t("Project created."));
    } catch (cause) {
      setError(t(message(cause)));
    } finally {
      setBusy(false);
    }
  }

  async function remove(project: ProjectView) {
    if (
      !window.confirm(
        t("Delete {name}? Its source revisions stay on disk.", {
          name: project.name,
        }),
      )
    )
      return;
    try {
      await api(`projects/${project.id}`, { method: "DELETE" });
      projects.reload();
      notify(t("Project deleted."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <SectionHead
          title={t("Projects")}
          hint={t(
            "One private source tree per project. Builds pin a source revision.",
          )}
          action={
            <Btn onClick={projects.reload} title={t("Refresh")}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Btn>
          }
        />
        {projects.loading && !projects.data ? <Loading /> : null}
        {projects.error ? (
          <ErrorLine message={projects.error} onRetry={projects.reload} />
        ) : null}
        {projects.data ? (
          projects.data.items.length === 0 ? (
            <Empty>
              {t("No projects yet. Create one and upload a source zip.")}
            </Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {projects.data.items.map((project) => (
                <li
                  key={project.id}
                  className="rounded-xl border border-[#e0e8e5] p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">
                        {project.name}
                      </p>
                      <p className="text-[11px] text-[#7c918b]">
                        {project.slug} · rev {project.source?.revision ?? 0} ·{" "}
                        {formatBytes(project.source?.bytes)}
                      </p>
                      {project.source ? (
                        <p className="mt-1 font-mono text-[11px] text-[#7c918b]">
                          sha256 {short(project.source.sha256, 16)}
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-[#8a5a00]">
                          {t("No source uploaded.")}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Btn onClick={() => onBuilds(project.id)}>
                        <Package className="h-3.5 w-3.5" /> {t("Builds")}
                      </Btn>
                      {canWrite ? (
                        <>
                          <UploadButton
                            project={project}
                            notify={notify}
                            onDone={projects.reload}
                          />
                          <Btn
                            variant="danger"
                            onClick={() => void remove(project)}
                            title={t("Delete project")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Btn>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {project.description ? (
                    <p className="mt-2 text-xs text-[#6b827b]">
                      {project.description}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        ) : null}
      </Card>

      {canWrite ? (
        <Card>
          <SectionHead
            title={t("New project")}
            hint={t("The slug is immutable.")}
          />
          <form onSubmit={create} className="flex flex-col gap-3">
            <Field label={t("Name")}>
              <input
                className={inputClass}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={64}
                required
              />
            </Field>
            <Field
              label={t("Slug")}
              hint={t("lowercase, starts with a letter")}
            >
              <input
                className={inputClass}
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                pattern="[a-z][a-z0-9-]{0,31}"
                required
              />
            </Field>
            <Field label={t("Description")}>
              <textarea
                className={`${inputClass} min-h-20`}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={512}
              />
            </Field>
            {error ? <p className="text-sm text-[#8f1d14]">{error}</p> : null}
            <Btn type="submit" variant="primary" disabled={busy}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              {t("Create project")}
            </Btn>
          </form>
        </Card>
      ) : null}
    </div>
  );
}

function UploadButton({
  project,
  notify,
  onDone,
}: {
  project: ProjectView;
  notify: (text: string, tone?: "ok" | "error") => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      notify(t("Upload a .zip source archive."), "error");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify(t("The source zip is limited to 8 MB."), "error");
      return;
    }
    setBusy(true);
    try {
      await api(`projects/${project.id}/source`, {
        method: "PUT",
        headers: { "content-type": "application/zip" },
        body: file,
      });
      notify(t("Source uploaded."));
      onDone();
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <label
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#d9e4e0] bg-white px-3 py-1.5 text-sm font-semibold text-[#24443c] transition hover:bg-[#f2f7f5] ${
        busy ? "cursor-wait opacity-55" : ""
      }`}
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Upload className="h-3.5 w-3.5" />
      )}
      {t("Upload")}
      <input
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={pick}
        disabled={busy}
      />
    </label>
  );
}

/* ------------------------------------------------------------------ *
 * Builds
 * ------------------------------------------------------------------ */

function BuildsTab({
  app,
  canWrite,
  notify,
  projectId,
  setProjectId,
}: {
  app: AppView;
  canWrite: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
  projectId: string | null;
  setProjectId: (id: string | null) => void;
}) {
  const { lang, t } = useI18n();
  const projects = useAsync(
    () => api<{ items: ProjectView[] }>(`apps/${app.appId}/projects`),
    [app.appId],
  );
  const builds = useAsync(
    () =>
      projectId
        ? api<{ items: BuildView[] }>(`projects/${projectId}/builds`)
        : Promise.resolve({ items: [] as BuildView[] }),
    [projectId],
  );
  const [version, setVersion] = useState("1.0.0");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!projectId && projects.data?.items.length)
      setProjectId(projects.data.items[0].id);
  }, [projects.data, projectId, setProjectId]);

  const active = builds.data?.items.some(
    (build) => build.status === "QUEUED" || build.status === "RUNNING",
  );
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(builds.reload, 5000);
    return () => window.clearInterval(timer);
  }, [active, builds.reload]);

  async function start(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    setBusy(true);
    try {
      await api<BuildView>(`projects/${projectId}/builds`, {
        method: "POST",
        body: JSON.stringify({ version }),
      });
      builds.reload();
      notify(t("Build queued."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: "cancel" | "retry") {
    try {
      await api(`builds/${id}/${action}`, { method: "POST" });
      builds.reload();
      notify(t(action === "cancel" ? "Build cancelled." : "Build re-queued."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    }
  }

  async function openPackage(id: string) {
    try {
      const pkg = await api<{ download: { url: string } }>(
        `builds/${id}/package`,
      );
      window.open(pkg.download.url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      notify(t(message(cause)), "error");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title={t("Builds")}
          hint={t(
            "The API queues a job; the worker compiles it and reports the result.",
          )}
          action={
            <Btn onClick={builds.reload} title={t("Refresh")}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Btn>
          }
        />
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <Field label={t("Project")}>
              <select
                className={inputClass}
                value={projectId ?? ""}
                onChange={(event) => {
                  setProjectId(event.target.value || null);
                  setDetailId(null);
                }}
              >
                <option value="">{t("Select a project…")}</option>
                {projects.data?.items.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name} ({project.slug})
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {canWrite ? (
            <form onSubmit={start} className="flex items-end gap-2">
              <Field label={t("Version")}>
                <input
                  className={`${inputClass} w-32`}
                  value={version}
                  onChange={(event) => setVersion(event.target.value)}
                  pattern="\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?"
                  required
                />
              </Field>
              <Btn
                type="submit"
                variant="primary"
                disabled={busy || !projectId}
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Package className="h-4 w-4" />
                )}
                {t("Build")}
              </Btn>
            </form>
          ) : null}
        </div>
        {projects.data?.items.length === 0 ? (
          <p className="mt-3 text-sm text-[#8a5a00]">
            {t("Create a project first.")}
          </p>
        ) : null}
      </Card>

      <Card>
        {builds.loading && !builds.data ? <Loading /> : null}
        {builds.error ? (
          <ErrorLine message={builds.error} onRetry={builds.reload} />
        ) : null}
        {builds.data ? (
          builds.data.items.length === 0 ? (
            <Empty>
              {projectId
                ? t("No builds for this project yet.")
                : t("Select a project.")}
            </Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-[#8aa09a]">
                  <tr>
                    <th className="pb-2 font-bold">{t("Version")}</th>
                    <th className="pb-2 font-bold">{t("Status")}</th>
                    <th className="pb-2 font-bold">{t("Source")}</th>
                    <th className="pb-2 font-bold">{t("Attempts")}</th>
                    <th className="pb-2 font-bold">{t("Created")}</th>
                    <th className="pb-2 font-bold">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {builds.data.items.map((build) => (
                    <tr key={build.id} className="border-t border-[#eef3f1]">
                      <td className="py-2 pr-2 font-mono text-xs">
                        {build.version}
                      </td>
                      <td className="py-2 pr-2">
                        <Badge tone={statusTone(build.status)}>
                          {build.status}
                        </Badge>
                        {build.cancelRequested ? (
                          <span className="ml-1 text-[11px] text-[#8a5a00]">
                            {t("stop requested")}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-2 text-xs">
                        r{build.sourceRevision}
                      </td>
                      <td className="py-2 pr-2 text-xs">{build.attempts}</td>
                      <td className="py-2 pr-2 text-xs">
                        {formatDate(build.createdAt, lang)}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          <Btn onClick={() => setDetailId(build.id)}>
                            {t("Log")}
                          </Btn>
                          {canWrite &&
                          (build.status === "QUEUED" ||
                            build.status === "RUNNING") ? (
                            <Btn onClick={() => void act(build.id, "cancel")}>
                              {t("Cancel")}
                            </Btn>
                          ) : null}
                          {canWrite &&
                          (build.status === "FAILED" ||
                            build.status === "CANCELLED") ? (
                            <Btn onClick={() => void act(build.id, "retry")}>
                              <RotateCcw className="h-3 w-3" /> {t("Retry")}
                            </Btn>
                          ) : null}
                          {build.status === "SUCCEEDED" ? (
                            <Btn onClick={() => void openPackage(build.id)}>
                              <Download className="h-3 w-3" /> {t("Package")}
                            </Btn>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </Card>

      {detailId ? (
        <BuildDetailCard
          id={detailId}
          notify={notify}
          onClose={() => setDetailId(null)}
        />
      ) : null}
    </div>
  );
}

function BuildDetailCard({
  id,
  notify,
  onClose,
}: {
  id: string;
  notify: (text: string, tone?: "ok" | "error") => void;
  onClose: () => void;
}) {
  const { lang, t } = useI18n();
  const detail = useAsync(() => api<BuildDetail>(`builds/${id}`), [id]);

  async function openPackage() {
    try {
      const pkg = await api<{ download: { url: string } }>(
        `builds/${id}/package`,
      );
      window.open(pkg.download.url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      notify(t(message(cause)), "error");
    }
  }

  return (
    <Card>
      <SectionHead
        title={t("Build detail")}
        hint={short(id, 18)}
        action={
          <div className="flex gap-1">
            <Btn onClick={detail.reload}>
              <RefreshCw className="h-3.5 w-3.5" /> {t("Refresh")}
            </Btn>
            <Btn onClick={onClose}>
              <X className="h-3.5 w-3.5" />
            </Btn>
          </div>
        }
      />
      {detail.loading && !detail.data ? <Loading /> : null}
      {detail.error ? (
        <ErrorLine message={detail.error} onRetry={detail.reload} />
      ) : null}
      {detail.data ? (
        <div className="flex flex-col gap-3">
          <dl className="grid gap-3 sm:grid-cols-4">
            <Kv label={t("Status")}>
              <Badge tone={statusTone(detail.data.status)}>
                {detail.data.status}
              </Badge>
            </Kv>
            <Kv label={t("Version")}>{detail.data.version}</Kv>
            <Kv label={t("Source")}>r{detail.data.sourceRevision}</Kv>
            <Kv label={t("Attempts")}>{detail.data.attempts}</Kv>
            <Kv label={t("Started")}>
              {formatDate(detail.data.startedAt, lang)}
            </Kv>
            <Kv label={t("Finished")}>
              {formatDate(detail.data.finishedAt, lang)}
            </Kv>
            <Kv label={t("Artifact")}>
              {detail.data.artifact
                ? `${formatBytes(detail.data.artifact.bytes)} · ${short(
                    detail.data.artifact.sha256,
                    16,
                  )}`
                : "—"}
            </Kv>
            <Kv label={t("Diagnostics")}>{detail.data.diagnostics.length}</Kv>
          </dl>
          {detail.data.error ? (
            <p className="rounded-lg border border-[#f3c9c4] bg-[#fdf3f2] px-3 py-2 text-sm text-[#8f1d14]">
              <strong>{detail.data.error.code}</strong>{" "}
              {detail.data.error.message}
            </p>
          ) : null}
          {detail.data.artifact ? (
            <div>
              <Btn onClick={() => void openPackage()}>
                <Download className="h-3.5 w-3.5" /> {t("Download package")}
              </Btn>
            </div>
          ) : null}
          <pre className="max-h-80 overflow-auto rounded-xl bg-[#12211d] p-3 font-mono text-[11px] leading-relaxed text-[#d8f3e9]">
            {detail.data.log || t("(no log)")}
          </pre>
        </div>
      ) : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 * Versions
 * ------------------------------------------------------------------ */

function VersionsTab({
  app,
  canWrite,
  notify,
}: {
  app: AppView;
  canWrite: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const { t } = useI18n();
  const versions = useAsync(
    () => api<{ items: VersionView[] }>(`apps/${app.appId}/versions`),
    [app.appId],
  );

  return (
    <Card>
      <SectionHead
        title={t("Versions")}
        hint={t(
          "A successful build creates a published version. Revocation is one-way.",
        )}
        action={
          <Btn onClick={versions.reload}>
            <RefreshCw className="h-3.5 w-3.5" /> {t("Refresh")}
          </Btn>
        }
      />
      {versions.loading && !versions.data ? <Loading /> : null}
      {versions.error ? (
        <ErrorLine message={versions.error} onRetry={versions.reload} />
      ) : null}
      {versions.data ? (
        versions.data.items.length === 0 ? (
          <Empty>
            {t("No versions yet. A successful build creates the first one.")}
          </Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {versions.data.items.map((version) => (
              <VersionRow
                key={version.id}
                version={version}
                canWrite={canWrite}
                notify={notify}
                onDone={versions.reload}
              />
            ))}
          </ul>
        )
      ) : null}
    </Card>
  );
}

function VersionRow({
  version,
  canWrite,
  notify,
  onDone,
}: {
  version: VersionView;
  canWrite: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
  onDone: () => void;
}) {
  const { lang, t } = useI18n();
  const [mode, setMode] = useState<"idle" | "notes" | "revoke">("idle");
  const [notes, setNotes] = useState(version.releaseNotes);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function saveNotes() {
    setBusy(true);
    try {
      await api(`versions/${version.id}`, {
        method: "PATCH",
        body: JSON.stringify({ releaseNotes: notes }),
      });
      setMode("idle");
      notify(t("Release notes saved."));
      onDone();
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      await api(`versions/${version.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "REVOKED", reason }),
      });
      setMode("idle");
      notify(t("Version revoked."));
      onDone();
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-[#e0e8e5] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold">
              {version.version}
            </span>
            <Badge tone={statusTone(version.status)}>{version.status}</Badge>
            {version.channels.map((channel) => (
              <Badge key={channel} tone="blue">
                {channel}
              </Badge>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-[#7c918b]">
            {formatBytes(version.bytes)} · sha {short(version.sha256, 16)} ·{" "}
            {formatDate(version.publishedAt, lang)}
          </p>
          {version.releaseNotes ? (
            <p className="mt-1 text-xs text-[#4b655e]">
              {version.releaseNotes}
            </p>
          ) : null}
          {version.status === "REVOKED" && version.revokeReason ? (
            <p className="mt-1 text-xs text-[#8f1d14]">
              {t("Revoked: {reason}", { reason: version.revokeReason })}
            </p>
          ) : null}
        </div>
        {canWrite && version.status === "PUBLISHED" ? (
          <div className="flex gap-1">
            <Btn onClick={() => setMode(mode === "notes" ? "idle" : "notes")}>
              {t("Notes")}
            </Btn>
            <Btn
              variant="danger"
              onClick={() => setMode(mode === "revoke" ? "idle" : "revoke")}
            >
              {t("Revoke")}
            </Btn>
          </div>
        ) : null}
      </div>
      {mode === "notes" ? (
        <div className="mt-3 flex flex-col gap-2">
          <textarea
            className={`${inputClass} min-h-20`}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={2000}
            placeholder={t("What changed in this version?")}
          />
          <div className="flex gap-2">
            <Btn
              variant="primary"
              onClick={() => void saveNotes()}
              disabled={busy}
            >
              {t("Save notes")}
            </Btn>
            <Btn onClick={() => setMode("idle")}>{t("Cancel")}</Btn>
          </div>
        </div>
      ) : null}
      {mode === "revoke" ? (
        <div className="mt-3 flex flex-col gap-2">
          <input
            className={inputClass}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            placeholder={t("Why is this version revoked?")}
          />
          <div className="flex gap-2">
            <Btn
              variant="danger"
              onClick={() => void revoke()}
              disabled={busy || reason.trim().length === 0}
            >
              {t("Confirm revoke")}
            </Btn>
            <Btn onClick={() => setMode("idle")}>{t("Cancel")}</Btn>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ *
 * Releases
 * ------------------------------------------------------------------ */

function ReleasesTab({
  app,
  canWrite,
  notify,
}: {
  app: AppView;
  canWrite: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const { lang, t } = useI18n();
  const releases = useAsync(
    () => api<ReleaseHistory>(`apps/${app.appId}/releases`),
    [app.appId],
  );
  const versions = useAsync(
    () => api<{ items: VersionView[] }>(`apps/${app.appId}/versions`),
    [app.appId],
  );
  const [channel, setChannel] = useState<ReleaseView["channel"]>("stable");
  const [versionId, setVersionId] = useState("");
  const [rollout, setRollout] = useState("100");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const published =
    versions.data?.items.filter((version) => version.status === "PUBLISHED") ??
    [];
  const current = releases.data?.items.find(
    (entry) => entry.channel === channel,
  );

  useEffect(() => {
    if (!versionId && published.length > 0) setVersionId(published[0].id);
  }, [published, versionId]);

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!versionId) return;
    setBusy(true);
    try {
      const percent = Number(rollout);
      await api(`apps/${app.appId}/releases`, {
        method: "POST",
        body: JSON.stringify({
          channel,
          versionId,
          rolloutPercent: percent,
          note,
          ...(current ? { expectedUpdatedAt: current.updatedAt } : {}),
        }),
      });
      setNote("");
      releases.reload();
      notify(t("Published to {channel}.", { channel }));
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  async function rollback(release: ReleaseView) {
    const reason = window.prompt(
      t("Roll {channel} back to {version}?", {
        channel: release.channel,
        version: release.previousVersion?.version ?? t("the previous version"),
      }),
      "",
    );
    if (reason === null) return;
    try {
      await api(`releases/${release.id}/rollback`, {
        method: "POST",
        body: JSON.stringify({ note: reason }),
      });
      releases.reload();
      notify(t("Rolled back."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title={t("Channels")}
          hint={t(
            "One current release per channel. Below 100% the previous version serves the rest.",
          )}
          action={
            <Btn onClick={releases.reload}>
              <RefreshCw className="h-3.5 w-3.5" /> {t("Refresh")}
            </Btn>
          }
        />
        {releases.loading && !releases.data ? <Loading /> : null}
        {releases.error ? (
          <ErrorLine message={releases.error} onRetry={releases.reload} />
        ) : null}
        {releases.data ? (
          releases.data.items.length === 0 ? (
            <Empty>{t("Nothing published yet.")}</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-[#8aa09a]">
                  <tr>
                    <th className="pb-2 font-bold">{t("Channel")}</th>
                    <th className="pb-2 font-bold">{t("Version")}</th>
                    <th className="pb-2 font-bold">{t("Previous")}</th>
                    <th className="pb-2 font-bold">{t("Rollout")}</th>
                    <th className="pb-2 font-bold">{t("Updated")}</th>
                    <th className="pb-2 font-bold">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {releases.data.items.map((release) => (
                    <tr key={release.id} className="border-t border-[#eef3f1]">
                      <td className="py-2 pr-2">
                        <Badge tone="blue">{release.channel}</Badge>
                      </td>
                      <td className="py-2 pr-2 font-mono text-xs">
                        {release.version.version}
                        <span className="ml-1 text-[#7c918b]">
                          {release.version.status}
                        </span>
                      </td>
                      <td className="py-2 pr-2 font-mono text-xs">
                        {release.previousVersion?.version ?? "—"}
                      </td>
                      <td className="py-2 pr-2 text-xs">
                        {release.rolloutPercent}%
                      </td>
                      <td className="py-2 pr-2 text-xs">
                        {formatDate(release.updatedAt, lang)}
                      </td>
                      <td className="py-2">
                        {canWrite && release.previousVersion ? (
                          <Btn onClick={() => void rollback(release)}>
                            <RotateCcw className="h-3 w-3" /> {t("Rollback")}
                          </Btn>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </Card>

      {canWrite ? (
        <Card>
          <SectionHead
            title={t("Publish")}
            hint={t(
              "A publish moves the channel pointer; it never rewrites a package.",
            )}
          />
          {published.length === 0 ? (
            <p className="text-sm text-[#8a5a00]">
              {t(
                "A successful build is needed before anything can be published.",
              )}
            </p>
          ) : (
            <form onSubmit={publish} className="grid gap-3 sm:grid-cols-4">
              <Field label={t("Channel")}>
                <select
                  className={inputClass}
                  value={channel}
                  onChange={(event) =>
                    setChannel(event.target.value as ReleaseView["channel"])
                  }
                >
                  <option value="stable">stable</option>
                  <option value="beta">beta</option>
                  <option value="canary">canary</option>
                  <option value="dev">dev</option>
                </select>
              </Field>
              <Field label={t("Version")}>
                <select
                  className={inputClass}
                  value={versionId}
                  onChange={(event) => setVersionId(event.target.value)}
                >
                  {published.map((version) => (
                    <option key={version.id} value={version.id}>
                      {version.version}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("Rollout %")}>
                <input
                  className={inputClass}
                  type="number"
                  min={1}
                  max={100}
                  value={rollout}
                  onChange={(event) => setRollout(event.target.value)}
                />
              </Field>
              <Field label={t("Note")}>
                <input
                  className={inputClass}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={500}
                />
              </Field>
              <div className="sm:col-span-4">
                <Btn type="submit" variant="primary" disabled={busy}>
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  {t("Publish")}
                </Btn>
              </div>
            </form>
          )}
        </Card>
      ) : null}

      {releases.data && releases.data.events.length > 0 ? (
        <Card>
          <SectionHead
            title={t("Release history")}
            hint={t("The last 50 events, newest first.")}
          />
          <ul className="flex flex-col gap-1.5 text-sm">
            {releases.data.events.map((event) => (
              <li
                key={event.id}
                className="flex flex-wrap items-center gap-2 border-b border-[#f0f4f2] pb-1.5 last:border-0"
              >
                <Badge tone={event.action === "ROLLBACK" ? "amber" : "gray"}>
                  {event.action}
                </Badge>
                <span className="font-semibold">{event.channel}</span>
                <span className="font-mono text-[11px] text-[#7c918b]">
                  {short(event.versionId, 8)}
                </span>
                <span className="text-xs text-[#7c918b]">
                  {event.rolloutPercent}%
                </span>
                <span className="ml-auto text-[11px] text-[#7c918b]">
                  {formatDate(event.createdAt, lang)}
                </span>
                {event.note ? (
                  <span className="w-full text-xs text-[#6b827b]">
                    {event.note}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Permissions
 * ------------------------------------------------------------------ */

function PermissionsTab({
  app,
  canWrite,
  notify,
}: {
  app: AppView;
  canWrite: boolean;
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const { t } = useI18n();
  const view = useAsync(
    () => api<PermissionsView>(`apps/${app.appId}/permissions`),
    [app.appId],
  );
  const catalog = useAsync(() => api<Catalog>("permissions/catalog"), []);
  const [checked, setChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (view.data) setChecked(view.data.declared);
  }, [view.data]);

  async function save() {
    setBusy(true);
    try {
      await api(`apps/${app.appId}/permissions`, {
        method: "POST",
        body: JSON.stringify({ permissions: checked }),
      });
      view.reload();
      notify(t("Declaration saved. It applies to the next build."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <SectionHead
          title={t("Permission catalog")}
          hint={t("The contracts catalog; the same list every host enforces.")}
        />
        {catalog.loading && !catalog.data ? <Loading /> : null}
        {catalog.error ? (
          <ErrorLine message={catalog.error} onRetry={catalog.reload} />
        ) : null}
        {catalog.data ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {catalog.data.permissions.map((permission) => (
              <label
                key={permission.id}
                className={`flex items-start gap-2 rounded-xl border p-2.5 text-sm ${
                  checked.includes(permission.id)
                    ? "border-[#9fd4c8] bg-[#f1faf7]"
                    : "border-[#e0e8e5]"
                }`}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[#0f766e]"
                  checked={checked.includes(permission.id)}
                  disabled={!canWrite}
                  onChange={(event) =>
                    setChecked((current) =>
                      event.target.checked
                        ? [...current, permission.id]
                        : current.filter((id) => id !== permission.id),
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-xs font-bold">
                    {permission.id}
                  </span>
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {permission.implicit ? (
                      <Badge tone="gray">{t("implicit")}</Badge>
                    ) : null}
                    {permission.prompted ? (
                      <Badge tone="amber">{t("prompted")}</Badge>
                    ) : null}
                    {permission.systemPermission ? (
                      <Badge tone="blue">{permission.systemPermission}</Badge>
                    ) : null}
                  </span>
                </span>
              </label>
            ))}
          </div>
        ) : null}
        {canWrite ? (
          <div className="mt-4 flex items-center gap-2">
            <Btn
              variant="primary"
              onClick={() => void save()}
              disabled={busy || !catalog.data}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {t("Save declaration")}
            </Btn>
            <Btn
              onClick={() => {
                if (view.data) setChecked(view.data.declared);
              }}
            >
              {t("Reset")}
            </Btn>
          </div>
        ) : null}
      </Card>

      <Card>
        <SectionHead title={t("What users run")} />
        {view.loading && !view.data ? <Loading /> : null}
        {view.error ? (
          <ErrorLine message={view.error} onRetry={view.reload} />
        ) : null}
        {view.data ? (
          <dl className="flex flex-col gap-3">
            <Kv label={t("Declared (next build)")}>
              {view.data.declared.length > 0
                ? view.data.declared.join(", ")
                : t("None")}
            </Kv>
            <Kv label={t("Stable release")}>
              {view.data.released === null
                ? t("No release yet")
                : view.data.released.length > 0
                  ? view.data.released.join(", ")
                  : t("None")}
            </Kv>
            <Kv label={t("Added next build")}>
              {view.data.pending.added.length > 0
                ? view.data.pending.added.join(", ")
                : t("None")}
            </Kv>
            <Kv label={t("Removed next build")}>
              {view.data.pending.removed.length > 0
                ? view.data.pending.removed.join(", ")
                : t("None")}
            </Kv>
            <p className="text-xs text-[#7c918b]">
              {t(
                "A declaration change only reaches users through a new build; a published package is immutable.",
              )}
            </p>
          </dl>
        ) : null}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Analytics
 * ------------------------------------------------------------------ */

function AnalyticsTab({ app }: { app: AppView }) {
  const { lang, t } = useI18n();
  const [days, setDays] = useState(30);
  const summary = useAsync(
    () => api<AnalyticsSummary>(`apps/${app.appId}/analytics?days=${days}`),
    [app.appId, days],
  );

  const events =
    summary.data?.events.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const opens =
    summary.data?.versions.reduce((sum, row) => sum + row.opens, 0) ?? 0;
  const errors =
    summary.data?.errors.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const maxDaily = Math.max(
    1,
    ...(summary.data?.daily.map((row) => row.events) ?? []),
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title={t("Analytics")}
          hint={t("Aggregated from the six telemetry events; 1–90 days.")}
          action={
            <div className="flex items-center gap-2">
              <select
                className={`${inputClass} w-28`}
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
              >
                {[1, 7, 30, 90].map((value) => (
                  <option key={value} value={value}>
                    {value} {t("day")}
                  </option>
                ))}
              </select>
              <Btn onClick={summary.reload} title={t("Refresh")}>
                <RefreshCw className="h-3.5 w-3.5" />
              </Btn>
            </div>
          }
        />
        {summary.loading && !summary.data ? <Loading /> : null}
        {summary.error ? (
          <ErrorLine message={summary.error} onRetry={summary.reload} />
        ) : null}
        {summary.data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat
                label={t("Events")}
                value={events}
                icon={<Activity className="h-4 w-4" />}
              />
              <Stat
                label={t("Opens")}
                value={opens}
                icon={<LayoutDashboard className="h-4 w-4" />}
              />
              <Stat
                label={t("Errors")}
                value={errors}
                icon={<AlertTriangle className="h-4 w-4" />}
              />
            </div>
            <div className="mt-4 flex flex-col gap-1">
              {summary.data.daily.length === 0 ? (
                <Empty>{t("No telemetry in this window.")}</Empty>
              ) : (
                summary.data.daily.map((row) => (
                  <div
                    key={row.date}
                    className="flex items-center gap-2 text-xs"
                  >
                    <span className="w-20 shrink-0 text-[#7c918b]">
                      {row.date}
                    </span>
                    <span className="h-3 flex-1 overflow-hidden rounded-full bg-[#eef3f1]">
                      <span
                        className="block h-full rounded-full bg-[#0f766e]"
                        style={{
                          width: `${Math.max(
                            row.events > 0 ? 2 : 0,
                            Math.round((row.events / maxDaily) * 100),
                          )}%`,
                        }}
                      />
                    </span>
                    <span className="w-20 shrink-0 text-right text-[#4b655e]">
                      {t("{count} ev · {opens} open", {
                        count: row.events,
                        opens: row.opens,
                      })}
                    </span>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}
      </Card>

      {summary.data ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <SectionHead title={t("Events")} />
            {summary.data.events.length === 0 ? (
              <Empty>{t("No events.")}</Empty>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {summary.data.events.map((row) => (
                  <li
                    key={row.event}
                    className="flex items-center justify-between border-b border-[#f0f4f2] pb-1 last:border-0"
                  >
                    <span className="font-mono text-xs">{row.event}</span>
                    <span className="font-bold">{row.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <SectionHead title={t("Opens by version")} />
            {summary.data.versions.length === 0 ? (
              <Empty>{t("No opens.")}</Empty>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {summary.data.versions.map((row) => (
                  <li
                    key={row.version}
                    className="flex items-center justify-between border-b border-[#f0f4f2] pb-1 last:border-0"
                  >
                    <span className="font-mono text-xs">
                      {row.version || t("unknown")}
                    </span>
                    <span className="font-bold">{row.opens}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="md:col-span-2">
            <SectionHead title={t("Errors")} />
            {summary.data.errors.length === 0 ? (
              <Empty>{t("No error codes.")}</Empty>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {summary.data.errors.map((row) => (
                  <li
                    key={row.errorCode}
                    className="flex flex-wrap items-center gap-2 border-b border-[#f0f4f2] pb-1 last:border-0"
                  >
                    <span className="font-mono text-xs">{row.errorCode}</span>
                    <span className="font-bold">{row.count}</span>
                    <span className="ml-auto text-[11px] text-[#7c918b]">
                      {t("last {date}", {
                        date: formatDate(row.lastSeenAt, lang),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[#e0e8e5] p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#8aa09a]">
        {icon}
        {label}
      </div>
      <p className="mt-1 text-2xl font-extrabold">{value}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Crashes
 * ------------------------------------------------------------------ */

function CrashesTab({ app }: { app: AppView }) {
  const { lang, t } = useI18n();
  const [days, setDays] = useState(30);
  const [selected, setSelected] = useState<string | null>(null);
  const crashes = useAsync(
    () => api<CrashList>(`apps/${app.appId}/crashes?days=${days}`),
    [app.appId, days],
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title={t("Crashes")}
          hint={t("Grouped by fingerprint; the reporting user is never shown.")}
          action={
            <div className="flex items-center gap-2">
              <select
                className={`${inputClass} w-28`}
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
              >
                {[1, 7, 30, 90].map((value) => (
                  <option key={value} value={value}>
                    {value} {t("day")}
                  </option>
                ))}
              </select>
              <Btn onClick={crashes.reload} title={t("Refresh")}>
                <RefreshCw className="h-3.5 w-3.5" />
              </Btn>
            </div>
          }
        />
        {crashes.loading && !crashes.data ? <Loading /> : null}
        {crashes.error ? (
          <ErrorLine message={crashes.error} onRetry={crashes.reload} />
        ) : null}
        {crashes.data ? (
          crashes.data.groups.length === 0 ? (
            <Empty>{t("No crashes in this window.")}</Empty>
          ) : (
            <>
              <p className="mb-2 text-xs text-[#7c918b]">
                {t("{count} reports in {days} days", {
                  count: crashes.data.total,
                  days: crashes.data.days,
                })}
              </p>
              <ul className="flex flex-col gap-2">
                {crashes.data.groups.map((group) => (
                  <li key={group.fingerprint}>
                    <button
                      type="button"
                      onClick={() =>
                        setSelected(
                          selected === group.latestId ? null : group.latestId,
                        )
                      }
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        selected === group.latestId
                          ? "border-[#9fd4c8] bg-[#f1faf7]"
                          : "border-[#e0e8e5] hover:bg-[#f8fbfa]"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {group.message}
                          </p>
                          <p className="text-[11px] text-[#7c918b]">
                            {group.platform || t("unknown platform")} · v
                            {group.latestVersion} ·{" "}
                            {t("first {date}", {
                              date: formatDate(group.firstSeenAt, lang),
                            })}
                          </p>
                        </div>
                        <div className="text-right">
                          <Badge tone="red">{group.count}×</Badge>
                          <p className="mt-1 text-[11px] text-[#7c918b]">
                            {t("last {date}", {
                              date: formatDate(group.lastSeenAt, lang),
                            })}
                          </p>
                        </div>
                      </div>
                    </button>
                    {selected === group.latestId ? (
                      <CrashDetail id={group.latestId} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )
        ) : null}
      </Card>
    </div>
  );
}

function CrashDetail({ id }: { id: string }) {
  const { lang, t } = useI18n();
  const detail = useAsync(() => api<CrashReport>(`crashes/${id}`), [id]);

  return (
    <div className="mt-2 rounded-xl border border-[#e0e8e5] bg-[#f8fbfa] p-3">
      {detail.loading && !detail.data ? <Loading /> : null}
      {detail.error ? (
        <ErrorLine message={detail.error} onRetry={detail.reload} />
      ) : null}
      {detail.data ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">{detail.data.message}</p>
          <p className="text-[11px] text-[#7c918b]">
            v{detail.data.version} · {detail.data.platform || t("unknown")} ·{" "}
            {formatDate(detail.data.createdAt, lang)}
          </p>
          <pre className="max-h-72 overflow-auto rounded-lg bg-[#12211d] p-3 font-mono text-[11px] leading-relaxed text-[#d8f3e9]">
            {detail.data.stack || t("(no stack)")}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
