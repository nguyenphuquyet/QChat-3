/**
 * Build-time view artifacts and the compile-and-package entry point
 * (specification sections 4.2 and 10).
 *
 * A Mini App runs on a phone that has no Node.js and no compiler. The packager
 * therefore compiles every page's WXML and WXSS once and ships the result as
 * `build/view.json`, a versioned JSON document the host can read without a
 * compiler. The original sources stay in the package for traceability and for
 * rebuilding, but they are never parsed on the device.
 *
 * The bundle is JSON only: no HTML, no JavaScript, no evaluated data. Every
 * expression is a typed node, so a host that renders it cannot execute page
 * data as code.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  isInsidePackage,
  isSafeRoute,
  isWxsBundle,
  miniAppError,
  parseSubPackages,
  subPackageForRoute,
  type MiniAppError,
  type SubPackage,
  type WxsBundle,
} from "@qchat/miniapp-contracts";
import {
  compileWxml,
  type CompiledWxml,
  type TemplateNode,
} from "./wxml-compiler.js";
import {
  loadComponentRegistry,
  type CompiledComponent,
  type ComponentStyleIsolation,
} from "./components.js";
import { resolvePackagePath } from "./paths.js";
import { bundleNpmModules } from "./npm.js";
import { scanRequires } from "./require-scan.js";
import { detectSourceTarget } from "./source-target.js";
import { compileWxss, type CompiledWxss } from "./wxss.js";
import type { CompileResult, Diagnostic } from "./diagnostics.js";
import {
  createPackage,
  isAllowedPackageFile,
  preparePackage,
  type CreatePackageOptions,
  type CreatedPackage,
  type PackageFileInput,
  type PackageResult,
  type PreparedPackage,
} from "./package.js";

export const VIEW_BUNDLE_PATH = "build/view.json";
export const VIEW_BUNDLE_FORMAT = "qchat-view-bundle";
export const VIEW_BUNDLE_VERSION = 1;

/** `CompiledWxml` with its `templates` map turned into a plain object. */
export interface SerializedWxml {
  file: string;
  nodes: TemplateNode[];
  templates: Record<string, TemplateNode[]>;
  /** Local component tag to component path. */
  componentTags: Record<string, string>;
  files: string[];
  /** Compiled page-level WXS modules. */
  wxs?: WxsBundle;
}

export interface SerializedComponent {
  path: string;
  wxml: SerializedWxml;
  /** The component's own WXSS, scoped to its wrapper element. */
  css: string;
  styleIsolation: ComponentStyleIsolation;
}

export interface ViewBundlePage {
  /** Compiled WXML for this route. */
  wxml: SerializedWxml;
  /** App WXSS followed by page WXSS, already compiled. */
  css: string;
  /** The page's `json` config, or `{}` when the page has none. */
  config: Record<string, unknown>;
  /** Set when the page belongs to a subpackage. */
  package?: { root: string; name?: string; independent: boolean };
}

export interface ViewBundle {
  format: typeof VIEW_BUNDLE_FORMAT;
  formatVersion: typeof VIEW_BUNDLE_VERSION;
  /** App WXSS on its own, for hosts that apply it to a shared root. */
  appCss: string;
  pages: Record<string, ViewBundlePage>;
  /** Compiled custom component templates, keyed by package path. */
  components: Record<string, SerializedComponent>;
  /** The subpackage grouping declared by `app.json`, when there is one. */
  subPackages?: SubPackage[];
}

export interface BuiltViewBundle {
  bundle: ViewBundle;
  /** Every source file the build read, including `@import` targets. */
  sources: string[];
  diagnostics: Diagnostic[];
}

export interface AppPackageOptions extends CreatePackageOptions {
  /** Custom components the compiler knows about (M7); unknown tags fail. */
  components?: readonly string[];
  /** Extra files (images, fonts, media) to ship verbatim. */
  assets?: readonly PackageFileInput[];
}

/** The same options without signing material, for an external signer. */
export type AppPackageMetadataOptions = Omit<
  CreatePackageOptions,
  "keyId" | "privateKey"
