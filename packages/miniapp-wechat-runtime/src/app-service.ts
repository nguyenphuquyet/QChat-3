import fs from "node:fs";
import path from "node:path";
import { CANVAS_BRIDGE_SOURCE } from "./canvas-bridge.js";
import { resolveCodeJson } from "./code-json.js";

/**
 * Assemble the official app-service bundle the native logic layer evaluates
 * after `WAService.js`.
 *
 * The sequence is the one the installed DevTools use
 * (`modules/fullcompiler/appservice/getappservice.js` +
 * `getwxappcode.js`):
 *
 * 1. initialise the `__wx*` globals,
 * 2. install the QChat canvas bridge (see `canvas-bridge.ts`),
 * 3. evaluate the compiled WXML bundle (defines `$gwx`),
 * 4. `define()` every user JS module,
 * 5. `require("app.js")`,
 * 6. for every page *and* component: assign JSON/WXML, set
 *    `__wxRoute`/`__wxRouteBegin`/`__wxAppCurrentFile__`, then `require` its JS.
 *
 * Step 6 is load-bearing: without the per-route require a second page's user
 * methods are never registered, so `navigateBack` callbacks and page handlers
 * silently do not exist.
 *
 * Step 2 runs before any user module so a page that captures
 * `wx.createSelectorQuery` while its module is evaluated still gets the bridge.
 */

export interface AppServiceBundleOptions {
  appRoot: string;
  /** Compiled combined WXML bundle (`$gwx`). Defaults to `<appRoot>/app.wxml.js`. */
  wxmlFile?: string;
  /** Page routes, already project-relative. */
  routes: string[];
  /** Custom components, already project-relative. */
  components: string[];
  /** Directories that must not be scanned for user modules (bundle output). */
  excludeDirs?: string[];
}

function wrapModule(name: string, code: string): string {
  return `define(${JSON.stringify(name)}, function(require, module, exports){ ${code}\n});`;
}

/** Artifacts emitted by this package that must never be treated as source. */
function isGeneratedArtifact(rel: string): boolean {
  const name = rel.split("/").pop() ?? rel;
  return (
    /\.wxss\.js$/i.test(rel) ||
    /\.wxml\.js$/i.test(rel) ||
    /\.js\.map$/i.test(rel) ||
    // A previous bundle can live anywhere under the project (the IDE builds
    // into `.qchat/build`, a standalone build may use any `outDir`). Its
    // `app-service.js` is a copy of the assembled service, so inlining it
    // would nest one bundle inside the next and grow without bound.
    name === "app-service.js" ||
    name === "wxss.comm.js"
  );
}

/**
 * Directories that are never user source: package managers, VCS metadata and
 * the Studio's own build/metadata directory (`.qchat`, and the default
 * `<appRoot>/.qchat-bundle`).
 */
function isIgnoredDirectory(name: string): boolean {
  return (
    name === "node_modules" ||
    name === ".git" ||
    name === ".qchat" ||
    name === ".qchat-bundle"
  );
}

/**
 * Every user `.js` module in the package, relative and posix-normalized.
 * Matches the DevTools package file walk: all JS is defined before any
 * `require`, so a page/component can import utilities in any order.
 */
export function collectAppServiceModules(
  appRoot: string,
  excludeDirs: string[] = [],
): string[] {
  const excluded = new Set(
    excludeDirs.map((dir) => path.resolve(appRoot, dir)),
  );
  const out: string[] = [];
  const walk = (dirRel: string): void => {
    const dirAbs = path.join(appRoot, dirRel);
    if (excluded.has(path.resolve(dirAbs))) return;
    for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      if (isIgnoredDirectory(entry.name)) continue;
      const rel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(rel);
      } else if (entry.isFile() && /\.js$/i.test(entry.name)) {
        if (!isGeneratedArtifact(rel)) out.push(rel);
      }
    }
  };
  walk("");
  return out;
}

function readJson(file: string): Record<string, unknown> | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function buildAppServiceSource(
  options: AppServiceBundleOptions,
): string {
  const appRoot = path.resolve(options.appRoot);
  const wxmlFile = options.wxmlFile ?? path.join(appRoot, "app.wxml.js");
  const wxmlSource = fs.readFileSync(wxmlFile, "utf8");
  const jsFiles = collectAppServiceModules(appRoot, options.excludeDirs);
  const jsSet = new Set(jsFiles);
  const appJson = readJson(path.join(appRoot, "app.json")) ?? {};

  const parts: string[] = [
    "var __wxAppData = __wxAppData || {};",
    "var __wxRoute = __wxRoute || '';",
    "var __wxRouteBegin = __wxRouteBegin || '';",
    "var __wxAppCode__ = __wxAppCode__ || {};",
    "var global = global || {};",
    "var __WXML_GLOBAL__ = __WXML_GLOBAL__ || {};",
    "var __wxAppCurrentFile__ = __wxAppCurrentFile__ || '';",
    "var Component = Component || function(){};",
    "var Behavior = Behavior || function(){};",
    "var definePlugin = definePlugin || function(){};",
    "var requirePlugin = requirePlugin || function(){};",
    "var __vd_version_info__ = __vd_version_info__ || {};",
    CANVAS_BRIDGE_SOURCE,
    wxmlSource,
  ];

  for (const file of jsFiles) {
    parts.push(
      wrapModule(file, fs.readFileSync(path.join(appRoot, file), "utf8")),
    );
  }

  if (jsSet.has("app.js")) {
    parts.push(
      'try { require("app.js"); } catch (error) { console.error("[app.js] require failed", error); throw error; }',
    );
  }

  for (const file of [...options.routes, ...options.components]) {
    // `usingComponents` is resolved from this entry by both realms, so it
    // carries the app-level map the route inherits (see `code-json.ts`).
    const json = resolveCodeJson({ appRoot, id: file, app: appJson });
    parts.push(
      `__wxAppCode__[${JSON.stringify(`${file}.json`)}] = ${JSON.stringify(json)};`,
    );
    const wxmlKey = `${file}.wxml`;
    // `$gwx` is the authority on whether a route was compiled into the
    // combined WXML bundle. Source trees do keep `<route>.wxml`, but packaged
    // bundles never do, so existence checks make the two paths disagree.
    parts.push(
      `(function(){var g=typeof $gwx==='function'?$gwx(${JSON.stringify(`./${wxmlKey}`)}):undefined;` +
        `if(typeof g==='function'){__wxAppCode__[${JSON.stringify(wxmlKey)}]=g;}})();`,
    );
    const jsKey = `${file}.js`;
    if (jsSet.has(jsKey)) {
      parts.push(`__wxRoute = ${JSON.stringify(file)};`);
      parts.push("__wxRouteBegin = true;");
      parts.push(`__wxAppCurrentFile__ = ${JSON.stringify(jsKey)};`);
      parts.push(
        `try { require(${JSON.stringify(jsKey)}); } catch (error) { console.error(${JSON.stringify(`[${file}] require failed`)}, error); throw error; }`,
      );
    }
  }

  return parts.join("\n");
}
