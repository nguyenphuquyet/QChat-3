/**
 * The IDE's view of a Mini App package directory.
 *
 * The folder is the package: `app.json` declares the routes, `app.wxss` the
 * global styles, and every route owns a `.wxml`/`.wxss`/`.js`/`.json` set. This
 * module only reads and patches that layout; the scaffold itself comes from
 * `@qchat/miniapp-compiler/project`, so the IDE cannot create a page the
 * compiler rejects.
 */

import {
  declareRoute,
  pageScaffold,
  projectRoutes,
  scaffoldProject,
  type ProjectFile,
  type ProjectResult,
  type ProjectScaffoldOptions,
} from "@qchat/miniapp-compiler/project";
import { COLOR_SCHEMES, PERMISSIONS, type ColorScheme, type Permission } from "@qchat/miniapp-contracts";

/** IDE metadata written to `.qchat/project.json`; never part of the package. */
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

/** Parse `.qchat/project.json`; a missing or malformed file is not fatal. */
export function readBinding(text: string | null): ProjectBinding {
  if (text === null) return {};
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const value = parsed as Record<string, unknown>;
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
  } catch {
    return {};
  }
}

/** A project id is a uuid; a developer can paste it before the first upload. */
export function writeBinding(binding: ProjectBinding): string {
  return `${JSON.stringify(binding, null, 2)}\n`;
}