> & {
  components?: readonly string[];
  assets?: readonly PackageFileInput[];
};

export interface AppPackageResult {
  ok: boolean;
  created?: CreatedPackage;
  bundle?: ViewBundle;
  error?: MiniAppError;
  diagnostics: Diagnostic[];
}

/** A compiled, unsigned package: sign `prepared.canonical`, then finalize. */
export interface PreparedAppPackageResult {
  ok: boolean;
  prepared?: PreparedPackage;
  bundle?: ViewBundle;
  error?: MiniAppError;
  diagnostics: Diagnostic[];
}

function at(file: string, message: string, code: Diagnostic["code"] = "COMPILER_DIAGNOSTIC"): Diagnostic {
  return { code, message, file, line: 1, column: 1 };
}

/**
 * Classify a JavaScript `require` argument. A relative request resolves to a
 * package file (with the implicit `.js`); a bare request is an npm specifier;
 * an absolute, drive-letter or backslash path is unsafe.
 */
function resolveRequireTarget(
  from: string,
  request: string,
): { kind: "package"; path: string } | { kind: "bare"; name: string } | null {
  if (request.startsWith(".")) {
    const path = resolvePackagePath(from, request);
    if (!path) return null;
    return { kind: "package", path: path.endsWith(".js") ? path : `${path}.js` };
  }
  if (
    request.startsWith("/")
    || request.includes("\\")
    || request.includes("\0")
    || /^[A-Za-z]:/.test(request)
  ) {
    return null;
  }
  return { kind: "bare", name: request };
}

function parseJsonObject(
  text: string,
  file: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; diagnostic: Diagnostic } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, diagnostic: at(file, "The file is not valid JSON.") };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, diagnostic: at(file, "The top level must be an object.") };
  }
  return { ok: true, value: value as Record<string, unknown> };
}

function serializeWxml(compiled: CompiledWxml): SerializedWxml {
  const serialized: SerializedWxml = {
    file: compiled.file,
    nodes: compiled.nodes,
    templates: Object.fromEntries(compiled.templates),
    componentTags: { ...compiled.componentTags },
    files: [...compiled.files],
  };
  if (compiled.wxs) serialized.wxs = compiled.wxs;
  return serialized;
}

function serializeComponent(component: CompiledComponent): SerializedComponent {
  return {
    path: component.path,
    wxml: serializeWxml(component.wxml),
    css: component.css.css,
    styleIsolation: component.styleIsolation,
  };
}

/** Turn a bundle page back into the compiler's `CompiledWxml` shape. */
export function reviveWxml(
  serialized: SerializedWxml,
  componentTemplates: Readonly<Record<string, CompiledComponent>> = {},
): CompiledWxml {
  if (serialized.wxs !== undefined && !isWxsBundle(serialized.wxs)) {
    throw new Error(`The view bundle for "${serialized.file}" has a malformed WXS bundle.`);
  }
  const compiled: CompiledWxml = {
    file: serialized.file,
    nodes: serialized.nodes,
    templates: new Map(Object.entries(serialized.templates)),
    componentTags: { ...(serialized.componentTags ?? {}) },
    componentTemplates,
    files: serialized.files,
  };
  if (serialized.wxs !== undefined) compiled.wxs = serialized.wxs;
  return compiled;
}

/**
 * Compile every page in `app.json` and return one JSON bundle. A missing
 * `app.js`, page `.js` or page `.wxml` is a build error, because the manifest
 * requires them; a missing `app.wxss`, page `.wxss` or page `.json` is allowed,
 * exactly as in WeChat.
 */
