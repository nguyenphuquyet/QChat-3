import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import { compileApp, createServiceHost } from "../src/index.js";
import { createComponentApp, createGlobalComponentApp } from "./fixtures.js";
import { baseLibrary, openEntryPage, skip, toolchain, waitFor } from "./helpers.js";

const PAGE = "pages/index/index";
const COMPONENT = "components/my-comp/my-comp";

function loadGwx(file: string): (path: string) => unknown {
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
  vm.runInContext(fs.readFileSync(file, "utf8"), sandbox);
  return sandbox.$gwx as (path: string) => unknown;
}

test(
  "compiles a custom component and registers it in the app-service",
  { skip },
  async () => {
    const app = createComponentApp();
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

      assert.deepEqual(compiled.components, [COMPONENT]);
      assert.deepEqual(compiled.wxml.entries, [
        `./${PAGE}.wxml`,
        `./${COMPONENT}.wxml`,
      ]);
      const split = compiled.wxml.args[2]!;
      assert.equal(
        compiled.wxml.config,
        ["1", `./${PAGE}.wxml`, "1", "my-comp"].join(split),
      );
      assert.deepEqual(
        Object.keys(compiled.wxss!.pageFiles).sort(),
        [PAGE, COMPONENT].sort(),
      );
      assert.match(
        fs.readFileSync(compiled.wxss!.pageFiles[COMPONENT]!, "utf8"),
        /color: blue/,
      );

      const gwx = loadGwx(compiled.wxml.file) as (
        path: string,
      ) => ((data: unknown) => unknown) | undefined;
      const pageRender = gwx(`./${PAGE}.wxml`);
      const componentRender = gwx(`./${COMPONENT}.wxml`);
      assert.equal(typeof pageRender, "function");
      assert.equal(typeof componentRender, "function");

      const pageTree = JSON.stringify(pageRender!({ msg: "page", n: 7 }));
      assert.match(pageTree, /wx-my-comp/);
      assert.match(pageTree, /"n":7/);

      const componentTree = JSON.stringify(
        componentRender!({ prefix: "comp", n: 7 }),
      );
      assert.match(componentTree, /comp n=7/);

      host.boot();
      openEntryPage(host, PAGE, 1);
      const batch = await waitFor(() =>
        host.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
      );

      // The component's JSON/WXML were registered from the official boot
      // sequence, and its constructor executed.
      assert.equal(
        host.evaluate(
          `__wxAppCode__[${JSON.stringify(`${COMPONENT}.json`)}].component`,
        ),
        true,
      );
      assert.equal(
        host.evaluate(
          `typeof __wxAppCode__[${JSON.stringify(`${COMPONENT}.wxml`)}]`,
        ),
        "function",
      );
      assert.equal(host.evaluate("getCurrentPages()[0].data.n"), 7);

      const ops = (batch.payload as { data: unknown[] }).data;
      const componentDefs = ops.filter(
        (op): op is [number, unknown, Array<{ is?: string }>] =>
          Array.isArray(op) && op[0] === 21,
      );
      assert.ok(
        componentDefs.some((op) =>
          op[2].some((entry) => /my-comp/.test(String(entry.is ?? ""))),
        ),
        "component definition appears in the vdSyncBatch",
      );
    } finally {
      host.dispose();
      app.cleanup();
    }
  },
);

/**
 * NOVAX declares `<nav-bar>`, `<x-icon>` and friends once in `app.json` and
 * leaves every page JSON empty. Both realms resolve a route's components from
 * `__wxAppCode__["<route>.json"].usingComponents`, so a page that does not
 * inherit the app-level map reports none: the service then never instantiates
 * the component and the view renders `<nav-bar>` as an unknown tag — its slot
 * content inline at the top of the page, with no component WXSS and no data.
 */
test(
  "inherits app.json usingComponents so a global component instantiates",
  { skip },
  async () => {
    const app = createGlobalComponentApp();
    const host = createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: app.root,
      routes: app.routes,
      entryRoute: PAGE,
    });

    try {
      compileApp({ toolchain: toolchain!, appRoot: app.root });
      host.boot();

      const registered = JSON.parse(
        String(
          host.evaluate(
            `JSON.stringify(__wxAppCode__[${JSON.stringify(`${PAGE}.json`)}] || {})`,
          ),
        ),
      ) as { usingComponents?: Record<string, string> };
      assert.equal(
        registered.usingComponents?.["my-comp"],
        `/${COMPONENT}`,
        "page JSON carries the inherited app-level component",
      );

      openEntryPage(host, PAGE, 1);
      const batch = await waitFor(() =>
        host.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
      );
      const ops = (batch.payload as { data: unknown[] }).data;
      const componentDefs = ops.filter(
        (op): op is [number, unknown, Array<{ is?: string }>] =>
          Array.isArray(op) && op[0] === 21,
      );
      assert.ok(
        componentDefs.some((op) =>
          op[2].some((entry) => /my-comp/.test(String(entry.is ?? ""))),
        ),
        "the service instantiates the app-level component",
      );
    } finally {
      host.dispose();
      app.cleanup();
    }
  },
);
