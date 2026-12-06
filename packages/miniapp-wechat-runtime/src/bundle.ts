import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { WechatBaseLibrary, WechatToolchain } from "./toolchain.js";
import { compileApp, type CompiledApp } from "./compiler.js";
import { buildAppServiceSource } from "./app-service.js";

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

export const BUNDLE_FORMAT = "qchat-miniapp-bundle";
export const BUNDLE_FORMAT_VERSION = 1;
export const DEFAULT_BUNDLE_DIR = ".qchat-bundle";

export interface FileDigest {
  bytes: number;
  sha256: string;
}

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  formatVersion: number;
  createdAt: string;
  entryPage: string;
  pages: string[];
  components: string[];
  wxs: string[];
  baseLibrary: {
    version: string | null;
    updateTime: string | null;
    service: FileDigest & { name: string };
    webview: FileDigest & { name: string };
  };
  toolchain: {
    devToolsRoot: string;
    wcc: FileDigest & { name: string };
    wcsc: FileDigest & { name: string };
    wxssVersion: string | null;
  };
  artifacts: Record<string, FileDigest>;
}

export interface PackageBundleOptions {
  toolchain: WechatToolchain;
  baseLibrary: WechatBaseLibrary;
  /** Mini Program source root. */
  appRoot: string;
  /** Bundle output directory. Defaults to `<appRoot>/.qchat-bundle`. */
  outDir?: string;
  routes?: string[];
  split?: string;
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

export function packageBundle(options: PackageBundleOptions): BundleResult {
  const appRoot = path.resolve(options.appRoot);
  const outDir = path.resolve(
    options.outDir ?? path.join(appRoot, DEFAULT_BUNDLE_DIR),
  );
  fs.mkdirSync(outDir, { recursive: true });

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

  const appJson = JSON.parse(
    fs.readFileSync(path.join(appRoot, "app.json"), "utf8"),
  ) as Record<string, unknown>;
  const entryPage = compiled.routes[0]!;
  const appConfig = {
    entryPagePath: entryPage,
    pages: compiled.routes,
    components: compiled.components,
    usingComponents: appJson.usingComponents ?? {},
    window: appJson.window ?? {},
    subPackages: appJson.subPackages ?? appJson.subpackages ?? [],
    baseLibrary: {
      version: options.baseLibrary.version ?? null,
      updateTime: options.baseLibrary.updateTime ?? null,
    },
  };
  const appConfigFile = path.join(outDir, "app-config.json");
  fs.writeFileSync(appConfigFile, JSON.stringify(appConfig, null, 2));

  const artifacts: Record<string, FileDigest> = {};
  const artifactFiles = [
    appServiceFile,
    appConfigFile,
    compiled.wxml.file,
    ...(compiled.wxss
      ? [compiled.wxss.commFile, ...Object.values(compiled.wxss.pageFiles)]
      : []),
    ...(compiled.wxss?.appWxssFile ? [compiled.wxss.appWxssFile] : []),
  ];
  for (const file of new Set(artifactFiles)) {
    artifacts[artifactPath(outDir, file)] = digestFile(file);
  }

  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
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
  const manifest = JSON.parse(
    fs.readFileSync(file, "utf8"),
  ) as Partial<BundleManifest>;
  if (manifest.format !== BUNDLE_FORMAT) {
    throw new Error(`not a ${BUNDLE_FORMAT} manifest: ${file}`);
  }
  if (manifest.formatVersion !== BUNDLE_FORMAT_VERSION) {
    throw new Error(
      `unsupported bundle format version ${String(manifest.formatVersion)} in ${file}`,
    );
  }
  return manifest as BundleManifest;
}
