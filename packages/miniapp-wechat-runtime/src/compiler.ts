import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { WechatToolchain } from "./toolchain.js";

/**
 * Compile a Mini Program with the *installed* WeChat DevTools binaries.
 *
 * - WXML: `wcc.exe -d --split <sep> [-ds] -cc <config> ./<file>.wxml ... ./<file>.wxs -gn $gwx`
 * - WXSS: `wcsc.exe -db -pc <n> <route>.wxss ...`
 *
 * The argument shapes mirror the DevTools sources
 * (`services/compilewxml/node/compileUtils.js` and
 * `services/compilewxss/node/compileUtils.js`). WXML paths are `./`-prefixed
 * because `wcc` keys `__WXML_GLOBAL__.entrys` by the literal argument and the
 * page-init snippet calls `$gwx("./<route>.wxml")`. WXSS paths are *not*
 * prefixed because `wcsc` keys page output by the literal argument and the
 * page-init snippet assigns `__wxAppCode__["<route>.wxss"]`.
 */

export interface CompileAppOptions {
  toolchain: WechatToolchain;
  /** Mini Program root (contains app.json, app.js, pages/...). */
  appRoot: string;
  /** Routes to compile. Defaults to the pages declared in app.json. */
  routes?: string[];
  /** Directory for emitted artifacts. Defaults to appRoot. */
  outDir?: string;
  /** App stylesheet path relative to appRoot. Defaults to `app.wxss`. */
  appWxss?: string;
  /** Separator passed to `wcc --split`. Defaults to a timestamped marker. */
  split?: string;
}

export interface CompiledWxml {
  file: string;
  bytes: number;
  args: string[];
  /** Entry keys embedded in `$gwx`, in `./`-prefixed form. */
  entries: string[];
  /** `.wxs` files passed to `wcc`, in `./`-prefixed form. */
  wxsEntries: string[];
  /** Component map passed to `wcc -cc`. */
  config: string;
}

export interface CompiledWxss {
  commFile: string;
  appWxssFile: string | null;
  /** Per-route/per-component artifact file. */
  pageFiles: Record<string, string>;
  stdoutBytes: number;
  version: string;
  /** Files whose source `.wxss` had a UTF-8 BOM stripped before compiling. */
  bomStripped: string[];
  args: string[];
}

export interface CompiledApp {
  /** Page routes (never components). */
  routes: string[];
  /** Local custom components discovered through `usingComponents`. */
  components: string[];
  /** `.wxs` modules referenced by pages/components. */
  wxs: string[];
  outDir: string;
  wxml: CompiledWxml;
  wxss: CompiledWxss | null;
}

/** Files discovered in a Mini Program project. */
export interface ProjectScan {
  routes: string[];
  components: string[];
  wxs: string[];
}

