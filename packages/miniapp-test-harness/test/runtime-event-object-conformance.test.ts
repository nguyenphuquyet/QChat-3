/**
 * Event-object conformance: the exact WeChat shape a page handler receives.
 *
 * The original failure was `handler go: undefined is not an object
 * (evaluating 'e.currentTarget.dataset')`. These cases lock the whole pipeline:
 * WXML dataset compilation, DOM target/currentTarget resolution, the bridge
 * payload, the engine-side normalisation, handler invocation and navigation.
 */

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { MemoryDomAdapter } from "@qchat/miniapp-view-runtime";
import { createSampleHost, loadSample, type SampleHost } from "../src/index.js";

const ROOT = fileURLToPath(new URL("./fixtures/runtime-event", import.meta.url));
const INDEX = "pages/index/index";
const NEXT = "pages/next/next";

interface Recorded {
  name: string;
  type: string;
  current: Record<string, string>;
  target: Record<string, string>;
  currentId: string;
  targetId: string;
  currentTag: string;
  detail: Record<string, unknown>;
  mark: Record<string, unknown>;
  touches: number;
  changedTouches: number;
  firstTouch: Record<string, number> | null;
  firstChangedTouch: Record<string, number> | null;
  timeStamp: number;
  hasPreventDefault: boolean;
  hasStopPropagation: boolean;
  defaultPrevented: boolean;
  thisIsPage: boolean;
}

function open(t: TestContext): { host: SampleHost; dom: MemoryDomAdapter } {
  const host = createSampleHost(loadSample(ROOT));
  t.after(() => host.close());
  host.launch();
  return { host, dom: host.dom as MemoryDomAdapter };
}

function handleByClass(dom: MemoryDomAdapter, className: string): string {
  const visit = (handle: string): string | null => {
    const node = dom.nodes.get(handle);
    if (!node) return null;
    if (node.attrs.get("class") === className) return handle;
    for (const child of node.children) {
      const found = visit(child);
      if (found) return found;
    }
    return null;
  };
  for (const child of dom.nodes.get(dom.root)?.children ?? []) {
    const found = visit(child);
    if (found) return found;
  }
  throw new Error(`no element with class ${JSON.stringify(className)}`);
}

function received(host: SampleHost): Recorded[] {
  const value = host.data().received;
  return Array.isArray(value) ? (value as Recorded[]) : [];
}

function last(host: SampleHost): Recorded {
  const records = received(host);
  const entry = records[records.length - 1];
  assert.ok(entry, "the page recorded no event");
  return entry;
}

test("event.target is the original element and currentTarget is the handler element", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "grand"), "tap");

  const records = received(host);
  assert.equal(records.length, 2, "bind bubbles through the child into the parent handler");

  const inner = records[0];
  assert.equal(inner.name, "child");
  assert.equal(inner.current.action, "grand");
  assert.equal(inner.target.action, "grand");
  assert.equal(inner.currentId, "grand");
  assert.equal(inner.targetId, "grand");

  const outer = records[1];
  assert.equal(outer.name, "parent");
  assert.equal(outer.current.action, "child", "currentTarget is the element whose handler runs");
  assert.equal(outer.target.action, "grand", "target stays the element that received the gesture");
  assert.equal(outer.currentId, "child");
  assert.equal(outer.targetId, "grand");
});

test("currentTarget.dataset is the handler element's own dataset", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "shape"), "tap");

  const entry = last(host);
  assert.equal(entry.name, "shape");
  assert.equal(entry.current.name, "shape");
  assert.equal(entry.currentId, "shape");
  assert.equal(entry.currentTag, "wx-view");
  assert.deepEqual(entry.target, entry.current, "one element: target and currentTarget agree");
});

test("data-* names are camel-cased like WeChat", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "shape"), "tap");

  const dataset = last(host).current;
  assert.equal(dataset.userName, "ada");
  assert.equal(dataset["user-name"], undefined);
  assert.equal(dataset.name, "shape");
});

