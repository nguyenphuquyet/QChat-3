import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import { compileApp, createServiceHost } from "../src/index.js";
import { createWxsApp } from "./fixtures.js";
import { baseLibrary, openEntryPage, skip, toolchain, waitFor } from "./helpers.js";

const PAGE = "pages/index/index";

function collectText(node: unknown, out: string[]): void {
  if (typeof node === "string") {
    out.push(node);
    return;
  }
  if (!node) return;
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return;
  }
  if (typeof node === "object") {
    const record = node as { children?: unknown };
    if (record.children) collectText(record.children, out);
  }
}

test(
  "compiles WXS with -ds and evaluates it from the WXML template",
  { skip },
  async () => {
    const app = createWxsApp();
    const host = createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: app.root,
      routes: app.routes,
      entryRoute: PAGE,
    });

    try {
      const compiled = compileApp({
        toolchain: toolchain!,
        appRoot: app.root,
      });

      assert.deepEqual(compiled.wxs, ["utils"]);
      assert.ok(compiled.wxml.args.includes("-ds"), "-ds passed to wcc");
      assert.ok(compiled.wxml.args.includes("./utils.wxs"));
      assert.ok(compiled.wxml.args.indexOf("./utils.wxs") > compiled.wxml.args.indexOf("-cc"));
      assert.deepEqual(compiled.wxml.wxsEntries, ["./utils.wxs"]);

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
      const gwx = sandbox.$gwx as (path: string) => (data: unknown) => unknown;
      const render = gwx(`./${PAGE}.wxml`);
      const text: string[] = [];
      collectText(render({ a: 1, b: 2, name: "wxs" }), text);
      assert.ok(text.includes("3"), `texts: ${JSON.stringify(text)}`);
      assert.ok(text.includes("hi wxs"), `texts: ${JSON.stringify(text)}`);

      host.boot();
      openEntryPage(host, PAGE, 1);
      const batch = await waitFor(() =>
        host.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
      );
      assert.ok(
        Array.isArray((batch.payload as { data: unknown[] }).data),
        "WXS page still yields a vdSyncBatch",
      );
      assert.match(host.getLogs().join("\n"), /APPSERVICE_OK/);
    } finally {
      host.dispose();
      app.cleanup();
    }
  },
);
