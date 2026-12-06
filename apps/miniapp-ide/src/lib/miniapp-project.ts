/**
 * The IDE's view of a Mini App package directory.
 *
 * The folder is the package: `app.json` declares the routes, `app.wxss` the
 * global styles, and every route owns a `.wxml`/`.wxss`/`.js`/`.json` set. This
 * module only reads and patches that layout; the scaffold itself comes from
 * `./project-scaffold`, so the IDE cannot create a page the WeChat toolchain
 * would reject.
 */

import {
  declareRoute,
  pageScaffold,
  projectRoutes,
  scaffoldProject,
  type ProjectFile,
  type ProjectResult,
  type ProjectScaffoldOptions,
} from "./project-scaffold";
import { COLOR_SCHEMES, PERMISSIONS, type ColorScheme, type Permission } from "@qchat/miniapp-contracts";

export type { ProjectFile, ProjectResult, ProjectScaffoldOptions };

/** The project file the Studio writes its metadata into, next to WeChat's keys. */
export const PROJECT_CONFIG_FILE = "project.config.json";

/** Where the binding lived before it moved into `project.config.json`. */
export const LEGACY_BINDING_FILE = ".qchat/project.json";

/**
 * Studio metadata. It lives in the `qchat` object of `project.config.json`, the
 * project file WeChat tooling already reads and writes, and it never reaches the
 * package: the compiler skips `project.config.json` at the project root.
 */
export interface ProjectBinding {
  appId?: string;
  projectId?: string;
  /** Permissions the next build declares in its manifest. */
  permissions?: Permission[];
}

export interface MiniAppProjectMeta {
  /** Navigation title from `app.json`, falling back to the folder name. */
  title: string;
  scheme: ColorScheme;
  routes: string[];
  entry: string;
  /** The parsed `app.json`, kept for the settings dialog. */
  app: Record<string, unknown>;
}

export function readProjectMeta(appJsonText: string): ProjectResult<MiniAppProjectMeta> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(appJsonText);
  } catch {
    return { ok: false, message: "app.json is not valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, message: "app.json must be an object." };
  }
  const app = parsed as Record<string, unknown>;
  const routes = projectRoutes(appJsonText);
  if (!routes.ok) return routes;

  const window = app.window;
  const title =
    typeof window === "object" && window !== null && !Array.isArray(window)
      ? typeof (window as Record<string, unknown>).navigationBarTitleText === "string"
        ? ((window as Record<string, unknown>).navigationBarTitleText as string).trim()
        : ""
      : "";

  const rawScheme = app.qxColorScheme;
  const scheme: ColorScheme =
    typeof rawScheme === "string" && COLOR_SCHEMES.includes(rawScheme as ColorScheme)
      ? (rawScheme as ColorScheme)
      : "light";

  return {
    ok: true,
    value: {
      title,
      scheme,
      routes: routes.value,
      entry: routes.value[0]!,
      app,
    },
  };
}

/** Patch the fields the IDE owns, leaving tab bars, subpackages and the rest. */
export function applyProjectSettings(
  appJsonText: string,
  settings: { title?: string; scheme?: ColorScheme },
): ProjectResult<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(appJsonText);
  } catch {
    return { ok: false, message: "app.json is not valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, message: "app.json must be an object." };
  }
  const app = parsed as Record<string, unknown>;
  if (settings.scheme !== undefined) {
    if (!COLOR_SCHEMES.includes(settings.scheme)) {
      return { ok: false, message: "The color scheme must be light, dark or auto." };
    }
    app.qxColorScheme = settings.scheme;
  }
  if (settings.title !== undefined) {
    const title = settings.title.trim();
    if (title.length === 0 || title.length > 64 || /[\u0000-\u001f\u007f]/.test(title)) {
      return { ok: false, message: "A title is 1-64 printable characters." };
    }
    const current = app.window;
    const window =
      typeof current === "object" && current !== null && !Array.isArray(current)
        ? { ...(current as Record<string, unknown>) }
        : {};
    window.navigationBarTitleText = title;
    app.window = window;
  }
  return { ok: true, value: `${JSON.stringify(app, null, 2)}\n` };
}

