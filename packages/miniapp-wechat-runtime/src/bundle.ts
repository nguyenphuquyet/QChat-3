import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { WechatBaseLibrary, WechatToolchain } from "./toolchain.js";
import { compileApp, normalizeTabBar, type CompiledApp } from "./compiler.js";
import { buildAppServiceSource } from "./app-service.js";
import {
  resolveCodeJson,
  type CodeJsonDocument,
} from "./code-json.js";
import {
  BUNDLE_EXTENSIONS,
  BUNDLE_FORMAT,
  BUNDLE_FORMAT_VERSION,
  parseBundleManifest,
  type BundleManifest,
  type FileDigest,
} from "./bundle-format.js";

export * from "./bundle-format.js";

/**
 * Package a compiled Mini Program into a runnable bundle shared by the IDE and
 * the QChat server.
 *
 * The bundle is deliberately just files, not a serialized runtime:
 *
 * - `manifest.json`   — Base Library version/checksums and artifact digests
 * - `app-config.json` — app.json plus the compiled page/component list
 * - `app-service.js`  — the official app-service source (globals, `$gwx`, all
 *                       user modules, app.js, every page/component `require`)
 * - `app.wxml.js`     — compiled WXML bundle (`$gwx`)
 * - `wxss.comm.js`    — shared WXSS runtime
 * - `<file>.wxss.js`  — per-page/component compiled stylesheet
 *
 * A server can therefore evaluate `WAService.js` followed by `app-service.js`
 * and render with `WAWebview.js`, exactly like the IDE does.
 */

export const DEFAULT_BUNDLE_DIR = ".qchat-bundle";

export interface PackageBundleOptions {
  toolchain: WechatToolchain;
  baseLibrary: WechatBaseLibrary;
  /** Mini Program source root. */
  appRoot: string;
  /** Bundle output directory. Defaults to `<appRoot>/.qchat-bundle`. */
  outDir?: string;
  routes?: string[];
  split?: string;
  /** Publication identity, written to the manifest for the store. */
  appId?: string;
  name?: string;
  version?: string;
}

export interface BundleResult {
  outDir: string;
  manifest: BundleManifest;
  compiled: CompiledApp;
  /** Absolute path to the evaluable app-service source. */
  appServiceFile: string;
  appConfigFile: string;
}

function digestFile(file: string): FileDigest {
  const buffer = fs.readFileSync(file);
  return {
    bytes: buffer.byteLength,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  };
}

function artifactPath(outDir: string, file: string): string {
  return path.relative(outDir, file).replace(/\\/g, "/");
}

/**
 * Files the bundle copies verbatim so a Mini Program's `image`, `cover-image`
 * and `icon` sources keep working on the phone.
 *
 * The DevTools build copies these into the package as-is; without them an
 * absolute `/images/tab-home.svg` 404s and the custom tab bar renders empty.
 * Source code and templates (`.js`, `.json`, `.wxml`, `.wxss`, `.wxs`) are
 * excluded: they are compiled into the bundle artifacts instead.
 */
const STATIC_ASSET_EXTENSIONS = new Set(
  [...BUNDLE_EXTENSIONS].filter(
    (extension) =>
      !["js", "mjs", "json", "wxml", "wxss", "wxs"].includes(extension),
  ),
);

function copyStaticAssets(appRoot: string, outDir: string): string[] {
  const copied: string[] = [];
  const generated = path.resolve(outDir);

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      const resolved = path.resolve(full);
      if (resolved === generated || resolved.startsWith(generated + path.sep)) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).slice(1).toLowerCase();
      if (!STATIC_ASSET_EXTENSIONS.has(extension)) continue;
      const target = path.join(outDir, artifactPath(appRoot, full));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(full, target);
      copied.push(target);
    }
  };

  walk(appRoot);
  return copied;
}

/**
 * Write the page/component `.json` documents the runtimes read from
 * `__wxAppCode__["<route>.json"]`.
 *
 * Both realms resolve a route's `usingComponents` from that entry before they
 * can instantiate `<nav-bar>` or the custom tab bar, and a page inherits the
 * app-level map. Writing the merged document (instead of copying the raw file)
 * is what makes a component declared only in `app.json` reachable; see
 * `code-json.ts`.
 */
