import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { buildAppServiceSource } from "../src/index.js";

const PAGE = "pages/index/index";
const COMPONENT = "components/my-comp/my-comp";

function write(root: string, file: string, content: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

/**
 * A packaged bundle never carries per-route `.wxml` files: the compiler fuses
 * every template into one `app.wxml.js`. Registration must therefore ask
 * `$gwx`, not the filesystem, or `usingComponents` disappears and every custom
 * component renders as raw inline markup.
 */
test("registers WXML and JSON without per-route .wxml files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-reg-"));
  try {
    write(
      root,
      "app.json",
      JSON.stringify({
        pages: [PAGE],
        usingComponents: {},
      }),
    );
    write(
      root,
      "app.wxml.js",
      [
        "var __render = {};",
        "var $gwx = function (key) { return __render[key]; };",
        `__render[${JSON.stringify(`./${PAGE}.wxml`)}] = function () {};`,
        `__render[${JSON.stringify(`./${COMPONENT}.wxml`)}] = function () {};`,
        "",
      ].join("\n"),
    );
    write(
      root,
      `${PAGE}.json`,
      JSON.stringify({ usingComponents: { "my-comp": `/${COMPONENT}` } }),
    );
    write(root, `${COMPONENT}.json`, JSON.stringify({ component: true }));

    // The real compiler output: no `*.wxml` on disk.
    assert.equal(
      fs.readdirSync(root).filter((file) => file.endsWith(".wxml")).length,
      0,
    );

    const source = buildAppServiceSource({
      appRoot: root,
      routes: [PAGE],
      components: [COMPONENT],
    });

    const sandbox: Record<string, unknown> = {
      console,
    };
    sandbox.globalThis = sandbox;
    sandbox.global = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);

    const appCode = sandbox.__wxAppCode__ as Record<string, unknown>;
    assert.equal(typeof appCode[`${PAGE}.wxml`], "function", "page WXML");
    assert.equal(
      typeof appCode[`${COMPONENT}.wxml`],
      "function",
      "component WXML",
    );
    const pageJson = appCode[`${PAGE}.json`] as {
      usingComponents?: Record<string, string>;
    };
    assert.equal(
      pageJson.usingComponents?.["my-comp"],
      `/${COMPONENT}`,
      "real page JSON with usingComponents",
    );
    assert.equal(
      (appCode[`${COMPONENT}.json`] as { component?: boolean }).component,
      true,
      "real component JSON",
    );

    // A route that was not compiled into the bundle must stay unregistered.
    assert.equal(appCode["./pages/missing/index.wxml"], undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/**
 * A project that has already been built keeps a full bundle under `.qchat`
 * (the Studio's build cache). That directory holds another copy of
 * `app-service.js`, which is the assembled service itself: inlining it nests a
 * whole bundle inside the next one and drags every stale page registration
 * along. Generated artifacts are recognised by name, wherever they live.
 */
test("ignores build output and generated artifacts when collecting modules", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-skips-"));
  try {
    write(root, "app.json", JSON.stringify({ pages: [PAGE] }));
    write(root, "app.wxml.js", "var $gwx = function () {};");
    write(root, `${PAGE}.json`, "{}");
    write(root, `${PAGE}.js`, "Page({});");
    write(root, ".qchat/build/bundle/app-service.js", "STALE_CACHE_MARKER();");
    write(root, "dist/app-service.js", "STALE_NESTED_MARKER();");
    write(root, "vendor/legacy.wxss.js", "STALE_WXSS_MARKER();");

    const source = buildAppServiceSource({
      appRoot: root,
      routes: [PAGE],
      components: [],
    });

    assert.ok(!source.includes("STALE_CACHE_MARKER"), "build cache ignored");
    assert.ok(!source.includes("STALE_NESTED_MARKER"), "nested bundle ignored");
    assert.ok(!source.includes("STALE_WXSS_MARKER"), "compiled WXSS ignored");
    assert.ok(
      source.includes(`define(${JSON.stringify(`${PAGE}.js`)}`),
      "user module still collected",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
