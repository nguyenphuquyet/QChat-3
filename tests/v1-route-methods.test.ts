/**
 * The `/api/v1` handlers sit behind Next route files, and Next answers a method
 * a route file does not export with an empty 405 before the router ever runs.
 * That is how `PUT /api/v1/projects/:id/source` was unreachable on production
 * while every unit test passed: the tests call the router directly, so nothing
 * exercised the file that Next actually loads (found 2026-11-30).
 *
 * This reads the module sources, collects every method the `/api/v1` route
 * table declares, and asserts that the public route file, the Developer Center
 * proxy and the admin proxy each export it. Adding a route with a new method
 * without exporting it fails here instead of at runtime.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const modules = join(process.cwd(), "apps", "server", "src", "modules", "v1");

const routeFiles: Record<string, string> = {
  public: join(process.cwd(), "apps", "server", "app", "api", "[...path]", "route.ts"),
  developer: join(
    process.cwd(),
    "apps",
    "server",
    "app",
    "api",
    "developer",
    "v1",
    "[...path]",
    "route.ts",
  ),
  admin: join(
    process.cwd(),
    "apps",
    "server",
    "app",
    "api",
    "admin",
    "v1",
    "[...path]",
    "route.ts",
  ),
};

/** Every `method: "X"` in the `/api/v1` route modules. */
function declaredMethods(): string[] {
  const found = new Set<string>();
  for (const entry of readdirSync(modules, { recursive: true })) {
    const file = String(entry);
    if (!file.endsWith(".ts")) continue;
    const text = readFileSync(join(modules, file), "utf8");
    for (const match of text.matchAll(/method:\s*"([A-Z]+)"/g))
      if (match[1]) found.add(match[1]);
  }
  return [...found].sort();
}

const methods = declaredMethods();

test("the v1 route table declares the methods this guard knows", () => {
  assert.ok(methods.length >= 4, `found only ${methods.length} methods`);
  assert.ok(
    methods.includes("PUT"),
    "the project source upload is a PUT route; if it moved, update this guard",
  );
});

test("every declared method is exported by each Next route file", () => {
  for (const [surface, file] of Object.entries(routeFiles)) {
    const text = readFileSync(file, "utf8");
    for (const method of methods)
      assert.match(
        text,
        new RegExp(`export (?:const|async function|function) ${method}\\b`),
        `${surface} route (${file}) does not export ${method}`,
      );
  }
});

test("the CORS allow-methods header covers every declared method", () => {
  const text = readFileSync(routeFiles.public, "utf8");
  const header =
    /"Access-Control-Allow-Methods",\s*"([^"]+)"/.exec(text)?.[1] ?? "";
  const allowed = header.split(",").map((value) => value.trim());
  for (const method of methods)
    assert.ok(
      allowed.includes(method),
      `the browser preflight does not allow ${method}: "${header}"`,
    );
  assert.ok(allowed.includes("OPTIONS"));
});