function writeCodeJson(
  appRoot: string,
  outDir: string,
  ids: string[],
  appJson: CodeJsonDocument,
): string[] {
  const written: string[] = [];
  for (const id of ids) {
    const target = path.join(outDir, `${id}.json`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const document = resolveCodeJson({ appRoot, id, app: appJson });
    fs.writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
    written.push(target);
  }
  return written;
}

export function packageBundle(options: PackageBundleOptions): BundleResult {
  const appRoot = path.resolve(options.appRoot);
  const outDir = path.resolve(
    options.outDir ?? path.join(appRoot, DEFAULT_BUNDLE_DIR),
  );
  fs.mkdirSync(outDir, { recursive: true });
  const appJson = JSON.parse(
    fs.readFileSync(path.join(appRoot, "app.json"), "utf8"),
  ) as Record<string, unknown>;

  const compiled = compileApp({
    toolchain: options.toolchain,
    appRoot,
    outDir,
    routes: options.routes,
    split: options.split,
  });

  const appServiceSource = buildAppServiceSource({
    appRoot,
    wxmlFile: compiled.wxml.file,
    routes: compiled.routes,
    components: compiled.components,
    excludeDirs: [outDir],
  });
  const appServiceFile = path.join(outDir, "app-service.js");
  fs.writeFileSync(appServiceFile, appServiceSource);

  const entryPage = compiled.routes[0]!;
  const appConfig = {
    entryPagePath: entryPage,
    pages: compiled.routes,
    components: compiled.components,
    usingComponents: appJson.usingComponents ?? {},
    window: appJson.window ?? {},
    tabBar: normalizeTabBar(appJson.tabBar),
    subPackages: appJson.subPackages ?? appJson.subpackages ?? [],
    baseLibrary: {
      version: options.baseLibrary.version ?? null,
      updateTime: options.baseLibrary.updateTime ?? null,
    },
  };
  const appConfigFile = path.join(outDir, "app-config.json");
  fs.writeFileSync(appConfigFile, JSON.stringify(appConfig, null, 2));

  const codeJsonFiles = writeCodeJson(
    appRoot,
    outDir,
    [...compiled.routes, ...compiled.components],
    appJson,
  );
  const staticAssetFiles = copyStaticAssets(appRoot, outDir);

  const artifacts: Record<string, FileDigest> = {};
  const artifactFiles = [
    appServiceFile,
    appConfigFile,
    compiled.wxml.file,
    ...(compiled.wxss
      ? [compiled.wxss.commFile, ...Object.values(compiled.wxss.pageFiles)]
      : []),
    ...(compiled.wxss?.appWxssFile ? [compiled.wxss.appWxssFile] : []),
    ...codeJsonFiles,
    ...staticAssetFiles,
  ];
  for (const file of new Set(artifactFiles)) {
    artifacts[artifactPath(outDir, file)] = digestFile(file);
  }

  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    ...(options.appId ? { appId: options.appId } : {}),
    ...(options.name ? { name: options.name } : {}),
    ...(options.version ? { version: options.version } : {}),
    entryPage,
    pages: compiled.routes,
    components: compiled.components,
    wxs: compiled.wxs,
    baseLibrary: {
      version: options.baseLibrary.version ?? null,
      updateTime: options.baseLibrary.updateTime ?? null,
      service: {
        name: path.basename(options.baseLibrary.service),
        ...digestFile(options.baseLibrary.service),
      },
      webview: {
        name: path.basename(options.baseLibrary.webview),
        ...digestFile(options.baseLibrary.webview),
      },
    },
    toolchain: {
      devToolsRoot: options.toolchain.devToolsRoot,
      wcc: {
        name: path.basename(options.toolchain.wcc),
        ...digestFile(options.toolchain.wcc),
      },
      wcsc: {
        name: path.basename(options.toolchain.wcsc),
        ...digestFile(options.toolchain.wcsc),
      },
      wxssVersion: compiled.wxss?.version ?? null,
    },
    artifacts,
  };
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );

  return { outDir, manifest, compiled, appServiceFile, appConfigFile };
}

/** Read and validate a bundle manifest written by {@link packageBundle}. */
export function readBundleManifest(
  dirOrFile: string,
): BundleManifest {
  const file = fs.statSync(dirOrFile).isDirectory()
    ? path.join(dirOrFile, "manifest.json")
    : dirOrFile;
  return parseBundleManifest(JSON.parse(fs.readFileSync(file, "utf8")));
}
