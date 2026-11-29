/**
 * Project scaffold shared by the compiler and the desktop IDE.
 *
 * A Studio project is not a private document format: it is the Mini App
 * package directory the compiler already reads (`app.json`, `app.js`,
 * `app.wxss` and one `.wxml`/`.wxss`/`.js`/`.json` set per route). Keeping the
 * layout, the new-project files and the new-page patch here means the editor
 * cannot invent a page the compiler does not accept, and the compiler tests can
 * compile the scaffold a developer is first shown.
 *
 * The functions are pure: they return file contents, never touch the disk.
 * The IDE writes them; the CLI and tests read them.
 */

import {
  COLOR_SCHEMES,
  isAppId,
  isSafeRoute,
  type ColorScheme,
} from "@qchat/miniapp-contracts";

/** The route every new project starts with. */
export const ENTRY_ROUTE = "pages/index/index";

/** The files a minimal project contains, in tree order. */
export const MINIAPP_PROJECT_FILES = [
  "app.json",
  "app.js",
  "app.wxss",
  `${ENTRY_ROUTE}.wxml`,
  `${ENTRY_ROUTE}.wxss`,
  `${ENTRY_ROUTE}.js`,
  `${ENTRY_ROUTE}.json`,
] as const;

export interface ProjectFile {
  /** Package-relative path, always with `/` separators. */
  path: string;
  content: string;
}

export interface ProjectScaffoldOptions {
  /** Human name, also the default navigation title. */
  name: string;
  /** Stable app id; the manifest uses it and it cannot be renamed later. */
  appId: string;
  /** `qxColorScheme` written to `app.json`; defaults to `light`. */
  scheme?: ColorScheme;
}

export type ProjectResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

function text(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function validName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (name.length === 0 || name.length > 64) return null;
  // Control characters would corrupt the JSON and the navigation bar.
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

function json(value: unknown): string {
  return text(JSON.stringify(value, null, 2));
}

/** `app` would collide with `app.js`/`app.wxss`, so it is never a route. */
function unsafeRoute(value: unknown): boolean {
  return (
    typeof value !== "string"
    || !isSafeRoute(value)
    || value.includes("..")
    || value === "app"
  );
}

/** The default `app.wxss`: layout and type only, using QChat's token fallback. */
function appWxss(): string {
  return text(`.page {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 32rpx;
}

.title {
  display: block;
  font-size: 40rpx;
  font-weight: 600;
}

.hint {
  display: block;
  font-size: 26rpx;
  color: #6b7280;
}

.accent {
  color: var(--qchat-primary, #0f766e);
}`);
}

/**
 * The files of a new project. The caller writes them under the chosen folder;
 * nothing here depends on the folder name.
 */
export function scaffoldProject(
  options: ProjectScaffoldOptions,
): ProjectResult<ProjectFile[]> {
  const name = validName(options.name);
  if (name === null) {
    return { ok: false, message: "A project name is 1-64 printable characters." };
  }
  if (!isAppId(options.appId)) {
    return {
      ok: false,
      message: "An app id starts with a letter and uses lowercase dot or dash segments.",
    };
  }
  const scheme = options.scheme ?? "light";
  if (!COLOR_SCHEMES.includes(scheme)) {
    return { ok: false, message: "The color scheme must be light, dark or auto." };
  }

  const appJson = {
    pages: [ENTRY_ROUTE],
    window: { navigationBarTitleText: name },
    qxColorScheme: scheme,
  };
  const pageJson = { navigationBarTitleText: name };
  const pageScript = `Page({\n  data: {\n    title: ${JSON.stringify(name)},\n    hint: "Edit ${ENTRY_ROUTE}.wxml and save to rebuild."\n  }\n});\n`;

  return {
    ok: true,
    value: [
      { path: "app.json", content: json(appJson) },
      { path: "app.js", content: text("App({});") },
      { path: "app.wxss", content: appWxss() },
      {
        path: `${ENTRY_ROUTE}.wxml`,
        content: text(`<view class="page">
  <text class="title">{{title}}</text>
  <text class="hint">{{hint}}</text>
</view>`),
      },
      {
        path: `${ENTRY_ROUTE}.wxss`,
        content: text(`.page {
  min-height: 100vh;
}`),
      },
      { path: `${ENTRY_ROUTE}.js`, content: pageScript },
      { path: `${ENTRY_ROUTE}.json`, content: json(pageJson) },
    ],
  };
}

export interface PageScaffold {
  route: string;
  /** The four route files, ready to write. */
  files: ProjectFile[];
}

/**
 * The four files for a new page. The route must also be declared in
 * `app.json`; `declareRoute` returns that patch. Splitting the two keeps a
 * failed write from leaving an undeclared page in the tree.
 */
export function pageScaffold(
  route: string,
  title?: string,
): ProjectResult<PageScaffold> {
  if (unsafeRoute(route)) {
    return { ok: false, message: "A page route is a safe package path." };
  }
  const name = validName(title ?? route.split("/").filter(Boolean).pop() ?? route);
  if (name === null) {
    return { ok: false, message: "A page title is 1-64 printable characters." };
  }
  const pageJson = { navigationBarTitleText: name };
  const pageScript = `Page({\n  data: {\n    title: ${JSON.stringify(name)}\n  }\n});\n`;
  return {
    ok: true,
    value: {
      route,
      files: [
        {
          path: `${route}.wxml`,
          content: text(`<view class="page">
  <text class="title">{{title}}</text>
</view>`),
        },
        { path: `${route}.wxss`, content: text(".page {\n  padding: 32rpx;\n}") },
        { path: `${route}.js`, content: pageScript },
        { path: `${route}.json`, content: json(pageJson) },
      ],
    },
  };
}

/**
 * Append a route to `app.json`'s `pages` if it is not declared. Existing
 * entries, formatting-independent JSON and subpackages are preserved; the
 * result is re-serialized with two-space indentation so the IDE can diff it.
 */
export function declareRoute(
  appJsonText: string,
  route: string,
): ProjectResult<{ text: string; added: boolean }> {
  if (unsafeRoute(route)) {
    return { ok: false, message: "A page route is a safe package path." };
  }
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
  if (!Array.isArray(app.pages) || app.pages.length === 0) {
    return { ok: false, message: "app.json must declare at least one page." };
  }
  if (app.pages.includes(route)) {
    return { ok: true, value: { text: appJsonText, added: false } };
  }
  if (app.pages.length >= 64) {
    return { ok: false, message: "An app may declare at most 64 pages." };
  }
  app.pages = [...app.pages, route];
  return { ok: true, value: { text: json(app), added: true } };
}

/** The declared main routes, for the tree, navigation and WXML completion. */
export function projectRoutes(appJsonText: string): ProjectResult<string[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(appJsonText);
  } catch {
    return { ok: false, message: "app.json is not valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, message: "app.json must be an object." };
  }
  const pages = (parsed as Record<string, unknown>).pages;
  if (!Array.isArray(pages) || pages.length === 0) {
    return { ok: false, message: "app.json must declare at least one page." };
  }
  const routes: string[] = [];
  for (const route of pages) {
    if (unsafeRoute(route)) {
      return { ok: false, message: "app.json declares an unsafe page route." };
    }
    if (!routes.includes(route)) routes.push(route);
  }
  return { ok: true, value: routes };
}

/** Turn an in-memory project into the text reader `buildViewBundle` expects. */
export function projectReader(
  files: readonly ProjectFile[],
): (path: string) => string | null {
  const byPath = new Map(files.map((file) => [file.path, file.content]));
  return (path: string): string | null => byPath.get(path) ?? null;
}
