import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildViewBundle,
  formatDiagnostic,
  scanRequires,
} from "../src/index.js";

function app(pages: string[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ pages, ...extra });
}

test("scanRequires records literals and flags a dynamic call", () => {
  const scan = scanRequires(`
    // require("./ignored")
    const a = require("./a");
    const b = require('../b.js');
    const text = "require('./not-a-module')";
    const tpl = \`require("./also-not")\`;
    const c = require(name);
    const d = require("./d" + suffix);
  `);
  assert.deepEqual(scan.literals, ["./a", "../b.js"]);
  assert.equal(scan.dynamic, true);
});

test("scanRequires does not confuse member calls or template expressions", () => {
  const scan = scanRequires(`
    obj.require("./member");
    const value = \`x\${require("./inside")}\`;
  `);
  assert.deepEqual(scan.literals, ["./inside"]);
  assert.equal(scan.dynamic, false);
});

test("a build compiles main and subpackage routes and marks their owner", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"], {
      subPackages: [{ root: "packageA", pages: ["pages/cat"] }],
    }),
    "app.js": "App({})",
    "app.wxss": ".app { color: red; }",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
    "pages/index/index.wxss": ".home { color: blue; }",
    "packageA/pages/cat.js": "Page({})",
    "packageA/pages/cat.wxml": "<view>cat</view>",
    "packageA/pages/cat.wxss": ".cat { color: green; }",
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, true, built.ok ? "" : formatDiagnostic(built.diagnostics[0]));
  if (!built.ok) return;

  assert.deepEqual(Object.keys(built.value.bundle.pages), [
    "pages/index/index",
    "packageA/pages/cat",
  ]);
  assert.equal(built.value.bundle.pages["pages/index/index"].package, undefined);
  assert.deepEqual(built.value.bundle.pages["packageA/pages/cat"].package, {
    root: "packageA",
    independent: false,
  });
  assert.deepEqual(built.value.bundle.subPackages, [
    { root: "packageA", pages: ["pages/cat"] },
  ]);

  // A normal subpackage still gets the app stylesheet; an independent one does
  // not (covered below).
  assert.match(built.value.bundle.pages["pages/index/index"].css, /\.app/);
  assert.match(built.value.bundle.pages["packageA/pages/cat"].css, /\.app/);
  assert.match(built.value.bundle.pages["packageA/pages/cat"].css, /\.cat/);
});

test("an independent page omits app.wxss and app-level components", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"], {
      subPackages: [{ root: "packageA", pages: ["pages/cat"], independent: true }],
    }),
    "app.js": "App({})",
    "app.wxss": ".app { color: red; }",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
    "packageA/pages/cat.js": "Page({})",
    "packageA/pages/cat.wxml": "<view>cat</view>",
    "packageA/pages/cat.wxss": ".cat { color: green; }",
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, true, built.ok ? "" : formatDiagnostic(built.diagnostics[0]));
  if (!built.ok) return;
  assert.deepEqual(built.value.bundle.pages["packageA/pages/cat"].package, {
    root: "packageA",
    independent: true,
  });
  assert.doesNotMatch(built.value.bundle.pages["packageA/pages/cat"].css, /\.app/);
  assert.match(built.value.bundle.pages["packageA/pages/cat"].css, /\.cat/);
});

test("a manifest without subpackages produces the old bundle shape", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"]),
    "app.js": "App({})",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, true, built.ok ? "" : formatDiagnostic(built.diagnostics[0]));
  if (!built.ok) return;
  assert.equal("subPackages" in built.value.bundle, false);
  assert.equal("package" in built.value.bundle.pages["pages/index/index"], false);
});

test("an independent page may not reach a component outside its root", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"], {
      subPackages: [{ root: "packageA", pages: ["pages/cat"], independent: true }],
    }),
    "app.js": "App({})",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
    "packageA/pages/cat.js": "Page({})",
    "packageA/pages/cat.json": JSON.stringify({ usingComponents: { card: "/components/card/card" } }),
    "packageA/pages/cat.wxml": "<card />",
    "components/card/card.js": "Component({})",
    "components/card/card.json": JSON.stringify({ component: true }),
    "components/card/card.wxml": "<view>card</view>",
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, false);
  if (built.ok) return;
  assert.match(built.diagnostics[0].message, /outside its root/);
});

test("an independent page may not require a module outside its root", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"], {
      subPackages: [{ root: "packageA", pages: ["pages/cat"], independent: true }],
    }),
    "app.js": "App({})",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
    "packageA/pages/cat.js": 'const shared = require("../../shared/util"); Page({});',
    "packageA/pages/cat.wxml": "<view>cat</view>",
    "shared/util.js": "module.exports = {};",
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, false);
  if (built.ok) return;
  assert.match(built.diagnostics[0].message, /outside its root/);
});

test("an independent page may not require npm or a root-relative module", () => {
  for (const request of ["lodash", "shared/util"]) {
    const files: Record<string, string> = {
      "app.json": app(["pages/index/index"], {
        subPackages: [{ root: "packageA", pages: ["pages/cat"], independent: true }],
      }),
      "app.js": "App({})",
      "pages/index/index.js": "Page({})",
      "pages/index/index.wxml": "<view>home</view>",
      "packageA/pages/cat.js": `const m = require("${request}"); Page({});`,
      "packageA/pages/cat.wxml": "<view>cat</view>",
    };
    const built = buildViewBundle((path) => files[path] ?? null);
    assert.equal(built.ok, false, request);
    if (built.ok) continue;
    assert.match(built.diagnostics[0].message, /may not require/, request);
  }
});

test("an independent page may require its own files recursively", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"], {
      subPackages: [{ root: "packageA", pages: ["pages/cat"], independent: true }],
    }),
    "app.js": "App({})",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
    "packageA/pages/cat.js": 'const util = require("./util"); Page({});',
    "packageA/pages/cat.wxml": "<view>cat</view>",
    "packageA/pages/util.js": 'const deep = require("../../packageA/lib/deep"); module.exports = deep;',
    "packageA/lib/deep.js": "module.exports = {};",
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, true, built.ok ? "" : formatDiagnostic(built.diagnostics[0]));
});

test("an independent page may not import app.wxss", () => {
  const files: Record<string, string> = {
    "app.json": app(["pages/index/index"], {
      subPackages: [{ root: "packageA", pages: ["pages/cat"], independent: true }],
    }),
    "app.js": "App({})",
    "app.wxss": ".app { color: red; }",
    "pages/index/index.js": "Page({})",
    "pages/index/index.wxml": "<view>home</view>",
    "packageA/pages/cat.js": "Page({})",
    "packageA/pages/cat.wxml": "<view>cat</view>",
    "packageA/pages/cat.wxss": '@import "../../app.wxss";',
  };
  const built = buildViewBundle((path) => files[path] ?? null);
  assert.equal(built.ok, false);
  if (built.ok) return;
  assert.match(built.diagnostics[0].message, /outside its root/);
});
