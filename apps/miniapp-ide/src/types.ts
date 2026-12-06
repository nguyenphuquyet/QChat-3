import type { ColorScheme } from "@qchat/miniapp-contracts";
import type { MiniAppProjectMeta, ProjectBinding } from "./lib/miniapp-project";

/** The Node runtime detected by the desktop shell. The sidecars need it. */
export interface NodeInfo {
  ready: boolean;
  path: string | null;
  version: string | null;
  platform: string;
  arch: string;
  error: string | null;
}

/** One finished sidecar run: the compiler build or a source-archive probe. */
export interface ProcessOutput {
  code: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface FsEntry {
  name: string;
  path: string;
  relative: string;
  isDir: boolean;
  size: number;
  modifiedMs: number | null;
}

export interface Artifact {
  path: string;
  name: string;
  size: number;
  modifiedMs: number | null;
}

/** A Mini App folder discovered by the smart open-project resolver. */
export interface ProjectCandidate {
  path: string;
  name: string;
  version: string | null;
}

export interface Project {
  path: string;
  name: string;
  /** Present when the folder is a WXML package opened by the workspace. */
  mini: MiniAppProjectMeta | null;
  /** The `qchat` object of `project.config.json`, when present. */
  binding: ProjectBinding | null;
}

/** Size + mtime snapshot used to detect edits made outside the studio. */
export interface FileStamp {
  path: string;
  exists: boolean;
  size: number;
  modifiedMs: number | null;
}

/** Result of the source sidecar: the deterministic ZIP uploaded to `/api/v1`. */
/** The server's answer to `PUT /projects/:id/bundle`. */
export interface BundlePublish {
  buildId: string;
  packageId: string;
  versionId: string;
  appId: string;
  version: string;
  sha256: string;
  bytes: number;
  format: "qchat-miniapp-bundle";
  baseLibVersion: string;
}

export interface EditorTab {
  path: string;
  name: string;
  content: string;
  saved: string;
  language: string;
  /** Last modification time observed on disk; `undefined` until first stat. */
  diskModifiedMs?: number | null;
  /** The file changed on disk while this tab still has unsaved edits. */
  externalChange?: boolean;
  /** The file no longer exists on disk (deleted or moved outside). */
  missing?: boolean;
}

export type LogStream = "stdout" | "stderr" | "system";

export type Language = "vi" | "zh" | "en";

export type Theme = "dark" | "light";

export interface LogEntry {
  id: string;
  at: number;
  stream: LogStream;
  text: string;
}

export interface Settings {
  nodePath: string;
  projectsDir: string;
  autoSave: boolean;
  fontSize: number;
  minimap: boolean;
  wordWrap: boolean;
  confirmDelete: boolean;
  language: Language;
  theme: Theme;
}

export interface NewProjectInput {
  name: string;
  directory: string;
  /** Stable app id written to the `qchat` object of `project.config.json`. */
  appId: string;
  scheme: ColorScheme;
}
