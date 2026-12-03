import assert from "node:assert/strict";
import { test } from "node:test";
import type { ElementNode, RenderNode } from "@qchat/miniapp-contracts";
import {
  compileWxml,
  formatDiagnostic,
  renderWxml,
  type CompileOptions,
  type CompiledWxml,
} from "../src/index.js";

const FILE = "pages/index/index.wxml";

function compile(source: string, options: CompileOptions = {}): CompiledWxml {
  const result = compileWxml(source, FILE, options);
  assert.equal(result.ok, true, result.ok ? "" : formatDiagnostic(result.diagnostics[0]));
  if (!result.ok) throw new Error("unreachable");
  return result.value;
}

function render(source: string, data: Record<string, unknown> = {}, options: CompileOptions = {}): RenderNode {
  const result = renderWxml(compile(source, options), data);
  assert.equal(result.ok, true, result.ok ? "" : formatDiagnostic(result.diagnostics[0]));
  if (!result.ok) throw new Error("unreachable");
  return result.value;
}

function renderWithDiagnostics(source: string, data: Record<string, unknown> = {}) {
  const result = renderWxml(compile(source), data);
  assert.equal(result.ok, true);
  return result;
}

function fail(source: string, code: string, options: CompileOptions = {}) {
  const result = compileWxml(source, FILE, options);
  assert.equal(result.ok, false, `expected ${code} to fail the compile`);
  if (result.ok) throw new Error("unreachable");
  assert.ok(
    result.diagnostics.some((entry) => entry.code === code),
    `expected ${code}, got ${result.diagnostics.map((entry) => entry.code).join(", ")}`,
  );
  return result.diagnostics;
}

function element(node: RenderNode): ElementNode {
  assert.equal(node.type, "element");
  return node as ElementNode;
}

function textOf(node: RenderNode): string {
  assert.equal(node.type, "text");
  return (node as { text: string }).text;
}

test("renders interpolation in text and attributes", () => {
  const tree = element(render(
    `<view class="page {{ theme }}" data-id="{{ id }}" hidden="{{ visible }}">
      <text>{{ title }} ({{ count + 1 }})</text>
    </view>`,
    { theme: "dark", id: 7, visible: false, title: "Hi", count: 2 },
  ));
  assert.equal(tree.tag, "wx-view");
  assert.equal(tree.props.class, "page dark");
  assert.equal(tree.props.hidden, false);
  assert.deepEqual(tree.dataset, { id: "7" });
  assert.equal(tree.children.length, 1);
  assert.equal(textOf(element(tree.children[0]).children[0]), "Hi (3)");
});

test("keeps a whole-mustache value typed and a mixed value a string", () => {
  const tree = element(render(
    `<button disabled="{{ off }}" loading data-count="{{ n }}" class="a {{ kind }} c">Go</button>`,
    { off: false, n: 2, kind: "b" },
  ));
  assert.equal(tree.tag, "wx-button");
  assert.equal(tree.props.disabled, false);
  assert.equal(tree.props.loading, true);
  assert.equal(tree.props.class, "a b c");
  assert.deepEqual(tree.dataset, { count: "2" });
});

test("renders wx:if, wx:elif and wx:else", () => {
  const source = `<view wx:if="{{ n === 1 }}">one</view>
    <view wx:elif="{{ n === 2 }}">two</view>
    <view wx:else>other</view>`;
  assert.equal(textOf(element(render(source, { n: 1 })).children[0]), "one");
  assert.equal(textOf(element(render(source, { n: 2 })).children[0]), "two");
  assert.equal(textOf(element(render(source, { n: 3 })).children[0]), "other");
});

