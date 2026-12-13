import fs from "node:fs";
import path from "node:path";

/**
 * The page/component JSON both official realms read from
 * `__wxAppCode__["<route>.json"]`.
 *
 * `WAService.js` resolves a route's custom components with
 *
 * ```js
 * (__wxAppCode__[path + ".json"] || {}).usingComponents
 * ```
 *
 * and `WAWebview.js` does the same in its lazy-loading path, so the entry has to
 * carry every component the template may use — including the ones `app.json`
 * declares globally. WeChat's own compiler spreads that map into each file
 * (`spreadUsingComponent` in the DevTools' `getPageJSON.js`). Copying the raw
 * `<route>.json` instead leaves a page whose components live in `app.json` with
 * an empty map: the service never creates those components, so `<nav-bar>` and
 * `<x-icon>` render as unknown tags — unstyled, with no data, no properties and
 * no component lifetime.
 */

/** The fields of `app.json` / page JSON that are inherited by a route. */
export interface CodeJsonDocument {
  usingComponents?: unknown;
  componentPlaceholder?: unknown;
  [key: string]: unknown;
}

function asStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

function readJsonDocument(file: string): CodeJsonDocument | null {
  if (!fs.existsSync(file)) return null;
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as CodeJsonDocument;
  } catch {
    return null;
  }
}

/** `/`-rooted, mirroring `app.json`'s project-relative component paths. */
function absoluteSpec(spec: string): string {
  if (spec.startsWith("/") || spec.startsWith("plugin://")) return spec;
  const normalized = path.posix.normalize(`/${spec.replace(/\\/g, "/").trim()}`);
  return normalized.startsWith("/") ? normalized : `/${normalized}`;
}

/** `usingComponents` values are resolved relative to the file that declares them. */
function relativeSpec(from: string, target: string): string {
  if (target.startsWith("plugin://")) return target;
  const relative = path.posix.relative(
    path.posix.dirname(from),
    target.replace(/^\//, ""),
  );
  return relative.startsWith(".") ? relative : `./${relative}`;
}

export interface ResolveCodeJsonOptions {
  /** Mini Program root (the directory that holds `app.json`). */
  appRoot: string;
  /** Route or component id, project-relative and without an extension. */
  id: string;
  /** The parsed `app.json`; its `usingComponents` are inherited. */
  app: CodeJsonDocument;
}

/**
 * The document a route publishes as `__wxAppCode__["<id>.json"]`.
 *
 * The route's own JSON wins over `app.json`, exactly like WeChat: a page first
 * gets the app-level `usingComponents` (relative paths rewritten from the
 * project root to the page), then its own entries override them.
 */
export function resolveCodeJson(
  options: ResolveCodeJsonOptions,
): CodeJsonDocument {
  const own =
    readJsonDocument(path.join(options.appRoot, `${options.id}.json`)) ?? {};
  const document: CodeJsonDocument = { ...own };

  const inherited = asStringMap(options.app.usingComponents);
  if (Object.keys(inherited).length > 0) {
    const using: Record<string, string> = {};
    for (const [name, spec] of Object.entries(inherited)) {
      using[name] =
        spec.startsWith("/") || spec.startsWith("plugin://")
          ? spec
          : relativeSpec(options.id, absoluteSpec(spec));
    }
    for (const [name, spec] of Object.entries(asStringMap(own.usingComponents))) {
      using[name] = spec;
    }
    document.usingComponents = using;
  }

  const placeholders = asStringMap(options.app.componentPlaceholder);
  if (Object.keys(placeholders).length > 0) {
    document.componentPlaceholder = {
      ...placeholders,
      ...asStringMap(own.componentPlaceholder),
    };
  }

  return document;
}
