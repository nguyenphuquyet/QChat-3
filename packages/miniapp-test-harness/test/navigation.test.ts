import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  NAVIGATOR_EVENT_HANDLER,
  PAGE_META_EVENT_HANDLER,
  TAB_BAR_EVENT_HANDLER,
  type RenderNode,
  type RenderOp,
  type ResolvedTheme,
  type ViewCommand,
} from "@qchat/miniapp-contracts";
import { SampleError, createSampleHost, loadSample, type HostView, type SampleHost } from "../src/index.js";

const ROOT = fileURLToPath(new URL("../../miniapp-examples-v2/qchat-hello", import.meta.url));
const INDEX = "pages/index/index";
const ABOUT = "pages/about/about";

interface RecordingView extends HostView {
  readonly notified: ViewCommand[];
  readonly renders: number;
}

/**
 * A view that records what the host sends it. The local view draws through a
 * DOM adapter, which has no custom elements, so the reserved `<page-meta>` and
 * `<navigator>` events are dispatched directly; this stub only needs the seam.
 */
function recordingView(): RecordingView {
  const notified: ViewCommand[] = [];
  let renders = 0;
  return {
    get notified() {
      return notified;
    },
    get renders() {
      return renders;
    },
    render(_pageId: string, _route: string, _tree: RenderNode, _theme: ResolvedTheme) {
      renders += 1;
    },
    patch(_pageId: string, _route: string, _ops: readonly RenderOp[], _theme: ResolvedTheme) {},
    setTheme(_theme: ResolvedTheme) {},
    notify(command: ViewCommand) {
      notified.push(command);
    },
    destroy() {},
  };
}

function hostWith(view: HostView = recordingView()): SampleHost {
  const host = createSampleHost(loadSample(ROOT), { view });
  host.launch();
  return host;
}

function pageMetaEvent(meta: unknown): Parameters<SampleHost["dispatch"]>[0] {
  return {
    handler: PAGE_META_EVENT_HANDLER,
    type: "page-meta",
    detail: { meta },
    dataset: {},
    catch: false,
    timeStamp: 0,
  };
}

function navigatorEvent(detail: Record<string, unknown>): Parameters<SampleHost["dispatch"]>[0] {
  return {
    handler: NAVIGATOR_EVENT_HANDLER,
    type: "navigator",
    detail,
    dataset: {},
    catch: false,
    timeStamp: 0,
  };
}

function ack(command: ViewCommand | undefined): Record<string, unknown> {
  assert.ok(command, "expected a navigator result");
  assert.equal(command.tag, "navigator");
  assert.equal(command.command, "result");
  return command.params;
}

test("page-meta starts null, follows the snapshot and clears on a page transition", () => {
  const host = hostWith();
  assert.equal(host.pageMeta(), null);

  const meta = {
    backgroundColor: "#101010",
    navigationBarTitleText: "Hello",
    navigationBarTextStyle: "white" as const,
  };
  host.dispatch(pageMetaEvent(meta));
  assert.deepEqual(host.pageMeta(), meta);

  // The harness hands out a copy: a caller cannot rewrite the stored value.
  const returned = host.pageMeta();
  assert.ok(returned);
  returned.backgroundColor = "#ffffff";
  assert.deepEqual(host.pageMeta(), meta);

  // A new page starts with no metadata; the old page's value must not leak.
  host.navigate(ABOUT);
  assert.equal(host.route(), ABOUT);
  assert.equal(host.pageMeta(), null);
});

test("page-meta accepts an explicit clear and rejects a malformed snapshot", () => {
  const host = hostWith();
  host.dispatch(pageMetaEvent({ backgroundColor: "#101010" }));
  assert.notEqual(host.pageMeta(), null);

  host.dispatch(pageMetaEvent(null));
  assert.equal(host.pageMeta(), null);

  assert.throws(
    () => host.dispatch(pageMetaEvent({ backgroundColor: "red" })),
    (cause: unknown) => cause instanceof SampleError,
  );
  assert.equal(host.pageMeta(), null);
});