export function buildViewBundle(
  read: (path: string) => string | null,
  options: { components?: readonly string[] } = {},
): CompileResult<BuiltViewBundle> {
  const diagnostics: Diagnostic[] = [];
  const sources = new Set<string>();

  const appText = read("app.json");
  if (appText === null) {
    return { ok: false, diagnostics: [at("app.json", "app.json is missing.")] };
  }
  sources.add("app.json");
  const parsedApp = parseJsonObject(appText, "app.json");
  if (!parsedApp.ok) return { ok: false, diagnostics: [parsedApp.diagnostic] };
  const app = parsedApp.value;

  const mainPages = app.pages;
  if (!Array.isArray(mainPages) || mainPages.length === 0) {
    return { ok: false, diagnostics: [at("app.json", "pages must be a non-empty array.")] };
  }
  const seenRoutes = new Set<string>();
  for (const route of mainPages) {
    if (typeof route !== "string" || !isSafeRoute(route) || route.includes("..")) {
      return { ok: false, diagnostics: [at("app.json", `Unsafe page route ${JSON.stringify(route)}.`)] };
    }
    if (seenRoutes.has(route)) {
      return { ok: false, diagnostics: [at("app.json", `Page route "${route}" is declared twice.`)] };
    }
    seenRoutes.add(route);
  }

  if (app.subPackages !== undefined && app.subpackages !== undefined) {
    return { ok: false, diagnostics: [at("app.json", "Use subPackages or subpackages, not both.")] };
  }
  const parsedSubPackages = parseSubPackages(app.subPackages ?? app.subpackages, mainPages as string[]);
  if (!parsedSubPackages.ok) {
    return { ok: false, diagnostics: [at("app.json", parsedSubPackages.message)] };
  }
  const subPackages = parsedSubPackages.packages;
  const routes = [...(mainPages as string[]), ...parsedSubPackages.routes];
  if (routes.length > 64) {
    return { ok: false, diagnostics: [at("app.json", "An app may declare at most 64 pages, subpackages included.")] };
  }

  if (read("app.js") === null) {
    return { ok: false, diagnostics: [at("app.js", "app.js is missing.")] };
  }
  sources.add("app.js");

  const appWxssSource = read("app.wxss");
  let appWxss: CompiledWxss = { file: "app.wxss", css: "", files: [] };
  if (appWxssSource !== null) {
    sources.add("app.wxss");
    const compiled = compileWxss(appWxssSource, "app.wxss", { loadFile: read });
    diagnostics.push(...compiled.diagnostics);
    if (!compiled.ok) return { ok: false, diagnostics };
    appWxss = compiled.value;
    for (const file of appWxss.files) sources.add(file);
  }

  const bundlePages: Record<string, ViewBundlePage> = {};
  const bundleComponents: Record<string, SerializedComponent> = {};
  for (const route of routes) {
    const owner = subPackageForRoute(subPackages, route);
    const independent = owner?.independent === true;
    const configText = read(`${route}.json`);
    let config: Record<string, unknown> = {};
    if (configText !== null) {
      sources.add(`${route}.json`);
      const parsed = parseJsonObject(configText, `${route}.json`);
      if (!parsed.ok) return { ok: false, diagnostics: [parsed.diagnostic] };
      config = parsed.value;
    }

    const wxmlSource = read(`${route}.wxml`);
    if (wxmlSource === null) {
      return { ok: false, diagnostics: [at(`${route}.wxml`, "A declared page is missing its WXML.")] };
    }
    sources.add(`${route}.wxml`);

    const registry = loadComponentRegistry({
      read,
      pageFile: `${route}.wxml`,
      ...(!independent && app.usingComponents !== undefined
        ? { appUsingComponents: app.usingComponents as Record<string, unknown> }
        : {}),
      ...(config.usingComponents !== undefined ? { pageUsingComponents: config.usingComponents as Record<string, unknown> } : {}),
    });
    diagnostics.push(...registry.diagnostics);
    if (!registry.ok) return { ok: false, diagnostics };
    for (const file of registry.value.files) sources.add(file);
    let componentCss = "";
    for (const [path, component] of Object.entries(registry.value.templates)) {
      bundleComponents[path] = serializeComponent(component);
      componentCss += component.css.css;
    }

    const wxml = compileWxml(wxmlSource, `${route}.wxml`, {
      loadFile: read,
      componentTags: registry.value.tags,
      componentTemplates: registry.value.templates,
      ...(options.components ? { components: options.components } : {}),
    });
    diagnostics.push(...wxml.diagnostics);
    if (!wxml.ok) return { ok: false, diagnostics };
    for (const file of wxml.value.files) sources.add(file);

    const pageWxssSource = read(`${route}.wxss`);
    let pageWxss: CompiledWxss = { file: `${route}.wxss`, css: "", files: [] };
    if (pageWxssSource !== null) {
      sources.add(`${route}.wxss`);
      const compiled = compileWxss(pageWxssSource, `${route}.wxss`, { loadFile: read });
      diagnostics.push(...compiled.diagnostics);
      if (!compiled.ok) return { ok: false, diagnostics };
      pageWxss = compiled.value;
      for (const file of pageWxss.files) sources.add(file);
    }

    if (read(`${route}.js`) === null) {
      return { ok: false, diagnostics: [at(`${route}.js`, "A declared page is missing its JavaScript.")] };
    }
    sources.add(`${route}.js`);

    if (independent && owner) {
      const pageFiles = new Set<string>([
        `${route}.json`,
        `${route}.wxml`,
        `${route}.wxss`,
        `${route}.js`,
      ]);
      for (const file of registry.value.files) pageFiles.add(file);
      for (const file of wxml.value.files) pageFiles.add(file);
      for (const file of pageWxss.files) pageFiles.add(file);
      for (const file of pageFiles) {
        if (!isInsidePackage(file, owner.root)) {
          return {
            ok: false,
            diagnostics: [
              at("app.json", `Independent subpackage "${owner.root}" may not use "${file}" outside its root.`),
            ],
          };
        }
      }

      const queue = [...pageFiles].filter((file) => file.endsWith(".js"));
      const scanned = new Set<string>();
      while (queue.length > 0) {
        const file = queue.shift() as string;
        if (scanned.has(file)) continue;
        scanned.add(file);
        const code = read(file);
        if (code === null) continue;
        const scan = scanRequires(code);
        if (scan.dynamic) {
          return {
            ok: false,
            diagnostics: [
              at(file, `Independent subpackage "${owner.root}" may not use a dynamic require().`),
            ],
          };
        }
        for (const request of scan.literals) {
          const target = resolveRequireTarget(file, request);
          if (target === null) {
            return {
              ok: false,
              diagnostics: [at(file, `Unsafe require("${request}") in an independent subpackage.`)],
            };
          }
          if (target.kind === "bare") {
            return {
              ok: false,
              diagnostics: [
                at(
                  file,
                  `Independent subpackage "${owner.root}" may not require "${target.name}"; npm modules and root-relative paths live outside its root.`,
                ),
              ],
            };
          }
          if (!isInsidePackage(target.path, owner.root)) {
            return {
              ok: false,
              diagnostics: [
                at(file, `Independent subpackage "${owner.root}" may not require "${target.path}" outside its root.`),
              ],
            };
          }
          if (target.path.endsWith(".js")) queue.push(target.path);
        }
      }
    }

    bundlePages[route] = {
      wxml: serializeWxml(wxml.value),
      css: `${independent ? "" : appWxss.css}${pageWxss.css}${componentCss}`,
      config,
      ...(owner
        ? {
            package: {
              root: owner.root,
              ...(owner.name !== undefined ? { name: owner.name } : {}),
              independent: owner.independent === true,
            },
          }
        : {}),
    };
  }

  const bundle: ViewBundle = {
    format: VIEW_BUNDLE_FORMAT,
    formatVersion: VIEW_BUNDLE_VERSION,
    appCss: appWxss.css,
    pages: bundlePages,
    components: bundleComponents,
    ...(subPackages.length > 0 ? { subPackages } : {}),
  };
  return {
    ok: true,
    value: { bundle, sources: [...sources].sort(), diagnostics },
    diagnostics,
  };
}

