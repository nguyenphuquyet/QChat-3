import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Locations of the compiler binaries shipped inside the installed WeChat
 * DevTools. We never download or mirror these; they are taken from the local
 * install so a build always uses the exact toolchain the IDE uses.
 */
export interface WechatToolchain {
  /** Root of the installed DevTools. */
  devToolsRoot: string;
  /** Absolute path to wcc.exe (WXML -> JS). */
  wcc: string;
  /** Absolute path to wcsc.exe (WXSS -> JS). */
  wcsc: string;
}

/**
 * An extracted Base Library (`WAService.js` + `WAWebview.js`). The DevTools ship
 * it as a `.wxvpkg`; callers extract it and point us at the directory.
 */
export interface WechatBaseLibrary {
  dir: string;
  service: string;
  webview: string;
}

/** Default install root observed on this machine. Overridable per call or env. */
export const DEFAULT_DEVTOOLS_ROOT = "D:\\WX DEV TOOL\\wechat-devtools-win";

function unique(values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const normalized = path.normalize(value);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * Find `wcc.exe` / `wcsc.exe` inside a DevTools install.
 *
 * Search order: explicit argument, `QCHAT_WECHAT_DEVTOOLS`, then the default
 * install root. Returns `null` when the binaries are not present, so callers
 * (and tests) can skip cleanly instead of failing.
 */
export function findToolchain(explicitRoot?: string): WechatToolchain | null {
  const roots = unique([
    explicitRoot,
    process.env.QCHAT_WECHAT_DEVTOOLS,
    DEFAULT_DEVTOOLS_ROOT,
  ]);

  for (const root of roots) {
    const wcc = path.join(
      root,
      "tmp",
      "asar-full",
      "node_modules",
      "wcc-exec",
      "wcc.exe",
    );
    const wcsc = path.join(
      root,
      "tmp",
      "asar-full",
      "node_modules",
      "wcc-exec",
      "wcsc.exe",
    );
    if (existsSync(wcc) && existsSync(wcsc)) {
      return { devToolsRoot: root, wcc, wcsc };
    }
  }
  return null;
}

/**
 * Find an extracted Base Library.
 *
 * Search order: explicit directory, `QCHAT_WECHAT_BASE_LIBRARY`, then a
 * `vendor/wechat-base/<version>` folder shipped alongside this package (if a
 * build chose to vendor one). Returns `null` when no runtimes are present.
 */
export function findBaseLibrary(
  explicitDir?: string,
): WechatBaseLibrary | null {
  const packageRoot = fileURLToPath(new URL("..", import.meta.url));
  const candidates = unique([
    explicitDir,
    process.env.QCHAT_WECHAT_BASE_LIBRARY,
    path.join(packageRoot, "vendor", "wechat-base", "2.25.3"),
    path.join(packageRoot, "vendor", "wechat-base"),
  ]);

  for (const dir of candidates) {
    const service = path.join(dir, "WAService.js");
    const webview = path.join(dir, "WAWebview.js");
    if (existsSync(service) && existsSync(webview)) {
      return { dir, service, webview };
    }
  }
  return null;
}
