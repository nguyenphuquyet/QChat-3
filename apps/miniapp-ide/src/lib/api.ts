import { invoke } from "@tauri-apps/api/core";
import { documentDir } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { DEFAULT_PROJECTS_FOLDER, joinPath } from "./utils";
import type {
  Artifact,
  BundlePublish,
  FileStamp,
  FsEntry,
  NodeInfo,
  ProcessOutput,
  ProjectCandidate,
} from "../types";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function desktopOnly<T>(value: T): Promise<T> {
  return Promise.reject(
    new Error(
      "The desktop runtime is not available. Run `corepack pnpm tauri dev` inside apps/miniapp-ide.",
    ),
  );
}

export const api = {
  isDesktop: isTauri,

  async defaultProjectsDir(): Promise<string> {
    if (!isTauri()) return "";
    try {
      return joinPath(await documentDir(), DEFAULT_PROJECTS_FOLDER);
    } catch {
      return "";
    }
  },

  detectNode(node = ""): Promise<NodeInfo> {
    if (!isTauri()) {
      return Promise.resolve({
        ready: false,
        path: null,
        version: null,
        platform: navigator.platform || "browser",
        arch: "",
        error:
          "Browser preview mode. Start the desktop app with `corepack pnpm tauri dev` to build and run Mini Apps.",
      });
    }
    return invoke<NodeInfo>("detect_node", { node });
  },

  /**
   * Run the bundled build sidecar: the real WeChat toolchain, no external CLI.
   * Rust owns the timeout and the cancel path; the sidecar prints one JSON
   * result.
   */
  buildProject(input: {
    project: string;
    appId: string;
    version?: string;
    name?: string;
    out?: string;
    timeoutSecs?: number;
    node?: string;
  }): Promise<ProcessOutput> {
    if (!isTauri()) return desktopOnly(undefined as never);
    return invoke<ProcessOutput>("build_project", {
      node: input.node ?? "",
      project: input.project,
      appId: input.appId,
      version: input.version ?? null,
      name: input.name ?? null,
      out: input.out ?? null,
      timeoutSecs: input.timeoutSecs ?? null,
    });
  },

  cancelBuild(): Promise<void> {
    if (!isTauri()) return Promise.resolve();
    return invoke<void>("cancel_build");
  },

  listTree(root: string): Promise<FsEntry[]> {
    if (!isTauri()) return desktopOnly([] as FsEntry[]);
    return invoke<FsEntry[]>("list_tree", { root });
  },

  /** Size + mtime snapshot of the given files; missing files come back with `exists: false`. */
  fileStamps(paths: string[]): Promise<FileStamp[]> {
    if (!isTauri() || paths.length === 0) return Promise.resolve([]);
    return invoke<FileStamp[]>("file_stamps", { paths });
  },

  /** Hex hash of the folder structure, used to detect external adds/removes/renames. */
  treeSignature(root: string): Promise<string> {
    if (!isTauri()) return Promise.resolve("");
    return invoke<string>("tree_signature", { root });
  },

  readText(path: string): Promise<string> {
    if (!isTauri()) return desktopOnly("");
    return invoke<string>("read_text_file", { path });
  },

  writeText(path: string, contents: string): Promise<void> {
    if (!isTauri()) return desktopOnly(undefined as never);
    return invoke<void>("write_text_file", { path, contents });
  },

  createEntry(path: string, directory: boolean): Promise<void> {
    if (!isTauri()) return desktopOnly(undefined as never);
    return invoke<void>("create_entry", { path, directory });
  },

  ensureDirectory(path: string): Promise<void> {
    if (!isTauri()) return desktopOnly(undefined as never);
    return invoke<void>("ensure_directory", { path });
  },

  renameEntry(path: string, next: string): Promise<void> {
    if (!isTauri()) return desktopOnly(undefined as never);
    return invoke<void>("rename_entry", { path, next });
  },

  deleteEntry(path: string): Promise<void> {
    if (!isTauri()) return desktopOnly(undefined as never);
    return invoke<void>("delete_entry", { path });
  },

  listArtifacts(project: string): Promise<Artifact[]> {
    if (!isTauri()) return Promise.resolve([]);
    return invoke<Artifact[]>("list_artifacts", { project });
  },

  /**
   * Resolves a picked folder to Mini App projects: the folder itself, one of
   * its parents, or its direct children. Returns every candidate so the UI can
   * ask which one to open.
   */
  findProjects(path: string): Promise<ProjectCandidate[]> {
    if (!isTauri()) return Promise.resolve([]);
    return invoke<ProjectCandidate[]>("find_projects", { path });
  },

  async pickDirectory(defaultPath?: string): Promise<string | null> {
    if (!isTauri()) return null;
    const result = await open({
      directory: true,
      multiple: false,
      defaultPath: defaultPath || undefined,
      title: "Choose a folder",
    });
    return typeof result === "string" ? result : null;
  },

  async pickFile(defaultPath?: string): Promise<string | null> {
    if (!isTauri()) return null;
    const result = await open({
      directory: false,
      multiple: false,
      defaultPath: defaultPath || undefined,
      title: "Choose a file",
    });
    return typeof result === "string" ? result : null;
  },

  /** Native save dialog; returns `null` when the user cancels. */
  async pickSaveFile(
    defaultPath?: string,
    filters?: { name: string; extensions: string[] }[],
  ): Promise<string | null> {
    if (!isTauri()) return null;
    const result = await save({
      defaultPath: defaultPath || undefined,
      filters,
    });
    return result ?? null;
  },

  async reveal(path: string): Promise<void> {
    if (!isTauri()) return;
    try {
      await revealItemInDir(path);
    } catch {
      // Some platforms cannot reveal a file that has not been built yet.
    }
  },

  async openUrl(url: string): Promise<void> {
    if (!isTauri()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await openUrl(url);
    } catch {
      // Ignore a browser/mail handler that is not installed.
    }
  },
};