/** The package file entry for a built bundle. */
export function viewBundleFile(bundle: ViewBundle): PackageFileInput {
  return {
    path: VIEW_BUNDLE_PATH,
    bytes: Buffer.from(JSON.stringify(bundle), "utf8"),
  };
}

/**
 * Compile a source tree and sign it as one `.qxpkg`. `read` returns a file's
 * text or `null`; every path it is asked for is package-relative and safe.
 * Binary assets are supplied through `assets`, because a text reader cannot see
 * them.
 */
export function createAppPackage(
  read: (path: string) => string | null,
  options: AppPackageOptions,
): AppPackageResult {
  const built = buildViewBundle(read, {
    ...(options.components ? { components: options.components } : {}),
  });
  if (!built.ok) return failedBuild(built.diagnostics);
  return assemble(built.value, options, (path) => {
    const text = read(path);
    return text === null ? null : Buffer.from(text, "utf8");
  });
}

function failedBuild(diagnostics: Diagnostic[]): AppPackageResult {
  return {
    ok: false,
    error: miniAppError("COMPILER_DIAGNOSTIC", diagnostics[0]?.message ?? "The build failed."),
    diagnostics,
  };
}

function collectFiles(
  built: BuiltViewBundle,
  options: { assets?: readonly PackageFileInput[] },
  readBytes: (path: string) => Buffer | null,
): { ok: true; files: PackageFileInput[] } | { ok: false; result: AppPackageResult } {
  const files: PackageFileInput[] = [];
  for (const path of built.sources) {
    const bytes = readBytes(path);
    if (bytes === null) {
      return {
        ok: false,
        result: {
          ok: false,
          error: miniAppError("COMPILER_DIAGNOSTIC", `A build input disappeared: ${path}.`),
          diagnostics: [at(path, "The file disappeared during the build.")],
        },
      };
    }
    files.push({ path, bytes });
  }
  files.push(viewBundleFile(built.bundle));
  for (const asset of options.assets ?? []) {
    files.push({ path: asset.path, bytes: Buffer.from(asset.bytes) });
  }
  return { ok: true, files };
}

