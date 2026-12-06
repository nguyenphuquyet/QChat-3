import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import {
  compileApp,
  findToolchain,
  parseWcscOutput,
  unescapeWxssLiteral,
} from "../src/index.js";
import { createProbeApp } from "./fixtures.js";

const ROUTE = "pages/index/index";

test("unescapes the JS string-literal escapes wcsc emits", () => {
  const raw = String.raw`a\x22b\x3dc\x27d\x3c e\x3e\nf\rg\\h\x5ci`;
  assert.equal(unescapeWxssLiteral(raw), "a\"b=c'd< e>\nf\rg\\h\\i");
});

test("keeps a backslash that is not part of an escape", () => {
  assert.equal(unescapeWxssLiteral(String.raw`a\qb`), String.raw`a\qb`);
});

test("parses wcsc key=value stdout", () => {
  const pairs = parseWcscOutput(
    "version=v0.4me_20200724_db=comm=COMM_CODE=pages/index/index.wxss=PAGE_CODE=./app.wxss=APP_CODE=",
  );
  assert.deepEqual(pairs, {
    version: "v0.4me_20200724_db",
    comm: "COMM_CODE",
    "pages/index/index.wxss": "PAGE_CODE",
    "./app.wxss": "APP_CODE",
  });
});

const toolchain = findToolchain();
const skip = toolchain
  ? false
  : "WeChat DevTools compiler binaries are not installed";

test("compiles WXML/WXSS with the installed toolchain", { skip }, () => {
  const app = createProbeApp();
  try {
    const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });

    assert.deepEqual(compiled.routes, [ROUTE]);
    assert.ok(fs.existsSync(compiled.wxml.file), "combined WXML bundle exists");
    assert.deepEqual(compiled.wxml.entries, [`./${ROUTE}.wxml`]);
    assert.ok(compiled.wxml.bytes > 0);
    assert.ok(compiled.wxml.args.includes("--split"));

    // The combined bundle must expose a `$gwx` that resolves the ./ entry key.
    const sandbox: Record<string, unknown> = {
      console,
      __WXML_GLOBAL__: {
        entrys: {},
        defines: {},
        modules: {},
        ops_set: {},
        ops_cached: {},
        ops_init: {},
        total_ops: 0,
      },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(compiled.wxml.file, "utf8"), sandbox);
    const gwx = sandbox.$gwx as (key: string) => unknown;
    assert.equal(typeof gwx, "function");
    assert.equal(typeof gwx(`./${ROUTE}.wxml`), "function");
    assert.equal(gwx(ROUTE + ".wxml"), undefined);

    // WXSS artifacts.
    assert.ok(compiled.wxss, "wxss compiled");
    assert.match(compiled.wxss!.version, /^v0\.4me/);
    assert.ok(fs.existsSync(compiled.wxss!.commFile));
    const commSource = fs.readFileSync(compiled.wxss!.commFile, "utf8");
    assert.match(commSource, /setCssToHead/);
    // `app.wxss` is compiled as wcsc's trailing import, so the global rules
    // (font, CSS variables, reset) are applied when `wxss.comm.js` loads.
    // Without this the page falls back to the browser's serif default.
    assert.match(commSource, /#fafafa/);
    assert.match(commSource, /path:"\.\/app\.wxss"/);

    const pageFile = compiled.wxss!.pageFiles[ROUTE];
    assert.ok(pageFile, "per-page wxss artifact exists");
    const pageSource = fs.readFileSync(pageFile!, "utf8");
    assert.match(pageSource, /setCssToHead/);
    assert.match(pageSource, /color: red/);
    assert.match(
      pageSource,
      new RegExp(`__wxAppCode__\\["${ROUTE}\\.wxss"\\]`),
    );

    assert.ok(compiled.wxss!.appWxssFile, "app wxss artifact exists");
    const appSource = fs.readFileSync(compiled.wxss!.appWxssFile!, "utf8");
    assert.match(appSource, /setCssToHead/);
    assert.match(appSource, /#fafafa/);
    assert.match(appSource, /__wxAppCode__\["app\.wxss"\]/);
  } finally {
    app.cleanup();
  }
});

test("strips a UTF-8 BOM that wcsc rejects", { skip }, () => {
  const app = createProbeApp();
  try {
    const wxssPath = `${app.root}/${ROUTE}.wxss`;
    fs.writeFileSync(
      wxssPath,
      Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(".hi{color:red}"),
      ]),
    );

    const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });
    assert.deepEqual(compiled.wxss!.bomStripped, [ROUTE]);
    assert.equal(fs.readFileSync(wxssPath)[0], 0x2e, "BOM removed from source");
  } finally {
    app.cleanup();
  }
});

test("compiles multiple pages in one wcc/wcsc pass", { skip }, () => {
  const app = createProbeApp();
  const second = "pages/second/second";
  try {
    const secondDir = `${app.root}/pages/second`;
    fs.mkdirSync(secondDir, { recursive: true });
    fs.writeFileSync(
      `${secondDir}/second.wxml`,
      '<view class="second">second</view>',
    );
    fs.writeFileSync(`${secondDir}/second.wxss`, ".second { color: blue; }");
    fs.writeFileSync(`${secondDir}/second.js`, "Page({ data: {} });");
    fs.writeFileSync(
      `${app.root}/app.json`,
      JSON.stringify({ pages: [ROUTE, second] }),
    );

    const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });

    assert.deepEqual(compiled.wxml.entries, [
      `./${ROUTE}.wxml`,
      `./${second}.wxml`,
    ]);

    const sandbox: Record<string, unknown> = {
      console,
      __WXML_GLOBAL__: {
        entrys: {},
        defines: {},
        modules: {},
        ops_set: {},
        ops_cached: {},
        ops_init: {},
        total_ops: 0,
      },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(compiled.wxml.file, "utf8"), sandbox);
    const gwx = sandbox.$gwx as (key: string) => unknown;
    assert.equal(typeof gwx(`./${ROUTE}.wxml`), "function");
    assert.equal(typeof gwx(`./${second}.wxml`), "function");

    assert.deepEqual(
      Object.keys(compiled.wxss!.pageFiles).sort(),
      [ROUTE, second].sort(),
    );
  } finally {
    app.cleanup();
  }
});
