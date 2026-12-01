import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  MemoryDomAdapter,
  type MemoryNode,
  type MemorySnapshot,
} from "@qchat/miniapp-view-runtime";
import {
  HOST_TOAST_EVENT,
  MemoryStorageAdapter,
} from "@qchat/miniapp-service-runtime";
import { createSampleHost, loadSample } from "../src/index.js";

const ROOT = fileURLToPath(
  new URL("../../miniapp-examples-v2/qchat-demo", import.meta.url),
);
const HOME = "pages/home/home";
const DETAIL = "pages/detail/detail";
const ABOUT = "pages/about/about";
const TASKS_KEY = "qchat.demo.tasks.v1";

function textOf(node: MemorySnapshot): string {
  return node.children.map((child) => child.text ?? textOf(child)).join("");
}

function findByClass(
  node: MemorySnapshot,
  className: string,
): MemorySnapshot | null {
  if (node.attrs.class === className) return node;
  for (const child of node.children) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

function findByTag(node: MemorySnapshot, tag: string): MemorySnapshot | null {
  if (node.tag === tag) return node;
  for (const child of node.children) {
    const found = findByTag(child, tag);
    if (found) return found;
  }
  return null;
}

/** The first live handle whose `class` contains every listed token. */
function handleByClass(dom: MemoryDomAdapter, ...tokens: string[]): string {
  return findHandle(dom, (node) => {
    const value = node.attrs.get("class");
    if (value === undefined) return false;
    const classes = value.split(/\s+/);
    return tokens.every((token) => classes.includes(token));
  });
}

/** The first live handle whose class list has a token and whose text has `text`. */
function handleByText(
  dom: MemoryDomAdapter,
  className: string,
  text: string,
): string {
  const handle = findHandle(dom, (node) => {
    const value = node.attrs.get("class");
    if (value === undefined || !value.split(/\s+/).includes(className))
      return false;
    return textOfSnapshot(dom, node).includes(text);
  });
  return handle;
}

function textOfSnapshot(dom: MemoryDomAdapter, node: MemoryNode): string {
  let text = node.text ?? "";
  for (const child of node.children) {
    const next = dom.nodes.get(child);
    if (next) text += textOfSnapshot(dom, next);
  }
  return text;
}

function findHandle(
  dom: MemoryDomAdapter,
  match: (node: MemoryNode) => boolean,
): string {
  let found: string | null = null;
  const visit = (handle: string): void => {
    if (found !== null) return;
    const node = dom.nodes.get(handle);
    if (!node) return;
    if (match(node)) {
      found = handle;
      return;
    }
    for (const child of node.children) visit(child);
  };
  for (const child of dom.nodes.get(dom.root)?.children ?? []) visit(child);
  if (found === null) throw new Error("no node matches");
  return found;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test("the demo compiles with its component and no unsupported WXSS", () => {
  const sample = loadSample(ROOT);

  assert.deepEqual(sample.app.pages, [HOME, DETAIL, ABOUT]);
  assert.equal(sample.app.qxColorScheme, "auto");

  for (const route of [HOME, DETAIL, ABOUT]) {
    const page = sample.pages.get(route);
    assert.ok(page, `${route} must compile`);
    assert.doesNotMatch(
      page!.css,
      /prefers-color-scheme/,
      "theme must use [data-theme]",
    );
    assert.doesNotMatch(
      page!.css,
      /\drpx\b/,
      "no rpx unit may survive compilation",
    );
  }

  const home = sample.pages.get(HOME)!;
  assert.match(
    home.css,
    /\[data-qchat-component="components\/task-row\/task-row"\]/,
    "the task-row WXSS is scoped to its wrapper",
  );
  assert.match(
    home.css,
    /\[data-theme="dark"\]\{/,
    "the dark palette is keyed on the root data-theme",
  );
  assert.match(
    home.css,
    /html\{[^}]*--bg:/,
    "the light palette lives on html so every page inherits it",
  );
  for (const route of [HOME, DETAIL, ABOUT]) {
    const page = sample.pages.get(route)!;
    assert.match(
      page.css,
      /position:sticky/,
      `${route} pins its header while the page scrolls`,
    );
  }
});

test("launching home seeds the list once and renders the shell", (t) => {
  const storage = new MemoryStorageAdapter();
  const host = createSampleHost(loadSample(ROOT), {
    storage,
    systemInfo: { statusBarHeight: 44 },
  });
  t.after(() => host.close());
  const dom = host.dom as MemoryDomAdapter;
  host.launch();

  assert.equal(host.route(), HOME);
  assert.equal(host.theme(), "light");

  const data = host.data() as Record<string, any>;
  assert.equal(data.statusBar, 44);
  assert.equal(data.tab, "home");
  assert.equal(data.preview.length, 4);
  assert.deepEqual(data.stats, { total: 4, done: 2, active: 2, percent: 50 });
  assert.equal(data.tags.length, 4);

  const snapshot = dom.snapshot();
  const text = textOf(snapshot);
  assert.match(text, /2 tasks left/);
  assert.match(text, /Home/);
  assert.match(text, /Tasks/);
  assert.match(text, /Me/);
  assert.ok(
    findByTag(snapshot, "wx-task-row"),
    "the component renders inside the list",
  );

  // The seed is written once, so a second launch reads the same list.
  const stored = JSON.parse(storage.read(TASKS_KEY) ?? "null");
  assert.ok(Array.isArray(stored));
  assert.equal(stored.length, 4);

  host.close();
});

test("an empty stored list stays empty instead of reseeding", (t) => {
  const storage = new MemoryStorageAdapter();
  storage.write(TASKS_KEY, "[]");
  const host = createSampleHost(loadSample(ROOT), { storage });
  t.after(() => host.close());
  host.launch();

  const data = host.data() as Record<string, any>;
  assert.equal(data.preview.length, 0);
  assert.deepEqual(data.stats, { total: 0, done: 0, active: 0, percent: 0 });

  host.close();
});

test("the tab bar switches panes and the filters hide what they should", (t) => {
  const host = createSampleHost(loadSample(ROOT));
  t.after(() => host.close());
  const dom = host.dom as MemoryDomAdapter;
  host.launch();

  dom.dispatch(handleByText(dom, "tab", "Tasks"), "tap");
  assert.equal(host.data().tab, "tasks");
  let text = textOf(dom.snapshot());
  assert.match(
    text,
    /Walk before lunch/,
    "the Tasks pane renders the full list",
  );
  assert.match(text, /Clear done \(2\)/);

  dom.dispatch(handleByText(dom, "chip-tab", "Done"), "tap");
  assert.equal(host.data().filter, "done");
  text = textOf(dom.snapshot());
  assert.match(text, /Plan the day/);
  assert.doesNotMatch(
    text,
    /Walk before lunch/,
    "the Active filter is applied",
  );

  dom.dispatch(handleByText(dom, "chip-tab", "Active"), "tap");
  text = textOf(dom.snapshot());
  assert.match(text, /Walk before lunch/);
  assert.doesNotMatch(text, /Plan the day/);

  host.close();
});

test("quick add, the component's events and storage all agree", async (t) => {
  const storage = new MemoryStorageAdapter();
  const host = createSampleHost(loadSample(ROOT), { storage });
  t.after(() => host.close());
  const dom = host.dom as MemoryDomAdapter;
  host.launch();

  dom.dispatch(dom.handleForTag("wx-input"), "input", { value: "Buy milk" });
  dom.dispatch(handleByClass(dom, "add-task"), "tap");

  let data = host.data() as Record<string, any>;
  assert.equal(data.tasks[0].title, "Buy milk");
  assert.equal(data.draft, "");
  assert.equal(data.stats.total, 5);
  assert.equal(data.toast, "Task added", "the in-page toast reports the add");
  assert.equal(data.toastVisible, true);

  // Toggling from the component reaches the page and rewrites storage.
  dom.dispatch(handleByClass(dom, "check"), "tap");
  data = host.data() as Record<string, any>;
  assert.equal(data.tasks[0].done, true);
  const stored = JSON.parse(storage.read(TASKS_KEY) ?? "[]");
  assert.equal(stored[0].title, "Buy milk");
  assert.equal(stored[0].done, true);

  // Removing the same row drops it from both the page and storage.
  dom.dispatch(handleByClass(dom, "remove"), "tap");
  data = host.data() as Record<string, any>;
  assert.equal(data.stats.total, 4);
  assert.equal(JSON.parse(storage.read(TASKS_KEY) ?? "[]").length, 4);

  host.close();
});

test("a row opens the detail page, which edits the same task", async (t) => {
  const host = createSampleHost(loadSample(ROOT));
  t.after(() => host.close());
  const dom = host.dom as MemoryDomAdapter;
  host.launch();

  dom.dispatch(handleByClass(dom, "body"), "tap");
  assert.equal(host.route(), DETAIL);

  let data = host.data() as Record<string, any>;
  assert.equal(data.found, true);
  assert.equal(data.title, "Plan the day");
  assert.equal(data.done, true);
  assert.equal(data.focusLabel, "10:00");

  dom.dispatch(dom.handleForTag("wx-textarea"), "input", {
    value: "Three things, no more.",
  });
  dom.dispatch(handleByClass(dom, "note-save"), "tap");
  await settle();
  assert.equal(host.events.at(-1)?.event, HOST_TOAST_EVENT);
  assert.equal(host.events.at(-1)?.payload.title, "Note saved");

  dom.dispatch(handleByClass(dom, "focus-toggle"), "tap");
  data = host.data() as Record<string, any>;
  assert.equal(data.focusRunning, true);
  dom.dispatch(handleByClass(dom, "focus-toggle"), "tap");
  assert.equal(host.data().focusRunning, false);
  dom.dispatch(handleByClass(dom, "focus-reset"), "tap");
  assert.equal(host.data().focusLeft, host.data().focusTotal);

  dom.dispatch(handleByClass(dom, "toggle-done"), "tap");
  await settle();
  assert.equal(host.data().done, false);
  assert.equal(host.events.at(-1)?.payload.title, "Back on the list");

  dom.dispatch(handleByClass(dom, "back"), "tap");
  assert.equal(host.route(), HOME);
  const home = host.data() as Record<string, any>;
  assert.equal(
    home.tasks[0].done,
    false,
    "the list shows the edit made on the detail page",
  );

  host.close();
});

test("deleting a task from the detail page pops back to the list", (t) => {
  const host = createSampleHost(loadSample(ROOT));
  t.after(() => host.close());
  const dom = host.dom as MemoryDomAdapter;
  host.launch();

  dom.dispatch(handleByClass(dom, "body"), "tap");
  dom.dispatch(handleByClass(dom, "task-delete"), "tap");
  assert.equal(host.data().sheetVisible, true);

  dom.dispatch(handleByClass(dom, "sheet-danger"), "tap");
  assert.equal(host.route(), HOME);
  const data = host.data() as Record<string, any>;
  assert.equal(data.stats.total, 3);

  host.close();
});

test("auto theme follows a dark host and the matrix page opens", (t) => {
  const host = createSampleHost(loadSample(ROOT), { hostTheme: "dark" });
  t.after(() => host.close());
  const dom = host.dom as MemoryDomAdapter;
  host.launch();

  assert.equal(host.theme(), "dark");
  assert.equal(dom.theme, "dark");

  const home = host.data() as Record<string, any>;
  assert.equal(
    home.statusBar,
    20,
    "the page falls back when the host has no status bar",
  );

  host.navigate(ABOUT);
  assert.equal(host.route(), ABOUT);
  const text = textOf(dom.snapshot());
  assert.match(text, /API MATRIX/);
  assert.match(text, /wx.showToast/);
  assert.match(text, /In-page sheet/);

  host.close();
});
