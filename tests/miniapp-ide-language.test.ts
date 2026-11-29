import test from "node:test";
import assert from "node:assert/strict";
import {
  APP_JSON_SCHEMA,
  PAGE_JSON_SCHEMA,
  WXML_LANGUAGE_CONFIGURATION,
  WXML_MONARCH,
  WXSS_MONARCH,
  WXS_MONARCH,
  componentAttributes,
  componentTags,
  pageGlobalsDts,
  permissionNames,
  wxmlDirectiveCompletions,
  wxmlTagCompletions,
  wxApiCompletions,
} from "../apps/miniapp-ide/src/lib/language-data";

test("component tags come from the shared registry", () => {
  const tags = componentTags();
  assert.equal(new Set(tags).size, tags.length);
  for (const tag of ["view", "text", "image", "button", "input", "scroll-view"]) {
    assert.ok(tags.includes(tag), tag);
  }
  const completions = wxmlTagCompletions();
  const view = completions.find((item) => item.label === "view");
  assert.ok(view);
  assert.equal(view.kind, "tag");
  assert.match(view.detail, /P0/);
});

test("component attributes and events come from the registry entry", () => {
  const button = componentAttributes("button");
  const labels = button.map((item) => item.label);
  for (const label of ["disabled", "loading", "bindtap", "bindlongpress"]) {
    assert.ok(labels.includes(label), label);
  }
  assert.deepEqual(componentAttributes("not-a-component"), []);
});

test("WXML directives include the conditional and loop attributes", () => {
  const labels = wxmlDirectiveCompletions().map((item) => item.label);
  for (const directive of ["wx:if", "wx:else", "wx:for", "wx:key"]) {
    assert.ok(labels.includes(directive), directive);
  }
});

test("wx.* completion names come from the API registry", () => {
  const apis = wxApiCompletions();
  const labels = apis.map((item) => item.label);
  assert.ok(labels.includes("navigateTo"));
  assert.ok(labels.includes("request"));
  assert.equal(labels.some((label) => label.startsWith("wx.")), false);
});

test("permission names come from the contracts", () => {
  const names = permissionNames();
  for (const name of ["camera", "photoLibrary", "network", "storage"]) {
    assert.ok(names.includes(name), name);
  }
});

test("app.json requires pages and restricts qxColorScheme", () => {
  assert.deepEqual(APP_JSON_SCHEMA.required, ["pages"]);
  assert.deepEqual(APP_JSON_SCHEMA.properties.qxColorScheme.enum, [
    "light",
    "dark",
    "auto",
  ]);
  assert.equal(APP_JSON_SCHEMA.properties.pages.minItems, 1);
  assert.equal(APP_JSON_SCHEMA.properties.pages.maxItems, 64);
});

test("page json allows a title and usingComponents", () => {
  assert.ok(PAGE_JSON_SCHEMA.properties.navigationBarTitleText);
  assert.ok(PAGE_JSON_SCHEMA.properties.usingComponents);
});

test("page globals declare Page, Component and wx", () => {
  const dts = pageGlobalsDts();
  assert.match(dts, /declare function Page/);
  assert.match(dts, /declare function Component/);
  assert.match(dts, /declare function App/);
  assert.match(dts, /navigateTo: \(\.\.\.args: any\[\]\) => any/);
});

test("each language has a tokenizer and a language configuration", () => {
  assert.ok(Array.isArray(WXML_MONARCH.tokenizer.root));
  assert.ok(Array.isArray(WXSS_MONARCH.tokenizer.root));
  assert.ok(Array.isArray(WXS_MONARCH.tokenizer.root));
  assert.deepEqual(WXML_LANGUAGE_CONFIGURATION.comments.blockComment, ["<!--", "-->"]);
});