test("dataset values stay strings, including numbers and booleans", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "shape"), "tap");

  const dataset = last(host).current;
  assert.equal(dataset.count, "42");
  assert.equal(dataset.flag, "true");
  assert.equal(dataset.zero, "0");
  assert.equal(dataset.off, "false");
  assert.equal(typeof dataset.count, "string");
  assert.equal(typeof dataset.flag, "string");
});

test("detail is always an object and keeps the native payload", (t) => {
  const { host, dom } = open(t);
  const shape = handleByClass(dom, "shape");

  dom.dispatch(shape, "tap");
  assert.deepEqual(last(host).detail, {});

  dom.dispatch(shape, "tap", { value: 7, label: "seven" });
  assert.deepEqual(last(host).detail, { value: 7, label: "seven" });
});

test("type and a numeric timeStamp are present", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "shape"), "tap");

  const entry = last(host);
  assert.equal(entry.type, "tap");
  assert.equal(typeof entry.timeStamp, "number");
  assert.ok(Number.isFinite(entry.timeStamp));
});

test("mark survives the bridge when the view supplies it", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "mark"), "tap", {}, { mark: { section: "events", index: 3 } });

  assert.deepEqual(last(host).mark, { section: "events", index: 3 });
});

test("touches and changedTouches survive the bridge", (t) => {
  const { host, dom } = open(t);
  const touch = { identifier: 1, pageX: 10, pageY: 20, clientX: 11, clientY: 21 };
  dom.dispatch(handleByClass(dom, "touches"), "tap", {}, {
    touches: [touch],
    changedTouches: [touch],
  });

  const entry = last(host);
  assert.equal(entry.touches, 1);
  assert.equal(entry.changedTouches, 1);
  assert.deepEqual(entry.firstTouch, touch);
  assert.deepEqual(entry.firstChangedTouch, touch);
});

test("preventDefault and stopPropagation exist and are callable", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "prevent"), "tap");

  const entry = last(host);
  assert.equal(entry.hasPreventDefault, true);
  assert.equal(entry.hasStopPropagation, true);
  assert.equal(entry.defaultPrevented, true);
  assert.equal(host.data().prevented, true);
});

test("the handler runs with the page instance as this", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "shape"), "tap");
  assert.equal(last(host).thisIsPage, true);
});

test("catch stops propagation at the element that caught the event", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "catch-child"), "tap");

  const records = received(host);
  assert.equal(records.length, 1, "the parent bindtap must not run");
  assert.equal(records[0].name, "catch-child");
  assert.equal(records[0].current.owner, "child");
});

test("a component's own handler sees its dataset; the page event sees the caller tag", (t) => {
  const { host, dom } = open(t);
  dom.dispatch(handleByClass(dom, "badge"), "tap");

  const entry = last(host);
  assert.equal(entry.name, "ping");
  assert.deepEqual(entry.current, { host: "outer" }, "the page sees the <badge> tag's dataset");
  assert.deepEqual(entry.target, { host: "outer" });
  assert.deepEqual(entry.detail.inner, { role: "badge-inner" }, "the component method saw its own element");
  assert.equal(entry.detail.count, 1);
});

test("the original go(e) failure navigates without an exception", (t) => {
  const { host, dom } = open(t);
  const item = handleByClass(dom, "go-item");
  assert.equal(dom.nodes.get(item)?.attrs.get("class"), "go-item");

  assert.doesNotThrow(() => dom.dispatch(item, "tap"));
  assert.equal(host.route(), NEXT, "currentTarget.dataset.url reached wx.navigateTo");
  assert.equal(host.pageStack().length, 2);

  const data = host.data();
  assert.equal(data.loaded, true);
  assert.deepEqual(data.query, { from: "index" });
  assert.deepEqual(data.lifecycle, ["app:launch", "index:hide", "next:load"]);
});

test("a stale element handle after navigation cannot reach the new page", (t) => {
  const { host, dom } = open(t);
  const stale = handleByClass(dom, "shape");

  host.navigate(NEXT);
  assert.equal(host.route(), NEXT);
  assert.equal(host.data().loaded, true);

  assert.doesNotThrow(() => dom.dispatch(stale, "tap"));
  assert.equal(host.data().received, undefined, "the old page's handler never runs on the new page");
});
