import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveCodeJson } from "../src/index.js";

function fixture(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-codejson-"));
}

function write(root: string, file: string, content: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

test("a page inherits app.json usingComponents", () => {
  const root = fixture();
  try {
    write(root, "pages/home/index.json", "{}");
    const document = resolveCodeJson({
      appRoot: root,
      id: "pages/home/index",
      app: {
        usingComponents: {
          "x-icon": "/components/x-icon/index",
          "nav-bar": "/components/nav-bar/index",
        },
      },
    });
    assert.deepEqual(document.usingComponents, {
      "x-icon": "/components/x-icon/index",
      "nav-bar": "/components/nav-bar/index",
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the page's own usingComponents wins over the app-level map", () => {
  const root = fixture();
  try {
    write(
      root,
      "pages/home/index.json",
      JSON.stringify({
        usingComponents: { "x-icon": "../../components/icon/index" },
      }),
    );
    const document = resolveCodeJson({
      appRoot: root,
      id: "pages/home/index",
      app: {
        usingComponents: {
          "x-icon": "/components/x-icon/index",
          "nav-bar": "/components/nav-bar/index",
        },
      },
    });
    assert.deepEqual(document.usingComponents, {
      "x-icon": "../../components/icon/index",
      "nav-bar": "/components/nav-bar/index",
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("app-level component paths resolve against the declaring file", () => {
  const root = fixture();
  try {
    write(
      root,
      "components/nav-bar/index.json",
      JSON.stringify({ component: true }),
    );
    const document = resolveCodeJson({
      appRoot: root,
      id: "components/nav-bar/index",
      app: { usingComponents: { "x-icon": "components/x-icon/index" } },
    });
    assert.equal(
      (document.usingComponents as Record<string, string>)["x-icon"],
      "../x-icon/index",
    );
    assert.equal(document.component, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("app.json componentPlaceholder is spread into every route", () => {
  const root = fixture();
  try {
    write(
      root,
      "pages/home/index.json",
      JSON.stringify({ componentPlaceholder: { ads: "view" } }),
    );
    const document = resolveCodeJson({
      appRoot: root,
      id: "pages/home/index",
      app: { componentPlaceholder: { ads: "image", chart: "view" } },
    });
    assert.deepEqual(document.componentPlaceholder, {
      ads: "view",
      chart: "view",
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