test("reserved component events never reach a page handler", () => {
  const seen: string[] = [];
  const host = createSampleHost(loadSample(ROOT), {
    view: recordingView(),
    onEvent: (event) => seen.push(event.handler),
  });
  host.launch();

  host.dispatch(pageMetaEvent({ backgroundColor: "#101010" }));
  host.dispatch(
    navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
  );
  assert.deepEqual(seen, []);
});

test("navigator navigate routes through the stack and acknowledges the real result", () => {
  const view = recordingView();
  const host = hostWith(view);
  host.dispatch(
    navigatorEvent({ requestId: "n1", url: `/${ABOUT}?from=index`, openType: "navigate", delta: 1, target: "self" }),
  );

  assert.equal(host.route(), ABOUT);
  assert.deepEqual(host.pageStack(), [INDEX, ABOUT]);
  assert.equal(view.renders, 2);
  assert.equal(view.notified.length, 1);
  const result = ack(view.notified[0]);
  assert.deepEqual(result, { ok: true });
  assert.equal(view.notified[0]?.target, "n1");
});

test("navigator redirect replaces the page, so a back is refused", () => {
  const view = recordingView();
  const host = hostWith(view);
  host.dispatch(
    navigatorEvent({ requestId: "n1", url: ABOUT, openType: "redirect", delta: 1, target: "self" }),
  );
  assert.deepEqual(ack(view.notified[0]), { ok: true });
  assert.deepEqual(host.pageStack(), [ABOUT]);

  host.dispatch(
    navigatorEvent({ requestId: "n2", url: "", openType: "navigateBack", delta: 1, target: "self" }),
  );
  const result = ack(view.notified[1]) as { ok: boolean; error?: { code: string } };
  assert.equal(result.ok, false);
  assert.equal(result.error?.code, "NAVIGATION_STACK_LIMIT");
  assert.equal(host.route(), ABOUT);
});

test("navigator reLaunch clears the stack and navigateBack honours delta", () => {
  const view = recordingView();
  const host = hostWith(view);
  host.dispatch(
    navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
  );
  host.dispatch(
    navigatorEvent({ requestId: "n2", url: INDEX, openType: "navigate", delta: 1, target: "self" }),
  );
  assert.deepEqual(host.pageStack(), [INDEX, ABOUT, INDEX]);

  host.dispatch(
    navigatorEvent({ requestId: "n3", url: "", openType: "navigateBack", delta: 2, target: "self" }),
  );
  assert.deepEqual(ack(view.notified[2]), { ok: true });
  assert.deepEqual(host.pageStack(), [INDEX]);

  host.dispatch(
    navigatorEvent({ requestId: "n4", url: ABOUT, openType: "reLaunch", delta: 1, target: "self" }),
  );
  assert.deepEqual(ack(view.notified[3]), { ok: true });
  assert.deepEqual(host.pageStack(), [ABOUT]);
});

test("navigator refuses bad requests without rendering", () => {
  const view = recordingView();
  const host = hostWith(view);
  const before = view.renders;

  const cases: Array<[Record<string, unknown>, string]> = [
    [{ requestId: "n1", url: "/pages/missing/missing", openType: "navigate", delta: 1, target: "self" }, "NAVIGATION_INVALID_ROUTE"],
    [{ requestId: "n2", url: "https://example.com", openType: "navigate", delta: 1, target: "self" }, "NAVIGATION_INVALID_ROUTE"],
    [{ requestId: "n3", url: ABOUT, openType: "switchTab", delta: 1, target: "self" }, "NAVIGATION_NO_TAB_BAR"],
    [{ requestId: "n4", url: ABOUT, openType: "launch", delta: 1, target: "self" }, "API_INVALID_ARGUMENT"],
    [{ requestId: "n5", url: ABOUT, openType: "navigate", delta: 1, target: "miniProgram" }, "API_UNSUPPORTED"],
  ];
  for (const [detail, code] of cases) {
    host.dispatch(navigatorEvent(detail));
    const result = ack(view.notified.at(-1)) as { ok: boolean; error?: { code: string } };
    assert.equal(result.ok, false, `${String(detail.openType)} should fail`);
    assert.equal(result.error?.code, code);
  }

  assert.equal(host.route(), INDEX);
  assert.equal(view.renders, before);});

