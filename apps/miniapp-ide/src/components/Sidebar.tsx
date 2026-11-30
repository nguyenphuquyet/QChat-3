import {
  ArrowUpRight,
  Boxes,
  Check,
  CircleAlert,
  CircleDashed,
  Clock3,
  Cpu,
  FolderOpen,
  Hammer,
  Package,
  Play,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useStudio } from "../lib/store";
import { api } from "../lib/api";
import { runAction } from "../lib/feedback";
import { useI18n } from "../lib/useI18n";
import { cn, formatBytes, timeAgo } from "../lib/utils";
import { ProjectTree } from "./ProjectTree";
import { CloudSidebar } from "./CloudSidebar";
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

function PipelineStep({
  state,
  title,
  detail,
}: {
  state: "done" | "active" | "idle" | "error";
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className={cn(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border",
          state === "done" && "border-mint-400/30 bg-mint-400/10 text-mint-400",
          state === "active" && "border-accent-400/40 bg-accent-500/15 text-accent-300",
          state === "idle" && "border-white/10 bg-white/[0.03] text-studio-500",
          state === "error" && "border-rose-400/30 bg-rose-400/10 text-rose-300",
        )}
      >
        {state === "done" ? (
          <Check size={11} strokeWidth={3} />
        ) : state === "active" ? (
          <Spinner size={11} />
        ) : state === "error" ? (
          <CircleAlert size={11} />
        ) : (
          <CircleDashed size={11} />
        )}
      </span>
      <div className="min-w-0">
        <div className="text-[11.5px] font-medium text-studio-200">{title}</div>
        <div className="mt-0.5 text-[10px] leading-4 text-studio-500">{detail}</div>
      </div>
    </div>
  );
}