test("renders wx:for with a key, item name and index name", () => {
  const tree = element(render(
    `<view wx:for="{{ items }}" wx:key="id" wx:for-item="entry" wx:for-index="i">
      <text>{{ i }}:{{ entry.name }}</text>
    </view>`,
    { items: [{ id: "a", name: "A" }, { id: "b", name: "B" }] },
  ));
  assert.equal(tree.tag, "wx-view");
  assert.equal(tree.props.class, "wx-page");
  assert.equal(tree.children.length, 2);
  const [first, second] = tree.children.map(element);
  assert.equal(first.key, "a");
  assert.equal(second.key, "b");
  assert.equal(textOf(element(first.children[0]).children[0]), "0:A");
  assert.equal(textOf(element(second.children[0]).children[0]), "1:B");
});

test("wx:key=*this keys primitive items", () => {
  const tree = element(render(
    `<text wx:for="{{ tags }}" wx:key="*this">{{ item }}</text>`,
    { tags: ["a", "b"] },
  ));
  assert.deepEqual(tree.children.map(element).map((child) => child.key), ["a", "b"]);
});

test("block renders its children without an element", () => {
  const tree = element(render(
    `<block wx:if="{{ ok }}"><text>a</text><text>b</text></block>`,
    { ok: true },
  ));
  assert.equal(tree.props.class, "wx-page");
  assert.deepEqual(tree.children.map(element).map((child) => child.tag), ["wx-text", "wx-text"]);
});

test("template definition and call with data", () => {
  const tree = element(render(
    `<template name="row"><text class="row">{{ label }}</text></template>
     <template is="row" data="{{ label: title }}" />`,
    { title: "Hi" },
  ));
  assert.equal(tree.tag, "wx-text");
  assert.equal(tree.props.class, "row");
  assert.equal(textOf(tree.children[0]), "Hi");
});

test("template name may be an expression", () => {
  const tree = element(render(
    `<template name="row"><text>{{ label }}</text></template>
     <template is="{{ which }}" data="{{ label: title }}" />`,
    { which: "row", title: "Hi" },
  ));
  assert.equal(textOf(tree.children[0]), "Hi");
});

test("import brings in template definitions", () => {
  const files: Record<string, string> = {
    "pages/index/row.wxml": `<template name="row"><text>{{ label }}</text></template>`,
  };
  const compiled = compile(
    `<import src="./row.wxml" /><template is="row" data="{{ label: 'x' }}" />`,
    { loadFile: (path) => files[path] ?? null },
  );
  assert.deepEqual(compiled.files, ["pages/index/row.wxml"]);
  const rendered = renderWxml(compiled, {});
  assert.equal(rendered.ok, true);
  if (!rendered.ok) return;
  assert.equal(textOf(element(rendered.value).children[0]), "x");
});

test("include splices the included nodes", () => {
  const files: Record<string, string> = {
    "pages/index/part.wxml": `<view class="part">hi</view>`,
  };
  const tree = element(render(
    `<include src="./part.wxml" />`,
    {},
    { loadFile: (path) => files[path] ?? null },
  ));
  assert.equal(tree.tag, "wx-view");
  assert.equal(tree.props.class, "part");
  assert.equal(textOf(tree.children[0]), "hi");
});

test("compiles bind and catch events with dataset", () => {
  const tree = element(render(
    `<view bindtap="{{ handlerName }}" catchlongpress="onLong" bind:touchstart="onTouch"
           data-kind="row" data-user-id="{{ user.id }}">x</view>`,
    { handlerName: "onTap", user: { id: 9 } },
  ));
  assert.deepEqual(tree.events, {
    tap: { handler: "onTap" },
    longpress: { handler: "onLong", catch: true },
    touchstart: { handler: "onTouch" },
  });
  assert.deepEqual(tree.dataset, { kind: "row", userId: "9" });
});

test("slot compiles to a wx-slot element", () => {
  const tree = element(render(`<slot name="head" />`));
  assert.equal(tree.tag, "wx-slot");
  assert.equal(tree.props.name, "head");
});

