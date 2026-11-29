/**
 * Subpackage configuration (`app.json` `subPackages`, specification section 6).
 *
 * A subpackage groups pages under a `root`. Its pages are declared relative to
 * that root, so `root: "packageA"` plus `pages: ["pages/cat"]` is the full route
 * `packageA/pages/cat`. An independent subpackage is the strictest form: it may
 * not reach files outside its own root, because WeChat can load it without the
 * main package.
 *
 * This module is the single validator for the compiler, the manifest and the
 * installer. It never reads files; it checks names and routes only.
 */

import { isSafePackagePath, isSafeRoute } from "./validate.js";

export interface SubPackage {
  /** Package-relative directory, without a leading or trailing slash. */
  root: string;
  /** Routes relative to `root`, without an extension. */
  pages: string[];
  /** Optional display name used by the tooling, not by routing. */
  name?: string;
  /** An independent package may only use files under its own root. */
  independent?: boolean;
}

export type SubPackageResult =
  | { ok: true; packages: SubPackage[]; routes: string[] }
  | { ok: false; message: string; details?: Record<string, unknown> };

/** WeChat's own limit is 20; QChat keeps a smaller ceiling for a 32 MiB package. */
export const MAX_SUBPACKAGES = 16;
/** One subpackage may not declare more pages than the whole app may. */
export const MAX_SUBPACKAGE_PAGES = 64;

/** Directories the packager reserves for its own output. */
const RESERVED_ROOTS = new Set(["build", "npm", "node_modules"]);

function bad(message: string, details?: Record<string, unknown>): SubPackageResult {
  return { ok: false, message, ...(details ? { details } : {}) };
}

/** True when `path` is `root` or lives under it. */
export function isInsidePackage(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

/**
 * Validate `subPackages`/`subpackages` from `app.json`.
 *
 * `mainPages` are the routes owned by the main package; a subpackage route may
 * not collide with one, and a route may not appear in two subpackages. A
 * manifest's `pages` is the merged table, so `parseManifest` passes `[]` here
 * and checks membership separately. The returned `routes` are the full routes
 * (`root/page`), in declaration order.
 */
export function parseSubPackages(value: unknown, mainPages: readonly string[] = []): SubPackageResult {
  if (value === undefined || value === null) return { ok: true, packages: [], routes: [] };
  if (!Array.isArray(value)) return bad("subPackages must be an array.");
  if (value.length === 0) return { ok: true, packages: [], routes: [] };
  if (value.length > MAX_SUBPACKAGES) {
    return bad(`subPackages may contain at most ${MAX_SUBPACKAGES} entries.`);
  }

  const packages: SubPackage[] = [];
  const routes: string[] = [];
  const roots = new Set<string>();
  const allRoutes = new Set(mainPages);

  for (const [index, entry] of value.entries()) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return bad(`subPackages[${index}] must be an object.`, { index });
    }
    const record = entry as Record<string, unknown>;
    if (!hasOnlyKeys(record, ["root", "pages", "name", "independent"])) {
      return bad(`subPackages[${index}] has an unknown key.`, { index });
    }

    const root = record.root;
    if (typeof root !== "string" || !isSafePackagePath(root) || root.length > 128) {
      return bad(`subPackages[${index}].root is not a safe package path.`, { index });
    }
    if (root === "app" || root.startsWith("app/")) {
      return bad(`subPackages[${index}].root may not shadow the app files.`, { index, root });
    }
    const first = root.split("/")[0];
    if (RESERVED_ROOTS.has(first)) {
      return bad(`subPackages[${index}].root uses the reserved directory "${first}".`, { index, root });
    }
    if (roots.has(root)) {
      return bad(`subPackages[${index}].root is declared twice.`, { index, root });
    }
    for (const other of roots) {
      if (root.startsWith(`${other}/`) || other.startsWith(`${root}/`)) {
        return bad("A subpackage root may not contain another subpackage root.", { root, other });
      }
    }
    roots.add(root);

    if (record.name !== undefined) {
      if (typeof record.name !== "string" || record.name.length === 0 || record.name.length > 64) {
        return bad(`subPackages[${index}].name must be 1-64 characters.`, { index });
      }
    }
    if (record.independent !== undefined && typeof record.independent !== "boolean") {
      return bad(`subPackages[${index}].independent must be a boolean.`, { index });
    }

    const pages = record.pages;
    if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_SUBPACKAGE_PAGES) {
      return bad(`subPackages[${index}].pages must contain 1-${MAX_SUBPACKAGE_PAGES} routes.`, { index });
    }
    const own: string[] = [];
    for (const page of pages) {
      if (typeof page !== "string" || !isSafeRoute(page) || page.includes("..")) {
        return bad(`subPackages[${index}] has an unsafe page route.`, { index, page });
      }
      if (own.includes(page)) {
        return bad(`subPackages[${index}] declares a page twice.`, { index, page });
      }
      const full = `${root}/${page}`;
      if (!isSafeRoute(full)) {
        return bad(`subPackages[${index}] produces an unsafe route.`, { index, page });
      }
      if (allRoutes.has(full)) {
        return bad("A subpackage route collides with another route.", { route: full });
      }
      own.push(page);
      allRoutes.add(full);
      routes.push(full);
    }

    packages.push({
      root,
      pages: own,
      ...(record.name !== undefined ? { name: record.name as string } : {}),
      ...(record.independent !== undefined ? { independent: record.independent as boolean } : {}),
    });
  }

  return { ok: true, packages, routes };
}

/** The subpackage that owns a full route, or `null` for a main-package page. */
export function subPackageForRoute(packages: readonly SubPackage[], route: string): SubPackage | null {
  for (const pkg of packages) {
    if (pkg.pages.some((page) => `${pkg.root}/${page}` === route)) return pkg;
  }
  return null;
}
