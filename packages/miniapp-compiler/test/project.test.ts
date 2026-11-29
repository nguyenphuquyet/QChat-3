import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ENTRY_ROUTE,
  MINIAPP_PROJECT_FILES,
  buildViewBundle,
  declareRoute,
  pageScaffold,
  projectReader,
  projectRoutes,
  scaffoldProject,
  type ProjectFile,
  type ProjectResult,
} from "../src/index.js";

function unwrap<T>(result: ProjectResult<T>): T {
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

function compiled(result: ReturnType<typeof buildViewBundle>) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

function filesOf(result: ProjectResult<ProjectFile[]>): ProjectFile[] {
  return unwrap(result);
}

test("the scaffold is the compiler's project layout", () => {
  const files = filesOf(
    scaffoldProject({ name: "Cafe", appId: "com.example.cafe" }),
  );
  assert.deepEqual(
    files.map((file) => file.path),
    [...MINIAPP_PROJECT_FILES],
  );
  const appJson = JSON.parse(files.find((file) => file.path === "app.json")!.content);
  assert.deepEqual(appJson.pages, [ENTRY_ROUTE]);
  assert.equal(appJson.qxColorScheme, "light");
  assert.equal(appJson.window.navigationBarTitleText, "Cafe");
});

test("the scaffold compiles to a view bundle", () => {
  const files = filesOf(
    scaffoldProject({
      name: "Cafe",
      appId: "com.example.cafe",
      scheme: "auto",
    }),
  );
  const built = compiled(buildViewBundle(projectReader(files)));
  assert.deepEqual(Object.keys(built.bundle.pages), [ENTRY_ROUTE]);
  const page = built.bundle.pages[ENTRY_ROUTE]!;
  assert.match(page.css, /calc\(32 \* var\(--qchat-rpx/);
  assert.deepEqual(built.bundle.subPackages ?? [], []);
});

test("the scaffold rejects an invalid name, app id or scheme", () => {
  assert.equal(
    scaffoldProject({ name: "  ", appId: "com.example.cafe" }).ok,
    false,
  );
  assert.equal(
    scaffoldProject({ name: "Cafe", appId: "Cafe App" }).ok,
    false,
  );
  assert.equal(
    scaffoldProject({
      name: "Cafe",
      appId: "com.example.cafe",
      scheme: "sepia" as never,
    }).ok,
    false,
  );
});

test("a new page is four files and one app.json patch", () => {
  const scaffold = filesOf(
    scaffoldProject({ name: "Cafe", appId: "com.example.cafe" }),
  );
  const page = unwrap(pageScaffold("pages/about/about", "About"));
  assert.deepEqual(
    page.files.map((file) => file.path),
    [
      "pages/about/about.wxml",
      "pages/about/about.wxss",
      "pages/about/about.js",
      "pages/about/about.json",
    ],
  );

  const appJson = scaffold.find((file) => file.path === "app.json")!.content;
  const patched = unwrap(declareRoute(appJson, page.route));
  assert.equal(patched.added, true);

  const merged = [
    ...scaffold.filter((file) => file.path !== "app.json"),
    { path: "app.json", content: patched.text },
    ...page.files,
  ];
  const built = compiled(buildViewBundle(projectReader(merged)));
  assert.deepEqual(Object.keys(built.bundle.pages), [
    ENTRY_ROUTE,
    "pages/about/about",
  ]);
  assert.deepEqual(projectRoutes(patched.text), {
    ok: true,
    value: [ENTRY_ROUTE, "pages/about/about"],
  });
});

test("declaring the same route twice is a no-op", () => {
  const scaffold = filesOf(
    scaffoldProject({ name: "Cafe", appId: "com.example.cafe" }),
  );
  const appJson = scaffold.find((file) => file.path === "app.json")!.content;
  const once = unwrap(declareRoute(appJson, "pages/about/about"));
  const twice = unwrap(declareRoute(once.text, "pages/about/about"));
  assert.equal(twice.added, false);
  assert.equal(twice.text, once.text);
});

test("declareRoute keeps unrelated app.json keys", () => {
  const before = JSON.stringify({
    pages: ["pages/index/index"],
    tabBar: { list: [] },
    qxColorScheme: "dark",
  });
  const result = unwrap(declareRoute(before, "pages/settings/settings"));
  const after = JSON.parse(result.text);
  assert.deepEqual(after.tabBar, { list: [] });
  assert.equal(after.qxColorScheme, "dark");
  assert.deepEqual(after.pages, ["pages/index/index", "pages/settings/settings"]);
});

test("unsafe routes and broken app.json are refused", () => {
  for (const route of [
    "../escape",
    "/absolute",
    "pages/a\\b",
    "pages/x.json",
    "pages/a?b",
    "app",
  ]) {
    assert.equal(pageScaffold(route).ok, false, route);
    assert.equal(
      declareRoute(JSON.stringify({ pages: ["pages/index/index"] }), route).ok,
      false,
      route,
    );
  }
  assert.equal(declareRoute("{", "pages/about/about").ok, false);
  assert.equal(
    declareRoute(JSON.stringify({ pages: [] }), "pages/about/about").ok,
    false,
  );
});

test("the project reader is exact and returns null for a missing file", () => {
  const files = filesOf(
    scaffoldProject({ name: "Cafe", appId: "com.example.cafe" }),
  );
  const read = projectReader(files);
  assert.equal(read("app.json"), files[0]!.content);
  assert.equal(read("app.jsx"), null);
  assert.equal(read("pages/index/index.wxml"), files[3]!.content);
});
