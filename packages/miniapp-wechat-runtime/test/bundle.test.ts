import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import {
  packageBundle,
  readBundleManifest,
  createServiceHost,
  writeBundleArchive,
} from "../src/index.js";
import { createComponentApp, createTabBarApp } from "./fixtures.js";
import { baseLibrary, openEntryPage, skip, toolchain, waitFor } from "./helpers.js";

const PAGE = "pages/index/index";
const COMPONENT = "components/my-comp/my-comp";

test(
  "packages a runnable bundle with a Base Library manifest",
  { skip },
  async () => {
    const app = createComponentApp();
    const hostRef: { current?: ReturnType<typeof createServiceHost> } = {};
    try {
      const result = packageBundle({
        toolchain: toolchain!,
        baseLibrary: baseLibrary!,
        appRoot: app.root,
      });

      for (const file of [
        "manifest.json",
        "app-config.json",
        "app-service.js",
        "app.wxml.js",
        "wxss.comm.js",
        `${PAGE}.wxss.js`,
        `${COMPONENT}.wxss.js`,
        `${PAGE}.json`,
        `${COMPONENT}.json`,
      ]) {
        assert.ok(
          fs.existsSync(path.join(result.outDir, file)),
          `${file} exists`,
        );
      }

      const manifest = readBundleManifest(result.outDir);
      assert.equal(manifest.format, "qchat-miniapp-bundle");
      assert.equal(manifest.formatVersion, 1);
      assert.deepEqual(manifest.pages, [PAGE]);
      assert.deepEqual(manifest.components, [COMPONENT]);
      assert.equal(manifest.entryPage, PAGE);
      assert.equal(manifest.baseLibrary.version, "2.25.3");
      assert.equal(manifest.baseLibrary.updateTime, "2022.8.17 12:46:00");
      assert.equal(manifest.baseLibrary.service.name, "WAService.js");
      assert.equal(manifest.baseLibrary.service.bytes, 3_154_103);
      assert.match(manifest.baseLibrary.service.sha256, /^[0-9a-f]{64}$/);
      assert.equal(manifest.baseLibrary.webview.name, "WAWebview.js");
      assert.equal(manifest.baseLibrary.webview.bytes, 2_407_284);
      assert.match(manifest.toolchain.wcc.sha256, /^[0-9a-f]{64}$/);
      assert.match(manifest.toolchain.wcsc.sha256, /^[0-9a-f]{64}$/);
      assert.equal(manifest.toolchain.wxssVersion, "v0.4me_20200724_db");

      for (const file of [
        "app-service.js",
        "app-config.json",
        "app.wxml.js",
        "wxss.comm.js",
        `${PAGE}.wxss.js`,
        `${COMPONENT}.wxss.js`,
        `${PAGE}.json`,
        `${COMPONENT}.json`,
      ]) {
        assert.match(manifest.artifacts[file]!.sha256, /^[0-9a-f]{64}$/);
      }

      const appService = fs.readFileSync(result.appServiceFile, "utf8");
      assert.match(appService, /require\("pages\/index\/index\.js"\)/);
      assert.match(appService, /require\("components\/my-comp\/my-comp\.js"\)/);
      assert.match(appService, /__wxAppCode__\["pages\/index\/index\.json"\]/);
      assert.match(appService, /"my-comp"/);
      // The shipped bundle teaches `type="2d"` canvases to draw through the
      // view; without it a canvas node has no surface in a two-WebView host.
      assert.match(appService, /wx\.__qchatCanvasBridge = true/);

      const appConfig = JSON.parse(
        fs.readFileSync(path.join(result.outDir, "app-config.json"), "utf8"),
      ) as {
        entryPagePath: string;
        pages: string[];
        components: string[];
        tabBar: unknown;
      };
      assert.equal(appConfig.entryPagePath, PAGE);
      assert.deepEqual(appConfig.pages, [PAGE]);
      assert.deepEqual(appConfig.components, [COMPONENT]);
      assert.equal(appConfig.tabBar, null);

      // The manifest digest matches the bytes on disk.
      const digest = createHash("sha256")
        .update(fs.readFileSync(result.appServiceFile))
        .digest("hex");
      assert.equal(manifest.artifacts["app-service.js"]!.sha256, digest);

      // The packaged app-service is directly evaluable by the server host.
      const host = createServiceHost({
        baseLibrary: baseLibrary!,
        appRoot: app.root,
        routes: app.routes,
        components: manifest.components,
        appServiceFile: result.appServiceFile,
      });
      hostRef.current = host;
      host.boot();
      openEntryPage(host, PAGE, 1);
      const batch = await waitFor(() =>
        host.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
      );
      assert.ok(Array.isArray((batch.payload as { data: unknown[] }).data));
      assert.equal(host.evaluate("getCurrentPages()[0].data.msg"), "page");
      assert.equal(host.evaluate("getCurrentPages()[0].data.n"), 7);

      assert.throws(() => {
        const bad = path.join(result.outDir, "bad-manifest.json");
        fs.writeFileSync(bad, JSON.stringify({ format: "other" }));
        readBundleManifest(bad);
      }, /not a qchat-miniapp-bundle manifest/);
    } finally {
      hostRef.current?.dispose();
      app.cleanup();
    }
  },
);

test(
  "packages the custom tab bar and its image assets",
  { skip },
  () => {
    const app = createTabBarApp();
    try {
      const result = packageBundle({
        toolchain: toolchain!,
        baseLibrary: baseLibrary!,
        appRoot: app.root,
      });

      // `tabBar.custom: true` is a convention, not a `usingComponents` entry:
      // the compiler has to add `custom-tab-bar/index` itself.
      assert.deepEqual(result.manifest.components, ["custom-tab-bar/index"]);
      assert.ok(
        fs.existsSync(
          path.join(result.outDir, "custom-tab-bar/index.wxss.js"),
        ),
        "custom tab bar stylesheet compiled",
      );
      assert.ok(
        fs.existsSync(path.join(result.outDir, "custom-tab-bar/index.json")),
        "custom tab bar JSON copied for __wxAppCode__",
      );

      // WXML `/images/...` is resolved against the package root on the phone.
      assert.ok(
        fs.existsSync(path.join(result.outDir, "images/tab-home.svg")),
        "static image copied into the bundle",
      );
      assert.match(
        result.manifest.artifacts["images/tab-home.svg"]!.sha256,
        /^[0-9a-f]{64}$/,
      );

      const appConfig = JSON.parse(
        fs.readFileSync(path.join(result.outDir, "app-config.json"), "utf8"),
      ) as { tabBar?: { custom?: boolean } };
      assert.equal(appConfig.tabBar?.custom, true);

      const pageJson = JSON.parse(
        fs.readFileSync(
          path.join(result.outDir, "pages/home/index.json"),
          "utf8",
        ),
      ) as Record<string, unknown>;
      assert.deepEqual(pageJson, { usingComponents: {} });

      const archive = writeBundleArchive(result.outDir);
      assert.ok(archive.files >= 8);
    } finally {
      app.cleanup();
    }
  },
);
