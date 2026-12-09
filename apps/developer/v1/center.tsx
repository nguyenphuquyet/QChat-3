"use client";

/**
 * QChat Developer Center.
 *
 * A full Ant Design surface over the `/api/v1` developer routes, preserving the
 * original product flow: sign in, create an app, upload a source zip, run a
 * build, publish a version, manage permissions and read analytics/crashes.
 *
 * The language toggle still drives the page copy through `./i18n`; Ant Design's
 * own locale follows it (vi_VN / en_US). The palette is Ant Design's default.
 *
 * Every call goes through the server proxy: the httpOnly refresh cookie is
 * exchanged server-side, so no access token reaches this code (ADR 022).
 */

import {
  AlertOutlined,
  AppstoreOutlined,
  BuildOutlined,
  CheckOutlined,
  ClearOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  LineChartOutlined,
  LogoutOutlined,
  PlusOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import {
  Alert,
  App as AntApp,
  Avatar,
  Button,
  Card,
  Checkbox,
  Col,
  ConfigProvider,
  Descriptions,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  Layout,
  List,
  Modal,
  Popconfirm,
  Progress,
  Result,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import enUS from "antd/locale/en_US";
import viVN from "antd/locale/vi_VN";
import {
  useCallback,
  useEffect,
  useState,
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
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          border: "1px solid #f0f0f0",
          objectFit: "cover",
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <Avatar
      shape="square"
      size={size}
      style={{
        background: `hsl(${hueOf(app.appId)} 70% 92%)`,
        color: `hsl(${hueOf(app.appId)} 55% 32%)`,
        fontWeight: 700,
        flexShrink: 0,
      }}
    >
      {initial}
    </Avatar>
  );
}

function LangToggle({
  lang,
  onChange,
}: {
  lang: Lang;
  onChange: (lang: Lang) => void;
}) {
  return (
    <Space.Compact>
      {LANGS.map((value) => (
        <Button
          key={value}
          size="small"
          type={value === lang ? "primary" : "default"}
          onClick={() => onChange(value)}
        >
          {value.toUpperCase()}
        </Button>
      ))}
    </Space.Compact>
  );
}

function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const short = (value: string | null | undefined, length = 12) =>
  value ? `${value.slice(0, length)}${value.length > length ? "…" : ""}` : "—";

function statusColor(status: string) {
  switch (status) {
    case "PUBLISHED":
    case "SUCCEEDED":
      return "green";
    case "REVOKED":
    case "FAILED":
    case "CANCELLED":
      return "red";
    case "SUSPENDED":
    case "QUEUED":
      return "orange";
    case "RUNNING":
      return "blue";
    default:
      return "default";
  }
}

function StatusTag({ status }: { status: string }) {
  return <Tag color={statusColor(status)}>{status}</Tag>;
}

function PreBlock({ children }: { children: ReactNode }) {
  return (
    <pre
      style={{
        margin: 0,
        padding: 12,
        maxHeight: 340,
        overflow: "auto",
        borderRadius: 8,
        background: "#0f1419",
        color: "#e6edf3",
        fontSize: 12,
        lineHeight: 1.6,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      }}
    >
      {children}
    </pre>
  );
}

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

type Notify = (text: string, tone?: "ok" | "error") => void;

export default function DeveloperCenter() {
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

  return (
    <ConfigProvider locale={lang === "vi" ? viVN : enUS}>
      <AntApp>
        <Center lang={lang} changeLang={changeLang} />
      </AntApp>
    </ConfigProvider>
  );
}

function Center({
  lang,
  changeLang,
}: {
  lang: Lang;
  changeLang: (lang: Lang) => void;
}) {
  const { message: toast } = AntApp.useApp();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [apps, setApps] = useState<AppView[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const t = useCallback(
    (text: string, values?: Record<string, string | number>) => {
      const translated = translate(lang, text);
      return values ? fill(translated, values) : translated;
    },
    [lang],
  );

  const notify = useCallback<Notify>(
    (text, tone = "ok") => {
      if (tone === "error") void toast.error(text);
      else void toast.success(text);
    },
    [toast],
  );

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

  const app = apps.find((entry) => entry.appId === selected) ?? null;

  return (
    <LangContext.Provider value={lang}>
      {session === undefined ? (
        <div
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Spin size="large" tip={t("Loading…")}>
            <div style={{ padding: 48 }} />
          </Spin>
        </div>
      ) : session === null ? (
        <SignIn lang={lang} onLang={changeLang} onSignedIn={setSession} />
      ) : (
        <Layout style={{ minHeight: "100vh" }}>
          <Layout.Sider
            width={300}
            breakpoint="lg"
            collapsedWidth={0}
            theme="light"
            style={{
              borderRight: "1px solid #f0f0f0",
              height: "100vh",
              position: "sticky",
              top: 0,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                gap: 16,
                padding: 16,
              }}
            >
              <Space>
                <Avatar
                  shape="square"
                  size={40}
                  style={{ background: "#1677ff" }}
                  icon={<AppstoreOutlined />}
                />
                <div style={{ minWidth: 0 }}>
                  <Typography.Text strong style={{ display: "block" }}>
                    QChat Developer
                  </Typography.Text>
                  <Typography.Text
                    type="secondary"
                    style={{ fontSize: 12 }}
                    ellipsis
                  >
                    {identity?.developer.displayName || session.nickname}
                  </Typography.Text>
                </div>
              </Space>

              <Card
                size="small"
                title={t("Apps")}
                extra={
                  <Button
                    type="link"
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => setCreating(true)}
                  >
                    {t("New")}
                  </Button>
                }
              >
                <div style={{ maxHeight: "42vh", overflowY: "auto" }}>
                  {apps.length === 0 ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t("No apps yet.")}
                    </Typography.Text>
                  ) : (
                    <Space direction="vertical" size={4} style={{ width: "100%" }}>
                      {apps.map((entry) => {
                        const active = entry.appId === selected && !creating;
                        return (
                          <Button
                            key={entry.appId}
                            type="text"
                            block
                            style={{
                              height: "auto",
                              padding: 8,
                              textAlign: "left",
                              background: active ? "#e6f4ff" : undefined,
                            }}
                            onClick={() => {
                              setSelected(entry.appId);
                              setCreating(false);
                            }}
                          >
                            <Space style={{ width: "100%" }}>
                              <AppIcon app={entry} size={30} />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <Typography.Text
                                  strong
                                  style={{ display: "block", fontSize: 13 }}
                                  ellipsis
                                >
                                  {entry.name}
                                </Typography.Text>
                                <Typography.Text
                                  type="secondary"
                                  style={{ fontSize: 11 }}
                                  ellipsis
                                >
                                  {entry.appId}
                                </Typography.Text>
                              </div>
                              <Tag
                                color={statusColor(entry.status)}
                                style={{ marginInlineEnd: 0 }}
                              >
                                {entry.status}
                              </Tag>
                            </Space>
                          </Button>
                        );
                      })}
                    </Space>
                  )}
                </div>
              </Card>

              <Card size="small">
                <Space
                  style={{ width: "100%", justifyContent: "space-between" }}
                >
                  <div style={{ minWidth: 0 }}>
                    <Typography.Text strong style={{ display: "block" }}>
                      {session.nickname}
                    </Typography.Text>
                    <Typography.Text
                      type="secondary"
                      style={{ fontSize: 11 }}
                      ellipsis
                    >
                      {session.email || session.qchatId}
                    </Typography.Text>
                  </div>
                  <Tag color="geekblue">
                    {identity?.role ?? session.role}
                  </Tag>
                </Space>
                <Divider style={{ margin: "12px 0" }} />
                <Space
                  style={{ width: "100%", justifyContent: "space-between" }}
                >
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t("Language")}
                  </Typography.Text>
                  <LangToggle lang={lang} onChange={changeLang} />
                </Space>
                <Button
                  block
                  icon={<LogoutOutlined />}
                  style={{ marginTop: 12 }}
                  onClick={() => void signOut()}
                >
                  {t("Sign out")}
                </Button>
              </Card>
            </div>
          </Layout.Sider>

          <Layout.Content style={{ padding: 24 }}>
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
                <Result
                  icon={<AppstoreOutlined style={{ color: "#1677ff" }} />}
                  title={t("No app selected")}
                  subTitle={t(
                    "Create an app to add a project, upload source, run a build and publish a release to a channel.",
                  )}
                  extra={
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => setCreating(true)}
                    >
                      {t("Create an app")}
                    </Button>
                  }
                />
              </Card>
            )}
          </Layout.Content>
        </Layout>
      )}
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(values: { identifier: string; password: string }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/developer/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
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
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <Card style={{ width: "100%", maxWidth: 420 }}>
        <Space
          style={{ width: "100%", justifyContent: "space-between" }}
          align="start"
        >
          <Avatar
            shape="square"
            size={44}
            style={{ background: "#1677ff" }}
            icon={<AppstoreOutlined />}
          />
          <LangToggle lang={lang} onChange={onLang} />
        </Space>
        <Typography.Title level={3} style={{ marginTop: 16, marginBottom: 4 }}>
          {t("Developer Center")}
        </Typography.Title>
        <Typography.Paragraph type="secondary">
          {t("Sign in with your QChat account to build and release Mini Apps.")}
        </Typography.Paragraph>
        {error ? (
          <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
        ) : null}
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => void submit(values)}
        >
          <Form.Item
            name="identifier"
            label={t("QChat ID or email")}
            rules={[{ required: true, message: t("QChat ID or email") }]}
          >
            <Input autoComplete="username" autoFocus />
          </Form.Item>
          <Form.Item
            name="password"
            label={t("Password")}
            rules={[{ required: true, message: t("Password") }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={busy}>
            {t("Sign in")}
          </Button>
        </Form>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Create app
 * ------------------------------------------------------------------ */

/// The store shows one card per category, so an app must pick one of the
/// sections the mobile app can label (`miniAppsCat*` in
/// `apps/mobile/lib/core/localization/strings.dart`). A free-text slug would
/// land in the store as an untranslated, invisible bucket.
const CATEGORIES = [
  { value: "utilities", label: "Utilities" },
  { value: "social", label: "Social" },
  { value: "productivity", label: "Productivity" },
  { value: "entertainment", label: "Entertainment" },
  { value: "education", label: "Education" },
  { value: "finance", label: "Finance" },
  { value: "health", label: "Health" },
  { value: "shopping", label: "Shopping" },
  { value: "tools", label: "Tools" },
  { value: "games", label: "Games" },
  { value: "news", label: "News" },
  { value: "travel", label: "Travel" },
] as const;

type Translate = (text: string, values?: Record<string, string | number>) => string;

function categoryOptions(t: Translate) {
  return CATEGORIES.map((entry) => ({ value: entry.value, label: t(entry.label) }));
}

/// A category stored before this list existed still renders as its raw slug
/// instead of an empty cell.
function categoryName(t: Translate, value: string) {
  const known = CATEGORIES.find((entry) => entry.value === value);
  return known ? t(known.label) : value;
}

function CreateApp({
  onCancel,
  onCreated,
  notify,
}: {
  onCancel: () => void;
  onCreated: (app: AppView) => Promise<void> | void;
  notify: Notify;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(values: {
    appId: string;
    name: string;
    category: string;
    description?: string;
  }) {
    setBusy(true);
    setError("");
    try {
      const created = await api<AppView>("apps", {
        method: "POST",
        body: JSON.stringify({
          appId: values.appId,
          name: values.name,
          category: values.category,
          description: values.description ?? "",
        }),
      });
      await onCreated(created);
    } catch (cause) {
      const text = t(message(cause));
      setError(text);
      notify(text, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title={t("New app")}
      extra={
        <Button icon={<ClearOutlined />} onClick={onCancel}>
          {t("Cancel")}
        </Button>
      }
    >
      <Typography.Paragraph type="secondary">
        {t(
          "The app id is permanent and follows the reverse-domain pattern, e.g. acme.notes.",
        )}
      </Typography.Paragraph>
      {error ? (
        <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
      ) : null}
      <Form
        layout="vertical"
        requiredMark={false}
        initialValues={{ category: "utilities" }}
        onFinish={(values) => void submit(values)}
      >
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              name="appId"
              label={t("App id")}
              extra={t("lowercase letters, digits, dots or dashes")}
              rules={[
                { required: true, message: t("App id") },
                {
                  pattern: /^[a-z][a-z0-9]*([.-][a-z0-9]+){1,7}$/,
                  message: t("lowercase letters, digits, dots or dashes"),
                },
              ]}
            >
              <Input placeholder="acme.notes" />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="name"
              label={t("Name")}
              rules={[{ required: true, max: 64, message: t("Name") }]}
            >
              <Input maxLength={64} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="category"
              label={t("Category")}
              extra={t("Pick the store section this app belongs to.")}
              rules={[{ required: true, message: t("Category") }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                options={categoryOptions(t)}
              />
            </Form.Item>
          </Col>
          <Col span={24}>
            <Form.Item name="description" label={t("Description")}>
              <Input.TextArea rows={3} maxLength={512} showCount />
            </Form.Item>
          </Col>
        </Row>
        <Button
          type="primary"
          htmlType="submit"
          loading={busy}
          icon={<PlusOutlined />}
        >
          {t("Create app")}
        </Button>
      </Form>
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
  notify: Notify;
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
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <Space
          style={{ width: "100%", justifyContent: "space-between" }}
          align="start"
          wrap
        >
          <Space align="start">
            <AppIcon app={app} size={48} />
            <div style={{ minWidth: 0 }}>
              <Space wrap>
                <Typography.Title level={4} style={{ margin: 0 }}>
                  {app.name}
                </Typography.Title>
                <StatusTag status={app.status} />
                {!canWrite ? <Tag>{t("read-only")}</Tag> : null}
              </Space>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {app.appId} · {categoryName(t, app.category)} ·{" "}
                {app.currentVersion ?? t("no release")}
              </Typography.Text>
              {app.statusReason ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginTop: 8 }}
                  message={`${app.status}: ${app.statusReason}`}
                />
              ) : null}
            </div>
          </Space>
          <Space>
            <SafetyCertificateOutlined style={{ color: "#1677ff" }} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {app.requestedPermissions.length === 1
                ? t("{count} permission declared", {
                    count: app.requestedPermissions.length,
                  })
                : t("{count} permissions declared", {
                    count: app.requestedPermissions.length,
                  })}
            </Typography.Text>
          </Space>
        </Space>
      </Card>

      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as Tab)}
        items={TABS.map((entry) => ({
          key: entry.id,
          label: t(entry.label),
          children:
            entry.id === "overview" ? (
              <OverviewTab
                app={app}
                canWrite={canWrite}
                isOwner={role === "OWNER"}
                notify={notify}
                onChanged={onChanged}
                onDeleted={onDeleted}
              />
            ) : entry.id === "projects" ? (
              <ProjectsTab
                app={app}
                canWrite={canWrite}
                notify={notify}
                onBuilds={(id) => {
                  setProjectId(id);
                  setTab("builds");
                }}
              />
            ) : entry.id === "builds" ? (
              <BuildsTab
                app={app}
                canWrite={canWrite}
                notify={notify}
                projectId={projectId}
                setProjectId={setProjectId}
              />
            ) : entry.id === "versions" ? (
              <VersionsTab app={app} canWrite={canWrite} notify={notify} />
            ) : entry.id === "releases" ? (
              <ReleasesTab app={app} canWrite={canWrite} notify={notify} />
            ) : entry.id === "permissions" ? (
              <PermissionsTab app={app} canWrite={canWrite} notify={notify} />
            ) : entry.id === "analytics" ? (
              <AnalyticsTab app={app} />
            ) : (
              <CrashesTab app={app} />
            ),
        }))}
      />
    </Space>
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
  notify: Notify;
  onChanged: (app: AppView) => void;
  onDeleted: (appId: string) => void;
}) {
  const { lang, t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form] = Form.useForm<{
    name: string;
    description: string;
    category: string;
    contactEmail: string;
    supportUrl: string;
    privacyUrl: string;
    iconUrl: string;
  }>();

  useEffect(() => {
    setEditing(false);
    setError("");
    form.setFieldsValue({
      name: app.name,
      description: app.description,
      category: app.category,
      contactEmail: app.contactEmail,
      supportUrl: app.supportUrl,
      privacyUrl: app.privacyUrl,
      iconUrl: app.iconUrl,
    });
  }, [app, form]);

  async function save(values: {
    name: string;
    description: string;
    category: string;
    contactEmail: string;
    supportUrl: string;
    privacyUrl: string;
    iconUrl: string;
  }) {
    setBusy(true);
    setError("");
    try {
      const updated = await api<AppView>(`apps/${app.appId}`, {
        method: "PATCH",
        body: JSON.stringify(values),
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
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={16}>
        <Card
          title={t("App details")}
          extra={
            canWrite ? (
              <Button
                icon={editing ? <ClearOutlined /> : <EditOutlined />}
                onClick={() => setEditing((value) => !value)}
              >
                {editing ? t("Cancel") : t("Edit")}
              </Button>
            ) : null
          }
        >
          <Typography.Paragraph type="secondary">
            {t("The app id is immutable; name, category and links are editable.")}
          </Typography.Paragraph>
          {editing ? (
            <>
              {error ? (
                <Alert
                  type="error"
                  showIcon
                  message={error}
                  style={{ marginBottom: 16 }}
                />
              ) : null}
              <Form form={form} layout="vertical" onFinish={(values) => void save(values)}>
                <Row gutter={16}>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="name"
                      label={t("Name")}
                      rules={[{ required: true, max: 64 }]}
                    >
                      <Input maxLength={64} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="category"
                      label={t("Category")}
                      rules={[{ required: true, message: t("Category") }]}
                    >
                      <Select
                        showSearch
                        optionFilterProp="label"
                        options={categoryOptions(t)}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="iconUrl" label={t("Icon URL")}>
                      <Input placeholder="https://…/icon.png" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="contactEmail" label={t("Contact email")}>
                      <Input type="email" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="supportUrl" label={t("Support URL")}>
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="privacyUrl" label={t("Privacy URL")}>
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col span={24}>
                    <Form.Item name="description" label={t("Description")}>
                      <Input.TextArea rows={3} maxLength={512} showCount />
                    </Form.Item>
                  </Col>
                </Row>
                <Button
                  type="primary"
                  htmlType="submit"
                  loading={busy}
                  icon={<CheckOutlined />}
                >
                  {t("Save")}
                </Button>
              </Form>
            </>
          ) : (
            <Space direction="vertical" size={16} style={{ width: "100%" }}>
              <Typography.Paragraph style={{ margin: 0 }}>
                {app.description || t("No description yet.")}
              </Typography.Paragraph>
              <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                <Descriptions.Item label={t("App id")}>
                  {app.appId}
                </Descriptions.Item>
                <Descriptions.Item label={t("Category")}>
                  {categoryName(t, app.category)}
                </Descriptions.Item>
                <Descriptions.Item label={t("Contact")}>
                  {app.contactEmail || "—"}
                </Descriptions.Item>
                <Descriptions.Item label={t("Support")}>
                  {app.supportUrl || "—"}
                </Descriptions.Item>
                <Descriptions.Item label={t("Privacy")}>
                  {app.privacyUrl || "—"}
                </Descriptions.Item>
                <Descriptions.Item label={t("Developer")}>
                  {app.developerName || app.developerId}
                </Descriptions.Item>
                <Descriptions.Item label={t("Created")}>
                  {formatDate(app.createdAt, lang)}
                </Descriptions.Item>
                <Descriptions.Item label={t("Updated")}>
                  {formatDate(app.updatedAt, lang)}
                </Descriptions.Item>
              </Descriptions>
            </Space>
          )}
        </Card>
      </Col>

      <Col xs={24} lg={8}>
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card title={t("Publication")}>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label={t("Status")}>
                <StatusTag status={app.status} />
              </Descriptions.Item>
              <Descriptions.Item label={t("Current version")}>
                {app.currentVersion ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label={t("Declared permissions")}>
                {app.requestedPermissions.length > 0
                  ? app.requestedPermissions.join(", ")
                  : t("None")}
              </Descriptions.Item>
            </Descriptions>
          </Card>
          <Card title={t("Next steps")}>
            <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
              <li>{t("1. Create a project and upload its source zip.")}</li>
              <li>{t("2. Start a build and read its log.")}</li>
              <li>{t("3. Publish the built version to a channel.")}</li>
            </ol>
          </Card>
          {isOwner ? (
            <DeleteAppCard app={app} notify={notify} onDeleted={onDeleted} />
          ) : null}
        </Space>
      </Col>
    </Row>
  );
}

function DeleteAppCard({
  app,
  notify,
  onDeleted,
}: {
  app: AppView;
  notify: Notify;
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
    <Card
      title={t("Danger zone")}
      style={{ borderColor: "#ffccc7", background: "#fff2f0" }}
    >
      <Typography.Paragraph type="secondary">
        {t(
          "Deleting the app removes its projects, builds, versions, releases and telemetry. This cannot be undone.",
        )}
      </Typography.Paragraph>
      <Typography.Text style={{ fontSize: 12 }}>
        {t("Type {appId} to confirm", { appId: app.appId })}
      </Typography.Text>
      <Input
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        placeholder={app.appId}
        autoComplete="off"
        style={{ marginTop: 4, marginBottom: 8 }}
      />
      {error ? <Typography.Text type="danger">{error}</Typography.Text> : null}
      <Popconfirm
        title={t("Delete app")}
        description={t(
          "Deleting the app removes its projects, builds, versions, releases and telemetry. This cannot be undone.",
        )}
        okButtonProps={{ danger: true }}
        disabled={!confirmed}
        onConfirm={() => void remove()}
      >
        <Button
          danger
          block
          icon={<DeleteOutlined />}
          disabled={!confirmed}
          loading={busy}
          style={{ marginTop: 8 }}
        >
          {busy ? t("Deleting…") : t("Delete app")}
        </Button>
      </Popconfirm>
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
  notify: Notify;
  onBuilds: (projectId: string) => void;
}) {
  const { t } = useI18n();
  const projects = useAsync(
    () => api<{ items: ProjectView[] }>(`apps/${app.appId}/projects`),
    [app.appId],
  );
  const [form] = Form.useForm<{
    name: string;
    slug: string;
    description?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(values: {
    name: string;
    slug: string;
    description?: string;
  }) {
    setBusy(true);
    setError("");
    try {
      await api<ProjectView>(`apps/${app.appId}/projects`, {
        method: "POST",
        body: JSON.stringify({
          name: values.name,
          slug: values.slug,
          description: values.description ?? "",
        }),
      });
      form.resetFields();
      projects.reload();
      notify(t("Project created."));
    } catch (cause) {
      setError(t(message(cause)));
    } finally {
      setBusy(false);
    }
  }

  async function remove(project: ProjectView) {
    try {
      await api(`projects/${project.id}`, { method: "DELETE" });
      projects.reload();
      notify(t("Project deleted."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    }
  }

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={16}>
        <Card
          title={t("Projects")}
          extra={
            <Button
              icon={<ReloadOutlined />}
              title={t("Refresh")}
              onClick={projects.reload}
            />
          }
        >
          <Typography.Paragraph type="secondary">
            {t("One private source tree per project. Builds pin a source revision.")}
          </Typography.Paragraph>
          {projects.error ? (
            <Alert type="error" showIcon message={projects.error} style={{ marginBottom: 16 }} />
          ) : null}
          {projects.loading && !projects.data ? (
            <Spin />
          ) : projects.data ? (
            <List
              dataSource={projects.data.items}
              locale={{
                emptyText: (
                  <Empty
                    description={t(
                      "No projects yet. Create one and upload a source zip.",
                    )}
                  />
                ),
              }}
              renderItem={(project) => (
                <List.Item
                  key={project.id}
                  actions={[
                    <Button
                      key="builds"
                      size="small"
                      icon={<BuildOutlined />}
                      onClick={() => onBuilds(project.id)}
                    >
                      {t("Builds")}
                    </Button>,
                    ...(canWrite
                      ? [
                          <UploadButton
                            key="upload"
                            project={project}
                            notify={notify}
                            onDone={projects.reload}
                          />,
                          <Popconfirm
                            key="delete"
                            title={t("Delete project")}
                            description={t(
                              "Delete {name}? Its source revisions stay on disk.",
                              { name: project.name },
                            )}
                            okButtonProps={{ danger: true }}
                            onConfirm={() => void remove(project)}
                          >
                            <Button
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                            />
                          </Popconfirm>,
                        ]
                      : []),
                  ]}
                >
                  <List.Item.Meta
                    title={project.name}
                    description={
                      <Space direction="vertical" size={0}>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {project.slug} · rev {project.source?.revision ?? 0} ·{" "}
                          {formatBytes(project.source?.bytes)}
                        </Typography.Text>
                        {project.source ? (
                          <Typography.Text
                            type="secondary"
                            style={{ fontSize: 11, fontFamily: "monospace" }}
                          >
                            sha256 {short(project.source.sha256, 16)}
                          </Typography.Text>
                        ) : (
                          <Typography.Text type="warning" style={{ fontSize: 11 }}>
                            {t("No source uploaded.")}
                          </Typography.Text>
                        )}
                        {project.description ? (
                          <Typography.Text style={{ fontSize: 12 }}>
                            {project.description}
                          </Typography.Text>
                        ) : null}
                      </Space>
                    }
                  />
                </List.Item>
              )}
            />
          ) : null}
        </Card>
      </Col>

      {canWrite ? (
        <Col xs={24} lg={8}>
          <Card title={t("New project")}>
            <Typography.Paragraph type="secondary">
              {t("The slug is immutable.")}
            </Typography.Paragraph>
            {error ? (
              <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
            ) : null}
            <Form
              form={form}
              layout="vertical"
              onFinish={(values) => void create(values)}
            >
              <Form.Item
                name="name"
                label={t("Name")}
                rules={[{ required: true, max: 64 }]}
              >
                <Input maxLength={64} />
              </Form.Item>
              <Form.Item
                name="slug"
                label={t("Slug")}
                extra={t("lowercase, starts with a letter")}
                rules={[
                  { required: true, message: t("Slug") },
                  {
                    pattern: /^[a-z][a-z0-9-]{0,31}$/,
                    message: t("lowercase, starts with a letter"),
                  },
                ]}
              >
                <Input />
              </Form.Item>
              <Form.Item name="description" label={t("Description")}>
                <Input.TextArea rows={3} maxLength={512} showCount />
              </Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                loading={busy}
                icon={<PlusOutlined />}
              >
                {t("Create project")}
              </Button>
            </Form>
          </Card>
        </Col>
      ) : null}
    </Row>
  );
}

function UploadButton({
  project,
  notify,
  onDone,
}: {
  project: ProjectView;
  notify: Notify;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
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
    <Upload
      accept=".zip,application/zip"
      showUploadList={false}
      beforeUpload={(file) => {
        void upload(file as File);
        return false;
      }}
      disabled={busy}
    >
      <Button size="small" icon={<CloudUploadOutlined />} loading={busy}>
        {t("Upload")}
      </Button>
    </Upload>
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
  notify: Notify;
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

  async function start() {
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

  const columns: ColumnsType<BuildView> = [
    {
      title: t("Version"),
      dataIndex: "version",
      width: 130,
      render: (value: string) => (
        <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
          {value}
        </Typography.Text>
      ),
    },
    {
      title: t("Status"),
      dataIndex: "status",
      width: 150,
      render: (status: string, row) => (
        <Space size={4} wrap>
          <StatusTag status={status} />
          {row.cancelRequested ? (
            <Typography.Text type="warning" style={{ fontSize: 11 }}>
              {t("stop requested")}
            </Typography.Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: t("Source"),
      dataIndex: "sourceRevision",
      width: 90,
      render: (value: number) => `r${value}`,
    },
    {
      title: t("Attempts"),
      dataIndex: "attempts",
      width: 90,
    },
    {
      title: t("Created"),
      dataIndex: "createdAt",
      width: 170,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value, lang)}
        </Typography.Text>
      ),
    },
    {
      title: t("Actions"),
      key: "actions",
      render: (_, build) => (
        <Space size={4} wrap>
          <Button size="small" onClick={() => setDetailId(build.id)}>
            {t("Log")}
          </Button>
          {canWrite &&
          (build.status === "QUEUED" || build.status === "RUNNING") ? (
            <Button size="small" onClick={() => void act(build.id, "cancel")}>
              {t("Cancel")}
            </Button>
          ) : null}
          {canWrite &&
          (build.status === "FAILED" || build.status === "CANCELLED") ? (
            <Button
              size="small"
              icon={<RollbackOutlined />}
              onClick={() => void act(build.id, "retry")}
            >
              {t("Retry")}
            </Button>
          ) : null}
          {build.status === "SUCCEEDED" ? (
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={() => void openPackage(build.id)}
            >
              {t("Package")}
            </Button>
          ) : null}
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        title={t("Builds")}
        extra={
          <Button
            icon={<ReloadOutlined />}
            title={t("Refresh")}
            onClick={builds.reload}
          />
        }
      >
        <Typography.Paragraph type="secondary">
          {t("The API queues a job; the worker compiles it and reports the result.")}
        </Typography.Paragraph>
        <Space wrap align="end">
          <div style={{ minWidth: 240 }}>
            <Typography.Text style={{ fontSize: 12 }}>
              {t("Project")}
            </Typography.Text>
            <Select
              style={{ width: "100%", marginTop: 4 }}
              value={projectId ?? undefined}
              placeholder={t("Select a project…")}
              onChange={(value) => {
                setProjectId(value || null);
                setDetailId(null);
              }}
              options={(projects.data?.items ?? []).map((project) => ({
                value: project.id,
                label: `${project.name} (${project.slug})`,
              }))}
            />
          </div>
          {canWrite ? (
            <>
              <div>
                <Typography.Text style={{ fontSize: 12 }}>
                  {t("Version")}
                </Typography.Text>
                <Input
                  style={{ width: 150, marginTop: 4 }}
                  value={version}
                  onChange={(event) => setVersion(event.target.value)}
                />
              </div>
              <Button
                type="primary"
                icon={<BuildOutlined />}
                loading={busy}
                disabled={!projectId}
                onClick={() => void start()}
              >
                {t("Build")}
              </Button>
            </>
          ) : null}
        </Space>
        {projects.data?.items.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            message={t("Create a project first.")}
          />
        ) : null}
      </Card>

      <Card>
        {builds.error ? (
          <Alert
            type="error"
            showIcon
            message={builds.error}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        <Table<BuildView>
          rowKey="id"
          size="small"
          loading={builds.loading && !builds.data}
          columns={columns}
          dataSource={builds.data?.items ?? []}
          scroll={{ x: "max-content" }}
          locale={{
            emptyText: (
              <Empty
                description={
                  projectId
                    ? t("No builds for this project yet.")
                    : t("Select a project.")
                }
              />
            ),
          }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
        />
      </Card>

      {detailId ? (
        <BuildDetailCard
          id={detailId}
          notify={notify}
          onClose={() => setDetailId(null)}
        />
      ) : null}
    </Space>
  );
}

function BuildDetailCard({
  id,
  notify,
  onClose,
}: {
  id: string;
  notify: Notify;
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
    <Card
      title={`${t("Build detail")} · ${short(id, 18)}`}
      extra={
        <Space>
          <Button icon={<ReloadOutlined />} onClick={detail.reload}>
            {t("Refresh")}
          </Button>
          <Button onClick={onClose}>{t("Close")}</Button>
        </Space>
      }
    >
      {detail.error ? (
        <Alert
          type="error"
          showIcon
          message={detail.error}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      {detail.loading && !detail.data ? <Spin /> : null}
      {detail.data ? (
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }} bordered>
            <Descriptions.Item label={t("Status")}>
              <StatusTag status={detail.data.status} />
            </Descriptions.Item>
            <Descriptions.Item label={t("Version")}>
              {detail.data.version}
            </Descriptions.Item>
            <Descriptions.Item label={t("Source")}>
              r{detail.data.sourceRevision}
            </Descriptions.Item>
            <Descriptions.Item label={t("Attempts")}>
              {detail.data.attempts}
            </Descriptions.Item>
            <Descriptions.Item label={t("Started")}>
              {formatDate(detail.data.startedAt, lang)}
            </Descriptions.Item>
            <Descriptions.Item label={t("Finished")}>
              {formatDate(detail.data.finishedAt, lang)}
            </Descriptions.Item>
            <Descriptions.Item label={t("Artifact")}>
              {detail.data.artifact
                ? `${formatBytes(detail.data.artifact.bytes)} · ${short(
                    detail.data.artifact.sha256,
                    16,
                  )}`
                : "—"}
            </Descriptions.Item>
            <Descriptions.Item label={t("Diagnostics")}>
              {detail.data.diagnostics.length}
            </Descriptions.Item>
          </Descriptions>
          {detail.data.error ? (
            <Alert
              type="error"
              showIcon
              message={detail.data.error.code}
              description={detail.data.error.message}
            />
          ) : null}
          {detail.data.artifact ? (
            <Button icon={<DownloadOutlined />} onClick={() => void openPackage()}>
              {t("Download package")}
            </Button>
          ) : null}
          <PreBlock>{detail.data.log || t("(no log)")}</PreBlock>
        </Space>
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
  notify: Notify;
}) {
  const { t } = useI18n();
  const versions = useAsync(
    () => api<{ items: VersionView[] }>(`apps/${app.appId}/versions`),
    [app.appId],
  );

  return (
    <Card
      title={t("Versions")}
      extra={
        <Button icon={<ReloadOutlined />} onClick={versions.reload}>
          {t("Refresh")}
        </Button>
      }
    >
      <Typography.Paragraph type="secondary">
        {t(
          "A successful build creates a published version. Revocation is one-way.",
        )}
      </Typography.Paragraph>
      {versions.error ? (
        <Alert
          type="error"
          showIcon
          message={versions.error}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      {versions.loading && !versions.data ? <Spin /> : null}
      {versions.data ? (
        <List
          dataSource={versions.data.items}
          locale={{
            emptyText: (
              <Empty
                description={t(
                  "No versions yet. A successful build creates the first one.",
                )}
              />
            ),
          }}
          renderItem={(version) => (
            <VersionRow
              key={version.id}
              version={version}
              canWrite={canWrite}
              notify={notify}
              onDone={versions.reload}
            />
          )}
        />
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
  notify: Notify;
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
    <List.Item
      actions={
        canWrite && version.status === "PUBLISHED"
          ? [
              <Button
                key="notes"
                size="small"
                onClick={() => setMode(mode === "notes" ? "idle" : "notes")}
              >
                {t("Notes")}
              </Button>,
              <Button
                key="revoke"
                size="small"
                danger
                onClick={() => setMode(mode === "revoke" ? "idle" : "revoke")}
              >
                {t("Revoke")}
              </Button>,
            ]
          : undefined
      }
    >
      <Space direction="vertical" size={6} style={{ width: "100%" }}>
        <Space wrap>
          <Typography.Text strong style={{ fontFamily: "monospace" }}>
            {version.version}
          </Typography.Text>
          <StatusTag status={version.status} />
          {version.channels.map((channel) => (
            <Tag key={channel} color="blue">
              {channel}
            </Tag>
          ))}
        </Space>
        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
          {formatBytes(version.bytes)} · sha {short(version.sha256, 16)} ·{" "}
          {formatDate(version.publishedAt, lang)}
        </Typography.Text>
        {version.releaseNotes ? (
          <Typography.Text style={{ fontSize: 12 }}>
            {version.releaseNotes}
          </Typography.Text>
        ) : null}
        {version.status === "REVOKED" && version.revokeReason ? (
          <Typography.Text type="danger" style={{ fontSize: 12 }}>
            {t("Revoked: {reason}", { reason: version.revokeReason })}
          </Typography.Text>
        ) : null}

        {mode === "notes" ? (
          <Space direction="vertical" style={{ width: "100%" }}>
            <Input.TextArea
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              showCount
              placeholder={t("What changed in this version?")}
            />
            <Space>
              <Button
                type="primary"
                loading={busy}
                onClick={() => void saveNotes()}
              >
                {t("Save notes")}
              </Button>
              <Button onClick={() => setMode("idle")}>{t("Cancel")}</Button>
            </Space>
          </Space>
        ) : null}

        {mode === "revoke" ? (
          <Space direction="vertical" style={{ width: "100%" }}>
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              placeholder={t("Why is this version revoked?")}
            />
            <Space>
              <Button
                danger
                loading={busy}
                disabled={reason.trim().length === 0}
                onClick={() => void revoke()}
              >
                {t("Confirm revoke")}
              </Button>
              <Button onClick={() => setMode("idle")}>{t("Cancel")}</Button>
            </Space>
          </Space>
        ) : null}
      </Space>
    </List.Item>
  );
}

/* ------------------------------------------------------------------ *
 * Releases
 * ------------------------------------------------------------------ */

const CHANNELS: ReleaseView["channel"][] = ["stable", "beta", "canary", "dev"];

function ReleasesTab({
  app,
  canWrite,
  notify,
}: {
  app: AppView;
  canWrite: boolean;
  notify: Notify;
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
  const [rollout, setRollout] = useState(100);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<ReleaseView | null>(null);
  const [rollbackNote, setRollbackNote] = useState("");
  const [rollingBack, setRollingBack] = useState(false);

  const published =
    versions.data?.items.filter((version) => version.status === "PUBLISHED") ??
    [];
  const current = releases.data?.items.find(
    (entry) => entry.channel === channel,
  );

  useEffect(() => {
    if (!versionId && published.length > 0) setVersionId(published[0].id);
  }, [published, versionId]);

  async function publish() {
    if (!versionId) return;
    setBusy(true);
    try {
      await api(`apps/${app.appId}/releases`, {
        method: "POST",
        body: JSON.stringify({
          channel,
          versionId,
          rolloutPercent: rollout,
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

  async function rollback() {
    if (!rollbackTarget) return;
    setRollingBack(true);
    try {
      await api(`releases/${rollbackTarget.id}/rollback`, {
        method: "POST",
        body: JSON.stringify({ note: rollbackNote }),
      });
      setRollbackTarget(null);
      setRollbackNote("");
      releases.reload();
      notify(t("Rolled back."));
    } catch (cause) {
      notify(t(message(cause)), "error");
    } finally {
      setRollingBack(false);
    }
  }

  const columns: ColumnsType<ReleaseView> = [
    {
      title: t("Channel"),
      dataIndex: "channel",
      width: 110,
      render: (value: string) => <Tag color="blue">{value}</Tag>,
    },
    {
      title: t("Version"),
      key: "version",
      render: (_, row) => (
        <Space size={4}>
          <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
            {row.version.version}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {row.version.status}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t("Previous"),
      dataIndex: "previousVersion",
      render: (value: ReleaseVersionRef | null) =>
        value?.version ?? "—",
    },
    {
      title: t("Rollout"),
      dataIndex: "rolloutPercent",
      width: 100,
      render: (value: number) => `${value}%`,
    },
    {
      title: t("Updated"),
      dataIndex: "updatedAt",
      width: 170,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value, lang)}
        </Typography.Text>
      ),
    },
    {
      title: t("Actions"),
      key: "actions",
      width: 130,
      render: (_, release) =>
        canWrite && release.previousVersion ? (
          <Button
            size="small"
            icon={<RollbackOutlined />}
            onClick={() => {
              setRollbackTarget(release);
              setRollbackNote("");
            }}
          >
            {t("Rollback")}
          </Button>
        ) : null,
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        title={t("Channels")}
        extra={
          <Button icon={<ReloadOutlined />} onClick={releases.reload}>
            {t("Refresh")}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary">
          {t(
            "One current release per channel. Below 100% the previous version serves the rest.",
          )}
        </Typography.Paragraph>
        {releases.error ? (
          <Alert
            type="error"
            showIcon
            message={releases.error}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        <Table<ReleaseView>
          rowKey="id"
          size="small"
          loading={releases.loading && !releases.data}
          columns={columns}
          dataSource={releases.data?.items ?? []}
          scroll={{ x: "max-content" }}
          locale={{
            emptyText: <Empty description={t("Nothing published yet.")} />,
          }}
          pagination={false}
        />
      </Card>

      {canWrite ? (
        <Card title={t("Publish")}>
          <Typography.Paragraph type="secondary">
            {t(
              "A publish moves the channel pointer; it never rewrites a package.",
            )}
          </Typography.Paragraph>
          {published.length === 0 ? (
            <Alert
              type="warning"
              showIcon
              message={t(
                "A successful build is needed before anything can be published.",
              )}
            />
          ) : (
            <Row gutter={[12, 12]} align="bottom">
              <Col xs={24} md={5}>
                <Typography.Text style={{ fontSize: 12 }}>
                  {t("Channel")}
                </Typography.Text>
                <Select
                  style={{ width: "100%", marginTop: 4 }}
                  value={channel}
                  onChange={setChannel}
                  options={CHANNELS.map((value) => ({
                    value,
                    label: value,
                  }))}
                />
              </Col>
              <Col xs={24} md={7}>
                <Typography.Text style={{ fontSize: 12 }}>
                  {t("Version")}
                </Typography.Text>
                <Select
                  style={{ width: "100%", marginTop: 4 }}
                  value={versionId || undefined}
                  onChange={setVersionId}
                  options={published.map((version) => ({
                    value: version.id,
                    label: version.version,
                  }))}
                />
              </Col>
              <Col xs={24} md={4}>
                <Typography.Text style={{ fontSize: 12 }}>
                  {t("Rollout %")}
                </Typography.Text>
                <InputNumber
                  style={{ width: "100%", marginTop: 4 }}
                  min={1}
                  max={100}
                  value={rollout}
                  onChange={(value) => setRollout(Number(value ?? 100))}
                />
              </Col>
              <Col xs={24} md={5}>
                <Typography.Text style={{ fontSize: 12 }}>
                  {t("Note")}
                </Typography.Text>
                <Input
                  style={{ marginTop: 4 }}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={500}
                />
              </Col>
              <Col xs={24} md={3}>
                <Button
                  type="primary"
                  block
                  loading={busy}
                  icon={<CheckOutlined />}
                  onClick={() => void publish()}
                >
                  {t("Publish")}
                </Button>
              </Col>
            </Row>
          )}
        </Card>
      ) : null}

      {releases.data && releases.data.events.length > 0 ? (
        <Card title={t("Release history")}>
          <Typography.Paragraph type="secondary">
            {t("The last 50 events, newest first.")}
          </Typography.Paragraph>
          <List
            size="small"
            dataSource={releases.data.events}
            renderItem={(event) => (
              <List.Item key={event.id}>
                <Space wrap style={{ width: "100%" }}>
                  <Tag color={event.action === "ROLLBACK" ? "orange" : "default"}>
                    {event.action}
                  </Tag>
                  <Typography.Text strong>{event.channel}</Typography.Text>
                  <Typography.Text
                    type="secondary"
                    style={{ fontFamily: "monospace", fontSize: 11 }}
                  >
                    {short(event.versionId, 8)}
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {event.rolloutPercent}%
                  </Typography.Text>
                  <Typography.Text
                    type="secondary"
                    style={{ fontSize: 11, marginLeft: "auto" }}
                  >
                    {formatDate(event.createdAt, lang)}
                  </Typography.Text>
                  {event.note ? (
                    <Typography.Text style={{ width: "100%", fontSize: 12 }}>
                      {event.note}
                    </Typography.Text>
                  ) : null}
                </Space>
              </List.Item>
            )}
          />
        </Card>
      ) : null}

      <Modal
        open={rollbackTarget !== null}
        title={
          rollbackTarget
            ? t("Roll {channel} back to {version}?", {
                channel: rollbackTarget.channel,
                version:
                  rollbackTarget.previousVersion?.version ??
                  t("the previous version"),
              })
            : ""
        }
        okText={t("Rollback")}
        cancelText={t("Cancel")}
        okButtonProps={{ danger: true }}
        confirmLoading={rollingBack}
        onOk={() => void rollback()}
        onCancel={() => {
          setRollbackTarget(null);
          setRollbackNote("");
        }}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">
          {t(
            "The current version stays on disk; only the channel pointer moves.",
          )}
        </Typography.Paragraph>
        <Input.TextArea
          rows={3}
          value={rollbackNote}
          onChange={(event) => setRollbackNote(event.target.value)}
          maxLength={500}
          showCount
          placeholder={t("Why roll back?")}
        />
      </Modal>
    </Space>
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
  notify: Notify;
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
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={16}>
        <Card title={t("Permission catalog")}>
          <Typography.Paragraph type="secondary">
            {t("The contracts catalog; the same list every host enforces.")}
          </Typography.Paragraph>
          {catalog.error ? (
            <Alert
              type="error"
              showIcon
              message={catalog.error}
              style={{ marginBottom: 16 }}
            />
          ) : null}
          {catalog.loading && !catalog.data ? <Spin /> : null}
          {catalog.data ? (
            <Row gutter={[8, 8]}>
              {catalog.data.permissions.map((permission) => {
                const active = checked.includes(permission.id);
                return (
                  <Col xs={24} sm={12} key={permission.id}>
                    <Card
                      size="small"
                      style={{
                        borderColor: active ? "#91caff" : undefined,
                        background: active ? "#f0f7ff" : undefined,
                      }}
                    >
                      <Checkbox
                        checked={active}
                        disabled={!canWrite}
                        onChange={(event) =>
                          setChecked((current) =>
                            event.target.checked
                              ? [...current, permission.id]
                              : current.filter((id) => id !== permission.id),
                          )
                        }
                      >
                        <Typography.Text
                          style={{ fontFamily: "monospace", fontSize: 12 }}
                        >
                          {permission.id}
                        </Typography.Text>
                      </Checkbox>
                      <Space wrap size={[4, 4]} style={{ marginTop: 6 }}>
                        {permission.implicit ? <Tag>{t("implicit")}</Tag> : null}
                        {permission.prompted ? (
                          <Tag color="orange">{t("prompted")}</Tag>
                        ) : null}
                        {permission.systemPermission ? (
                          <Tag color="blue">{permission.systemPermission}</Tag>
                        ) : null}
                      </Space>
                    </Card>
                  </Col>
                );
              })}
            </Row>
          ) : null}
          {canWrite ? (
            <Space style={{ marginTop: 16 }}>
              <Button
                type="primary"
                icon={<CheckOutlined />}
                loading={busy}
                disabled={!catalog.data}
                onClick={() => void save()}
              >
                {t("Save declaration")}
              </Button>
              <Button
                onClick={() => {
                  if (view.data) setChecked(view.data.declared);
                }}
              >
                {t("Reset")}
              </Button>
            </Space>
          ) : null}
        </Card>
      </Col>

      <Col xs={24} lg={8}>
        <Card title={t("What users run")}>
          {view.error ? (
            <Alert type="error" showIcon message={view.error} />
          ) : null}
          {view.loading && !view.data ? <Spin /> : null}
          {view.data ? (
            <Descriptions size="small" column={1} bordered>
              <Descriptions.Item label={t("Declared (next build)")}>
                {view.data.declared.length > 0
                  ? view.data.declared.join(", ")
                  : t("None")}
              </Descriptions.Item>
              <Descriptions.Item label={t("Stable release")}>
                {view.data.released === null
                  ? t("No release yet")
                  : view.data.released.length > 0
                    ? view.data.released.join(", ")
                    : t("None")}
              </Descriptions.Item>
              <Descriptions.Item label={t("Added next build")}>
                {view.data.pending.added.length > 0
                  ? view.data.pending.added.join(", ")
                  : t("None")}
              </Descriptions.Item>
              <Descriptions.Item label={t("Removed next build")}>
                {view.data.pending.removed.length > 0
                  ? view.data.pending.removed.join(", ")
                  : t("None")}
              </Descriptions.Item>
            </Descriptions>
          ) : null}
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 12 }}>
            {t(
              "A declaration change only reaches users through a new build; a published package is immutable.",
            )}
          </Typography.Paragraph>
        </Card>
      </Col>
    </Row>
  );
}

/* ------------------------------------------------------------------ *
 * Analytics
 * ------------------------------------------------------------------ */

const WINDOWS = [1, 7, 30, 90];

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
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        title={t("Analytics")}
        extra={
          <Space>
            <Select
              value={days}
              style={{ width: 120 }}
              onChange={setDays}
              options={WINDOWS.map((value) => ({
                value,
                label: `${value} ${t("day")}`,
              }))}
            />
            <Button icon={<ReloadOutlined />} onClick={summary.reload} />
          </Space>
        }
      >
        <Typography.Paragraph type="secondary">
          {t("Aggregated from the six telemetry events; 1–90 days.")}
        </Typography.Paragraph>
        {summary.error ? (
          <Alert
            type="error"
            showIcon
            message={summary.error}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        {summary.loading && !summary.data ? <Spin /> : null}
        {summary.data ? (
          <>
            <Row gutter={[16, 16]}>
              <Col xs={24} sm={8}>
                <Card size="small">
                  <Statistic
                    title={t("Events")}
                    value={events}
                    prefix={<LineChartOutlined />}
                  />
                </Card>
              </Col>
              <Col xs={24} sm={8}>
                <Card size="small">
                  <Statistic
                    title={t("Opens")}
                    value={opens}
                    prefix={<AppstoreOutlined />}
                  />
                </Card>
              </Col>
              <Col xs={24} sm={8}>
                <Card size="small">
                  <Statistic
                    title={t("Errors")}
                    value={errors}
                    prefix={<AlertOutlined />}
                  />
                </Card>
              </Col>
            </Row>

            <div style={{ marginTop: 16 }}>
              {summary.data.daily.length === 0 ? (
                <Empty description={t("No telemetry in this window.")} />
              ) : (
                summary.data.daily.map((row) => (
                  <div
                    key={row.date}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      marginBottom: 6,
                    }}
                  >
                    <Typography.Text
                      type="secondary"
                      style={{ width: 90, fontSize: 12 }}
                    >
                      {row.date}
                    </Typography.Text>
                    <Progress
                      percent={Math.round(
                        (row.events / maxDaily) * 100,
                      )}
                      showInfo={false}
                      style={{ flex: 1, margin: 0 }}
                    />
                    <Typography.Text style={{ width: 150, fontSize: 12, textAlign: "right" }}>
                      {t("{count} ev · {opens} open", {
                        count: row.events,
                        opens: row.opens,
                      })}
                    </Typography.Text>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}
      </Card>

      {summary.data ? (
        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <Card title={t("Events")}>
              {summary.data.events.length === 0 ? (
                <Empty description={t("No events.")} />
              ) : (
                <List
                  size="small"
                  dataSource={summary.data.events}
                  renderItem={(row) => (
                    <List.Item
                      extra={<Typography.Text strong>{row.count}</Typography.Text>}
                    >
                      <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
                        {row.event}
                      </Typography.Text>
                    </List.Item>
                  )}
                />
              )}
            </Card>
          </Col>
          <Col xs={24} md={12}>
            <Card title={t("Opens by version")}>
              {summary.data.versions.length === 0 ? (
                <Empty description={t("No opens.")} />
              ) : (
                <List
                  size="small"
                  dataSource={summary.data.versions}
                  renderItem={(row) => (
                    <List.Item
                      extra={<Typography.Text strong>{row.opens}</Typography.Text>}
                    >
                      <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
                        {row.version || t("unknown")}
                      </Typography.Text>
                    </List.Item>
                  )}
                />
              )}
            </Card>
          </Col>
          <Col span={24}>
            <Card title={t("Errors")}>
              {summary.data.errors.length === 0 ? (
                <Empty description={t("No error codes.")} />
              ) : (
                <List
                  size="small"
                  dataSource={summary.data.errors}
                  renderItem={(row) => (
                    <List.Item
                      extra={
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                          {t("last {date}", {
                            date: formatDate(row.lastSeenAt, lang),
                          })}
                        </Typography.Text>
                      }
                    >
                      <Space>
                        <Typography.Text
                          style={{ fontFamily: "monospace", fontSize: 12 }}
                        >
                          {row.errorCode}
                        </Typography.Text>
                        <Typography.Text strong>{row.count}</Typography.Text>
                      </Space>
                    </List.Item>
                  )}
                />
              )}
            </Card>
          </Col>
        </Row>
      ) : null}
    </Space>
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
    <Card
      title={t("Crashes")}
      extra={
        <Space>
          <Select
            value={days}
            style={{ width: 120 }}
            onChange={(value) => {
              setDays(value);
              setSelected(null);
            }}
            options={WINDOWS.map((value) => ({
              value,
              label: `${value} ${t("day")}`,
            }))}
          />
          <Button icon={<ReloadOutlined />} onClick={crashes.reload} />
        </Space>
      }
    >
      <Typography.Paragraph type="secondary">
        {t("Grouped by fingerprint; the reporting user is never shown.")}
      </Typography.Paragraph>
      {crashes.error ? (
        <Alert
          type="error"
          showIcon
          message={crashes.error}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      {crashes.loading && !crashes.data ? <Spin /> : null}
      {crashes.data ? (
        crashes.data.groups.length === 0 ? (
          <Empty description={t("No crashes in this window.")} />
        ) : (
          <>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("{count} reports in {days} days", {
                count: crashes.data.total,
                days: crashes.data.days,
              })}
            </Typography.Text>
            <List
              style={{ marginTop: 8 }}
              dataSource={crashes.data.groups}
              renderItem={(group) => (
                <List.Item key={group.fingerprint}>
                  <Space
                    direction="vertical"
                    size={8}
                    style={{ width: "100%" }}
                  >
                    <Button
                      type="text"
                      block
                      style={{
                        height: "auto",
                        padding: 12,
                        textAlign: "left",
                        border:
                          selected === group.latestId
                            ? "1px solid #91caff"
                            : "1px solid #f0f0f0",
                        background:
                          selected === group.latestId ? "#f0f7ff" : undefined,
                      }}
                      onClick={() =>
                        setSelected(
                          selected === group.latestId ? null : group.latestId,
                        )
                      }
                    >
                      <Space
                        style={{ width: "100%" }}
                        align="start"
                        split={<Divider type="vertical" />}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Typography.Text strong>{group.message}</Typography.Text>
                          <div>
                            <Typography.Text
                              type="secondary"
                              style={{ fontSize: 11 }}
                            >
                              {group.platform || t("unknown platform")} · v
                              {group.latestVersion} ·{" "}
                              {t("first {date}", {
                                date: formatDate(group.firstSeenAt, lang),
                              })}
                            </Typography.Text>
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <Tag color="red">{group.count}×</Tag>
                          <div>
                            <Typography.Text
                              type="secondary"
                              style={{ fontSize: 11 }}
                            >
                              {t("last {date}", {
                                date: formatDate(group.lastSeenAt, lang),
                              })}
                            </Typography.Text>
                          </div>
                        </div>
                      </Space>
                    </Button>
                    {selected === group.latestId ? (
                      <CrashDetail id={group.latestId} />
                    ) : null}
                  </Space>
                </List.Item>
              )}
            />
          </>
        )
      ) : null}
    </Card>
  );
}

function CrashDetail({ id }: { id: string }) {
  const { lang, t } = useI18n();
  const detail = useAsync(() => api<CrashReport>(`crashes/${id}`), [id]);

  return (
    <Card size="small" style={{ background: "#fafafa" }}>
      {detail.error ? (
        <Alert type="error" showIcon message={detail.error} />
      ) : null}
      {detail.loading && !detail.data ? <Spin /> : null}
      {detail.data ? (
        <Space direction="vertical" size={8} style={{ width: "100%" }}>
          <Typography.Text strong>{detail.data.message}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            v{detail.data.version} · {detail.data.platform || t("unknown")} ·{" "}
            {formatDate(detail.data.createdAt, lang)}
          </Typography.Text>
          <PreBlock>{detail.data.stack || t("(no stack)")}</PreBlock>
        </Space>
      ) : null}
    </Card>
  );
}
