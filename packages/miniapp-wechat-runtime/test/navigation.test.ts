import assert from "node:assert/strict";
import { test } from "node:test";
import { compileApp, createServiceHost } from "../src/index.js";
import { createMultiPageApp } from "./fixtures.js";
import { baseLibrary, openEntryPage, skip, toolchain, waitFor } from "./helpers.js";

const FIRST = "pages/index/index";
const SECOND = "pages/second/second";

test(
  "navigateTo/navigateBack drives the real multi-page stack",
  { skip },
  async () => {
    const app = createMultiPageApp();
    const host = createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: app.root,
      routes: app.routes,
      entryRoute: FIRST,
    });
    const logs = () => host.getLogs().join("\n");

    try {
      const compiled = compileApp({
        toolchain: toolchain!,
        appRoot: app.root,
      });
      // The host assembled its own bundle; also prove the compiler saw both
      // pages so this test covers WXML/WXSS output, not just the runtime.
      assert.deepEqual(compiled.routes, [FIRST, SECOND]);
      assert.deepEqual(compiled.wxml.entries, [
        `./${FIRST}.wxml`,
        `./${SECOND}.wxml`,
      ]);

      host.boot();
      openEntryPage(host, FIRST, 1);
      await waitFor(() =>
        /FIRST_ONLOAD/.test(logs()) ? true : undefined,
      );

      assert.deepEqual(
        host.getPageStack().map((page) => page.route),
        [FIRST],
      );
      assert.equal(host.evaluate("getCurrentPages().length"), 1);

      // Call the page method registered by the per-route require.
      host.evaluate("getCurrentPages()[0].go()");
      await waitFor(() =>
        /SECOND_ONLOAD/.test(logs()) ? true : undefined,
      );

      assert.match(logs(), /FIRST_ONHIDE/);
      assert.match(logs(), /SECOND_ONLOAD \{"x":"1"\}/);
      assert.match(logs(), /SECOND_ONSHOW/);
      assert.deepEqual(
        host.getPageStack().map((page) => page.route),
        [FIRST, SECOND],
      );
      assert.equal(host.evaluate("getCurrentPages().length"), 2);
      assert.equal(host.evaluate("getCurrentPages()[1].data.msg"), "second");
      assert.equal(host.evaluate("getCurrentPages()[1].options.x"), "1");

      const forward = host.navigation.find(
        (entry) => entry.type === "navigateTo",
      );
      assert.ok(forward?.ok);
      assert.equal(forward?.route, SECOND);
      assert.equal(forward?.query?.x, "1");

      host.evaluate("getCurrentPages()[1].back()");
      await waitFor(() =>
        /SECOND_ONUNLOAD/.test(logs()) ? true : undefined,
      );

      assert.match(logs(), /FIRST_ONSHOW/);
      assert.deepEqual(
        host.getPageStack().map((page) => page.route),
        [FIRST],
      );
      assert.equal(host.evaluate("getCurrentPages().length"), 1);

      const back = host.navigation.find(
        (entry) => entry.type === "navigateBack",
      );
      assert.ok(back?.ok);
      assert.equal(back?.route, FIRST);

      // The library refuses to navigate back from the first page.
      const atRoot = host.nativeCore.invokeHandler(
        "navigateBack",
        { delta: 1 },
        undefined,
      ) as { errMsg: string };
      assert.match(atRoot.errMsg, /cannot navigate back at first page/);
    } finally {
      host.dispose();
      app.cleanup();
    }
  },
);
