/**
 * Disk operations for a Studio workspace.
 *
 * Every path is package-relative and written through the Tauri filesystem
 * commands; nothing here compiles, renders or talks to the server. A project
 * is opened by reading `app.json`, and a new project is written from the
 * compiler's scaffold so the first build cannot fail on layout.
 */

import { api } from "./api";
import { basename, dirname, joinPath, slugify } from "./utils";
import {
  applyProjectSettings,
  newPage,
  projectConfigTemplate,
  readBinding,
  readLegacyBinding,
  readProjectMeta,
  scaffoldFiles,
  writeBinding,
  LEGACY_BINDING_FILE,
  PROJECT_CONFIG_FILE,
  type MiniAppProjectMeta,
  type NewPageResult,
  type ProjectBinding,
} from "./miniapp-project";
import type { ColorScheme } from "@qchat/miniapp-contracts";
import type { FsEntry } from "../types";

export interface Workspace {
  path: string;
  name: string;
  meta: MiniAppProjectMeta;
  binding: ProjectBinding;
  tree: FsEntry[];
}

export interface CreateWorkspaceInput {
  /** Human name; also the folder slug and the default navigation title. */
  name: string;
  /** Stable app id the server app will use. */
  appId: string;
  scheme: ColorScheme;
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await api.readText(path);
  } catch {
    return null;
  }
}

/**
 * The Studio binding: the `qchat` object of `project.config.json`. A project
 * written before the move still has `.qchat/project.json`, so its values fill
 * the gaps until the next save migrates them.
 */
export async function readProjectBinding(projectPath: string): Promise<ProjectBinding> {
  const configText = await readOptional(joinPath(projectPath, PROJECT_CONFIG_FILE));
  const legacyText = await readOptional(joinPath(projectPath, LEGACY_BINDING_FILE));
  return { ...readLegacyBinding(legacyText), ...readBinding(configText) };
}

async function writeFiles(root: string, files: { path: string; content: string }[]) {
  for (const file of files) {
    const target = joinPath(root, file.path);
    const parent = dirname(target);
    if (parent && parent !== root) await api.ensureDirectory(parent);
    await api.writeText(target, file.content);
  }
}

/** Read `app.json` and the tree, or fail with a message the dialog can show. */
export async function openWorkspace(path: string): Promise<Workspace> {
  const appJson = await readOptional(joinPath(path, "app.json"));
  if (appJson === null) {
    throw new Error(
      "This folder is not a Mini App project: app.json is missing. Open the folder that contains app.json.",
    );
  }
  const meta = readProjectMeta(appJson);
  if (!meta.ok) throw new Error(meta.message);
  const binding = await readProjectBinding(path);
  const tree = await api.listTree(path);
  return {
    path,
    name: meta.value.title || basename(path),
    meta: meta.value,
    binding,
    tree,
  };
}

/** Create `<directory>/<slug>` from the compiler scaffold. */
export async function createWorkspace(
  directory: string,
  input: CreateWorkspaceInput,
): Promise<string> {
  const slug = slugify(input.name);
  if (!slug) throw new Error("Enter a project name.");
  if (!directory.trim()) throw new Error("Choose where the project folder is created.");

  const scaffold = scaffoldFiles({
    name: input.name.trim() || slug,
    appId: input.appId,
    scheme: input.scheme,
  });
  if (!scaffold.ok) throw new Error(scaffold.message);

  const projectPath = joinPath(directory, slug);
  await api.ensureDirectory(directory);
  await api.ensureDirectory(projectPath);
  await writeFiles(projectPath, scaffold.value);
  // The project file is the one WeChat tooling expects; the Studio's app id
  // lives in its `qchat` object, so no `.qchat/` folder is created here.
  await api.writeText(
    joinPath(projectPath, PROJECT_CONFIG_FILE),
    projectConfigTemplate({ appId: input.appId }),
  );
  return projectPath;
}

/** Write a new page's four files, then the patched `app.json`. */
export async function createPage(
  projectPath: string,
  appJsonText: string,
  route: string,
  title?: string,
): Promise<NewPageResult> {
  const page = newPage(appJsonText, route, title);
  if (!page.ok) throw new Error(page.message);
  await writeFiles(projectPath, page.value.files);
  await api.writeText(joinPath(projectPath, "app.json"), page.value.appJson);
  return page.value;
}

/** Patch the settings the IDE owns and return the new `app.json` text. */
export async function saveProjectSettings(
  projectPath: string,
  appJsonText: string,
  settings: { title?: string; scheme?: ColorScheme },
): Promise<string> {
  const next = applyProjectSettings(appJsonText, settings);
  if (!next.ok) throw new Error(next.message);
  await api.writeText(joinPath(projectPath, "app.json"), next.value);
  return next.value;
}

/**
 * Persist the app/project binding used by the upload and release panels.
 *
 * The values go into `project.config.json` so a project folder carries one
 * project file instead of a hidden Studio folder; a legacy `.qchat/project.json`
 * is removed once its values are written, so there is a single source of truth.
 */
export async function saveBinding(
  projectPath: string,
  binding: ProjectBinding,
): Promise<void> {
  const configPath = joinPath(projectPath, PROJECT_CONFIG_FILE);
  await api.writeText(configPath, writeBinding(await readOptional(configPath), binding));
  const legacyPath = joinPath(projectPath, LEGACY_BINDING_FILE);
  if ((await readOptional(legacyPath)) === null) return;
  try {
    await api.deleteEntry(legacyPath);
  } catch {
    // `project.config.json` already holds the values, so a failed cleanup only
    // leaves a stale copy behind; it is never read while the new one exists.
  }
}