/** Undo the JS string-literal escaping `wcsc` applies to its emitted source. */
export function unescapeWxssLiteral(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === "n") {
      out += "\n";
      i++;
    } else if (next === "r") {
      out += "\r";
      i++;
    } else if (next === "\\") {
      out += "\\";
      i++;
    } else if (
      next === "x" &&
      /^[0-9a-fA-F]{2}$/.test(raw.slice(i + 2, i + 4))
    ) {
      out += String.fromCharCode(parseInt(raw.slice(i + 2, i + 4), 16));
      i += 3;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Parse `wcsc` stdout. The format is a flat `key=value` stream:
 *
 *   version=...=comm=<js>=<route>.wxss=<js>=./app.wxss=<js>=
 *
 * Values are escaped such that literal `=` becomes `\x3d`, so splitting on `=`
 * is safe (this matches DevTools' own `t.split("=")`).
 */
export function parseWcscOutput(stdout: string): Record<string, string> {
  const parts = stdout.split("=");
  const pairs: Record<string, string> = {};
  for (let i = 0; i + 1 < parts.length && parts[i + 1]; i += 2) {
    pairs[parts[i]!] = parts[i + 1]!;
  }
  return pairs;
}

interface AppJson {
  pages?: string[];
  usingComponents?: unknown;
  componentGenerics?: unknown;
  subPackages?: Array<{ root?: string; pages?: string[] }>;
  subpackages?: Array<{ root?: string; pages?: string[] }>;
  tabBar?: unknown;
}

function readJsonFile(file: string): Record<string, unknown> | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function asStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

/**
 * Copy `app.json.tabBar` into `__wxConfig` with the page paths in the form the
 * view runtime compares against.
 *
 * `WAWebview.js` decides whether a page belongs to the tab bar with
 * `tabBar.list.map(item => item.pagePath).indexOf(route + ".html")`. DevTools
 * appends `.html` while compiling the config; a source `pages/home/index` would
 * never match, so the runtime would destroy the custom tab bar on every page.
 */
export function normalizeTabBar(
  tabBar: unknown,
): Record<string, unknown> | null {
  if (!tabBar || typeof tabBar !== "object" || Array.isArray(tabBar)) {
    return null;
  }
  const config = { ...(tabBar as Record<string, unknown>) };
  if (Array.isArray(config.list)) {
    config.list = config.list.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      const entry = { ...(item as Record<string, unknown>) };
      if (typeof entry.pagePath === "string") {
        entry.pagePath = `${entry.pagePath.replace(/\.html$/i, "")}.html`;
      }
      return entry;
    });
  }
  return config;
}

