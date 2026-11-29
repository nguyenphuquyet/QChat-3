import test from "node:test";
import assert from "node:assert/strict";
import {
  applyProjectSettings,
  newPage,
  readBinding,
  readProjectMeta,
  writeBinding,
} from "../apps/miniapp-ide/src/lib/miniapp-project";

const APP_JSON = `${JSON.stringify(
  {
    pages: ["pages/index/index"],
    window: { navigationBarTitleText: "Cafe" },
    qxColorScheme: "dark",
    tabBar: { list: [{ pagePath: "pages/index/index", text: "Home" }] },
  },
  null,
  2,
)}\n`;

test("readProjectMeta reads the title, scheme and declared routes", () => {
  const meta = readProjectMeta(APP_JSON);
  assert.equal(meta.ok, true);
  if (!meta.ok) return;
  assert.equal(meta.value.title, "Cafe");
  assert.equal(meta.value.scheme, "dark");
  assert.deepEqual(meta.value.routes, ["pages/index/index"]);
  assert.equal(meta.value.entry, "pages/index/index");
});

test("readProjectMeta rejects a folder without a declared page", () => {
  const meta = readProjectMeta(JSON.stringify({ window: {} }));
  assert.equal(meta.ok, false);
});

test("applyProjectSettings patches only the fields the IDE owns", () => {
  const result = applyProjectSettings(APP_JSON, { title: "New title", scheme: "auto" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const app = JSON.parse(result.value);
  assert.equal(app.window.navigationBarTitleText, "New title");
  assert.equal(app.qxColorScheme, "auto");
  assert.deepEqual(app.tabBar, {
    list: [{ pagePath: "pages/index/index", text: "Home" }],
  });
  assert.deepEqual(app.pages, ["pages/index/index"]);
});

test("newPage returns four files and declares the route exactly once", () => {
  const page = newPage(APP_JSON, "pages/about/about", "About");
  assert.equal(page.ok, true);
  if (!page.ok) return;
  assert.equal(page.value.files.length, 4);
  assert.deepEqual(
    page.value.files.map((file) => file.path),
    [
      "pages/about/about.wxml",
      "pages/about/about.wxss",
      "pages/about/about.js",
      "pages/about/about.json",
    ],
  );
  const app = JSON.parse(page.value.appJson);
  assert.equal(app.pages.filter((route: string) => route === "pages/about/about").length, 1);
});

test("newPage refuses an existing route instead of overwriting its files", () => {
  const page = newPage(APP_JSON, "pages/index/index");
  assert.equal(page.ok, false);
});

test("newPage refuses an unsafe route", () => {
  const page = newPage(APP_JSON, "../escape");
  assert.equal(page.ok, false);
});

test("the binding round-trips through .qchat/project.json text", () => {
  const text = writeBinding({ appId: "com.example.cafe", projectId: "p_123" });
  assert.deepEqual(readBinding(text), {
    appId: "com.example.cafe",
    projectId: "p_123",
  });
  assert.deepEqual(readBinding(null), {});
  assert.deepEqual(readBinding("{"), {});
});
