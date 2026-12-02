/**
 * An installed package, loaded for the device host.
 *
 * The installer already verified the `.qxpkg`: signature, hashes, paths and the
 * runtime gate. This module therefore never compiles WXML or WXSS; it reads the
 * `build/view.json` the packager produced and revives it into the same compiled
 * shapes the compiler emits. A bundle that disagrees with `app.json` is an
 * error, never a reason to fall back to the sources.
 *
 * Only text the service runtime needs is passed in: the JavaScript modules, the
 * app configuration and the compiled view bundle. Images and stylesheets stay
 * on disk; the WebView serves the CSS itself.
 */

import {
  VIEW_BUNDLE_FORMAT,
  VIEW_BUNDLE_PATH,
  VIEW_BUNDLE_VERSION,
  reviveWxml,
  type SerializedComponent,
  type SerializedWxml,
  type ViewBundle,
} from "@qchat/miniapp-compiler/view-bundle";
import type { CompiledComponent } from "@qchat/miniapp-compiler/components";
import type { CompiledWxml } from "@qchat/miniapp-compiler/wxml-compiler";
import { isSafePackagePath, isSafeRoute } from "@qchat/miniapp-contracts";

export interface DevicePage {
  route: string;
  config: Record<string, unknown>;
  wxml: CompiledWxml;
  /**
   * Compiled app WXSS followed by this page's WXSS and its components. The view
   * shows one page at a time in one WebView, so the page's CSS travels with the
   * tree that starts it.
   */
  css: string;
}

export interface DeviceAppConfig {
  pages: string[];
  qxColorScheme: "light" | "dark" | "auto";
  tabBar?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface DevicePackage {
  app: DeviceAppConfig;
  pages: ReadonlyMap<string, DevicePage>;
  /** Read one package module; `null` when absent or unsafe. */
  read(path: string): string | null;
}

const COLOR_SCHEMES = ["light", "dark", "auto"] as const;

export class DevicePackageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DevicePackageError";
  }
}

function fail(message: string): never {
  throw new DevicePackageError(message);
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${what} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function parseApp(text: string): DeviceAppConfig {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail("app.json is not valid JSON.");
  }
  const app = object(value, "app.json");
  const pages = app.pages;
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > 512) {
    fail("app.json: pages must be a non-empty array.");
  }
  const declared: string[] = [];
  for (const route of pages) {
    if (typeof route !== "string" || !isSafeRoute(route) || route.includes("..")) {
      fail(`app.json: unsafe page route ${JSON.stringify(route)}.`);
    }
    if (!declared.includes(route)) declared.push(route);
  }
  const scheme = app.qxColorScheme ?? "light";
  if (typeof scheme !== "string" || !(COLOR_SCHEMES as readonly string[]).includes(scheme)) {
    fail(`app.json: unsupported qxColorScheme ${JSON.stringify(scheme)}.`);
  }
  return {
    ...app,
    pages: declared,
    qxColorScheme: scheme as DeviceAppConfig["qxColorScheme"],
  };
}

/** Main-package and subpackage routes, in declaration order. */
export function routesOf(app: DeviceAppConfig): string[] {
  const routes = [...app.pages];
  const subPackages = app.subPackages;
  if (!Array.isArray(subPackages)) return routes;
  for (const entry of subPackages) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const root = record.root;
    const pages = record.pages;
    if (typeof root !== "string" || !Array.isArray(pages)) continue;
    for (const page of pages) {
      if (typeof page !== "string") continue;
      const route = `${root}/${page}`;
      if (!routes.includes(route)) routes.push(route);
    }
  }
  return routes;
}

function checkWxml(value: unknown, what: string): SerializedWxml {
  const record = object(value, `${what} WXML`);
  if (!Array.isArray(record.nodes) || !Array.isArray(record.files)) {
    fail(`${what} WXML is malformed.`);
  }
  const templates = object(record.templates, `${what} templates`);
  return {
    file: typeof record.file === "string" ? record.file : what,
    nodes: record.nodes as SerializedWxml["nodes"],
    templates: templates as SerializedWxml["templates"],
    componentTags: (record.componentTags as Record<string, string> | undefined) ?? {},
    files: record.files as string[],
    ...(record.wxs !== undefined ? { wxs: record.wxs as SerializedWxml["wxs"] } : {}),
  };
}

