import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "sonner";
import type { ColorScheme, Permission } from "@qchat/miniapp-contracts";
import { isSemver } from "@qchat/miniapp-contracts";
import type {
  Artifact,
  EditorTab,
  FsEntry,
  LogStream,
  NewProjectInput,
  NodeInfo,
  Project,
  Settings,
} from "../types";
import { api } from "./api";
import { translate } from "./i18n";
import { readProjectMeta, type ProjectBinding } from "./miniapp-project";
import { applyCompilerDiagnostics } from "./monaco";
import type { Diagnostic } from "@qchat/miniapp-compiler/diagnostics";
import {
  absoluteDownloadUrl,
  describeV1Error,
  devChannelLink,
  getBuild,
  getBuildPackage,
  isBuildDone,
  listApps,
  listBuilds,
  listProjects,
  listReleases,
  listVersions,
  createProject as createCloudProject,
  publishRelease as publishCloudRelease,
  rollbackRelease as rollbackCloudRelease,
  toV1Error,
  v1,
  type DeveloperApp,
  type DeveloperBuild,
  type DeveloperPackage,
  type DeveloperProject,
  type DeveloperRelease,
  type DeveloperVersion,
  type ReleaseChannel,
  type ReleaseEvent,
  type StudioAccount,
} from "./v1";
import {
  createPage as createPageOnDisk,
  createWorkspace,
  openWorkspace,
  saveBinding,
  saveProjectSettings as saveProjectSettingsOnDisk,
} from "./workspace";
import {
  basename,
  dirname,
  errorMessage,
  formatBytes,
  joinPath,
  languageFor,
  slugify,
} from "./utils";

export interface RecentProject {
  path: string;
  name: string;
  version: string;
  openedAt: number;
}

export interface Problem {
  id: string;
  severity: "error" | "warning" | "info";
  text: string;
  source: string;
}

type BottomTab = "output" | "problems";
type SidebarTab = "project" | "build" | "packages" | "cloud";

const DEFAULT_SETTINGS: Settings = {
  nodePath: "",
  projectsDir: "",
  autoSave: true,
  fontSize: 13,
  minimap: false,
  wordWrap: true,
  confirmDelete: true,
  language: "vi",
  theme: "dark",
};

/** Cleared when the account or app changes: versions and releases are per app. */
const EMPTY_RELEASE_STATE = {
  cloudVersions: [] as DeveloperVersion[],
  cloudVersionId: null as string | null,
  cloudReleases: [] as DeveloperRelease[],
  cloudReleaseEvents: [] as ReleaseEvent[],
  cloudDevLink: null as string | null,
};