function assemble(
  built: BuiltViewBundle,
  options: AppPackageOptions,
  readBytes: (path: string) => Buffer | null,
): AppPackageResult {
  const collected = collectFiles(built, options, readBytes);
  if (!collected.ok) return collected.result;

  const created: PackageResult<CreatedPackage> = createPackage(collected.files, options);
  if (!created.ok) return { ok: false, error: created.error, diagnostics: built.diagnostics };
  return {
    ok: true,
    created: created.value,
    bundle: built.bundle,
    diagnostics: built.diagnostics,
  };
}

function prepare(
  built: BuiltViewBundle,
  options: AppPackageMetadataOptions,
  readBytes: (path: string) => Buffer | null,
): PreparedAppPackageResult {
  const collected = collectFiles(built, options, readBytes);
  if (!collected.ok) return collected.result;
  const prepared = preparePackage(collected.files, options);
  if (!prepared.ok) return { ok: false, error: prepared.error, diagnostics: built.diagnostics };
  return {
    ok: true,
    prepared: prepared.value,
    bundle: built.bundle,
    diagnostics: built.diagnostics,
  };
}

/**
 * Compile a source tree into an unsigned package. The caller signs
 * `prepared.canonical` and calls `finalizePackage`, which lets the signing key
 * live in a separate service (ADR 029).
 */
export function prepareAppPackage(
  read: (path: string) => string | null,
  options: AppPackageMetadataOptions,
): PreparedAppPackageResult {
  const built = buildViewBundle(read, {
    ...(options.components ? { components: options.components } : {}),
  });
  if (!built.ok) return { ok: false, error: miniAppError("COMPILER_DIAGNOSTIC", built.diagnostics[0]?.message ?? "The build failed."), diagnostics: built.diagnostics };
  return prepare(built.value, options, (path) => {
    const text = read(path);
    return text === null ? null : Buffer.from(text, "utf8");
  });
}