/** Read page routes from app.json, including subpackages. */
export function readAppRoutes(appRoot: string): string[] {
  const appJsonPath = path.join(appRoot, "app.json");
  const raw = fs.readFileSync(appJsonPath, "utf8");
  const json = JSON.parse(raw) as AppJson;

  const routes = [...(json.pages ?? [])];
  for (const sub of json.subPackages ?? json.subpackages ?? []) {
    const root = (sub.root ?? "").replace(/\/$/, "");
    for (const page of sub.pages ?? []) {
      routes.push(root ? `${root}/${page}` : page);
    }
  }
  return routes.map((route) => route.replace(/^\.?\//, ""));
}

function normalizeProjectPath(file: string): string {
  return path.posix
    .normalize(file.replace(/\\/g, "/"))
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
}

/** Resolve a component/stylesheet path the way the compiler does. */
function resolveProjectPath(fromFile: string, spec: string): string {
  const clean = spec.replace(/\\/g, "/").trim();
  if (clean.startsWith("/")) return normalizeProjectPath(clean);
  return normalizeProjectPath(
    path.posix.join(path.posix.dirname(fromFile), clean),
  );
}

function stripSourceExtension(file: string): string {
  return file.replace(/\.(?:wxml|wxss|js|json)$/i, "");
}

function addWxs(
  appRoot: string,
  spec: string,
  wxs: string[],
  seen: Set<string>,
): void {
  let id = stripSourceExtension(normalizeProjectPath(spec));
  if (!id) return;
  if (!/\.wxs$/i.test(id)) id += ".wxs";
  id = id.replace(/\.wxs$/i, "");
  if (!id || seen.has(id)) return;
  if (!fs.existsSync(path.join(appRoot, `${id}.wxs`))) return;
  seen.add(id);
  wxs.push(id);
}

/**
 * Discover local custom components and `.wxs` modules.
 *
 * Components are followed through every `usingComponents` map (app-level plus
 * each page/component), exactly like the DevTools' `getCustomComponentsConfig`.
 * WXS modules are found from `<wxs src="...">` attributes and from transitive
 * `require("./x.wxs")` calls.
 */
export function scanProject(
  appRoot: string,
  routes?: string[],
): ProjectScan {
  const resolvedRoot = path.resolve(appRoot);
  const resolvedRoutes = (routes ?? readAppRoutes(resolvedRoot)).map((r) =>
    r.replace(/^\.?\//, ""),
  );

  const components: string[] = [];
  const componentSet = new Set<string>();
  const wxs: string[] = [];
  const wxsSet = new Set<string>();

  const appJson =
    readJsonFile(path.join(resolvedRoot, "app.json")) ?? ({} as AppJson);
  const queue: Array<{ file: string; json: Record<string, unknown> }> = [
    { file: "app.json", json: appJson as Record<string, unknown> },
  ];
  for (const route of resolvedRoutes) {
    queue.push({
      file: `${route}.json`,
      json:
        readJsonFile(path.join(resolvedRoot, `${route}.json`)) ?? {},
    });
  }

  // A `tabBar.custom: true` app renders `custom-tab-bar/index` by convention
  // instead of the native tab bar. It is not referenced from any
  // `usingComponents` map, so the DevTools package walk has to add it
  // explicitly; otherwise neither its markup nor its stylesheet reaches the
  // bundle and the tab bar is missing on the device.
  const tabBar = appJson.tabBar;
  if (
    tabBar &&
    typeof tabBar === "object" &&
    !Array.isArray(tabBar) &&
    (tabBar as Record<string, unknown>).custom === true
  ) {
    const id = "custom-tab-bar/index";
    if (
      fs.existsSync(path.join(resolvedRoot, `${id}.wxml`)) &&
      !componentSet.has(id)
    ) {
      componentSet.add(id);
      components.push(id);
      queue.push({
        file: `${id}.json`,
        json: readJsonFile(path.join(resolvedRoot, `${id}.json`)) ?? {},
      });
    }
  }

  while (queue.length > 0) {
    const { file, json } = queue.shift()!;
    for (const spec of Object.values(asStringMap(json.usingComponents))) {
      if (!spec || spec.startsWith("plugin://") || spec.startsWith("plugin-private://")) {
        continue;
      }
      const id = stripSourceExtension(
        resolveProjectPath(file, spec),
      );
      if (!id || componentSet.has(id)) continue;
      if (!fs.existsSync(path.join(resolvedRoot, `${id}.wxml`))) continue;
      componentSet.add(id);
      components.push(id);
      queue.push({
        file: `${id}.json`,
        json: readJsonFile(path.join(resolvedRoot, `${id}.json`)) ?? {},
      });
    }
  }

  const wxmlFiles = [...resolvedRoutes, ...components];
  for (const id of wxmlFiles) {
    const wxmlFile = path.join(resolvedRoot, `${id}.wxml`);
    if (!fs.existsSync(wxmlFile)) continue;
    const source = fs.readFileSync(wxmlFile, "utf8");
    const pattern = /<wxs\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      const spec = (match[1] ?? match[2] ?? "").trim();
      if (!spec) continue;
      addWxs(
        resolvedRoot,
        resolveProjectPath(`${id}.wxml`, spec),
        wxs,
        wxsSet,
      );
    }
  }

  // WXS modules may require other WXS modules.
  for (let index = 0; index < wxs.length; index++) {
    const id = wxs[index]!;
    const wxsFile = path.join(resolvedRoot, `${id}.wxs`);
    if (!fs.existsSync(wxsFile)) continue;
    const source = fs.readFileSync(wxsFile, "utf8");
    const pattern =
      /require\s*\(\s*(?:"([^"]+\.wxs)"|'([^']+\.wxs)')\s*\)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      const spec = match[1] ?? match[2] ?? "";
      if (!spec) continue;
      addWxs(
        resolvedRoot,
        resolveProjectPath(`${id}.wxs`, spec),
        wxs,
        wxsSet,
      );
    }
  }

  return { routes: resolvedRoutes, components, wxs };
}

/**
 * Build the `wcc -cc` component map:
 *
 *   <fileCount><sep>./<file>.wxml<sep><tagCount><sep><tag>...
 *
 * Mirrors DevTools' `getWxmlCompileConfig`.
 */
export function buildWxmlComponentConfig(
  appRoot: string,
  files: string[],
  split: string,
): string {
  const entries: Array<{ file: string; keys: string[] }> = [];
  for (const file of files) {
    const json =
      readJsonFile(path.join(appRoot, `${file}.json`)) ?? {};
    const tags = {
      ...asStringMap(json.usingComponents),
      ...asStringMap(json.componentGenerics),
    };
    const keys = Object.keys(tags);
    if (keys.length === 0) continue;
    entries.push({ file, keys });
  }

  const parts: string[] = [String(entries.length)];
  for (const entry of entries) {
    parts.push(`./${entry.file}.wxml`, String(entry.keys.length), ...entry.keys);
  }
  return parts.join(split);
}

function run(binary: string, args: string[], cwd: string): Buffer {
  const result = spawnSync(binary, args, {
    cwd,
    encoding: "buffer",
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = result.stderr ? result.stderr.toString("utf8") : "";
    throw new Error(
      `${path.basename(binary)} exited with ${result.status}: ${stderr.trim() || "(no stderr)"}`,
    );
  }
  return result.stdout;
}

/** Strip a UTF-8 BOM in place. `wcsc` rejects it (`unexpected \uFEFF at pos 1`). */
function stripBom(file: string): boolean {
  const buffer = fs.readFileSync(file);
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    fs.writeFileSync(file, buffer.subarray(3));
    return true;
  }
  return false;
}

/**
 * Compile every WXML/WXS file in one `wcc` call (so a single `$gwx` knows all
 * entries) and every WXSS file in one `wcsc` call (so `comm` is shared).
 */
export function compileApp(options: CompileAppOptions): CompiledApp {
  const appRoot = path.resolve(options.appRoot);
  const outDir = path.resolve(options.outDir ?? appRoot);
  fs.mkdirSync(outDir, { recursive: true });

  const scan = scanProject(appRoot, options.routes);
  const routes = scan.routes;
  if (routes.length === 0) throw new Error(`no pages declared for ${appRoot}`);

  const routeWxml = routes.filter((route) =>
    fs.existsSync(path.join(appRoot, `${route}.wxml`)),
  );
  if (routeWxml.length === 0) {
    throw new Error(
      `none of the declared pages have a .wxml source under ${appRoot}`,
    );
  }

  const allFiles = [...routes, ...scan.components];
  const wxmlFiles = allFiles.filter((file) =>
    fs.existsSync(path.join(appRoot, `${file}.wxml`)),
  );

  const split = options.split ?? `>_<${Date.now() % 10_000}`;
  const config = buildWxmlComponentConfig(appRoot, allFiles, split);
  const wxsEntries = scan.wxs.map((file) => `./${file}.wxs`);

  const wxmlArgs = [
    ...(wxsEntries.length > 0 ? ["-ds"] : []),
    "-d",
    "--split",
    split,
    "-cc",
    config,
    ...wxmlFiles.map((file) => `./${file}.wxml`),
    ...wxsEntries,
    "-gn",
    "$gwx",
  ];
  const wxmlOut = run(options.toolchain.wcc, wxmlArgs, appRoot).toString(
    "utf8",
  );
  const wxmlFile = path.join(outDir, "app.wxml.js");
  fs.writeFileSync(wxmlFile, wxmlOut);

  const wxml: CompiledWxml = {
    file: wxmlFile,
    bytes: Buffer.byteLength(wxmlOut, "utf8"),
    args: wxmlArgs,
    entries: wxmlFiles.map((file) => `./${file}.wxml`),
    wxsEntries,
    config,
  };

  const wxssFiles = allFiles.filter((file) =>
    fs.existsSync(path.join(appRoot, `${file}.wxss`)),
  );
  const appWxssRel = (options.appWxss ?? "app.wxss")
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "");
  const appWxssEntry = `./${appWxssRel}`;
  const hasAppWxss = fs.existsSync(path.join(appRoot, appWxssRel));

  let wxss: CompiledWxss | null = null;
  if (wxssFiles.length > 0 || hasAppWxss) {
    const bomStripped: string[] = [];
    for (const file of wxssFiles) {
      if (stripBom(path.join(appRoot, `${file}.wxss`))) bomStripped.push(file);
    }
    if (hasAppWxss && stripBom(path.join(appRoot, appWxssRel))) {
      bomStripped.push(appWxssRel);
    }

    // Mirror the DevTools build (`getWxssCompileConfig` +
    // `compileUseWCSC`): page stylesheets first, then component stylesheets,
    // then `app.wxss` as the last *import*. `wcsc` appends the imported
    // `app.wxss` to `comm`, which invokes it eagerly, so the global sheet is
    // applied by `wxss.comm.js` in every page frame. Passing `app.wxss` as a
    // root instead emits a separate, never-invoked `app.wxss` key.
    //
    // `-pc` must equal the number of root stylesheets: files beyond it are
    // treated as imports and get no key.
    const rootWxss = wxssFiles.map((file) => `./${file}.wxss`);
    const pageCount =
      rootWxss.length > 0 ? rootWxss.length : hasAppWxss ? 1 : 0;
    const wxssArgs = [
      "-db",
      "-pc",
      String(pageCount),
      ...rootWxss,
      ...(hasAppWxss ? [appWxssEntry] : []),
    ];
    const stdout = run(options.toolchain.wcsc, wxssArgs, appRoot).toString(
      "utf8",
    );
    const pairs = parseWcscOutput(stdout);

    const commFile = path.join(outDir, "wxss.comm.js");
    fs.writeFileSync(commFile, unescapeWxssLiteral(pairs.comm ?? ""));

    const pageFiles: Record<string, string> = {};
    for (const file of wxssFiles) {
      const key = `${file}.wxss`;
      // `wcsc` keys output by the literal argument, which is `./`-prefixed.
      const code = unescapeWxssLiteral(
        pairs[`./${key}`] ?? pairs[key] ?? "",
      );
      if (!code) continue;
      const artifact = path.join(outDir, `${file}.wxss.js`);
      fs.mkdirSync(path.dirname(artifact), { recursive: true });
      fs.writeFileSync(
        artifact,
        `// generated by @qchat/miniapp-wechat-runtime from the official wcsc.exe\n` +
          `window.__wxAppCode__ = window.__wxAppCode__ || {};\n` +
          `__wxAppCode__[${JSON.stringify(key)}] = (\n${code}\n);\n`,
      );
      pageFiles[file] = artifact;
    }

    let appWxssFile: string | null = null;
    if (hasAppWxss) {
      // An imported `app.wxss` lives under `./app.wxss`; a root one (only when
      // the app has no page/component stylesheet) lives under `app.wxss` and
      // `./app.wxss` is the empty placeholder the DevTools always emit.
      const appIsRoot = Boolean(pairs[appWxssRel]);
      const code = unescapeWxssLiteral(
        pairs[appWxssRel] ?? pairs[`./${appWxssRel}`] ?? "",
      );
      if (code) {
        appWxssFile = path.join(outDir, "app.wxss.js");
        fs.writeFileSync(
          appWxssFile,
          `// generated by @qchat/miniapp-wechat-runtime from the official wcsc.exe\n` +
            `window.__wxAppCode__ = window.__wxAppCode__ || {};\n` +
            `__wxAppCode__[${JSON.stringify(appWxssRel)}] = (\n${code}\n);\n` +
            // Imported app styles are already invoked by `wxss.comm.js`; only
            // the root form needs an explicit call, or global styles would be
            // registered but never applied.
            (appIsRoot
              ? `__wxAppCode__[${JSON.stringify(appWxssRel)}]();\n`
              : ""),
        );
      }
    }

    wxss = {
      commFile,
      appWxssFile,
      pageFiles,
      stdoutBytes: Buffer.byteLength(stdout, "utf8"),
      version: pairs.version ?? "unknown",
      bomStripped,
      args: wxssArgs,
    };
  }

  return {
    routes,
    components: scan.components,
    wxs: scan.wxs,
    outDir,
    wxml,
    wxss,
  };
}
