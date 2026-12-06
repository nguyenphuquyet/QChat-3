import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { WechatToolchain } from "./toolchain.js";

/**
 * Compile a Mini Program with the *installed* WeChat DevTools binaries.
 *
 * - WXML: `wcc.exe -d --split <sep> -cc {} ./<route>.wxml ... -gn $gwx`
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
}

export interface CompiledWxss {
  commFile: string;
  appWxssFile: string | null;
  /** Per-route artifact file. */
  pageFiles: Record<string, string>;
  stdoutBytes: number;
  version: string;
  /** Routes whose source `.wxss` had a UTF-8 BOM stripped before compiling. */
  bomStripped: string[];
  args: string[];
}

export interface CompiledApp {
  routes: string[];
  outDir: string;
  wxml: CompiledWxml;
  wxss: CompiledWxss | null;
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

/** Read page routes from app.json, including subpackages. */
export function readAppRoutes(appRoot: string): string[] {
  const appJsonPath = path.join(appRoot, "app.json");
  const raw = fs.readFileSync(appJsonPath, "utf8");
  const json = JSON.parse(raw) as {
    pages?: string[];
    subPackages?: Array<{ root?: string; pages?: string[] }>;
    subpackages?: Array<{ root?: string; pages?: string[] }>;
  };

  const routes = [...(json.pages ?? [])];
  for (const sub of json.subPackages ?? json.subpackages ?? []) {
    const root = (sub.root ?? "").replace(/\/$/, "");
    for (const page of sub.pages ?? []) {
      routes.push(root ? `${root}/${page}` : page);
    }
  }
  return routes;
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
 * Compile every WXML file in one `wcc` call (so a single `$gwx` knows all
 * entries) and every WXSS file in one `wcsc` call (so `comm` is shared).
 */
export function compileApp(options: CompileAppOptions): CompiledApp {
  const appRoot = path.resolve(options.appRoot);
  const outDir = path.resolve(options.outDir ?? appRoot);
  fs.mkdirSync(outDir, { recursive: true });

  const routes = (options.routes ?? readAppRoutes(appRoot)).map((r) =>
    r.replace(/^\.?\//, ""),
  );
  if (routes.length === 0) throw new Error(`no pages declared for ${appRoot}`);

  const wxmlRoutes = routes.filter((route) =>
    fs.existsSync(path.join(appRoot, `${route}.wxml`)),
  );
  if (wxmlRoutes.length === 0) {
    throw new Error(
      `none of the declared pages have a .wxml source under ${appRoot}`,
    );
  }

  const split = options.split ?? `>_<${Date.now() % 10_000}`;
  const wxmlArgs = [
    "-d",
    "--split",
    split,
    "-cc",
    "{}",
    ...wxmlRoutes.map((route) => `./${route}.wxml`),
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
    entries: wxmlRoutes.map((route) => `./${route}.wxml`),
  };

  const wxssRoutes = routes.filter((route) =>
    fs.existsSync(path.join(appRoot, `${route}.wxss`)),
  );
  const appWxssRel = options.appWxss ?? "app.wxss";
  const hasAppWxss = fs.existsSync(path.join(appRoot, appWxssRel));

  let wxss: CompiledWxss | null = null;
  if (wxssRoutes.length > 0) {
    const bomStripped: string[] = [];
    for (const route of wxssRoutes) {
      if (stripBom(path.join(appRoot, `${route}.wxss`)))
        bomStripped.push(route);
    }

    const wxssArgs = [
      "-db",
      "-pc",
      String(wxssRoutes.length),
      ...wxssRoutes.map((route) => `${route}.wxss`),
    ];
    const stdout = run(options.toolchain.wcsc, wxssArgs, appRoot).toString(
      "utf8",
    );
    const pairs = parseWcscOutput(stdout);

    const commFile = path.join(outDir, "wxss.comm.js");
    fs.writeFileSync(commFile, unescapeWxssLiteral(pairs.comm ?? ""));

    const pageFiles: Record<string, string> = {};
    for (const route of wxssRoutes) {
      const key = `${route}.wxss`;
      const code = unescapeWxssLiteral(pairs[key] ?? "");
      if (!code) continue;
      const file = path.join(outDir, `${route}.wxss.js`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        `// generated by @qchat/miniapp-wechat-runtime from the official wcsc.exe\n` +
          `window.__wxAppCode__ = window.__wxAppCode__ || {};\n` +
          `__wxAppCode__[${JSON.stringify(key)}] = (\n${code}\n);\n`,
      );
      pageFiles[route] = file;
    }

    let appWxssFile: string | null = null;
    if (hasAppWxss && pairs["./app.wxss"]) {
      appWxssFile = path.join(outDir, "app.wxss.js");
      fs.writeFileSync(appWxssFile, unescapeWxssLiteral(pairs["./app.wxss"]!));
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

  return { routes, outDir, wxml, wxss };
}
