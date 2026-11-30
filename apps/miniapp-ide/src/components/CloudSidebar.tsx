/**
 * Cloud panel: the developer session, app/project binding and the build loop
 * (M10 task 7).
 *
 * The panel never talks HTTP. It calls the store actions, which call the typed
 * `v1` client, which calls Rust. Passwords and refresh secrets only ever exist
 * inside the form field and the OS credential store.
 */

import { useEffect, useState, type FormEvent } from "react";
import { toString as qrToString } from "qrcode";
import { toast } from "sonner";
import {
  CircleAlert,
  CircleCheck,
  Cloud,
  Copy,
  Download,
  Hammer,
  Link2,
  LogIn,
  LogOut,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Rocket,
  Server,
  Smartphone,
  Upload,
  UserRound,
} from "lucide-react";
import { useStudio } from "../lib/store";
import { api } from "../lib/api";
import { runAction } from "../lib/feedback";
import { useI18n } from "../lib/useI18n";
import { cn, formatBytes, timeAgo } from "../lib/utils";
import { RELEASE_CHANNELS, type ReleaseChannel } from "../lib/v1";
import { Spinner } from "./ui";

function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded border border-white/[0.07] bg-white/[0.022] p-3", className)}>
      {children}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[9px] font-semibold tracking-[0.15em] text-studio-500">
      {children}
    </span>
  );
}

function statusTone(status: string): string {
  switch (status) {
    case "SUCCEEDED":
    case "PUBLISHED":
    case "APPROVED":
      return "border-mint-400/25 bg-mint-400/10 text-mint-300";
    case "RUNNING":
      return "border-accent-500/30 bg-accent-500/10 text-accent-300";
    case "FAILED":
    case "REVOKED":
    case "REJECTED":
      return "border-rose-400/25 bg-rose-400/10 text-rose-300";
    case "CANCELLED":
    case "SUSPENDED":
      return "border-white/10 bg-white/[0.05] text-studio-400";
    default:
      return "border-amber-400/25 bg-amber-400/10 text-amber-300";
  }
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[9px] font-semibold uppercase tracking-wider text-studio-500">
        {label}
      </span>
      {children}
    </label>
  );
}

/**
 * Renders the deep link as an inline SVG. `qrcode`'s browser entry emits only
 * path geometry, so the generated markup contains no user-controlled HTML.
 */