/** `prepareAppPackage` for a directory. */
export function prepareAppPackageFromDirectory(
  root: string,
  options: AppPackageMetadataOptions,
): PreparedAppPackageResult {
  const detected = detectSourceTarget(root);
  if (!detected.ok) return { ok: false, error: miniAppError("COMPILER_DIAGNOSTIC", detected.diagnostics[0]?.message ?? "The build failed."), diagnostics: detected.diagnostics };
  const sourceRoot = detected.root === "" ? root : join(root, detected.root);

  const input = readDirectory(sourceRoot);
  const npm = bundleNpmModules(sourceRoot, input, root);
  if (!npm.ok) return { ok: false, error: miniAppError("COMPILER_DIAGNOSTIC", npm.diagnostics[0]?.message ?? "The build failed."), diagnostics: npm.diagnostics };
  const files = npm.files;

  const read = (path: string): string | null => files.get(path)?.toString("utf8") ?? null;
  const built = buildViewBundle(read, {
    ...(options.components ? { components: options.components } : {}),
  });
  if (!built.ok) return { ok: false, error: miniAppError("COMPILER_DIAGNOSTIC", built.diagnostics[0]?.message ?? "The build failed."), diagnostics: built.diagnostics };

  const sources = new Set(built.value.sources);
  const assets: PackageFileInput[] = [];
  for (const [path, bytes] of files) {
    if (sources.has(path) || path === VIEW_BUNDLE_PATH) continue;
    assets.push({ path, bytes });
  }
  return prepare(built.value, { ...options, assets: [...(options.assets ?? []), ...assets] }, (path) => {
    const bytes = files.get(path);
    return bytes ?? null;
  });
}

/** Directories that are never part of a Mini App package. */
const SKIP_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".dart_tool",
  "build",
  "dist",
  "unpackage",
  "miniprogram_npm",
  ".hbuilderx",
  ".taro",
  ".idea",
  ".vscode",
]);

/** Tool files at the project root that are not shipped in the package. */
const SKIP_ROOT_FILES = new Set([
  "package.json",
  "project.config.json",
  "project.private.config.json",
  "tsconfig.json",
  "jsconfig.json",
  "manifest.json",
  "signature.ed25519",
]);

function readDirectory(root: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const walk = (prefix: string): void => {
    const directory = prefix === "" ? root : join(root, prefix);
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIP_DIRECTORIES.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(path);
        continue;
      }
      if (!entry.isFile()) continue;
      if (prefix === "" && SKIP_ROOT_FILES.has(entry.name)) continue;
      if (!isAllowedPackageFile(path)) continue;
      files.set(path, readFileSync(join(root, path)));
    }
  };
  walk("");
  return files;
}

/**
 * `createAppPackage` for a directory. The generated Mini Program tree is
 * detected first (native, UniApp or Taro), then npm modules are bundled under
 * `npm/`, then every allowed file is shipped: the build inputs plus images,
 * fonts and media. Paths are confined to `root`; a path that escapes it is
 * treated as absent, never read. `build/` is regenerated here, so a stale
 * bundle on disk is not shipped.
 */
export function createAppPackageFromDirectory(root: string, options: AppPackageOptions): AppPackageResult {
  const detected = detectSourceTarget(root);
  if (!detected.ok) return failedBuild(detected.diagnostics);
  const sourceRoot = detected.root === "" ? root : join(root, detected.root);

  const input = readDirectory(sourceRoot);
  const npm = bundleNpmModules(sourceRoot, input, root);
  if (!npm.ok) return failedBuild(npm.diagnostics);
  const files = npm.files;

  const read = (path: string): string | null => files.get(path)?.toString("utf8") ?? null;
  const built = buildViewBundle(read, {
    ...(options.components ? { components: options.components } : {}),
  });
  if (!built.ok) return failedBuild(built.diagnostics);

  const sources = new Set(built.value.sources);
  const assets: PackageFileInput[] = [];
  for (const [path, bytes] of files) {
    if (sources.has(path) || path === VIEW_BUNDLE_PATH) continue;
    assets.push({ path, bytes });
  }
  return assemble(built.value, { ...options, assets: [...(options.assets ?? []), ...assets] }, (path) => {
    const bytes = files.get(path);
    return bytes ?? null;
  });
}