/**
 * Read a package from its installed text files.
 *
 * [files] is the map the Dart side read from the verified version directory.
 * `build/view.json` is the only structured artifact the host trusts.
 */
export function loadDevicePackage(files: Readonly<Record<string, string>>): DevicePackage {
  const read = (path: string): string | null => {
    if (!isSafePackagePath(path) || !path.endsWith(".js")) return null;
    const text = files[path];
    return typeof text === "string" ? text : null;
  };

  const appText = files["app.json"];
  if (typeof appText !== "string") fail("app.json is missing from the installed package.");
  const app = parseApp(appText);

  const bundleText = files[VIEW_BUNDLE_PATH];
  if (typeof bundleText !== "string") fail(`${VIEW_BUNDLE_PATH} is missing from the installed package.`);
  let raw: unknown;
  try {
    raw = JSON.parse(bundleText);
  } catch {
    fail(`${VIEW_BUNDLE_PATH} is not valid JSON.`);
  }
  const bundle = object(raw, VIEW_BUNDLE_PATH) as Partial<ViewBundle>;
  if (bundle.format !== VIEW_BUNDLE_FORMAT) fail(`${VIEW_BUNDLE_PATH}: unknown format.`);
  if (bundle.formatVersion !== VIEW_BUNDLE_VERSION) fail(`${VIEW_BUNDLE_PATH}: unsupported format version.`);
  if (typeof bundle.pages !== "object" || bundle.pages === null || Array.isArray(bundle.pages)) {
    fail(`${VIEW_BUNDLE_PATH}: pages is missing.`);
  }

  const declared = routesOf(app);
  const built = Object.keys(bundle.pages).sort();
  const expected = [...declared].sort();
  if (built.length !== expected.length || expected.some((route, index) => route !== built[index])) {
    fail(`${VIEW_BUNDLE_PATH}: the compiled pages do not match app.json.`);
  }

  const rawComponents = bundle.components;
  if (rawComponents !== undefined && (typeof rawComponents !== "object" || rawComponents === null || Array.isArray(rawComponents))) {
    fail(`${VIEW_BUNDLE_PATH}: components is malformed.`);
  }
  const componentTemplates: Record<string, CompiledComponent> = {};
  for (const [path, entry] of Object.entries((rawComponents ?? {}) as Record<string, SerializedComponent>)) {
    if (typeof entry !== "object" || entry === null || entry.path !== path) {
      fail(`${VIEW_BUNDLE_PATH}: component ${path} is malformed.`);
    }
    const isolation = entry.styleIsolation;
    if (isolation !== "isolated" && isolation !== "apply-shared" && isolation !== "shared") {
      fail(`${VIEW_BUNDLE_PATH}: component ${path} has an unknown styleIsolation.`);
    }
    componentTemplates[path] = {
      path,
      wxml: reviveWxml(checkWxml(entry.wxml, `component ${path}`), componentTemplates),
      css: { file: `${path}.wxss`, css: typeof entry.css === "string" ? entry.css : "", files: [] },
      styleIsolation: isolation,
    };
  }

  const pages = new Map<string, DevicePage>();
  for (const route of declared) {
    const page = object((bundle.pages as Record<string, unknown>)[route], `page ${route}`);
    const config = typeof page.config === "object" && page.config !== null && !Array.isArray(page.config)
      ? (page.config as Record<string, unknown>)
      : {};
    pages.set(route, {
      route,
      config,
      wxml: reviveWxml(checkWxml(page.wxml, `page ${route}`), componentTemplates),
      css: typeof page.css === "string" ? page.css : "",
    });
  }

  return { app, pages, read };
}