export interface NewPageResult {
  files: ProjectFile[];
  /** The complete, patched `app.json` to write after the page files. */
  appJson: string;
  route: string;
}

/**
 * Build the four page files and the `app.json` patch in memory. The caller
 * writes the files first, then `app.json`; a failed write therefore cannot
 * leave a route declared without its page.
 */
export function newPage(
  appJsonText: string,
  route: string,
  title?: string,
): ProjectResult<NewPageResult> {
  const page = pageScaffold(route, title);
  if (!page.ok) return page;
  const declared = declareRoute(appJsonText, page.value.route);
  if (!declared.ok) return declared;
  if (!declared.value.added) {
    return { ok: false, message: `${page.value.route} is already a page.` };
  }
  return {
    ok: true,
    value: {
      files: page.value.files,
      appJson: declared.value.text,
      route: page.value.route,
    },
  };
}

/** The compiler's scaffold, re-exported so the IDE has one import site. */
export function scaffoldFiles(
  options: ProjectScaffoldOptions,
): ProjectResult<ProjectFile[]> {
  return scaffoldProject(options);
}

function bindingOf(value: Record<string, unknown>): ProjectBinding {
  const permissions = Array.isArray(value.permissions)
    ? (value.permissions.filter(
        (entry): entry is Permission =>
          typeof entry === "string" && (PERMISSIONS as readonly string[]).includes(entry),
      ) as Permission[])
    : undefined;
  return {
    ...(typeof value.appId === "string" ? { appId: value.appId } : {}),
    ...(typeof value.projectId === "string" ? { projectId: value.projectId } : {}),
    ...(permissions && permissions.length > 0 ? { permissions } : {}),
  };
}

/**
 * Read the binding out of `project.config.json`. Every key WeChat owns is left
 * alone; only the `qchat` object is read, and a missing or malformed file is not
 * fatal.
 */
export function readBinding(text: string | null): ProjectBinding {
  if (text === null) return {};
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const qchat = (parsed as Record<string, unknown>).qchat;
    if (typeof qchat !== "object" || qchat === null || Array.isArray(qchat)) return {};
    return bindingOf(qchat as Record<string, unknown>);
  } catch {
    return {};
  }
}

/** Read the old `.qchat/project.json`; used once, then migrated on save. */
export function readLegacyBinding(text: string | null): ProjectBinding {
  if (text === null) return {};
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return bindingOf(parsed as Record<string, unknown>);
  } catch {
    return {};
  }
}

/**
 * Merge the binding into `project.config.json`. WeChat DevTools writes this
 * file too, so every key it owns is preserved and only `qchat` is replaced; a
 * broken file is rebuilt rather than merged into garbage.
 */
export function writeBinding(configText: string | null, binding: ProjectBinding): string {
  let config: Record<string, unknown> = {};
  if (configText !== null) {
    try {
      const parsed = JSON.parse(configText);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        config = parsed as Record<string, unknown>;
      }
    } catch {
      config = {};
    }
  }
  const qchat: Record<string, unknown> = {};
  if (binding.appId) qchat.appId = binding.appId;
  if (binding.projectId) qchat.projectId = binding.projectId;
  if (binding.permissions && binding.permissions.length > 0) qchat.permissions = binding.permissions;
  if (Object.keys(qchat).length > 0) config.qchat = qchat;
  else delete config.qchat;
  return `${JSON.stringify(config, null, 2)}\n`;
}

/**
 * A fresh `project.config.json` for a new project: WeChat's project shape, so
 * the folder also opens in WeChat DevTools, plus the Studio's `qchat` object.
 */
export function projectConfigTemplate(binding: ProjectBinding): string {
  const base = JSON.stringify({ compileType: "miniprogram", libVersion: "latest" });
  return writeBinding(base, binding);
}
