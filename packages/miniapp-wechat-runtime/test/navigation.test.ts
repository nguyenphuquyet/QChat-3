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

      // WAService keys every outbound publish by client id and flushes a
      // client's queue only from its `jsbridge:SYNC` subscription. A view
      // created after launch is a new client, so nothing may reach it until
      // the native host forwards that view's SYNC. The iOS and Android
      // bridges used to answer the page locally and drop the SYNC on the
      // floor, which left every `switchTab`/`navigateTo` page blank.
      const published: Array<{ event: string; ids: number[] }> = [];
      host.onPublish((entry) => {
        const ids = Array.isArray(entry.webviewIds)
          ? entry.webviewIds
          : entry.webviewIds === undefined
            ? []
            : [entry.webviewIds];
        published.push({ event: entry.event, ids });
      });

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

      const viewId = forward!.webviewId!;
      assert.ok(viewId >= 2);
      const forView = () =>
        published.filter((entry) => entry.ids.includes(viewId));
      assert.equal(
        forView().length,
        0,
        "no publish may reach a webview before its SYNC is forwarded",
      );

      // The native bridge forwards the view's own SYNC to the service with
      // the source id stamped in, which is what registers the client and
      // flushes the publishes queued for it.
      host.deliver(
        "custom_event_jsbridge:SYNC",
        { id: viewId, enableNTrans: false },
        viewId,
      );
      await waitFor(() =>
        forView().some(
          (entry) => entry.event === "custom_event_invokeWebviewMethod",
        )
          ? true
          : undefined,
      );

      for (const event of [
        "custom_event_jsbridge:ACK",
        "custom_event_onAppRoute",
        "custom_event_invokeWebviewMethod",
        "custom_event_vdSync",
        "custom_event_vdSyncBatch",
      ]) {
        assert.ok(
          forView().some((entry) => entry.event === event),
          `${event} must target the new webview`,
        );
      }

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