test("navigator works without a view that can receive a result", () => {
  const silent: HostView = {
    render() {},
    patch() {},
    setTheme() {},
    destroy() {},
  };
  const host = hostWith(silent);
  assert.doesNotThrow(() =>
    host.dispatch(
      navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  assert.equal(host.route(), ABOUT);
});

test("a malformed navigator request is ignored, never acknowledged", () => {
  const view = recordingView();
  const host = hostWith(view);
  host.dispatch(
    navigatorEvent({ requestId: "nope", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
  );
  assert.equal(view.notified.length, 0);
  assert.equal(host.route(), INDEX);
});

const TAB_INDEX = "pages/index/index";
const TAB_ME = "pages/me/me";

function writeSampleFile(root: string, path: string, text: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
}

/** A minimal two-tab package written to a temp directory. */
function tabSampleRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "qchat-tab-"));
  writeSampleFile(
    root,
    "app.json",
    JSON.stringify({
      pages: [TAB_INDEX, TAB_ME],
      qxColorScheme: "light",
      tabBar: {
        list: [
          { pagePath: TAB_INDEX, text: "Home" },
          { pagePath: TAB_ME, text: "Me" },
        ],
      },
    }),
  );
  writeSampleFile(root, "app.js", "App({});");
  for (const route of [TAB_INDEX, TAB_ME]) {
    writeSampleFile(root, `${route}.json`, "{}");
    writeSampleFile(root, `${route}.wxml`, "<view><text>{{tap}}</text><text>{{count}}</text></view>");
    writeSampleFile(root, `${route}.wxss`, "");
    writeSampleFile(
      root,
      `${route}.js`,
      `Page({
        data: { tap: "none", count: 0 },
        onTabItemTap(detail) {
          this.setData({ tap: detail.index + ":" + detail.pagePath + ":" + detail.text, count: this.data.count + 1 });
        },
      });`,
    );
  }
  return root;
}

interface TextRecordingView extends HostView {
  readonly texts: string[];
}

/** A view that remembers every text node a full render or a setText patch produced. */
function textRecordingView(): TextRecordingView {
  const texts: string[] = [];
  const collect = (node: RenderNode): void => {
    if (node.type === "text") {
      texts.push(node.text);
      return;
    }
    for (const child of node.children) collect(child);
  };
  return {
    get texts() {
      return texts;
    },
    render(_pageId: string, _route: string, tree: RenderNode, _theme: ResolvedTheme) {
      collect(tree);
    },
    patch(_pageId: string, _route: string, ops: readonly RenderOp[], _theme: ResolvedTheme) {
      for (const op of ops) if (op.op === "setText") texts.push(op.text);
    },
    setTheme(_theme: ResolvedTheme) {},
    destroy() {},
  };
}

function tabEvent(index: number): Parameters<SampleHost["dispatch"]>[0] {
  return {
    handler: TAB_BAR_EVENT_HANDLER,
    type: "tab",
    detail: { index },
    dataset: {},
    catch: false,
    timeStamp: 0,
  };
}

test("a tab tap switches through the engine and fires onTabItemTap in the harness", (t) => {
  const root = tabSampleRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const view = textRecordingView();
  const host = createSampleHost(loadSample(root), { view });
  host.launch();

  // A tap on the other tab switches and delivers the declared text.
  host.dispatch(tabEvent(1));
  assert.deepEqual(host.pageStack(), [TAB_ME]);
  assert.ok(view.texts.includes("1:pages/me/me:Me"));

  // A tap on the already-open tab does not switch, but still fires the lifecycle.
  view.texts.length = 0;
  host.dispatch(tabEvent(1));
  assert.deepEqual(host.pageStack(), [TAB_ME]);
  // The counter proves the handler ran even though the tap text did not change.
  assert.ok(view.texts.includes("2"));
});

test("a tab tap outside the declared items is refused", (t) => {
  const root = tabSampleRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const host = createSampleHost(loadSample(root), { view: recordingView() });
  host.launch();
  assert.throws(() => host.dispatch(tabEvent(5)), SampleError);
  assert.deepEqual(host.pageStack(), [TAB_INDEX]);
});