test("multiple roots are wrapped in a page view", () => {
  const tree = element(render(`<text>a</text><text>b</text>`));
  assert.equal(tree.tag, "wx-view");
  assert.equal(tree.props.class, "wx-page");
  assert.equal(tree.children.length, 2);
});

test("formatting whitespace between elements is dropped", () => {
  const tree = element(render(`<view>
    <text>a</text>
  </view>`));
  assert.equal(tree.children.length, 1);
});

test("unknown components and invalid attributes are reported", () => {
  fail(`<foo />`, "WXML_UNKNOWN_COMPONENT");
  fail(`<view foo="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<image src="x" mode="aspectFill" wrong="1" />`, "WXML_INVALID_ATTRIBUTE");
});

test("the media and map P2 components compile and keep validating their own attributes", () => {
  const tree = element(render(
    `<view>
      <canvas type="2d" id="cv2d" class="cv" disable-scroll />
      <canvas canvas-id="cvOld" id="cvOld" class="cv" bindtouchstart="onOnce" />
      <map id="map" longitude="105.8342" latitude="21.0278" scale="14" markers="{{markers}}" circles="{{circles}}" polyline="{{polyline}}" show-location enable-3D enable-overlooking enable-zoom enable-scroll enable-rotate show-compass enable-traffic enable-satellite enable-poi bindmarkertap="onEvt" bindregionchange="onOnce" bindtap="onEvt" bindupdated="onEvt" />
      <camera device-position="back" flash="off" mode="normal" resolution="medium" frame-size="medium" binderror="onEvt" bindstop="onEvt" bindinitdone="onEvt" />
      <video src="./assets/demo.mp4" controls />
    </view>`,
    { markers: [], circles: [], polyline: [] },
  ));
  const children = element(tree).children.map((child) => element(child));
  assert.deepEqual(children.map((child) => child.tag), [
    "wx-canvas",
    "wx-canvas",
    "wx-map",
    "wx-camera",
    "wx-video",
  ]);
  assert.equal(children[0].props.type, "2d");
  assert.equal(children[2].props["enable-3D"], true);
  assert.equal(children[3].props["frame-size"], "medium");
  assert.equal(children[4].props.controls, true);

  // A property added for one component must not open the door for every tag.
  fail(`<canvas bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<map bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<camera bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
});

/**
 * The exact markup of the compatibility page that used to fail with 24
 * diagnostics (`scroll-view` attributes, `swiper` attributes, `item-id`, and
 * the four unknown components). It is kept verbatim so a regression in the
 * registry or the validator shows up as a build failure, not on a device.
 */
const C_VIEW_PAGE = `<view class="wrap">
  <view class="sec">view · hover-*</view>
  <view class="box" hover-class="hover" hover-stop-propagation="{{false}}" hover-start-time="20" hover-stay-time="150" aria-role="button" aria-label="hover test">Nhấn giữ để thấy hover-class (+ aria-role/aria-label)</view>

  <view class="sec">scroll-view ngang</view>
  <scroll-view class="hs" scroll-x enable-flex scroll-with-animation scroll-left="{{left}}" upper-threshold="30" lower-threshold="30" show-scrollbar="{{false}}" bindscroll="onOnce" bindscrolltoupper="onEvt" bindscrolltolower="onEvt" data-n="scroll-x">
    <view class="hs-item" wx:for="{{items}}" wx:key="*this">{{item}}</view>
  </scroll-view>
  <view class="row"><view class="btn" bindtap="toRight">scroll-left=400</view><view class="btn" bindtap="toLeft">scroll-left=0</view></view>

  <view class="sec">scroll-view dọc + refresher + enhanced</view>
  <scroll-view class="vs" scroll-y enhanced bounces="{{true}}" show-scrollbar="{{true}}" enable-back-to-top scroll-anchoring fast-deceleration scroll-with-animation scroll-into-view="{{toView}}" scroll-top="{{top}}" refresher-enabled="{{true}}" refresher-threshold="45" refresher-default-style="black" refresher-background="#f9fafb" refresher-triggered="{{refreshing}}" bindrefresherrefresh="onRefresh" bindrefresherpulling="onOnce" bindscroll="onOnce" bindscrolltolower="onEvt" data-n="scroll-y">
    <view class="vs-item" wx:for="{{items}}" wx:key="*this" id="it{{index}}">dòng {{index}}</view>
  </scroll-view>
  <view class="row"><view class="btn" bindtap="toItem7">scroll-into-view=it7</view><view class="btn" bindtap="toTop100">scroll-top=100</view></view>

  <view class="sec">swiper (đủ thuộc tính)</view>
  <swiper class="sw" indicator-dots indicator-color="rgba(255,255,255,.5)" indicator-active-color="#ffffff" autoplay="{{false}}" current="0" interval="3000" duration="500" circular="{{true}}" vertical="{{false}}" previous-margin="20px" next-margin="20px" display-multiple-items="1" easing-function="default" skip-hidden-unit-nodes bindchange="onEvt" bindtransition="onOnce" bindanimationfinish="onOnce" data-n="swiper">
    <swiper-item wx:for="{{[1,2,3]}}" wx:key="*this" item-id="s{{item}}"><view class="sw-item sw{{item}}">swiper-item {{item}}</view></swiper-item>
  </swiper>

  <view class="sec">movable-area / movable-view</view>
  <movable-area class="ma">
    <movable-view class="mv" direction="all" inertia out-of-bounds damping="30" friction="2" x="{{mx}}" y="{{my}}" scale scale-min="0.5" scale-max="2" scale-value="1" animation bindchange="onOnce" bindscale="onOnce" data-n="movable">kéo</movable-view>
  </movable-area>
  <view class="btn" bindtap="movePos">x=120,y=60</view>

  <view class="sec">cover-view / cover-image</view>
  <cover-view class="cv">cover-view<cover-image class="ci" src="/images/test.png" bindload="onEvt" binderror="onEvt" data-n="cover-image"></cover-image></cover-view>

  <view class="sec">match-media</view>
  <match-media min-width="300" max-width="3000" orientation="portrait"><view class="box">match-media (portrait, 300–3000px) ✓</view></match-media>

  <view class="sec">page-container</view>
  <view class="btn" bindtap="openPc">Mở page-container</view>
  <page-container show="{{pcShow}}" duration="300" position="bottom" round overlay overlay-style="background:rgba(0,0,0,.3)" close-on-slide-down bindbeforeenter="onEvt" bindenter="onEvt" bindafterenter="onEvt" bindbeforeleave="onEvt" bindleave="onEvt" bindafterleave="onEvt" bindclickoverlay="closePc" data-n="page-container">
    <view class="pc">page-container nội dung <view class="btn" bindtap="closePc">Đóng</view></view>
  </page-container>

  <view class="sec">Log</view>
  <view class="box log"><view wx:for="{{logs}}" wx:key="*this">{{item}}</view></view>
</view>`;

test("the compatibility page compiles with no diagnostics", () => {
  const result = compileWxml(C_VIEW_PAGE, "pages/c-view/c-view.wxml");
  assert.equal(result.ok, true, result.ok ? "" : formatDiagnostic(result.diagnostics[0]));
});

test("the new components render their properties and keep validating their own attributes", () => {
  const tree = element(render(
    `<view>
      <scroll-view scroll-x enable-flex scroll-with-animation scroll-into-view="{{ to }}" />
      <swiper previous-margin="20px" next-margin="20px" display-multiple-items="2" easing-function="linear" />
      <movable-area><movable-view direction="all" inertia out-of-bounds /></movable-area>
      <cover-view><cover-image src="/a.png" /></cover-view>
      <match-media min-width="300" orientation="portrait" />
      <page-container show="{{ on }}" position="bottom" round overlay />
    </view>`,
    { to: "it7", on: true },
  ));
  const tags = element(tree).children.map((child) => element(child).tag);
  assert.deepEqual(tags, ["wx-scroll-view", "wx-swiper", "wx-movable-area", "wx-cover-view", "wx-match-media", "wx-page-container"]);
  const scroll = element(element(tree).children[0]);
  assert.equal(scroll.props["scroll-x"], true);
  assert.equal(scroll.props["enable-flex"], true);
  assert.equal(scroll.props["scroll-into-view"], "it7");
  const swiper = element(element(tree).children[1]);
  assert.equal(swiper.props["display-multiple-items"], "2");
  assert.equal(swiper.props["easing-function"], "linear");
  const container = element(element(tree).children[5]);
  assert.equal(container.props.show, true);

  // A property added for one component must not open the door for every tag.
  fail(`<scroll-view refresh-strategy="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<swiper easing-function="linear" bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<swiper-item item-id="a" bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<movable-area bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<cover-view bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<match-media min-width="300" bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<page-container show="{{true}}" bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
});

test("navigator and page-meta compile as registered components", () => {
  const tree = element(render(
    `<view>
      <page-meta background-color="{{ bg }}" background-text-style="dark" navigation-bar-title-text="{{ title }}"
        navigation-bar-background-color="#112233" navigation-bar-text-style="white" navigation-style="custom"
        page-style="padding: 8px" root-font-size="16px" />
      <navigator url="/pages/about/about?from=home" open-type="navigate" delta="{{ delta }}" target="self"
        hover-class="nav-hover" hover-stop-propagation hover-start-time="20" hover-stay-time="120"
        bindtap="onNav" bindsuccess="onOk" bindfail="onNo" bindcomplete="onDone">
        <text>About</text>
      </navigator>
      <navigator open-type="navigateBack" delta="2" />
    </view>`,
    { bg: "#ffffff", title: "Chat", delta: 2 },
  ));
  const children = element(tree).children;
  assert.deepEqual(children.map((child) => element(child).tag), ["wx-page-meta", "wx-navigator", "wx-navigator"]);

  const meta = element(children[0]);
  assert.equal(meta.props["background-color"], "#ffffff");
  assert.equal(meta.props["background-text-style"], "dark");
  assert.equal(meta.props["navigation-bar-title-text"], "Chat");
  assert.equal(meta.props["navigation-bar-background-color"], "#112233");
  assert.equal(meta.props["page-style"], "padding: 8px");
  assert.equal(meta.props["root-font-size"], "16px");

  const nav = element(children[1]);
  assert.equal(nav.props.url, "/pages/about/about?from=home");
  assert.equal(nav.props["open-type"], "navigate");
  assert.equal(nav.props.delta, 2);
  assert.equal(nav.props["hover-class"], "nav-hover");
  assert.equal(nav.props["hover-stop-propagation"], true);
  assert.equal(nav.props["hover-start-time"], "20");
  assert.equal(element(nav.children[0]).tag, "wx-text");
  assert.equal(nav.events?.tap.handler, "onNav");
  assert.equal(nav.events?.success.handler, "onOk");
  assert.equal(nav.events?.fail.handler, "onNo");
  assert.equal(nav.events?.complete.handler, "onDone");

  const back = element(children[2]);
  assert.equal(back.props["open-type"], "navigateBack");
  assert.equal(back.props.delta, "2");

  // A property one component declares must not leak to another.
  fail(`<navigator url="/pages/a/a" bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<page-meta navigation-bar-title-text="x" bogus="1" />`, "WXML_INVALID_ATTRIBUTE");
  fail(`<page-meta url="/pages/a/a" />`, "WXML_INVALID_ATTRIBUTE");
});

test("unsupported directives are reported, never ignored", () => {
  fail(`<input model:value="{{ text }}" />`, "COMPILER_UNSUPPORTED_DIRECTIVE");
});

test("capture-phase bindings compile next to a bubble binding", () => {
  const tree = render(
    `<view bindtap="onBubble" capture-bind:tap="onCapture" capture-catch:longpress="onHold" />`,
  );
  const node = element(tree);
  assert.equal(node.events?.tap.handler, "onBubble");
  assert.equal(node.events?.["capture:tap"]?.handler, "onCapture");
  assert.equal(node.events?.["capture:tap"]?.capture, true);
  assert.equal(node.events?.["capture:longpress"]?.capture, true);
  assert.equal(node.events?.["capture:longpress"]?.catch, true);
});

test("misplaced conditional and loop directives are reported", () => {
  fail(`<view wx:elif="{{ x }}" />`, "WXML_INVALID_DIRECTIVE");
  fail(`<view wx:else />`, "WXML_INVALID_DIRECTIVE");
  fail(`<view wx:key="id" />`, "WXML_INVALID_DIRECTIVE");
  fail(`<view wx:for="{{ list }}" wx:for-item="x" wx:key="a b" />`, "WXML_INVALID_DIRECTIVE");
});

test("an invalid expression is a compile error with a location", () => {
  const diagnostics = fail(`<view>\n  <text>{{ a + }}</text>\n</view>`, "WXML_INVALID_EXPRESSION");
  assert.equal(diagnostics[0].line, 2);
  assert.equal(diagnostics[0].file, FILE);
});

test("a non-array wx:for renders nothing and warns", () => {
  const result = renderWithDiagnostics(`<view wx:for="{{ n }}"><text>{{ item }}</text></view>`, { n: 5 });
  assert.equal(result.ok, true);
  assert.ok(result.diagnostics.some((entry) => entry.code === "WXML_RENDER_WARNING"));
  const tree = element(result.value);
  assert.equal(tree.children.length, 0);
});

test("wx:for iterates a string character by character", () => {
  const tree = element(render(
    `<text wx:for="{{ word }}" wx:key="*this">{{ index }}:{{ item }}</text>`,
    { word: "abc" },
  ));
  const items = tree.children.map(element);
  assert.deepEqual(items.map((child) => child.children[0] && (child.children[0] as any).text), [
    "0:a",
    "1:b",
    "2:c",
  ]);
  assert.deepEqual(items.map((child) => child.key), ["a", "b", "c"]);
});

test("a missing template is a render error", () => {
  const compiled = compile(`<template is="{{ name }}" />`);
  const result = renderWxml(compiled, { name: "missing" });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.diagnostics[0].code, "WXML_INVALID_ATTRIBUTE");
});