export function BuildSidebar({ onSettings }: { onSettings: () => void }) {
  const project = useStudio((state) => state.project);
  const node = useStudio((state) => state.node);
  const buildStatus = useStudio((state) => state.buildStatus);
  const buildMessage = useStudio((state) => state.buildMessage);
  const lastBuildAt = useStudio((state) => state.lastBuildAt);
  const problems = useStudio((state) => state.problems);
  const artifacts = useStudio((state) => state.artifacts);
  const buildProject = useStudio((state) => state.buildProject);
  const refreshArtifacts = useStudio((state) => state.refreshArtifacts);
  const setSidebarTab = useStudio((state) => state.setSidebarTab);
  const previewOpen = useStudio((state) => state.previewOpen);
  const setPreviewOpen = useStudio((state) => state.setPreviewOpen);
  const { t, language } = useI18n();

  const ready = Boolean(project && node?.ready);
  const running = buildStatus === "running";
  const errors = problems.filter((problem) => problem.severity === "error").length;
  const warnings = problems.length - errors;
  const latest = artifacts[0];

  const stepState = (index: number): "done" | "active" | "idle" | "error" => {
    if (running) {
      if (index === 0) return "active";
      return "idle";
    }
    if (buildStatus === "error") return index <= 1 ? "error" : "idle";
    if (buildStatus === "success") return "done";
    return "idle";
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.05] px-3">
        <span className="text-[10px] font-semibold tracking-[0.14em] text-studio-400">
          {t("build.panelTitle")}
        </span>
        <button
          className="icon-btn h-6 w-6"
          onClick={() => void refreshArtifacts()}
          title={t("build.refreshPackages")}
        >
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        {!project ? (
          <div className="rounded border border-dashed border-white/10 px-4 py-8 text-center text-[11px] leading-5 text-studio-500">
            {t("build.noProject")}
          </div>
        ) : (
          <>
            <div className="relative overflow-hidden rounded border border-accent-500/20 bg-accent-500/[0.05] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-semibold tracking-[0.16em] text-accent-300">
                  {t("build.pipeline")}
                </span>
                <span
                  className={cn(
                    "flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold",
                    buildStatus === "success" && "bg-mint-400/10 text-mint-400",
                    buildStatus === "running" && "bg-accent-500/15 text-accent-300",
                    buildStatus === "error" && "bg-rose-400/10 text-rose-300",
                    buildStatus === "idle" && "bg-white/[0.06] text-studio-400",
                  )}
                >
                  {buildStatus === "running" ? <Spinner size={9} /> : null}
                  {buildStatus.toUpperCase()}
                </span>
              </div>
              <div className="mt-2 text-[15px] font-semibold text-white">
                {buildStatus === "success"
                  ? t("build.statusSuccess")
                  : buildStatus === "running"
                    ? t("build.statusRunning")
                    : buildStatus === "error"
                      ? t("build.statusError")
                      : t("build.statusIdle")}
              </div>
              <p className="mt-1 min-h-8 text-[10.5px] leading-4 text-studio-400">
                {buildMessage || t("build.pipelineHint")}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  className="btn btn-primary h-7 flex-1 px-2 text-[10.5px]"
                  onClick={() =>
                    void runAction(() => buildProject(), t("common.packageBuilt"))
                  }
                  disabled={!ready || running}
                >
                  <Hammer size={11} /> {t("build.buildPackage")}
                </button>
                <button
                  className={cn("btn h-7 px-2 text-[10.5px]", previewOpen ? "btn-secondary" : "btn-ghost")}
                  onClick={() => setPreviewOpen(!previewOpen)}
                  title={t("build.simulatorTitle")}
                >
                  <Play size={10} />
                </button>
              </div>
            </div>

            <Card>
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[9px] font-semibold tracking-[0.15em] text-studio-500">
                  {t("build.pipelineTitle")}
                </span>
                {lastBuildAt ? (
                  <span className="flex items-center gap-1 text-[9px] text-studio-500">
                    <Clock3 size={9} /> {timeAgo(lastBuildAt, language)}
                  </span>
                ) : null}
              </div>
              <div className="space-y-2.5">
                <PipelineStep
                  state={stepState(0)}
                  title={t("build.stepAppJson")}
                  detail={t("build.stepAppJsonDetail")}
                />
                <PipelineStep
                  state={stepState(1)}
                  title={t("build.stepTemplates")}
                  detail={t("build.stepTemplatesDetail")}
                />
                <PipelineStep
                  state={stepState(2)}
                  title={t("build.stepService")}
                  detail={t("build.stepServiceDetail")}
                />
                <PipelineStep
                  state={stepState(3)}
                  title={t("build.stepPackage")}
                  detail={t("build.stepPackageDetail")}
                />
              </div>
            </Card>

            <div className="grid grid-cols-2 gap-2">
              <Card className="p-2.5">
                <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-studio-500">
                  <CircleAlert size={10} className="text-rose-300" /> {t("build.errors")}
                </div>
                <div className={cn("mt-1 text-lg font-semibold", errors ? "text-rose-300" : "text-studio-200")}>
                  {errors}
                </div>
              </Card>
              <Card className="p-2.5">
                <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-studio-500">
                  <TriangleAlert size={10} className="text-amber-300" /> {t("build.warnings")}
                </div>
                <div className={cn("mt-1 text-lg font-semibold", warnings ? "text-amber-300" : "text-studio-200")}>
                  {warnings}
                </div>
              </Card>
            </div>

            <Card>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[9px] font-semibold tracking-[0.15em] text-studio-500">
                  {t("build.latestPackage")}
                </span>
                <button
                  className="text-[9px] font-semibold text-accent-300 hover:text-accent-200"
                  onClick={() => setSidebarTab("packages")}
                >
                  {t("build.viewAll")}
                </button>
              </div>
              {latest ? (
                <button
                  className="flex w-full items-center gap-2 rounded border border-white/[0.06] bg-black/20 p-2 text-left transition hover:border-white/12"
                  onClick={() => void api.reveal(latest.path)}
                  title={t("packages.reveal")}
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded bg-mint-400/10 text-mint-400">
                    <Package size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[10.5px] font-medium text-studio-200">
                      {latest.name}
                    </span>
                    <span className="text-[9px] text-studio-500">
                      {formatBytes(latest.size)} · {timeAgo(latest.modifiedMs, language)}
                    </span>
                  </span>
                  <ArrowUpRight size={12} className="text-studio-500" />
                </button>
              ) : (
                <div className="rounded border border-dashed border-white/10 px-3 py-4 text-center text-[10px] text-studio-500">
                  {t("build.noPackage")}
                </div>
              )}
            </Card>

            <Card>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[9px] font-semibold tracking-[0.15em] text-studio-500">
                  {t("build.environment")}
                </span>
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    node?.ready ? "bg-mint-400" : "bg-amber-400",
                  )}
                />
              </div>
              <div className="space-y-1.5 text-[10px]">
                <div className="flex items-center gap-2 text-studio-400">
                  <Cpu size={11} className="text-studio-500" />
                  <span className="w-14 shrink-0">{t("settings.node")}</span>
                  <span className="truncate font-mono text-studio-300">
                    {node?.version || t("build.notFound")}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-studio-400">
                  <FolderOpen size={11} className="text-studio-500" />
                  <span className="w-14 shrink-0">{t("build.nodePath")}</span>
                  <span className="truncate font-mono text-studio-300" title={node?.path ?? ""}>
                    {node?.path || "—"}
                  </span>
                </div>
              </div>
              {!node?.ready ? (
                <button
                  className="btn btn-secondary mt-2 h-7 w-full text-[10px]"
                  onClick={onSettings}
                >
                  {t("build.configureNode")}
                </button>
              ) : null}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

export function PackagesSidebar() {
  const artifacts = useStudio((state) => state.artifacts);
  const activeArtifact = useStudio((state) => state.activeArtifact);
  const setActiveArtifact = useStudio((state) => state.setActiveArtifact);
  const project = useStudio((state) => state.project);
  const { t, language } = useI18n();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.05] px-3">
        <span className="text-[10px] font-semibold tracking-[0.14em] text-studio-400">
          {t("packages.title")}
        </span>
        <span className="text-[9px] text-studio-500">
          {t("packages.count", { count: artifacts.length })}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2.5">
        {artifacts.length === 0 ? (
          <div className="rounded border border-dashed border-white/10 px-4 py-8 text-center text-[11px] leading-5 text-studio-500">
            {t("packages.empty")}
            <br />
            {t("packages.emptyHint")}
          </div>
        ) : (
          <div className="space-y-1.5">
            {artifacts.map((artifact) => (
              <button
                key={artifact.path}
                className={cn(
                  "flex w-full items-center gap-2 rounded border p-2 text-left transition",
                  activeArtifact === artifact.path
                    ? "border-accent-500/30 bg-accent-500/[0.09]"
                    : "border-white/[0.06] bg-white/[0.02] hover:border-white/12",
                )}
                onClick={() => {
                  setActiveArtifact(artifact.path);
                  void api.reveal(artifact.path);
                }}
                title={artifact.path}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-mint-400/10 text-mint-400">
                  <Package size={14} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[10.5px] font-medium text-studio-200">
                    {artifact.name}
                  </span>
                  <span className="text-[9px] text-studio-500">
                    {formatBytes(artifact.size)} · {timeAgo(artifact.modifiedMs, language)}
                  </span>
                </span>
                <Boxes size={11} className="text-studio-500" />
              </button>
            ))}
          </div>
        )}

        {project ? (
          <button
            className="btn btn-ghost mt-3 h-7 w-full text-[10px]"
            onClick={() => void api.reveal(`${project.path}/.qchat/build`)}
          >
            <FolderOpen size={11} /> {t("packages.openBuildDir")}
          </button>
        ) : null}

        <p className="mt-3 text-[9.5px] leading-4 text-studio-600">
          {t("packages.unsignedHint")}
        </p>
      </div>
    </div>
  );
}

export function Sidebar({ onSettings }: { onSettings: () => void }) {
  const tab = useStudio((state) => state.sidebarTab);
  return (
    <aside className="flex h-full min-h-0 flex-col bg-studio-900/65">
      {tab === "project" ? <ProjectTree /> : null}
      {tab === "build" ? <BuildSidebar onSettings={onSettings} /> : null}
      {tab === "packages" ? <PackagesSidebar /> : null}
      {tab === "cloud" ? <CloudSidebar /> : null}
    </aside>
  );
}
