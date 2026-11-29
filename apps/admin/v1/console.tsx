"use client";

import {
  AlertTriangle,
  Ban,
  Boxes,
  Bug,
  Check,
  Download,
  KeyRound,
  LayoutList,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

/* ------------------------------------------------------------------ *
 * Types: the shapes `/api/admin/v1` and `/api/admin/session` return.
 * ------------------------------------------------------------------ */

type Session = {
  userId: string;
  nickname: string;
  qchatId: string;
  email: string;
  role: string;
  permissions: string[];
  fullAdmin: boolean;
};

type AdminApp = {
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

type AdminKey = {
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

type Page<T> = { items: T[]; total: number; limit: number; offset: number };

type CrashGroup = {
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

type CrashList = {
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

type AuditRecord = {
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

type AuditVerification = {
  checked: number;
  intact: boolean;
  firstBrokenSeq: number | null;
  headSeq: number | null;
};

type AuditPage = {
  items: AuditRecord[];
  nextCursor: string | null;
  verification: AuditVerification | null;
};

/* ------------------------------------------------------------------ *
 * Errors and the proxy client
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
  FORBIDDEN: "This account cannot manage Mini Apps.",
  VALIDATION_ERROR: "Some fields are invalid.",
  INVALID_CREDENTIALS: "Incorrect QChat ID or password.",
  ACCOUNT_DISABLED: "This account is disabled.",
  APP_NOT_FOUND: "App not found.",
  APP_NOT_PUBLISHED: "Only a published app can be suspended.",
  APP_ALREADY_SUSPENDED: "This app is already suspended.",
  APP_ALREADY_REVOKED: "This app is already revoked.",
  APP_REVOKED: "This app is revoked and cannot change again.",
  KEY_NOT_FOUND: "API key not found.",
  KEY_ALREADY_REVOKED: "This key is already revoked.",
  CRASH_NOT_FOUND: "Crash report not found.",
  INVALID_RANGE: "The start of the range is after its end.",
  INVALID_EXPORT: "An export cannot be paged or verified.",
  CSRF_REQUIRED: "The request was blocked. Reload and retry.",
};

function message(error: unknown): string {
  if (error instanceof ApiError) return ERROR_TEXT[error.code] ?? error.code;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}

/// Every call goes through the admin proxy: the httpOnly refresh cookie is
/// exchanged server-side, so no access token ever reaches this code.
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = init.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") headers.set("x-qchat-csrf", "1");
  if (typeof init.body === "string")
    headers.set("content-type", "application/json");
  const response = await fetch(`/api/admin/v1/${path}`, {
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

function params(entries: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(entries))
    if (value !== undefined && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}

/* ------------------------------------------------------------------ *
 * Formatting and small UI
 * ------------------------------------------------------------------ */

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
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
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${styles} ${className}`}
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

function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: Tone }) {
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
      return "green";
    case "REVOKED":
      return "red";
    case "SUSPENDED":
      return "amber";
    default:
      return "gray";
  }
}

function Loading() {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-[#6b827b]">
      <Loader2 className="h-4 w-4 animate-spin" /> Loading…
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
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#f3c9c4] bg-[#fdf3f2] px-4 py-3 text-sm text-[#8f1d14]">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{text}</span>
      {onRetry ? (
        <Btn onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" /> Retry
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

function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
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

/* ------------------------------------------------------------------ *
 * Console shell
 * ------------------------------------------------------------------ */

type Section = "apps" | "keys" | "crashes" | "audit";

const SECTIONS: {
  id: Section;
  label: string;
  hint: string;
  icon: typeof Boxes;
  permission: "miniapps" | "audit";
}[] = [
  { id: "apps", label: "Apps", hint: "Suspend or revoke an app", icon: LayoutList, permission: "miniapps" },
  { id: "keys", label: "API keys", hint: "Revoke a leaked key", icon: KeyRound, permission: "miniapps" },
  { id: "crashes", label: "Crashes", hint: "Triage across apps", icon: Bug, permission: "miniapps" },
  { id: "audit", label: "Audit log", hint: "Who changed what", icon: ShieldCheck, permission: "audit" },
];

export default function AdminConsole() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [section, setSection] = useState<Section>("apps");
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(
    null,
  );

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 4500);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch("/api/admin/session", { cache: "no-store" });
        setSession(response.ok ? ((await response.json()) as Session) : null);
      } catch {
        setSession(null);
      }
    })();
  }, []);

  useEffect(() => {
    const expired = () => setSession(null);
    window.addEventListener("qchat:unauthorized", expired);
    return () => window.removeEventListener("qchat:unauthorized", expired);
  }, []);

  const allowed = useCallback(
    (entry: (typeof SECTIONS)[number]) =>
      Boolean(
        session &&
          (session.fullAdmin || session.permissions.includes(entry.permission)),
      ),
    [session],
  );

  useEffect(() => {
    if (!session) return;
    const current = SECTIONS.find((entry) => entry.id === section);
    if (!current || !allowed(current))
      setSection(
        SECTIONS.find((entry) => allowed(entry))?.id ?? "apps",
      );
  }, [session, section, allowed]);

  async function signOut() {
    await fetch("/api/admin/session", { method: "DELETE" }).catch(() => {});
    setSession(null);
  }

  if (session === undefined)
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f7f8]">
        <Loading />
      </main>
    );

  if (session === null) return <SignIn onSignedIn={setSession} />;

  const visible = SECTIONS.filter((entry) => allowed(entry));

  return (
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
        <aside className="flex w-full shrink-0 flex-col gap-4 md:w-64">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#0f766e] text-white">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold leading-tight">QChat Admin</p>
              <p className="truncate text-xs text-[#6b827b]">
                {session.nickname || session.qchatId}
              </p>
            </div>
          </div>

          <nav className="flex flex-col gap-1 rounded-xl border border-[#e0e8e5] bg-white p-2">
            {visible.map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSection(entry.id)}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                    section === entry.id
                      ? "bg-[#eaf6f2] text-[#0b5f59]"
                      : "text-[#2a4a42] hover:bg-[#f4f8f6]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {entry.label}
                    </span>
                    <span className="block truncate text-[11px] text-[#7c918b]">
                      {entry.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center justify-between rounded-xl border border-[#e0e8e5] bg-white px-3 py-2 text-xs text-[#6b827b]">
            <span className="truncate">
              {session.role === "ADMIN" ? "Full admin" : session.permissions.join(", ")}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-bold text-[#0f766e] hover:bg-[#eef7f4]"
            >
              <LogOut className="h-3.5 w-3.5" /> Out
            </button>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          {section === "apps" ? <AppsSection notify={notify} /> : null}
          {section === "keys" ? <KeysSection notify={notify} /> : null}
          {section === "crashes" ? <CrashesSection /> : null}
          {section === "audit" ? <AuditSection /> : null}
        </main>
      </div>
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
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
      setError(message(cause));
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
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#0f766e] text-white">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <h1 className="mt-4 text-xl font-extrabold">QChat Admin</h1>
        <p className="mt-1 text-sm text-[#6b827b]">
          Operator sign-in. Only accounts with a management section can enter.
        </p>
        <div className="mt-5 flex flex-col gap-3">
          <Field label="QChat ID or email">
            <input
              className={inputClass}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              autoComplete="username"
              required
            />
          </Field>
          <Field label="Password">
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
          Sign in
        </Btn>
      </form>
    </main>
  );
}

/* ------------------------------------------------------------------ *
 * Reason dialog
 * ------------------------------------------------------------------ */

function ReasonDialog({
  title,
  hint,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string;
  hint: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onConfirm(reason.trim());
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#102a24]/40 px-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-[#e0e8e5] bg-white p-6 shadow-[0_20px_50px_rgba(16,42,36,0.22)]"
      >
        <h2 className="text-base font-extrabold">{title}</h2>
        <p className="mt-1 text-sm text-[#6b827b]">{hint}</p>
        <div className="mt-4">
          <Field
            label="Reason"
            hint="Stored on the record and shown to the developer. 3–500 characters."
          >
            <textarea
              className={`${inputClass} min-h-24 resize-y`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={3}
              maxLength={500}
              required
              autoFocus
            />
          </Field>
        </div>
        {error ? (
          <p className="mt-3 rounded-lg border border-[#f3c9c4] bg-[#fdf3f2] px-3 py-2 text-sm text-[#8f1d14]">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <Btn onClick={onCancel} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" variant="danger" disabled={busy || reason.trim().length < 3}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
            {confirmLabel}
          </Btn>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Apps
 * ------------------------------------------------------------------ */

type AppAction = { kind: "suspend" | "revoke"; app: AdminApp };

function AppsSection({
  notify,
}: {
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [action, setAction] = useState<AppAction | null>(null);
  const limit = 25;

  const { data, error, loading, reload } = useLoad<Page<AdminApp>>(
    () => api(`admin/apps${params({ query, status, limit, offset })}`),
    [query, status, offset],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setQuery(search.trim());
  }

  async function perform(reason: string) {
    if (!action) return;
    const { kind, app } = action;
    await api(`admin/apps/${encodeURIComponent(app.appId)}/${kind}`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
    setAction(null);
    notify(
      kind === "suspend"
        ? `${app.appId} suspended.`
        : `${app.appId} revoked. This is final.`,
    );
    reload();
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title="Apps"
          hint="Find an app by id, name or developer, then suspend or revoke it."
        />
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Field label="Search">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[#9aada7]" />
                <input
                  className={`${inputClass} pl-8`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="appId, name, developer"
                />
              </div>
            </Field>
          </div>
          <div className="w-40">
            <Field label="Status">
              <select
                className={inputClass}
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setOffset(0);
                }}
              >
                <option value="">Any</option>
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="REVOKED">Revoked</option>
              </select>
            </Field>
          </div>
          <Btn type="submit" variant="primary">
            <Search className="h-4 w-4" /> Search
          </Btn>
        </form>
      </Card>

      <Card>
        {error ? <ErrorLine message={error} onRetry={reload} /> : null}
        {loading && !data ? <Loading /> : null}
        {data && data.items.length === 0 ? <Empty>No app matches.</Empty> : null}
        {data && data.items.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e0e8e5] text-[11px] uppercase tracking-wide text-[#8aa09a]">
                    <th className="py-2 pr-3 font-bold">App</th>
                    <th className="py-2 pr-3 font-bold">Developer</th>
                    <th className="py-2 pr-3 font-bold">Status</th>
                    <th className="py-2 pr-3 font-bold">Version</th>
                    <th className="py-2 pr-3 font-bold">Updated</th>
                    <th className="py-2 font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((app) => (
                    <tr key={app.appId} className="border-b border-[#eef3f1] align-top">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold">{app.name}</p>
                        <p className="text-xs text-[#7c918b]">{app.appId}</p>
                        {app.statusReason ? (
                          <p className="mt-0.5 max-w-64 truncate text-[11px] text-[#8a5a00]" title={app.statusReason}>
                            {app.statusReason}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3 text-[#4b655e]">{app.developerName}</td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={statusTone(app.status)}>{app.status}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-[#4b655e]">
                        {app.currentVersion ?? "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#7c918b]">
                        {formatDate(app.updatedAt)}
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <Btn
                            disabled={app.status !== "PUBLISHED"}
                            title={
                              app.status === "PUBLISHED"
                                ? "Suspend this app"
                                : "Only a published app can be suspended"
                            }
                            onClick={() => setAction({ kind: "suspend", app })}
                          >
                            Suspend
                          </Btn>
                          <Btn
                            variant="danger"
                            disabled={app.status === "REVOKED"}
                            title={
                              app.status === "REVOKED"
                                ? "Already revoked"
                                : "Revoke permanently"
                            }
                            onClick={() => setAction({ kind: "revoke", app })}
                          >
                            Revoke
                          </Btn>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              total={data.total}
              limit={data.limit}
              offset={data.offset}
              onOffset={setOffset}
            />
          </>
        ) : null}
      </Card>

      {action ? (
        <ReasonDialog
          title={
            action.kind === "suspend"
              ? `Suspend ${action.app.appId}?`
              : `Revoke ${action.app.appId}?`
          }
          hint={
            action.kind === "suspend"
              ? "The app stops serving releases until it is published again. The developer sees this reason."
              : "Revocation is final: the app cannot be published or restored. The developer sees this reason."
          }
          confirmLabel={action.kind === "suspend" ? "Suspend" : "Revoke"}
          onCancel={() => setAction(null)}
          onConfirm={perform}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * API keys
 * ------------------------------------------------------------------ */

function KeysSection({
  notify,
}: {
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [target, setTarget] = useState<AdminKey | null>(null);
  const limit = 25;

  const { data, error, loading, reload } = useLoad<Page<AdminKey>>(
    () => api(`admin/keys${params({ query, status, limit, offset })}`),
    [query, status, offset],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setQuery(search.trim());
  }

  async function perform(reason: string) {
    if (!target) return;
    await api(`admin/keys/${target.id}/revoke`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
    setTarget(null);
    notify(`Key ${target.prefix} revoked.`);
    reload();
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title="Developer API keys"
          hint="Keys are shown by prefix only. A revoked key stops authenticating immediately."
        />
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Field label="Search">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[#9aada7]" />
                <input
                  className={`${inputClass} pl-8`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="name, prefix, developer"
                />
              </div>
            </Field>
          </div>
          <div className="w-40">
            <Field label="Status">
              <select
                className={inputClass}
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setOffset(0);
                }}
              >
                <option value="">Any</option>
                <option value="ACTIVE">Active</option>
                <option value="REVOKED">Revoked</option>
              </select>
            </Field>
          </div>
          <Btn type="submit" variant="primary">
            <Search className="h-4 w-4" /> Search
          </Btn>
        </form>
      </Card>

      <Card>
        {error ? <ErrorLine message={error} onRetry={reload} /> : null}
        {loading && !data ? <Loading /> : null}
        {data && data.items.length === 0 ? <Empty>No key matches.</Empty> : null}
        {data && data.items.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e0e8e5] text-[11px] uppercase tracking-wide text-[#8aa09a]">
                    <th className="py-2 pr-3 font-bold">Key</th>
                    <th className="py-2 pr-3 font-bold">Developer</th>
                    <th className="py-2 pr-3 font-bold">Scopes</th>
                    <th className="py-2 pr-3 font-bold">Last used</th>
                    <th className="py-2 pr-3 font-bold">State</th>
                    <th className="py-2 font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((key) => (
                    <tr key={key.id} className="border-b border-[#eef3f1] align-top">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold">{key.name}</p>
                        <p className="font-mono text-xs text-[#7c918b]">{key.prefix}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-[#4b655e]">
                        <p>{key.developerName}</p>
                        <p className="text-xs text-[#7c918b]">{key.ownerName}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#4b655e]">
                        {key.scopes.join(", ") || "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#7c918b]">
                        {formatDate(key.lastUsedAt)}
                      </td>
                      <td className="py-2.5 pr-3">
                        {key.revokedAt ? (
                          <div>
                            <Badge tone="red">REVOKED</Badge>
                            {key.revokeReason ? (
                              <p className="mt-1 max-w-56 truncate text-[11px] text-[#8f1d14]" title={key.revokeReason}>
                                {key.revokeReason}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <Badge tone="green">ACTIVE</Badge>
                        )}
                      </td>
                      <td className="py-2.5">
                        <Btn
                          variant="danger"
                          disabled={key.revokedAt !== null}
                          onClick={() => setTarget(key)}
                        >
                          Revoke
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              total={data.total}
              limit={data.limit}
              offset={data.offset}
              onOffset={setOffset}
            />
          </>
        ) : null}
      </Card>

      {target ? (
        <ReasonDialog
          title={`Revoke ${target.prefix}?`}
          hint="Any build or upload still using this key stops immediately. This cannot be undone."
          confirmLabel="Revoke key"
          onCancel={() => setTarget(null)}
          onConfirm={perform}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Crashes
 * ------------------------------------------------------------------ */

function CrashesSection() {
  const [days, setDays] = useState("30");
  const [appId, setAppId] = useState("");
  const [appFilter, setAppFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const { data, error, loading, reload } = useLoad<CrashList>(
    () => api(`admin/crashes${params({ days, appId: appFilter, limit: 50 })}`),
    [days, appFilter],
  );

  const detail = useLoad<CrashReport>(
    () =>
      selected
        ? api(`admin/crashes/${selected}`)
        : Promise.resolve(null as unknown as CrashReport),
    [selected],
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title="Crashes"
          hint="Grouped by app and fingerprint. Open a group for the newest stack."
        />
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-36">
            <Field label="Window">
              <select
                className={inputClass}
                value={days}
                onChange={(event) => {
                  setDays(event.target.value);
                  setSelected(null);
                }}
              >
                <option value="1">Last 24 hours</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </select>
            </Field>
          </div>
          <div className="min-w-48 flex-1">
            <Field label="App id" hint="Optional. Exact app id, e.g. acme.notes.">
              <input
                className={inputClass}
                value={appId}
                onChange={(event) => setAppId(event.target.value)}
                placeholder="acme.notes"
              />
            </Field>
          </div>
          <Btn
            variant="primary"
            onClick={() => {
              setAppFilter(appId.trim());
              setSelected(null);
            }}
          >
            <Search className="h-4 w-4" /> Filter
          </Btn>
          <Btn onClick={reload}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Btn>
        </div>
      </Card>

      <Card>
        {error ? <ErrorLine message={error} onRetry={reload} /> : null}
        {loading && !data ? <Loading /> : null}
        {data ? (
          <p className="mb-3 text-xs text-[#7c918b]">
            {data.total} report{data.total === 1 ? "" : "s"} since{" "}
            {formatDate(data.since)}
          </p>
        ) : null}
        {data && data.groups.length === 0 ? (
          <Empty>No crash in this window.</Empty>
        ) : null}
        {data && data.groups.length > 0 ? (
          <div className="flex flex-col divide-y divide-[#eef3f1]">
            {data.groups.map((group) => (
              <button
                key={`${group.appId}:${group.fingerprint}`}
                type="button"
                onClick={() => setSelected(group.latestId)}
                className={`flex flex-wrap items-center gap-3 px-1 py-3 text-left transition hover:bg-[#f7faf9] ${
                  selected === group.latestId ? "bg-[#eaf6f2]" : ""
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{group.message || "(no message)"}</span>
                    <Badge tone="amber">{group.count}×</Badge>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-[#7c918b]">
                    {group.appId} · v{group.latestVersion || "?"} · {group.platform || "unknown"} ·
                    last {formatDate(group.lastSeenAt)}
                  </span>
                </span>
                <span className="text-xs font-bold text-[#0f766e]">Open stack</span>
              </button>
            ))}
          </div>
        ) : null}
      </Card>

      {selected ? (
        <Card>
          {detail.error ? <ErrorLine message={detail.error} onRetry={detail.reload} /> : null}
          {detail.loading && !detail.data ? <Loading /> : null}
          {detail.data ? (
            <>
              <SectionHead
                title={detail.data.message || "Crash report"}
                hint={`${detail.data.appId} · v${detail.data.version || "?"} · ${detail.data.platform || "unknown"} · ${formatDate(detail.data.createdAt)}`}
                action={
                  <Btn onClick={() => setSelected(null)}>Close</Btn>
                }
              />
              <dl className="grid gap-3 sm:grid-cols-2">
                <Kv label="Fingerprint">{detail.data.fingerprint}</Kv>
                <Kv label="Report">{detail.data.id}</Kv>
              </dl>
              <pre className="mt-4 max-h-96 overflow-auto rounded-xl bg-[#102a24] p-4 text-xs leading-relaxed text-[#d7efe8]">
                {detail.data.stack || "(no stack captured)"}
              </pre>
            </>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Audit log
 * ------------------------------------------------------------------ */

function AuditSection() {
  const [action, setAction] = useState("");
  const [targetId, setTargetId] = useState("");
  const [applied, setApplied] = useState({ action: "", targetId: "" });
  const [verify, setVerify] = useState(false);
  const [after, setAfter] = useState<number | null>(null);
  const [history, setHistory] = useState<(number | null)[]>([]);
  const limit = 50;

  const { data, error, loading, reload } = useLoad<AuditPage>(
    () =>
      api(
        `audit${params({
          action: applied.action,
          targetId: applied.targetId,
          limit,
          after: after ?? undefined,
          verify: verify ? "1" : "0",
        })}`,
      ),
    [applied.action, applied.targetId, after, verify],
  );

  function apply(event: FormEvent) {
    event.preventDefault();
    setAfter(null);
    setHistory([]);
    setApplied({ action: action.trim(), targetId: targetId.trim() });
  }

  function next() {
    if (!data?.nextCursor) return;
    setHistory((current) => [...current, after]);
    setAfter(Number(data.nextCursor));
  }

  function previous() {
    setHistory((current) => {
      if (current.length === 0) return current;
      setAfter(current[current.length - 1]);
      return current.slice(0, -1);
    });
  }

  function exportCsv() {
    const url = `/api/admin/v1/audit${params({
      action: applied.action,
      targetId: applied.targetId,
      format: "csv",
    })}`;
    window.open(url, "_blank", "noopener");
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHead
          title="Audit log"
          hint="Append-only operator record. Newest first; the chain is checked on request."
          action={
            <Btn onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Btn>
          }
        />
        <form onSubmit={apply} className="flex flex-wrap items-end gap-2">
          <div className="w-52">
            <Field label="Action">
              <input
                className={inputClass}
                value={action}
                onChange={(event) => setAction(event.target.value)}
                placeholder="admin.app.revoke"
              />
            </Field>
          </div>
          <div className="min-w-44 flex-1">
            <Field label="Target">
              <input
                className={inputClass}
                value={targetId}
                onChange={(event) => setTargetId(event.target.value)}
                placeholder="appId, key id, version"
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 pb-2 text-xs font-semibold text-[#4b655e]">
            <input
              type="checkbox"
              checked={verify}
              onChange={(event) => setVerify(event.target.checked)}
              className="h-4 w-4 accent-[#0f766e]"
            />
            Verify chain
          </label>
          <Btn type="submit" variant="primary">
            <Search className="h-4 w-4" /> Apply
          </Btn>
        </form>
        {data?.verification ? (
          <div
            className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${
              data.verification.intact
                ? "border-[#b9e3cd] bg-[#eefaf3] text-[#146c43]"
                : "border-[#f3c9c4] bg-[#fdf3f2] text-[#8f1d14]"
            }`}
          >
            {data.verification.intact ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>
              {data.verification.intact
                ? `Chain intact across ${data.verification.checked} row(s).`
                : `Chain breaks at seq ${data.verification.firstBrokenSeq ?? "?"}.`}
              {data.verification.headSeq !== null
                ? ` Head seq ${data.verification.headSeq}.`
                : ""}
            </span>
          </div>
        ) : null}
      </Card>

      <Card>
        {error ? <ErrorLine message={error} onRetry={reload} /> : null}
        {loading && !data ? <Loading /> : null}
        {data && data.items.length === 0 ? <Empty>No audit row matches.</Empty> : null}
        {data && data.items.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e0e8e5] text-[11px] uppercase tracking-wide text-[#8aa09a]">
                    <th className="py-2 pr-3 font-bold">Seq</th>
                    <th className="py-2 pr-3 font-bold">When</th>
                    <th className="py-2 pr-3 font-bold">Actor</th>
                    <th className="py-2 pr-3 font-bold">Action</th>
                    <th className="py-2 pr-3 font-bold">Target</th>
                    <th className="py-2 pr-3 font-bold">Request</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => (
                    <tr key={row.id} className="border-b border-[#eef3f1] align-top">
                      <td className="py-2 pr-3 font-mono text-xs text-[#7c918b]">{row.seq}</td>
                      <td className="py-2 pr-3 text-xs text-[#7c918b]">
                        {formatDate(row.createdAt)}
                      </td>
                      <td className="py-2 pr-3">
                        <p className="font-mono text-xs">{short(row.actorId, 8)}</p>
                        <p className="text-[11px] text-[#7c918b]">{row.role || "—"}</p>
                      </td>
                      <td className="py-2 pr-3 font-semibold">{row.action}</td>
                      <td className="py-2 pr-3">
                        <p className="break-all font-mono text-xs">{row.targetId || "—"}</p>
                        <p className="text-[11px] text-[#7c918b]">
                          {row.method} {row.path}
                        </p>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-[#7c918b]">
                        {short(row.requestId, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <Btn onClick={previous} disabled={history.length === 0}>
                Previous
              </Btn>
              <span className="text-xs text-[#7c918b]">
                Page {history.length + 1}
              </span>
              <Btn onClick={next} disabled={!data.nextCursor}>
                Next
              </Btn>
            </div>
          </>
        ) : null}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Pager
 * ------------------------------------------------------------------ */

function Pager({
  total,
  limit,
  offset,
  onOffset,
}: {
  total: number;
  limit: number;
  offset: number;
  onOffset: (value: number) => void;
}) {
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + limit, total);
  return (
    <div className="mt-3 flex items-center justify-between gap-2">
      <span className="text-xs text-[#7c918b]">
        {start}–{end} of {total}
      </span>
      <div className="flex gap-2">
        <Btn onClick={() => onOffset(Math.max(0, offset - limit))} disabled={offset === 0}>
          Previous
        </Btn>
        <Btn onClick={() => onOffset(offset + limit)} disabled={end >= total}>
          Next
        </Btn>
      </div>
    </div>
  );
}