let logCounter = 0;
/** Guards `pollDisk` against overlapping ticks (slow disks, big trees). */
let diskPollInFlight = false;
function nextId(prefix: string): string {
  logCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${logCounter}`;
}

function makeLog(stream: LogStream, text: string) {
  return {
    id: nextId("log"),
    at: Date.now(),
    stream,
    text,
  };
}

/** One diagnostic line from the sidecar's JSON result. */
type SidecarDiagnostic = Diagnostic;

interface SidecarBuildResult {
  ok: boolean;
  diagnostics?: SidecarDiagnostic[];
  outputs?: { view: string; manifest: string; package: string };
  error?: { code: string; message: string };
  durationMs?: number;
}

/** The sidecar prints exactly one JSON line on stdout, after any noise. */
function parseSidecarResult(stdout: string): SidecarBuildResult | null {
  for (const line of stdout.split(/\r?\n/).reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      return JSON.parse(trimmed) as SidecarBuildResult;
    } catch {
      // Keep looking: a stray brace must not hide the result line.
    }
  }
  return null;
}

function diagnosticProblems(diagnostics: readonly SidecarDiagnostic[] | undefined): Problem[] {
  return (diagnostics ?? []).slice(0, 60).map((entry) => ({
    id: nextId("problem"),
    severity: "error" as const,
    text: `${entry.file}:${entry.line}:${entry.column} ${entry.code} ${entry.message}`,
    source: "build",
  }));
}

/**
 * The server's project slug rule is `[a-z][a-z0-9-]{0,31}`, which is stricter
 * than the IDE's folder slug (it allows `.` and `_`). Normalise instead of
 * letting the server answer `VALIDATION_ERROR` for a name the user cannot edit.
 */
function cloudProjectSlug(name: string): string {
  const slug = slugify(name)
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[^a-z]+/, "")
    .replace(/-+$/, "");
  return (slug || "project").slice(0, 32);
}

export interface StudioState {
  booted: boolean;
  node: NodeInfo | null;
  detecting: boolean;
  settings: Settings;
  recent: RecentProject[];
  lastProject: string | null;

  project: Project | null;
  tree: FsEntry[];
  treeLoading: boolean;
  /** Structure hash of the open project, refreshed by the disk watcher. */
  treeSignature: string | null;
  /** Last observed mtime per watched file (open tabs + app.json). */
  diskStamps: Record<string, number | null>;
  tabs: EditorTab[];
  activePath: string | null;
  cursor: { line: number; column: number };

  artifacts: Artifact[];
  activeArtifact: string | null;

  logs: { id: string; at: number; stream: LogStream; text: string }[];
  problems: Problem[];
  bottomTab: BottomTab;
  sidebarTab: SidebarTab;
  sidebarOpen: boolean;
  bottomOpen: boolean;
  /** The Simulator panel (real view + service runtimes in the desktop app). */
  previewOpen: boolean;

  buildStatus: "idle" | "running" | "success" | "error";
  buildMessage: string;
  lastBuildAt: number | null;

  /** `/api/v1` developer session (M10 task 7). Only the label is persisted. */
  cloudServer: string;
  cloudAccount: StudioAccount | null;
  cloudRestoring: boolean;
  cloudBusy: boolean;
  cloudError: string | null;
  cloudApps: DeveloperApp[];
  cloudAppId: string | null;
  cloudProjects: DeveloperProject[];
  cloudProjectId: string | null;
  cloudBuilds: DeveloperBuild[];
  cloudBuildId: string | null;
  cloudPackage: DeveloperPackage | null;

  /** Versions come from successful builds; releases point a channel at one. */
  cloudVersions: DeveloperVersion[];
  cloudVersionId: string | null;
  cloudReleases: DeveloperRelease[];
  cloudReleaseEvents: ReleaseEvent[];
  /** Present once the app has a dev-channel release. */
  cloudDevLink: string | null;

  bootstrap: () => Promise<void>;
  detect: () => Promise<NodeInfo | null>;
  updateSettings: (patch: Partial<Settings>) => void;
  openProject: (path: string) => Promise<void>;
  closeProject: () => void;
  refreshTree: () => Promise<void>;
  refreshArtifacts: () => Promise<void>;
  /** Select the package the Packages panel highlights. */
  setActiveArtifact: (path: string | null) => void;
  /** One watcher tick: picks up files edited outside the studio. */
  pollDisk: () => Promise<void>;
  /** Force-reload a tab from disk, discarding local edits. */
  reloadTabFromDisk: (path: string) => Promise<void>;
  /** Keep the local edits and drop the "changed outside" warning. */
  dismissExternalChange: (path: string) => void;
  openFile: (path: string) => Promise<void>;
  setActive: (path: string) => void;
  updateTab: (path: string, content: string) => void;
  saveActive: () => Promise<void>;
  saveFile: (path: string) => Promise<void>;
  /** Write every tab with unsaved edits (used by auto save + before build). */
  saveAllDirty: () => Promise<void>;
  closeTab: (path: string) => void;
  createProject: (input: NewProjectInput) => Promise<string>;
  /** Write a new page and declare its route in `app.json`. */
  createPage: (route: string, title?: string) => Promise<void>;
  buildProject: () => Promise<void>;
  /** Stop the running sidecar build; the next build starts cleanly. */
  cancelBuild: () => Promise<void>;
  appendLog: (stream: LogStream, text: string) => void;
  clearLogs: () => void;
  setBottomTab: (tab: BottomTab) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setSidebarOpen: (open: boolean) => void;
  setBottomOpen: (open: boolean) => void;
  setPreviewOpen: (open: boolean) => void;
  setCursor: (line: number, column: number) => void;
  createEntry: (parent: string, name: string, directory: boolean) => Promise<void>;
  renameEntry: (path: string, next: string) => Promise<void>;
  deleteEntry: (path: string) => Promise<void>;
  /** Patch the title and color scheme the IDE owns in `app.json`. */
  saveProjectSettings: (settings: { title?: string; scheme?: ColorScheme }) => Promise<void>;
  /** Declare the permissions the next build puts in the manifest. */
  saveProjectPermissions: (permissions: Permission[]) => Promise<void>;

  /** Restore the stored refresh secret into Rust memory, then list apps. */
  cloudRestore: () => Promise<void>;
  cloudSignIn: (input: {
    server: string;
    identifier: string;
    password: string;
  }) => Promise<void>;
  cloudSignOut: () => Promise<void>;
  cloudLoadApps: () => Promise<void>;
  cloudSelectApp: (appId: string) => Promise<void>;
  cloudLoadProjects: (appId?: string) => Promise<void>;
  cloudLoadBuilds: (projectId?: string) => Promise<void>;
  cloudSelectProject: (projectId: string) => Promise<void>;
  /** Create the project on the server (or reuse its slug) and bind the folder. */
  cloudCreateProject: () => Promise<void>;
  /** Write `appId`/`projectId` into `.qchat/project.json`. */
  cloudBind: (projectId: string) => Promise<void>;
  cloudUploadSource: () => Promise<void>;
  cloudBuild: (version: string) => Promise<void>;
  cloudRefreshBuilds: () => Promise<void>;
  cloudSelectBuild: (buildId: string) => void;
  cloudDownload: () => Promise<void>;
  cloudClearError: () => void;

  /** Load the app's versions and channel releases. */
  cloudLoadReleaseData: (appId?: string) => Promise<void>;
  cloudSelectVersion: (versionId: string) => void;
  /** Publish a version to a channel; a stale `expectedUpdatedAt` conflicts. */
  cloudPublishRelease: (input: {
    channel: ReleaseChannel;
    versionId: string;
    rolloutPercent: number;
    note: string;
  }) => Promise<void>;
  cloudRollbackRelease: (releaseId: string, note: string) => Promise<void>;
  /** Publish the selected version to `dev` and produce the phone link. */
  cloudPublishDevPreview: (versionId: string) => Promise<void>;
}

export const useStudio = create<StudioState>()(
  persist(
    (set, get) => ({
      booted: false,
      node: null,
      detecting: false,
      settings: DEFAULT_SETTINGS,
      recent: [],
      lastProject: null,

      project: null,
      tree: [],
      treeLoading: false,
      treeSignature: null,
      diskStamps: {},
      tabs: [],
      activePath: null,
      cursor: { line: 1, column: 1 },

      artifacts: [],
      activeArtifact: null,

      logs: [],
      problems: [],
      bottomTab: "output",
      sidebarTab: "project",
      sidebarOpen: true,
      bottomOpen: true,
      previewOpen: true,

      buildStatus: "idle",
      buildMessage: "",
      lastBuildAt: null,

      cloudServer: "",
      cloudAccount: null,
      cloudRestoring: false,
      cloudBusy: false,
      cloudError: null,
      cloudApps: [],
      cloudAppId: null,
      cloudProjects: [],
      cloudProjectId: null,
      cloudBuilds: [],
      cloudBuildId: null,
      cloudPackage: null,

      cloudVersions: [],
      cloudVersionId: null,
      cloudReleases: [],
      cloudReleaseEvents: [],
      cloudDevLink: null,

      async bootstrap() {
        if (get().booted) return;
        set({ booted: true, detecting: true });
        try {
          if (!get().settings.projectsDir) {
            const projectsDir = await api.defaultProjectsDir();
            if (projectsDir) {
              set({ settings: { ...get().settings, projectsDir } });
            }
          }
          const info = await api.detectNode(get().settings.nodePath);
          set({ node: info, detecting: false });
          get().appendLog(
            info.ready ? "system" : "stderr",
            info.ready
              ? `Node ${info.version ?? ""} ready\n${info.path ?? ""}`
              : info.error || translate(get().settings.language, "store.nodeNotFound"),
          );
          const last = get().lastProject;
          if (last) {
            try {
              await get().openProject(last);
            } catch {
              set({ lastProject: null });
            }
          }
          // A stored refresh secret is restored in the background: a slow or
          // offline server must not hold up the editor.
          void get().cloudRestore();
        } catch (error) {
          set({ detecting: false, node: null });
          get().appendLog("stderr", errorMessage(error));
        }
      },

      async detect() {
        set({ detecting: true });
        try {
          const info = await api.detectNode(get().settings.nodePath);
          set({ node: info, detecting: false });
          get().appendLog(
            info.ready ? "system" : "stderr",
            info.ready
              ? translate(get().settings.language, "store.nodeDetected", {
                  version: info.version ?? "",
                  path: info.path ?? "",
                })
              : info.error || translate(get().settings.language, "store.nodeNotFound"),
          );
          return info;
        } catch (error) {
          set({ detecting: false });
          get().appendLog("stderr", errorMessage(error));
          return null;
        }
      },

      updateSettings(patch) {
        set({ settings: { ...get().settings, ...patch } });
      },

      async openProject(path) {
        set({
          project: null,
          treeLoading: true,
          treeSignature: null,
          diskStamps: {},
          tabs: [],
          activePath: null,
        });
        try {
          const workspace = await openWorkspace(path);
          const project: Project = {
            path,
            name: workspace.name,
            mini: workspace.meta,
            binding: workspace.binding,
          };
          const artifacts = await api.listArtifacts(path);
          const recentEntry: RecentProject = {
            path,
            name: project.name,
            version: "",
            openedAt: Date.now(),
          };
          set({
            project,
            tree: workspace.tree,
            treeLoading: false,
            artifacts,
            activeArtifact: artifacts[0]?.path ?? null,
            lastProject: path,
            recent: [
              recentEntry,
              ...get().recent.filter((item) => item.path !== path),
            ].slice(0, 10),
            buildStatus: "idle",
            buildMessage: "",
            lastBuildAt: null,
            problems: [],
          });
          const preferred =
            workspace.tree.find((entry) => entry.relative === "app.json")?.path ||
            workspace.tree.find((entry) => entry.relative === `${workspace.meta.entry}.wxml`)?.path;
          if (preferred) await get().openFile(preferred);
        } catch (error) {
          set({ treeLoading: false });
          throw error;
        }
      },

      closeProject() {
        set({
          project: null,
          tree: [],
          treeSignature: null,
          diskStamps: {},
          tabs: [],
          activePath: null,
          artifacts: [],
          activeArtifact: null,
          lastProject: null,
          buildStatus: "idle",
          buildMessage: "",
          lastBuildAt: null,
        });
      },

      async refreshTree() {
        const project = get().project;
        if (!project) return;
        set({ treeLoading: true });
        try {
          const tree = await api.listTree(project.path);
          let next = project;
          try {
            const appJson = await api.readText(joinPath(project.path, "app.json"));
            const meta = readProjectMeta(appJson);
            if (meta.ok) {
              next = {
                ...project,
                name: meta.value.title || basename(project.path),
                mini: meta.value,
              };
            }
          } catch {
            // app.json may be mid-save; the next tick re-reads it.
          }
          set({ tree, treeLoading: false, project: next });
        } catch (error) {
          set({ treeLoading: false });
          get().appendLog("stderr", errorMessage(error));
        }
      },

      async refreshArtifacts() {
        const project = get().project;
        if (!project) return;
        try {
          const artifacts = await api.listArtifacts(project.path);
          set({ artifacts });
          if (!get().activeArtifact && artifacts[0]) {
            set({ activeArtifact: artifacts[0].path });
          }
        } catch (error) {
          get().appendLog("stderr", errorMessage(error));
        }
      },

      setActiveArtifact(path) {
        set({ activeArtifact: path });
      },

      /**
       * One watcher tick. Files can be edited outside the studio (another
       * editor, a git checkout...), so we poll cheap size+mtime stamps for the
       * open tabs plus app.json, and a structure hash for the explorer.
       *
       * - a clean tab is updated in place and the change is announced;
       * - a tab with unsaved edits is only flagged, never overwritten;
       * - a deleted/moved file is flagged as missing.
       */
      async pollDisk() {
        const project = get().project;
        if (!project || !api.isDesktop()) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        if (diskPollInFlight) return;
        diskPollInFlight = true;
        const language = get().settings.language;
        const sameProject = () => get().project?.path === project.path;

        try {
          const signature = await api.treeSignature(project.path);
          if (!sameProject()) return;
          if (get().treeSignature === null) {
            set({ treeSignature: signature });
          } else if (get().treeSignature !== signature) {
            set({ treeSignature: signature });
            await get().refreshTree();
            await get().refreshArtifacts();
            if (!sameProject()) return;
          }

          const appJsonPath = joinPath(project.path, "app.json");
          const watched = Array.from(
            new Set([appJsonPath, ...get().tabs.map((tab) => tab.path)]),
          );
          const stamps = await api.fileStamps(watched);
          if (!sameProject()) return;

          for (const stamp of stamps) {
            const baseline = get().diskStamps[stamp.path];
            const onDisk = stamp.exists ? stamp.modifiedMs : null;
            const record = (value: number | null) =>
              set({ diskStamps: { ...get().diskStamps, [stamp.path]: value } });
            const patchTab = (values: Partial<EditorTab>) =>
              set({
                tabs: get().tabs.map((item) =>
                  item.path === stamp.path ? { ...item, ...values } : item,
                ),
              });

            // app.json is watched even when it is not open in a tab.
            if (stamp.path === appJsonPath && !get().tabs.some((tab) => tab.path === appJsonPath)) {
              record(onDisk);
              if (baseline === undefined || baseline === onDisk || !stamp.exists) continue;
              try {
                const appJson = await api.readText(appJsonPath);
                const meta = readProjectMeta(appJson);
                const current = get().project;
                if (!meta.ok || !current || current.path !== project.path) continue;
                if (JSON.stringify(current.mini) === JSON.stringify(meta.value)) continue;
                set({
                  project: {
                    ...current,
                    name: meta.value.title || basename(current.path),
                    mini: meta.value,
                  },
                });
                toast.info(translate(language, "sync.manifestReloaded"));
              } catch {
                // The file may be mid-write; the next tick retries.
              }
              continue;
            }

            const tab = get().tabs.find((item) => item.path === stamp.path);
            if (!tab) {
              record(onDisk);
              continue;
            }

            if (!stamp.exists) {
              record(null);
              if (baseline !== undefined && baseline !== null && !tab.missing) {
                patchTab({ missing: true, externalChange: true });
                toast.error(translate(language, "sync.missing", { name: tab.name }));
              }
              continue;
            }

            // First observation (or the file came back): only take a baseline.
            if (baseline === undefined || baseline === null) {
              record(onDisk);
              if (tab.missing) patchTab({ missing: false, externalChange: false });
              continue;
            }

            if (baseline === onDisk) continue;

            if (tab.content !== tab.saved) {
              record(onDisk);
              if (!tab.externalChange) {
                patchTab({ externalChange: true, missing: false });
                toast.warning(translate(language, "sync.conflict", { name: tab.name }), {
                  action: {
                    label: translate(language, "sync.reload"),
                    onClick: () => void get().reloadTabFromDisk(stamp.path),
                  },
                });
              }
              continue;
            }

            let fresh: string | null = null;
            try {
              fresh = await api.readText(stamp.path);
            } catch {
              fresh = null;
            }
            record(onDisk);
            if (fresh === null) continue;

            const latest = get().tabs.find((item) => item.path === stamp.path);
            if (!latest) continue;
            if (latest.content !== latest.saved) {
              // The user started typing while we were reading: never clobber it.
              if (!latest.externalChange) {
                set({
                  tabs: get().tabs.map((item) =>
                    item.path === stamp.path
                      ? { ...item, externalChange: true, missing: false }
                      : item,
                  ),
                });
                toast.warning(translate(language, "sync.conflict", { name: latest.name }));
              }
              continue;
            }
            if (fresh === latest.content) {
              set({
                tabs: get().tabs.map((item) =>
                  item.path === stamp.path
                    ? { ...item, externalChange: false, missing: false }
                    : item,
                ),
              });
              continue;
            }

            set({
              tabs: get().tabs.map((item) =>
                item.path === stamp.path
                  ? { ...item, content: fresh, saved: fresh, externalChange: false, missing: false }
                  : item,
              ),
            });
            if (stamp.path === appJsonPath) {
              const meta = readProjectMeta(fresh);
              const current = get().project;
              if (meta.ok && current) {
                set({
                  project: {
                    ...current,
                    name: meta.value.title || basename(current.path),
                    mini: meta.value,
                  },
                });
              }
            }
            toast.info(translate(language, "sync.reloaded", { name: latest.name }));
          }
        } catch {
          // Transient failures (folder removed, permissions) are ignored: the
          // next tick retries.
        } finally {
          diskPollInFlight = false;
        }
      },

      async reloadTabFromDisk(path) {
        const language = get().settings.language;
        try {
          const content = await api.readText(path);
          set({
            tabs: get().tabs.map((item) =>
              item.path === path
                ? { ...item, content, saved: content, externalChange: false, missing: false }
                : item,
            ),
          });
          const [stamp] = await api.fileStamps([path]);
          set({
            diskStamps: {
              ...get().diskStamps,
              [path]: stamp && stamp.exists ? stamp.modifiedMs : null,
            },
          });
          if (basename(path) === "app.json") {
            const meta = readProjectMeta(content);
            const current = get().project;
            if (meta.ok && current) {
              set({
                project: {
                  ...current,
                  name: meta.value.title || basename(current.path),
                  mini: meta.value,
                },
              });
            }
          }
          toast.success(translate(language, "sync.reloaded", { name: basename(path) }));
        } catch (error) {
          toast.error(errorMessage(error));
        }
      },

      dismissExternalChange(path) {
        set({
          tabs: get().tabs.map((item) =>
            item.path === path ? { ...item, externalChange: false } : item,
          ),
        });
      },

      async openFile(path) {
        const existing = get().tabs.find((tab) => tab.path === path);
        if (existing) {
          set({ activePath: path });
          return;
        }
        try {
          const content = await api.readText(path);
          const tab: EditorTab = {
            path,
            name: basename(path),
            content,
            saved: content,
            language: languageFor(path),
          };
          set({ tabs: [...get().tabs, tab], activePath: path });
          // Remember the on-disk mtime so the watcher only reacts to changes
          // made after the file was opened.
          const [stamp] = await api.fileStamps([path]);
          if (stamp) {
            set({
              diskStamps: { ...get().diskStamps, [path]: stamp.exists ? stamp.modifiedMs : null },
            });
          }
        } catch (error) {
          get().appendLog("stderr", translate(get().settings.language, "store.cannotOpen", {
            path,
            error: errorMessage(error),
          }));
          throw error;
        }
      },

      setActive(path) {
        set({ activePath: path });
      },

      updateTab(path, content) {
        set({
          tabs: get().tabs.map((tab) =>
            tab.path === path ? { ...tab, content } : tab,
          ),
        });
      },

      async saveActive() {
        const path = get().activePath;
        if (path) await get().saveFile(path);
      },

      async saveFile(path) {
        const tab = get().tabs.find((item) => item.path === path);
        if (!tab) return;
        if (tab.content === tab.saved) return;
        try {
          await api.writeText(path, tab.content);
          set({
            tabs: get().tabs.map((item) =>
              item.path === path
                ? { ...item, saved: item.content, externalChange: false, missing: false }
                : item,
            ),
          });
          const [stamp] = await api.fileStamps([path]);
          set({
            diskStamps: {
              ...get().diskStamps,
              [path]: stamp && stamp.exists ? stamp.modifiedMs : null,
            },
          });
          if (basename(path) === "app.json") {
            const meta = readProjectMeta(tab.content);
            const current = get().project;
            if (meta.ok && current) {
              set({
                project: {
                  ...current,
                  name: meta.value.title || basename(current.path),
                  mini: meta.value,
                },
              });
            }
          }
        } catch (error) {
          get().appendLog("stderr", translate(get().settings.language, "store.cannotSave", {
            path,
            error: errorMessage(error),
          }));
          throw error;
        }
      },

      async saveAllDirty() {
        const dirty = get().tabs.filter((tab) => tab.content !== tab.saved);
        for (const tab of dirty) {
          try {
            await get().saveFile(tab.path);
          } catch {
            // saveFile already logged the failure; keep saving the rest.
          }
        }
      },

      closeTab(path) {
        const tab = get().tabs.find((item) => item.path === path);
        if (tab && tab.content !== tab.saved) {
          if (
            !window.confirm(
              translate(get().settings.language, "store.discardChanges", {
                name: tab.name,
              }),
            )
          ) {
            return;
          }
        }
        const tabs = get().tabs.filter((item) => item.path !== path);
        let activePath = get().activePath;
        if (activePath === path) {
          activePath = tabs.length ? tabs[Math.max(0, tabs.length - 1)].path : null;
        }
        set({ tabs, activePath });
      },

      async createProject(input) {
        const language = get().settings.language;
        const name = slugify(input.name);
        const directory = input.directory.replace(/[\\/]+$/, "");
        if (!name) throw new Error(translate(language, "store.enterName"));
        if (!directory) throw new Error(translate(language, "store.chooseLocation"));
        const projectPath = await createWorkspace(directory, {
          name: input.name,
          appId: input.appId,
          scheme: input.scheme,
        });
        get().appendLog("system", translate(language, "store.created", { path: projectPath }));
        await get().openProject(projectPath);
        return projectPath;
      },

      async createPage(route, title) {
        const project = get().project;
        const language = get().settings.language;
        if (!project) throw new Error(translate(language, "store.openFirst"));
        const normalized = route
          .trim()
          .replace(/\\/g, "/")
          .replace(/^\/+/, "")
          .replace(/\.(wxml|wxss|js|json)$/i, "")
          .replace(/\/+$/, "");
        if (!normalized) throw new Error(translate(language, "tree.pageRouteRequired"));
        const appJsonPath = joinPath(project.path, "app.json");
        // The open tab may hold unsaved edits; use it so the patch does not
        // overwrite them.
        const open = get().tabs.find((tab) => tab.path === appJsonPath);
        const appJson = open?.content ?? (await api.readText(appJsonPath));
        const page = await createPageOnDisk(project.path, appJson, normalized, title);
        await get().refreshTree();
        const meta = readProjectMeta(await api.readText(appJsonPath));
        if (meta.ok) {
          set({
            project: {
              ...project,
              name: meta.value.title || basename(project.path),
              mini: meta.value,
            },
          });
        }
        const pagePath = joinPath(project.path, `${page.route}.wxml`);
        await get().openFile(pagePath);
      },

      async buildProject() {
        const project = get().project;
        const language = get().settings.language;
        if (!project) throw new Error(translate(language, "store.openFirst"));
        // The compiler reads the files from disk: flush unsaved editors first.
        if (get().settings.autoSave) await get().saveAllDirty();
        set({
          buildStatus: "running",
          buildMessage: translate(language, "store.buildingWxml"),
          bottomOpen: true,
          bottomTab: "output",
          problems: [],
        });
        get().appendLog(
          "system",
          translate(language, "build.sidecar", {
            appId: project.binding?.appId || "—",
          }),
        );
        const started = Date.now();
        try {
          const result = await api.buildProject({
            project: project.path,
            appId: project.binding?.appId ?? "",
            name: project.name,
            node: get().settings.nodePath,
            timeoutSecs: 120,
            permissions: project.binding?.permissions ?? [],
          });
          if (result.stderr.trim()) get().appendLog("stderr", result.stderr.trim());
          const parsed = parseSidecarResult(result.stdout);
          if (!parsed) {
            const message = translate(language, "store.buildNoResult");
            set({ buildStatus: "error", buildMessage: message, bottomTab: "problems" });
            throw new Error(message);
          }
          const problems = diagnosticProblems(parsed.diagnostics);
          applyCompilerDiagnostics(parsed.diagnostics ?? []);
          if (!parsed.ok || result.code !== 0) {
            const message = parsed.error?.message || translate(language, "store.buildFailed");
            get().appendLog(
              "stderr",
              `${parsed.error?.code ?? "BUILD_FAILED"}: ${message}`,
            );
            set({
              buildStatus: "error",
              buildMessage: message,
              problems,
              bottomTab: "problems",
            });
            throw new Error(message);
          }
          const artifacts = await api.listArtifacts(project.path);
          const built = parsed.outputs?.package;
          set({
            artifacts,
            lastBuildAt: Date.now(),
            problems,
            activeArtifact: built ?? artifacts[0]?.path ?? null,
            sidebarTab: "packages",
            buildStatus: "success",
            buildMessage: translate(language, "store.builtWxml", {
              ms: String(Date.now() - started),
              name: built ? basename(built) : translate(language, "store.buildCompleted"),
            }),
          });
          if (built) get().appendLog("system", built);
        } catch (error) {
          set({
            buildStatus: "error",
            buildMessage: errorMessage(error),
          });
          throw error;
        }
      },

      async cancelBuild() {
        const language = get().settings.language;
        try {
          await api.cancelBuild();
          get().appendLog("system", translate(language, "store.buildCancelled"));
        } catch (error) {
          get().appendLog("stderr", errorMessage(error));
        }
      },

      appendLog(stream, text) {
        const lines = text.replace(/\r\n/g, "\n").split("\n");
        while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
        if (!lines.length || (lines.length === 1 && !lines[0])) return;
        const entries = lines.map((line) => makeLog(stream, line));
        set({ logs: [...get().logs, ...entries].slice(-2500) });
      },

      clearLogs() {
        set({ logs: [] });
      },

      setBottomTab(tab) {
        set({ bottomTab: tab });
      },

      setSidebarTab(tab) {
        set({ sidebarTab: tab });
      },

      setSidebarOpen(open) {
        set({ sidebarOpen: open });
      },

      setBottomOpen(open) {
        set({ bottomOpen: open });
      },

      setPreviewOpen(open) {
        set({ previewOpen: open });
      },

      setCursor(line, column) {
        set({ cursor: { line, column } });
      },

      async createEntry(parent, name, directory) {
        const path = joinPath(parent, name);
        await api.createEntry(path, directory);
        await get().refreshTree();
        if (!directory) await get().openFile(path);
      },

      async renameEntry(path, next) {
        const target = joinPath(dirname(path), next);
        await api.renameEntry(path, target);
        set({
          tabs: get().tabs.map((tab) =>
            tab.path === path
              ? {
                  ...tab,
                  path: target,
                  name: basename(target),
                  language: languageFor(target),
                }
              : tab,
          ),
          activePath: get().activePath === path ? target : get().activePath,
        });
        await get().refreshTree();
      },

      async deleteEntry(path) {
        await api.deleteEntry(path);
        set({
          tabs: get().tabs.filter((tab) => tab.path !== path),
          activePath:
            get().activePath === path ? null : get().activePath,
        });
        await get().refreshTree();
        await get().refreshArtifacts();
      },

      async saveProjectSettings(settings) {
        const project = get().project;
        if (!project) throw new Error(translate(get().settings.language, "store.openFirst"));
        const appJsonPath = joinPath(project.path, "app.json");
        const open = get().tabs.find((tab) => tab.path === appJsonPath);
        const current = open?.content ?? (await api.readText(appJsonPath));
        const next = await saveProjectSettingsOnDisk(project.path, current, settings);
        const meta = readProjectMeta(next);
        set({
          project: meta.ok
            ? {
                ...project,
                name: meta.value.title || basename(project.path),
                mini: meta.value,
              }
            : project,
          tabs: get().tabs.map((tab) =>
            tab.path === appJsonPath ? { ...tab, content: next, saved: next } : tab,
          ),
        });
        await get().refreshTree();
      },

      async saveProjectPermissions(permissions) {
        const project = get().project;
        if (!project) throw new Error(translate(get().settings.language, "store.openFirst"));
        const binding: ProjectBinding = { ...(project.binding ?? {}) };
        if (permissions.length > 0) binding.permissions = [...permissions];
        else delete binding.permissions;
        await saveBinding(project.path, binding);
        set({ project: { ...project, binding } });
      },

      async cloudRestore() {
        const { cloudServer, cloudAccount } = get();
        if (!cloudServer || !cloudAccount) return;
        set({ cloudRestoring: true, cloudError: null });
        try {
          const session = await v1.restore(cloudServer);
          if (!session) {
            set({
              cloudRestoring: false,
              cloudAccount: null,
              cloudApps: [],
              cloudAppId: null,
              cloudProjects: [],
              cloudProjectId: null,
              cloudBuilds: [],
              cloudBuildId: null,
              cloudPackage: null,
              ...EMPTY_RELEASE_STATE,
            });
            return;
          }
          set({ cloudRestoring: false });
          await get().cloudLoadApps();
        } catch (error) {
          const value = toV1Error(error);
          // A revoked secret is dead; a network failure keeps the label so the
          // user can retry once the server is reachable.
          const dead = value.code === "INVALID_REFRESH" || value.code === "NOT_SIGNED_IN";
          set({
            cloudRestoring: false,
            cloudError: dead ? null : describeV1Error(error),
            ...(dead
              ? {
                  cloudAccount: null,
                  cloudApps: [],
                  cloudAppId: null,
                  cloudProjects: [],
                  cloudProjectId: null,
                  cloudBuilds: [],
                  cloudBuildId: null,
                  cloudPackage: null,
                  ...EMPTY_RELEASE_STATE,
                }
              : {}),
          });
        }
      },

      async cloudSignIn(input) {
        const language = get().settings.language;
        const server = input.server.trim().replace(/\/+$/, "");
        if (!server) throw new Error(translate(language, "cloud.serverRequired"));
        if (!input.identifier.trim()) throw new Error(translate(language, "cloud.identifierRequired"));
        if (!input.password) throw new Error(translate(language, "cloud.passwordRequired"));
        set({ cloudBusy: true, cloudError: null });
        try {
          const account = await v1.login(server, input.identifier.trim(), input.password);
          set({
            cloudAccount: account,
            cloudServer: account.server,
            cloudBusy: false,
            cloudError: null,
          });
          await get().cloudLoadApps();
          toast.success(translate(language, "cloud.signedIn", { name: account.nickname || account.email }));
        } catch (error) {
          set({ cloudBusy: false, cloudError: describeV1Error(error) });
          throw error;
        }
      },

      async cloudSignOut() {
        const language = get().settings.language;
        const server = get().cloudServer;
        set({ cloudBusy: true });
        try {
          if (server) await v1.logout(server);
        } catch (error) {
          // Rust clears the stored secret even when the revoke call fails.
          set({ cloudError: describeV1Error(error) });
        } finally {
          set({
            cloudBusy: false,
            cloudAccount: null,
            cloudApps: [],
            cloudAppId: null,
            cloudProjects: [],
            cloudProjectId: null,
            cloudBuilds: [],
            cloudBuildId: null,
            cloudPackage: null,
            ...EMPTY_RELEASE_STATE,
          });
          toast.info(translate(language, "cloud.signedOut"));
        }
      },

      async cloudLoadApps() {
        const { cloudServer, cloudAccount } = get();
        if (!cloudServer || !cloudAccount) return;
        set({ cloudBusy: true, cloudError: null });
        try {
          const apps = await listApps(cloudServer);
          const boundAppId = get().project?.binding?.appId;
          const selected =
            apps.find((app) => app.appId === get().cloudAppId) ??
            apps.find((app) => app.appId === boundAppId) ??
            apps[0] ??
            null;
          set({ cloudApps: apps, cloudAppId: selected?.appId ?? null, cloudBusy: false });
          if (selected) {
            await get().cloudLoadProjects(selected.appId);
            await get().cloudLoadReleaseData(selected.appId);
          } else
            set({
              cloudProjects: [],
              cloudProjectId: null,
              cloudBuilds: [],
              cloudBuildId: null,
              cloudPackage: null,
              ...EMPTY_RELEASE_STATE,
            });
        } catch (error) {
          set({ cloudBusy: false, cloudError: describeV1Error(error) });
        }
      },

      async cloudSelectApp(appId) {
        set({
          cloudAppId: appId,
          cloudProjectId: null,
          cloudBuilds: [],
          cloudBuildId: null,
          cloudPackage: null,
          ...EMPTY_RELEASE_STATE,
        });
        await Promise.all([
          get().cloudLoadProjects(appId),
          get().cloudLoadReleaseData(appId),
        ]);
      },

      async cloudLoadProjects(appId) {
        const server = get().cloudServer;
        const target = appId ?? get().cloudAppId;
        if (!server || !target) return;
        try {
          const projects = await listProjects(server, target);
          const boundId = get().project?.binding?.projectId;
          const selected =
            projects.find((project) => project.id === boundId) ??
            projects.find((project) => project.id === get().cloudProjectId) ??
            projects[0] ??
            null;
          set({ cloudProjects: projects, cloudProjectId: selected?.id ?? null });
          if (selected) await get().cloudLoadBuilds(selected.id);
          else set({ cloudBuilds: [], cloudBuildId: null, cloudPackage: null });
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
        }
      },

      async cloudLoadBuilds(projectId) {
        const server = get().cloudServer;
        const target = projectId ?? get().cloudProjectId;
        if (!server || !target) return;
        try {
          const builds = await listBuilds(server, target);
          const selected =
            builds.find((build) => build.id === get().cloudBuildId) ?? builds[0] ?? null;
          set({ cloudBuilds: builds, cloudBuildId: selected?.id ?? null });
          if (!selected) set({ cloudPackage: null });
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
        }
      },

      async cloudSelectProject(projectId) {
        set({
          cloudProjectId: projectId,
          cloudBuildId: null,
          cloudPackage: null,
          cloudBuilds: [],
        });
        await get().cloudLoadBuilds(projectId);
      },

      async cloudCreateProject() {
        const language = get().settings.language;
        const project = get().project;
        const server = get().cloudServer;
        const appId = get().cloudAppId;
        if (!project) throw new Error(translate(language, "store.openFirst"));
        if (!server || !appId) throw new Error(translate(language, "cloud.signInRequired"));
        const name = (project.name.trim() || "Mini App").slice(0, 64);
        const slug = cloudProjectSlug(name);
        set({ cloudBusy: true, cloudError: null });
        try {
          let target = get().cloudProjects.find((item) => item.slug === slug) ?? null;
          if (!target) target = await createCloudProject(server, appId, { name, slug });
          await get().cloudBind(target.id);
          await get().cloudLoadProjects(appId);
          toast.success(translate(language, "cloud.projectReady", { name: target.name }));
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      async cloudBind(projectId) {
        const language = get().settings.language;
        const project = get().project;
        const appId = get().cloudAppId;
        if (!project) throw new Error(translate(language, "store.openFirst"));
        if (!appId) throw new Error(translate(language, "cloud.signInRequired"));
        const binding: ProjectBinding = {
          ...(project.binding ?? {}),
          appId,
          projectId,
        };
        await saveBinding(project.path, binding);
        set({
          project: { ...project, binding },
          cloudProjectId: projectId,
          cloudBuildId: null,
          cloudPackage: null,
        });
        await get().cloudLoadBuilds(projectId);
        toast.success(translate(language, "cloud.bound"));
      },

      async cloudUploadSource() {
        const language = get().settings.language;
        const project = get().project;
        const server = get().cloudServer;
        const projectId = project?.binding?.projectId ?? get().cloudProjectId;
        if (!project) throw new Error(translate(language, "store.openFirst"));
        if (!server || !projectId) throw new Error(translate(language, "cloud.bindFirst"));
        if (get().settings.autoSave) await get().saveAllDirty();
        set({ cloudBusy: true, cloudError: null });
        try {
          const archive = await api.createSourceArchive({
            project: project.path,
            node: get().settings.nodePath,
          });
          const updated = await v1.uploadSource(server, projectId, archive.path);
          set({
            cloudProjects: get().cloudProjects.map((item) =>
              item.id === updated.id ? updated : item,
            ),
            cloudProjectId: updated.id,
          });
          toast.success(
            translate(language, "cloud.uploaded", {
              files: archive.files,
              size: formatBytes(archive.bytes),
              sha: archive.sha256.slice(0, 12),
            }),
          );
          await get().cloudLoadBuilds(updated.id);
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      async cloudBuild(version) {
        const language = get().settings.language;
        const server = get().cloudServer;
        const projectId = get().project?.binding?.projectId ?? get().cloudProjectId;
        if (!server) throw new Error(translate(language, "cloud.signInRequired"));
        if (!projectId) throw new Error(translate(language, "cloud.bindFirst"));
        const trimmed = version.trim();
        if (!isSemver(trimmed)) throw new Error(translate(language, "cloud.invalidVersion"));
        set({ cloudBusy: true, cloudError: null });
        try {
          let build = await v1.createBuild(server, projectId, trimmed);
          set({
            cloudBuilds: [
              build,
              ...get().cloudBuilds.filter((item) => item.id !== build.id),
            ],
            cloudBuildId: build.id,
            cloudPackage: null,
          });
          const deadline = Date.now() + 180_000;
          while (!isBuildDone(build) && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            build = await getBuild(server, build.id);
            set({
              cloudBuilds: get().cloudBuilds.map((item) =>
                item.id === build.id ? build : item,
              ),
            });
          }
          if (!isBuildDone(build)) {
            toast.warning(translate(language, "cloud.buildPending"));
            return;
          }
          if (build.status !== "SUCCEEDED") {
            const message = build.error?.message ?? translate(language, "cloud.buildFailed");
            set({
              cloudError: `${build.error?.code ?? build.status}: ${message}`,
            });
            throw new Error(message);
          }
          const pkg = await getBuildPackage(server, build.id);
          set({ cloudPackage: pkg });
          // A successful build writes the version row; make it the one the
          // release form offers next.
          await get().cloudLoadReleaseData();
          const created = get().cloudVersions.find(
            (item) => item.version === build.version,
          );
          if (created) set({ cloudVersionId: created.id });
          toast.success(translate(language, "cloud.buildSucceeded", { version: build.version }));
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      async cloudRefreshBuilds() {
        set({ cloudBusy: true, cloudError: null });
        try {
          await get().cloudLoadBuilds();
        } finally {
          set({ cloudBusy: false });
        }
      },

      cloudSelectBuild(buildId) {
        set({
          cloudBuildId: buildId,
          cloudPackage: get().cloudPackage?.buildId === buildId ? get().cloudPackage : null,
        });
      },

      async cloudDownload() {
        const language = get().settings.language;
        const server = get().cloudServer;
        const buildId = get().cloudBuildId;
        if (!server) throw new Error(translate(language, "cloud.signInRequired"));
        if (!buildId) throw new Error(translate(language, "cloud.bindFirst"));
        const build = get().cloudBuilds.find((item) => item.id === buildId);
        if (!build || build.status !== "SUCCEEDED") {
          throw new Error(translate(language, "cloud.notReady"));
        }
        const destination = await api.pickSaveFile(
          `${build.appId}-${build.version}.qxpkg`,
          [{ name: "QChat Mini App", extensions: ["qxpkg"] }],
        );
        if (!destination) return;
        set({ cloudBusy: true, cloudError: null });
        try {
          const cached = get().cloudPackage;
          const pkg =
            cached && cached.buildId === buildId
              ? cached
              : await getBuildPackage(server, buildId);
          const url = absoluteDownloadUrl(server, pkg.download);
          const result = await v1.download(server, url, destination);
          set({ cloudPackage: pkg });
          toast.success(translate(language, "cloud.downloaded", { path: result.path }));
          await api.reveal(result.path);
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      async cloudLoadReleaseData(appId) {
        const server = get().cloudServer;
        const target = appId ?? get().cloudAppId;
        if (!server || !target) return;
        try {
          const [versions, history] = await Promise.all([
            listVersions(server, target),
            listReleases(server, target),
          ]);
          const selected =
            versions.find((item) => item.id === get().cloudVersionId) ??
            versions.find((item) => item.status === "PUBLISHED") ??
            versions[0] ??
            null;
          const dev = history.items.find((item) => item.channel === "dev") ?? null;
          set({
            cloudVersions: versions,
            cloudVersionId: selected?.id ?? null,
            cloudReleases: history.items,
            cloudReleaseEvents: history.events,
            cloudDevLink: dev ? devChannelLink(target) : null,
          });
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
        }
      },

      cloudSelectVersion(versionId) {
        set({ cloudVersionId: versionId });
      },

      async cloudPublishRelease(input) {
        const language = get().settings.language;
        const server = get().cloudServer;
        const appId = get().cloudAppId;
        if (!server || !appId) throw new Error(translate(language, "cloud.signInRequired"));
        const version = get().cloudVersions.find((item) => item.id === input.versionId);
        if (!version) throw new Error(translate(language, "release.pickVersion"));
        if (version.status !== "PUBLISHED") {
          throw new Error(translate(language, "release.revokedVersion"));
        }
        const rolloutPercent = Math.min(100, Math.max(1, Math.round(input.rolloutPercent)));
        const current =
          get().cloudReleases.find((item) => item.channel === input.channel) ?? null;
        set({ cloudBusy: true, cloudError: null });
        try {
          await publishCloudRelease(server, appId, {
            channel: input.channel,
            versionId: input.versionId,
            rolloutPercent,
            expectedUpdatedAt: current?.updatedAt,
            note: input.note.trim(),
          });
          await get().cloudLoadReleaseData(appId);
          toast.success(
            translate(language, "release.published", {
              channel: input.channel,
              version: version.version,
            }),
          );
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      async cloudRollbackRelease(releaseId, note) {
        const language = get().settings.language;
        const server = get().cloudServer;
        const appId = get().cloudAppId;
        if (!server || !appId) throw new Error(translate(language, "cloud.signInRequired"));
        const release = get().cloudReleases.find((item) => item.id === releaseId);
        if (!release?.previousVersion) {
          throw new Error(translate(language, "release.noRollback"));
        }
        set({ cloudBusy: true, cloudError: null });
        try {
          await rollbackCloudRelease(server, releaseId, note.trim());
          await get().cloudLoadReleaseData(appId);
          toast.success(
            translate(language, "release.rolledBack", {
              channel: release.channel,
              version: release.previousVersion.version,
            }),
          );
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      async cloudPublishDevPreview(versionId) {
        const language = get().settings.language;
        const server = get().cloudServer;
        const appId = get().cloudAppId;
        if (!server || !appId) throw new Error(translate(language, "cloud.signInRequired"));
        const version = get().cloudVersions.find((item) => item.id === versionId);
        if (!version) throw new Error(translate(language, "release.pickVersion"));
        if (version.status !== "PUBLISHED") {
          throw new Error(translate(language, "release.revokedVersion"));
        }
        const dev = get().cloudReleases.find((item) => item.channel === "dev") ?? null;
        // `dev` is one release per app: republishing the same version at 100%
        // would be `RELEASE_UNCHANGED`, so only move it when it is different.
        const alreadyCurrent =
          dev?.version.id === versionId && dev.rolloutPercent === 100;
        set({ cloudBusy: true, cloudError: null });
        try {
          if (!alreadyCurrent) {
            await publishCloudRelease(server, appId, {
              channel: "dev",
              versionId,
              rolloutPercent: 100,
              expectedUpdatedAt: dev?.updatedAt,
              note: translate(language, "release.devNote"),
            });
          }
          await get().cloudLoadReleaseData(appId);
          set({ cloudDevLink: devChannelLink(appId), cloudVersionId: versionId });
          toast.success(
            translate(language, "device.ready", { version: version.version }),
          );
        } catch (error) {
          set({ cloudError: describeV1Error(error) });
          throw error;
        } finally {
          set({ cloudBusy: false });
        }
      },

      cloudClearError() {
        set({ cloudError: null });
      },
    }),
    {
      name: "qchat-miniapp-studio",
      partialize: (state) => ({
        settings: state.settings,
        recent: state.recent,
        lastProject: state.lastProject,
        // Only the non-secret account label and the server URL are persisted;
        // the refresh secret stays in the OS credential store.
        cloudServer: state.cloudServer,
        cloudAccount: state.cloudAccount,
        cloudAppId: state.cloudAppId,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<StudioState>;
        return {
          ...current,
          ...saved,
          settings: {
            ...DEFAULT_SETTINGS,
            ...(saved.settings ?? {}),
          },
        };
      },
    },
  ),
);