function QrCodeImage({ text, failedLabel }: { text: string; failedLabel: string }) {
  const [svg, setSvg] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSvg("");
    setFailed(false);
    void qrToString(text, {
      type: "svg",
      margin: 1,
      width: 168,
      errorCorrectionLevel: "M",
      color: { dark: "#0b0f14", light: "#ffffff" },
    })
      .then((value) => {
        if (!cancelled) setSvg(value);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [text]);

  if (failed) {
    return <span className="text-[9px] text-rose-500">{failedLabel}</span>;
  }
  if (!svg) return <Spinner size={14} className="text-studio-500" />;
  return (
    <div
      className="[&>svg]:h-[168px] [&>svg]:w-[168px]"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function CloudSidebar() {
  const { t, language } = useI18n();
  const desktop = api.isDesktop();

  const project = useStudio((state) => state.project);
  const cloudServer = useStudio((state) => state.cloudServer);
  const account = useStudio((state) => state.cloudAccount);
  const restoring = useStudio((state) => state.cloudRestoring);
  const busy = useStudio((state) => state.cloudBusy);
  const error = useStudio((state) => state.cloudError);
  const apps = useStudio((state) => state.cloudApps);
  const appId = useStudio((state) => state.cloudAppId);
  const projects = useStudio((state) => state.cloudProjects);
  const projectId = useStudio((state) => state.cloudProjectId);
  const builds = useStudio((state) => state.cloudBuilds);
  const buildId = useStudio((state) => state.cloudBuildId);
  const pkg = useStudio((state) => state.cloudPackage);
  const versions = useStudio((state) => state.cloudVersions);
  const versionId = useStudio((state) => state.cloudVersionId);
  const releases = useStudio((state) => state.cloudReleases);
  const releaseEvents = useStudio((state) => state.cloudReleaseEvents);
  const devLink = useStudio((state) => state.cloudDevLink);

  const signIn = useStudio((state) => state.cloudSignIn);
  const signOut = useStudio((state) => state.cloudSignOut);
  const loadApps = useStudio((state) => state.cloudLoadApps);
  const selectApp = useStudio((state) => state.cloudSelectApp);
  const selectProject = useStudio((state) => state.cloudSelectProject);
  const createProject = useStudio((state) => state.cloudCreateProject);
  const bind = useStudio((state) => state.cloudBind);
  const upload = useStudio((state) => state.cloudUploadSource);
  const build = useStudio((state) => state.cloudBuild);
  const refreshBuilds = useStudio((state) => state.cloudRefreshBuilds);
  const selectBuild = useStudio((state) => state.cloudSelectBuild);
  const download = useStudio((state) => state.cloudDownload);
  const clearError = useStudio((state) => state.cloudClearError);
  const loadReleaseData = useStudio((state) => state.cloudLoadReleaseData);
  const selectVersion = useStudio((state) => state.cloudSelectVersion);
  const publishRelease = useStudio((state) => state.cloudPublishRelease);
  const rollbackRelease = useStudio((state) => state.cloudRollbackRelease);
  const publishDevPreview = useStudio((state) => state.cloudPublishDevPreview);

  const [server, setServer] = useState(cloudServer);
  const [identifier, setIdentifier] = useState(account?.email ?? "");
  const [password, setPassword] = useState("");
  const [version, setVersion] = useState("1.0.0");
  const [channel, setChannel] = useState<ReleaseChannel>("stable");
  const [rollout, setRollout] = useState(100);
  const [releaseNote, setReleaseNote] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (cloudServer) setServer(cloudServer);
  }, [cloudServer]);

  useEffect(() => {
    // Never keep a typed password in the WebView after sign-in or sign-out.
    if (!account) setPassword("");
  }, [account]);

  const selectedApp = apps.find((item) => item.appId === appId) ?? null;
  const boundProjectId = project?.binding?.projectId ?? projectId ?? null;
  const boundProject = projects.find((item) => item.id === boundProjectId) ?? null;
  const selectedBuild = builds.find((item) => item.id === buildId) ?? null;
  const selectedVersion =
    versions.find((item) => item.id === versionId) ?? versions[0] ?? null;
  const canRelease = Boolean(selectedVersion && selectedVersion.status === "PUBLISHED");
  const versionLabel = (id: string) =>
    versions.find((item) => item.id === id)?.version ?? id.slice(0, 8);

  const onSignIn = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await runAction(() => signIn({ server, identifier, password }));
    if (ok) setPassword("");
  };

  const onPublish = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedVersion) return;
    const ok = await runAction(() =>
      publishRelease({
        channel,
        versionId: selectedVersion.id,
        rolloutPercent: rollout,
        note: releaseNote,
      }),
    );
    if (ok) setReleaseNote("");
  };

  const onDevPreview = async () => {
    if (!selectedVersion) return;
    const ok = await runAction(() => publishDevPreview(selectedVersion.id));
    if (ok) setCopied(false);
  };

  const copyLink = async () => {
    if (!devLink) return;
    try {
      await navigator.clipboard.writeText(devLink);
      setCopied(true);
      toast.success(t("device.copied"));
    } catch {
      toast.error(t("device.copyFailed"));
    }
  };

  const header = (
    <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.05] px-3">
      <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-studio-400">
        <Cloud size={12} className="text-accent-300" /> {t("cloud.title")}
      </span>
      <div className="flex items-center gap-1">
        {busy || restoring ? <Spinner size={11} className="text-accent-300" /> : null}
        {account ? (
          <button
            className="icon-btn h-6 w-6"
            onClick={() => void runAction(() => loadApps())}
            title={t("cloud.refresh")}
            disabled={busy}
          >
            <RefreshCw size={13} />
          </button>
        ) : null}
      </div>
    </div>
  );

  const errorCard = error ? (
    <Card className="border-rose-400/20 bg-rose-400/[0.05]">
      <div className="flex items-start gap-2">
        <CircleAlert size={13} className="mt-0.5 shrink-0 text-rose-300" />
        <div className="min-w-0 flex-1">
          <div className="text-[9px] font-semibold uppercase tracking-wider text-rose-300">
            {t("cloud.error")}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-[10px] leading-4 text-rose-200/90">
            {error}
          </p>
        </div>
        <button
          className="text-[9px] font-semibold text-rose-300 hover:text-rose-200"
          onClick={clearError}
        >
          {t("cloud.dismiss")}
        </button>
      </div>
    </Card>
  ) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        {!desktop ? (
          <div className="rounded border border-dashed border-white/10 px-4 py-8 text-center text-[11px] leading-5 text-studio-500">
            {t("cloud.desktopOnly")}
          </div>
        ) : null}

        {desktop && !account ? (
          <>
            {restoring ? (
              <Card className="flex items-center gap-2 text-[10.5px] text-studio-400">
                <Spinner size={12} className="text-accent-300" />
                {t("cloud.restoring")}
              </Card>
            ) : null}
            {errorCard}
            <Card>
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded bg-accent-500/12 text-accent-300">
                  <LogIn size={14} />
                </span>
                <div>
                  <div className="text-[12px] font-semibold text-studio-100">
                    {t("cloud.signInTitle")}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[10px] leading-4 text-studio-500">
                {t("cloud.signInHint")}
              </p>
              <form className="mt-3 space-y-2" onSubmit={onSignIn}>
                <Field label={t("cloud.server")}>
                  <input
                    className="field h-7 w-full text-[11px]"
                    value={server}
                    onChange={(event) => setServer(event.target.value)}
                    placeholder={t("cloud.serverPlaceholder")}
                    autoComplete="url"
                    spellCheck={false}
                  />
                </Field>
                <Field label={t("cloud.identifier")}>
                  <input
                    className="field h-7 w-full text-[11px]"
                    value={identifier}
                    onChange={(event) => setIdentifier(event.target.value)}
                    placeholder={t("cloud.identifierPlaceholder")}
                    autoComplete="username"
                    spellCheck={false}
                  />
                </Field>
                <Field label={t("cloud.password")}>
                  <input
                    className="field h-7 w-full text-[11px]"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                  />
                </Field>
                <button
                  className="btn btn-primary h-7 w-full text-[10.5px]"
                  type="submit"
                  disabled={busy || restoring}
                >
                  {busy ? <Spinner size={11} /> : <LogIn size={11} />}
                  {busy ? t("cloud.signingIn") : t("cloud.signIn")}
                </button>
              </form>
            </Card>
          </>
        ) : null}

        {desktop && account ? (
          <>
            <Card>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-500/15 text-[11px] font-bold text-accent-200">
                    {(account.nickname || account.email || "Q").slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold text-studio-100">
                      {account.nickname || account.email || account.qchatId}
                    </div>
                    <div className="truncate text-[9.5px] text-studio-500">
                      {account.email || account.qchatId}
                    </div>
                  </div>
                </div>
                <button
                  className="btn btn-ghost h-6 px-2 text-[9.5px]"
                  onClick={() => void runAction(() => signOut())}
                  disabled={busy}
                >
                  <LogOut size={10} /> {t("cloud.signOut")}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {account.developerRole ? (
                  <span className="chip border-accent-500/25 bg-accent-500/10 text-accent-200">
                    {account.developerRole}
                  </span>
                ) : null}
                <span className="chip text-studio-400">
                  <Server size={9} /> {account.server}
                </span>
              </div>
            </Card>

            {errorCard}

            <Card>
              <div className="mb-2 flex items-center justify-between">
                <SectionTitle>{t("cloud.apps")}</SectionTitle>
                <span className="text-[9px] text-studio-500">{apps.length}</span>
              </div>
              {apps.length === 0 ? (
                <div className="rounded border border-dashed border-white/10 px-3 py-4 text-center text-[10px] leading-4 text-studio-500">
                  {t("cloud.noApps")}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {apps.map((app) => (
                    <button
                      key={app.appId}
                      className={cn(
                        "flex w-full items-center gap-2 rounded border p-2 text-left transition",
                        app.appId === appId
                          ? "border-accent-500/30 bg-accent-500/[0.09]"
                          : "border-white/[0.06] bg-white/[0.02] hover:border-white/12",
                      )}
                      onClick={() => void selectApp(app.appId)}
                      disabled={busy}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-white/[0.05] text-[9px] font-bold text-studio-300">
                        {app.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[10.5px] font-medium text-studio-200">
                          {app.name}
                        </span>
                        <span className="block truncate font-mono text-[9px] text-studio-500">
                          {app.appId}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded border px-1 py-0.5 text-[8px] font-semibold",
                          statusTone(app.status),
                        )}
                      >
                        {app.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            {selectedApp ? (
              <Card>
                <div className="mb-2 flex items-center justify-between">
                  <SectionTitle>{t("cloud.projects")}</SectionTitle>
                  <span className="text-[9px] text-studio-500">{projects.length}</span>
                </div>
                {projects.length === 0 ? (
                  <div className="rounded border border-dashed border-white/10 px-3 py-3 text-center text-[10px] text-studio-500">
                    {t("cloud.noProjects")}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {projects.map((item) => {
                      const isBound = project?.binding?.projectId === item.id;
                      const isSelected = item.id === projectId;
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "flex items-center gap-2 rounded border p-2",
                            isSelected
                              ? "border-accent-500/25 bg-accent-500/[0.06]"
                              : "border-white/[0.06] bg-white/[0.02]",
                          )}
                        >
                          <button
                            className="min-w-0 flex-1 text-left"
                            onClick={() => void selectProject(item.id)}
                            disabled={busy}
                          >
                            <span className="block truncate text-[10.5px] font-medium text-studio-200">
                              {item.name}
                            </span>
                            <span className="block truncate font-mono text-[9px] text-studio-500">
                              {item.slug}
                              {item.source
                                ? ` · ${t("cloud.sourceRevision", { revision: item.source.revision })}`
                                : ""}
                            </span>
                          </button>
                          {isBound ? (
                            <span className="flex shrink-0 items-center gap-1 rounded border border-mint-400/25 bg-mint-400/10 px-1.5 py-0.5 text-[8.5px] font-semibold text-mint-300">
                              <Link2 size={8} /> {t("cloud.boundChip")}
                            </span>
                          ) : (
                            <button
                              className="btn btn-secondary h-6 shrink-0 px-1.5 text-[9px]"
                              onClick={() =>
                                void runAction(() => bind(item.id))
                              }
                              disabled={busy || !project}
                              title={t("cloud.bind")}
                            >
                              <Link2 size={9} /> {t("cloud.bind")}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <button
                  className="btn btn-secondary mt-2 h-7 w-full text-[10px]"
                  onClick={() => void runAction(() => createProject())}
                  disabled={busy || !project}
                >
                  <Plus size={10} /> {t("cloud.createProject")}
                </button>
                {!project ? (
                  <p className="mt-2 text-[9px] leading-4 text-studio-500">
                    {t("cloud.noProject")}
                  </p>
                ) : null}
              </Card>
            ) : null}

            <Card>
              <div className="mb-2 flex items-center justify-between">
                <SectionTitle>{t("cloud.bindingTitle")}</SectionTitle>
                {boundProject ? (
                  <span className="max-w-[130px] truncate text-[9px] text-mint-300">
                    {t("cloud.boundTo", { name: boundProject.name })}
                  </span>
                ) : null}
              </div>
              <button
                className="btn btn-primary h-7 w-full text-[10px]"
                onClick={() => void runAction(() => upload())}
                disabled={busy || !project || !boundProjectId}
              >
                {busy ? <Spinner size={10} /> : <Upload size={10} />} {t("cloud.upload")}
              </button>
              <p className="mt-2 text-[9px] leading-4 text-studio-500">
                {t("cloud.uploadHint")}
              </p>
              {boundProject?.source ? (
                <div className="mt-2 flex items-center justify-between gap-2 rounded bg-black/20 px-2 py-1.5 text-[9px]">
                  <span className="text-studio-500">
                    {t("cloud.sourceRevision", { revision: boundProject.source.revision })}
                  </span>
                  <span className="font-mono text-studio-300" title={boundProject.source.sha256}>
                    {formatBytes(boundProject.source.bytes)} · {boundProject.source.sha256.slice(0, 10)}
                  </span>
                </div>
              ) : null}
            </Card>

            <Card>
              <div className="mb-2 flex items-center justify-between">
                <SectionTitle>{t("cloud.builds")}</SectionTitle>
                <button
                  className="icon-btn h-5 w-5"
                  onClick={() => void runAction(() => refreshBuilds())}
                  title={t("cloud.refreshBuilds")}
                  disabled={busy}
                >
                  <RefreshCw size={11} />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  className="field h-7 min-w-0 flex-1 font-mono text-[10.5px]"
                  value={version}
                  onChange={(event) => setVersion(event.target.value)}
                  placeholder="1.0.0"
                  spellCheck={false}
                  aria-label={t("cloud.version")}
                />
                <button
                  className="btn btn-primary h-7 shrink-0 px-2 text-[10px]"
                  onClick={() => void runAction(() => build(version))}
                  disabled={busy || !boundProjectId}
                >
                  {busy ? <Spinner size={10} /> : <Hammer size={10} />} {t("cloud.build")}
                </button>
              </div>

              {builds.length === 0 ? (
                <div className="mt-2 rounded border border-dashed border-white/10 px-3 py-3 text-center text-[10px] text-studio-500">
                  {t("cloud.noBuilds")}
                </div>
              ) : (
                <div className="mt-2 space-y-1">
                  {builds.map((item) => (
                    <button
                      key={item.id}
                      className={cn(
                        "flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left transition",
                        item.id === buildId
                          ? "border-accent-500/30 bg-accent-500/[0.08]"
                          : "border-white/[0.05] bg-white/[0.015] hover:border-white/12",
                      )}
                      onClick={() => selectBuild(item.id)}
                    >
                      <span className="font-mono text-[10px] text-studio-200">
                        v{item.version}
                      </span>
                      <span className="text-[8.5px] text-studio-500">
                        #{item.sourceRevision} · {timeAgo(Date.parse(item.createdAt), language)}
                      </span>
                      <span
                        className={cn(
                          "ml-auto shrink-0 rounded border px-1 py-0.5 text-[8px] font-semibold",
                          statusTone(item.status),
                        )}
                      >
                        {item.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {selectedBuild?.error ? (
                <div className="mt-2 flex items-start gap-1.5 rounded border border-rose-400/20 bg-rose-400/[0.05] p-2 text-[9px] leading-4 text-rose-200/90">
                  <CircleAlert size={11} className="mt-0.5 shrink-0 text-rose-300" />
                  <span className="min-w-0 flex-1 break-words">
                    {selectedBuild.error.code}: {selectedBuild.error.message}
                  </span>
                </div>
              ) : null}

              <button
                className="btn btn-secondary mt-2 h-7 w-full text-[10px]"
                onClick={() => void runAction(() => download())}
                disabled={busy || selectedBuild?.status !== "SUCCEEDED"}
              >
                <Download size={10} /> {t("cloud.download")}
              </button>
              {selectedBuild?.status !== "SUCCEEDED" ? (
                <p className="mt-1.5 text-center text-[9px] text-studio-500">
                  {t("cloud.notReady")}
                </p>
              ) : null}
            </Card>

            {pkg ? (
              <Card>
                <div className="mb-2 flex items-center gap-1.5">
                  <Package size={11} className="text-mint-300" />
                  <SectionTitle>{pkg.version}</SectionTitle>
                  <CircleCheck size={11} className="ml-auto text-mint-300" />
                </div>
                <div className="space-y-1 text-[9px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-studio-500">{t("cloud.version")}</span>
                    <span className="font-mono text-studio-300">{pkg.version}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-studio-500">SHA-256</span>
                    <span className="max-w-[150px] truncate font-mono text-studio-300" title={pkg.sha256}>
                      {pkg.sha256}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-studio-500">Size</span>
                    <span className="text-studio-300">{formatBytes(pkg.bytes)}</span>
                  </div>
                </div>
              </Card>
            ) : null}

            <Card>
              <div className="mb-2 flex items-center justify-between">
                <SectionTitle>{t("release.title")}</SectionTitle>
                <button
                  className="icon-btn h-5 w-5"
                  onClick={() => void runAction(() => loadReleaseData())}
                  title={t("cloud.refresh")}
                  disabled={busy}
                >
                  <RefreshCw size={11} />
                </button>
              </div>

              {versions.length === 0 ? (
                <div className="rounded border border-dashed border-white/10 px-3 py-3 text-center text-[10px] leading-4 text-studio-500">
                  {t("release.noVersions")}
                </div>
              ) : (
                <>
                  <p className="mb-2 text-[9px] leading-4 text-studio-500">
                    {t("release.versionsHint")}
                  </p>
                  <form className="space-y-2" onSubmit={onPublish}>
                    <Field label={t("release.version")}>
                      <select
                        className="field h-7 w-full text-[10.5px]"
                        value={selectedVersion?.id ?? ""}
                        onChange={(event) => selectVersion(event.target.value)}
                      >
                        {versions.map((item) => (
                          <option key={item.id} value={item.id}>
                            v{item.version} · {item.status}
                            {item.channels.length ? ` · ${item.channels.join(", ")}` : ""}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label={t("release.channel")}>
                        <select
                          className="field h-7 w-full text-[10.5px]"
                          value={channel}
                          onChange={(event) =>
                            setChannel(event.target.value as ReleaseChannel)
                          }
                        >
                          {RELEASE_CHANNELS.map((item) => (
                            <option key={item} value={item}>
                              {item}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label={t("release.rollout")}>
                        <input
                          className="field h-7 w-full text-[10.5px]"
                          type="number"
                          min={1}
                          max={100}
                          value={rollout}
                          onChange={(event) =>
                            setRollout(Number(event.target.value) || 1)
                          }
                        />
                      </Field>
                    </div>
                    <Field label={t("release.note")}>
                      <input
                        className="field h-7 w-full text-[10.5px]"
                        value={releaseNote}
                        onChange={(event) => setReleaseNote(event.target.value)}
                        placeholder={t("release.notePlaceholder")}
                        maxLength={500}
                      />
                    </Field>
                    <button
                      className="btn btn-primary h-7 w-full text-[10px]"
                      type="submit"
                      disabled={busy || !canRelease}
                    >
                      {busy ? <Spinner size={10} /> : <Rocket size={10} />}{" "}
                      {busy ? t("release.publishing") : t("release.publish")}
                    </button>
                    {selectedVersion && selectedVersion.status !== "PUBLISHED" ? (
                      <p className="text-[9px] text-rose-300">
                        {t("release.revokedVersion")}
                      </p>
                    ) : null}
                  </form>

                  <div className="mt-3 space-y-1">
                    <SectionTitle>{t("release.current")}</SectionTitle>
                    {releases.length === 0 ? (
                      <p className="text-[9px] text-studio-500">{t("release.none")}</p>
                    ) : (
                      releases.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center gap-1.5 rounded border border-white/[0.05] bg-white/[0.015] px-2 py-1.5"
                        >
                          <span className="chip text-studio-300">{item.channel}</span>
                          <span className="font-mono text-[10px] text-studio-200">
                            v{item.version.version}
                          </span>
                          <span className="text-[9px] text-studio-500">
                            {item.rolloutPercent}%
                          </span>
                          {item.previousVersion ? (
                            <button
                              className="btn btn-ghost ml-auto h-5 shrink-0 px-1 text-[8.5px]"
                              onClick={() => void runAction(() => rollbackRelease(item.id, releaseNote))}
                              disabled={busy}
                              title={t("release.previous", {
                                version: item.previousVersion.version,
                              })}
                            >
                              <RotateCcw size={9} /> {t("release.rollback")}
                            </button>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>

                  {releaseEvents.length > 0 ? (
                    <div className="mt-3 space-y-0.5">
                      <SectionTitle>{t("release.events")}</SectionTitle>
                      {releaseEvents.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center gap-1 text-[8.5px] text-studio-500"
                        >
                          <span className="text-studio-400">
                            {t(`release.action.${item.action}`, undefined, item.action)}
                          </span>
                          <span>{item.channel}</span>
                          <span className="font-mono text-studio-300">
                            v{versionLabel(item.versionId)}
                          </span>
                          <span className="ml-auto">
                            {timeAgo(Date.parse(item.createdAt), language)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </>
              )}
            </Card>

            <Card>
              <div className="mb-2 flex items-center gap-1.5">
                <Smartphone size={11} className="text-accent-300" />
                <SectionTitle>{t("device.title")}</SectionTitle>
              </div>
              <p className="text-[9px] leading-4 text-studio-500">{t("device.hint")}</p>
              <button
                className="btn btn-secondary mt-2 h-7 w-full text-[10px]"
                onClick={() => void onDevPreview()}
                disabled={busy || !canRelease}
              >
                {busy ? <Spinner size={10} /> : <QrCode size={10} />}{" "}
                {t("device.publishDev")}
              </button>
              {devLink ? (
                <div className="mt-2 space-y-2">
                  <Field label={t("device.link")}>
                    <div className="flex items-center gap-1">
                      <input
                        className="field h-7 min-w-0 flex-1 font-mono text-[9.5px]"
                        value={devLink}
                        readOnly
                        onFocus={(event) => event.currentTarget.select()}
                      />
                      <button
                        className="btn btn-secondary h-7 shrink-0 px-1.5 text-[9px]"
                        onClick={() => void copyLink()}
                        disabled={busy}
                      >
                        <Copy size={9} /> {copied ? t("device.copied") : t("device.copy")}
                      </button>
                    </div>
                  </Field>
                  <div className="flex justify-center rounded border border-white/10 bg-white p-2">
                    <QrCodeImage text={devLink} failedLabel={t("device.qrFailed")} />
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-[9px] text-studio-500">{t("device.noDev")}</p>
              )}
              <p className="mt-2 rounded border border-amber-400/20 bg-amber-400/[0.05] px-2 py-1.5 text-[9px] leading-4 text-amber-200/90">
                {t("device.blocked")}
              </p>
            </Card>

            <div className="flex items-center justify-center gap-1 pb-2 text-[9px] text-studio-600">
              <UserRound size={9} /> {account.userId.slice(0, 8)}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
