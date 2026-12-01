import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_SUBPACKAGES,
  isInsidePackage,
  parseManifest,
  parseSubPackages,
  subPackageForRoute,
} from "../src/index.js";

const sha = "a".repeat(64);

function manifest(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    format: "qxpkg",
    formatVersion: 1,
    appId: "qchat.shop",
    version: "1.0.0",
    name: "Shop",
    minRuntimeVersion: "0.1.0",
    entry: "pages/index/index",
    pages: ["pages/index/index", "packageA/pages/cat"],
    permissions: ["storage"],
    qxColorScheme: "light",
    files: [
      { path: "app.js", sha256: sha, bytes: 10 },
      { path: "app.json", sha256: sha, bytes: 10 },
      { path: "build/view.json", sha256: sha, bytes: 10 },
      { path: "pages/index/index.js", sha256: sha, bytes: 10 },
      { path: "pages/index/index.wxml", sha256: sha, bytes: 10 },
      { path: "packageA/pages/cat.js", sha256: sha, bytes: 10 },
      { path: "packageA/pages/cat.wxml", sha256: sha, bytes: 10 },
    ],
    ...overrides,
  };
}

test("subpackages: absent means a main-package-only app", () => {
  const result = parseSubPackages(undefined, ["pages/index/index"]);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.packages, []);
    assert.deepEqual(result.routes, []);
  }
});

test("subpackages: roots and full routes are validated", () => {
  const result = parseSubPackages(
    [
      { root: "packageA", pages: ["pages/cat", "pages/dog"] },
      {
        root: "packageB",
        pages: ["pages/home"],
        independent: true,
        name: "Shop B",
      },
    ],
    ["pages/index/index"],
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.routes, [
    "packageA/pages/cat",
    "packageA/pages/dog",
    "packageB/pages/home",
  ]);
  assert.deepEqual(result.packages[1], {
    root: "packageB",
    pages: ["pages/home"],
    name: "Shop B",
    independent: true,
  });
});

test("subpackages: a route may not collide with a main page", () => {
  const withMain = parseSubPackages(
    [{ root: "packageA", pages: ["pages/index/index"] }],
    ["packageA/pages/index/index"],
  );
  assert.equal(withMain.ok, false);
  if (!withMain.ok) assert.match(withMain.message, /collides/);
});

test("subpackages: roots may not nest, repeat or use a reserved directory", () => {
  for (const packages of [
    [
      { root: "packageA", pages: ["pages/a"] },
      { root: "packageA", pages: ["pages/b"] },
    ],
    [
      { root: "packageA", pages: ["pages/a"] },
      { root: "packageA/sub", pages: ["pages/b"] },
    ],
    [{ root: "npm/packageA", pages: ["pages/a"] }],
    [{ root: "node_modules/pkg", pages: ["pages/a"] }],
    [{ root: "build/pkg", pages: ["pages/a"] }],
    [{ root: "app/pkg", pages: ["pages/a"] }],
  ]) {
    const result = parseSubPackages(packages, []);
    assert.equal(result.ok, false, JSON.stringify(packages));
  }
});

test("subpackages: unsafe routes, duplicates and the entry page are rejected", () => {
  assert.equal(
    parseSubPackages([{ root: "packageA", pages: ["../escape"] }], []).ok,
    false,
  );
  assert.equal(
    parseSubPackages([{ root: "packageA", pages: ["pages/a", "pages/a"] }], [])
      .ok,
    false,
  );
  assert.equal(
    parseSubPackages([{ root: "packageA", pages: [] }], []).ok,
    false,
  );
  assert.equal(
    parseSubPackages(
      Array.from({ length: MAX_SUBPACKAGES + 1 }, (_, index) => ({
        root: `package${index}`,
        pages: ["pages/a"],
      })),
      [],
    ).ok,
    false,
  );
});

test("subpackages: an unknown key or a non-boolean independent is rejected", () => {
  assert.equal(
    parseSubPackages(
      [{ root: "packageA", pages: ["pages/a"], extra: true }],
      [],
    ).ok,
    false,
  );
  assert.equal(
    parseSubPackages(
      [{ root: "packageA", pages: ["pages/a"], independent: "yes" }],
      [],
    ).ok,
    false,
  );
});

test("isInsidePackage and subPackageForRoute map files to an owner", () => {
  assert.equal(isInsidePackage("packageA/pages/cat.js", "packageA"), true);
  assert.equal(isInsidePackage("packageA", "packageA"), true);
  assert.equal(isInsidePackage("packageAB/pages/cat.js", "packageA"), false);
  assert.equal(isInsidePackage("pages/index/index.js", "packageA"), false);

  const result = parseSubPackages(
    [{ root: "packageA", pages: ["pages/cat"] }],
    [],
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(
    subPackageForRoute(result.packages, "packageA/pages/cat")?.root,
    "packageA",
  );
  assert.equal(subPackageForRoute(result.packages, "pages/index/index"), null);
});

test("a manifest carries subpackages and keeps entry in the main package", () => {
  const valid = parseManifest(
    manifest({ subPackages: [{ root: "packageA", pages: ["pages/cat"] }] }),
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(valid.manifest.subPackages, [
      { root: "packageA", pages: ["pages/cat"] },
    ]);
  }

  const missingRoute = parseManifest(
    manifest({ subPackages: [{ root: "packageB", pages: ["pages/cat"] }] }),
  );
  assert.equal(missingRoute.ok, false);

  const entryInPackage = parseManifest(
    manifest({
      entry: "packageA/pages/cat",
      subPackages: [{ root: "packageA", pages: ["pages/cat"] }],
    }),
  );
  assert.equal(entryInPackage.ok, false);
  if (!entryInPackage.ok)
    assert.match(entryInPackage.error.message ?? "", /main-package/);
});

test("a manifest without subpackages stays byte-identical", () => {
  const parsed = parseManifest(manifest());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal("subPackages" in parsed.manifest, false);
});