test("P0 components map to their wx-* web component tags", () => {
  const tree = element(render(
    `<view><text>t</text><image src="x" /><button>go</button><input value="v" /><scroll-view scroll-y /></view>`,
  ));
  const tags = tree.children.map(element).map((child) => child.tag);
  assert.deepEqual(tags, ["wx-text", "wx-image", "wx-button", "wx-input", "wx-scroll-view"]);
});

test("view accepts an animation object and page-meta accepts a navigation-bar", () => {
  const tree = element(render(
    `<view class="wrap">
       <view animation="{{ anim }}" />
       <page-meta>
         <navigation-bar title="Chat" front-color="#ffffff" background-color="#1f2937" loading="{{ false }}" />
       </page-meta>
     </view>`,
    { anim: { actions: [{ animates: [{ type: "translateX", args: [20] }], option: {} }] } },
  ));
  const view = element(tree.children[0]);
  assert.match(String(view.props.animation), /translateX/);
  const meta = element(tree.children[1]);
  assert.equal(meta.tag, "wx-page-meta");
  const nav = element(meta.children[0]);
  assert.equal(nav.tag, "wx-navigation-bar");
  assert.equal(nav.props.title, "Chat");
  assert.equal(nav.props["front-color"], "#ffffff");
  assert.equal(nav.props["background-color"], "#1f2937");
  assert.equal(nav.props.loading, false);
});
