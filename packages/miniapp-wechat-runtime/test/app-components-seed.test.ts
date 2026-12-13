import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  buildAppServiceSource,
  compileApp,
  createServiceHost,
  type ServiceHost,
} from "../src/index.js";
import { createGlobalComponentApp } from "./fixtures.js";
import {
  baseLibrary,
  openEntryPage,
  skip,
  toolchain,
  waitFor,
} from "./helpers.js";

const PAGE = "pages/index/index";
const COMPONENT = "components/my-comp/my-comp";
const USING = { "my-comp": `/${COMPONENT}` };
const IDS = [PAGE, COMPONENT];

function hostSource(file: string): string {
  return fs
    .readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
}

/**
 * Read the seed script out of a native service host.
 *
 * The Android and iOS hosts cannot share code, so both own a copy of the
 * script; reading it back here keeps the test on the bytes that actually ship
 * instead of a TS re-implementation that could drift.
 */
function hostScript(
  file: string,
  marker: string,
  using: Record<string, string>,
  ids: readonly string[],
): string {
  const source = hostSource(file);
  const fn = source.indexOf(marker);
  assert.ok(fn >= 0, `${file} declares ${marker}`);
  const open = source.indexOf('"""', fn);
  const close = source.indexOf('"""', open + 3);
  assert.ok(open > fn && close > open, `${file} returns the script raw`);
  const json = JSON.stringify(using);
  const list = JSON.stringify(ids);
  const script = source
    .slice(open + 3, close)
    // Kotlin raw string placeholders.
    .replace(/\$\{WechatJson\.scriptJson\(using\)\}/g, json)
    .replace(/\$\{WechatJson\.scriptJson\(ids\)\}/g, list)
    // Swift string interpolation.
    .replace(/\\\(WechatJson\.scriptJson\(app\)\)/g, json)
    .replace(/\\\(WechatJson\.scriptJson\(ids\)\)/g, list);
  assert.ok(!script.includes("WechatJson"), `${file} placeholders resolved`);
  return script;
}

const android = hostScript(
  "android/src/main/kotlin/com/qchat/miniapp/wechat/WechatServiceHost.kt",
  "private fun appComponentsSeedScript()",
  USING,
  IDS,
);
const swift = hostScript(
  "ios/Sources/qchat_miniapp_wechat_runtime/WechatServiceHost.swift",
  "private func appComponentsSeedScript()",
  USING,
  IDS,
);

/** Compare two scripts ignoring the hosts' own indentation. */
function normalize(source: string): string {
  return source.replace(/\s+/g, " ").trim();
}

/**
 * Write the kernel of a pre-`src/code-json.ts` bundle: the page's own JSON is
 * `{}` and the components only exist in `app.json`, exactly like the published
 * NOVAX bundle.
 */
function legacyService(
  appRoot: string,
  wxmlFile: string,
  routes: string[],
  components: string[],
): string {
  const source = buildAppServiceSource({
    appRoot,
    wxmlFile,
    routes,
    components,
  });
  const marker = `__wxAppCode__["${PAGE}.json"] = `;
  const at = source.indexOf(marker);
  assert.ok(at >= 0, "the generated service assigns the page JSON");
  const lineEnd = source.indexOf("\n", at);
  const legacy = `${source.slice(0, at + marker.length)}{};${source.slice(lineEnd)}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-legacy-"));
  const file = path.join(dir, "app-service.js");
  fs.writeFileSync(file, legacy);
  return file;
}

/** Component definitions the service announced in its `vdSyncBatch` stream. */
function definitions(host: ServiceHost): Set<string> {
  const found = new Set<string>();
  for (const entry of host.publishSink) {
    if (!/vdSyncBatch$/.test(entry.event)) continue;
    for (const op of (entry.payload as { data?: unknown[] }).data ?? []) {
      if (!Array.isArray(op) || op[0] !== 21) continue;
      for (const def of op[2] as Array<{ is?: string }>) {
        if (def.is) found.add(def.is);
      }
    }
  }
  return found;
}

/**
 * Boot the legacy bundle, optionally seeding it first, exactly like the page
 * does: `<script>` before `app-service.js`. Returns the announced definitions
 * and the entry page's code JSON.
 */
async function bootLegacy(
  script: string | null,
): Promise<{ defs: Set<string>; entry: Record<string, unknown> }> {
  const app = createGlobalComponentApp();
  let host: ServiceHost | undefined;
  let serviceFile: string | undefined;
  try {
    const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });
    serviceFile = legacyService(
      app.root,
      compiled.wxml.file,
      compiled.routes,
      compiled.components,
    );
    host = createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: app.root,
      routes: app.routes,
      entryRoute: PAGE,
      appServiceFile: serviceFile,
      wxmlFile: compiled.wxml.file,
    });
    if (script) host.evaluate(script, "app-components-seed.js");
    host.boot();
    openEntryPage(host, PAGE, 1);
    await waitFor(() =>
      host!.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
    );
    if (script) {
      await waitFor(() =>
        definitions(host!).has(COMPONENT) ? true : undefined,
      );
    } else {
      // Nothing to wait for: give a late component registration the same room
      // an unseeded bundle would have while the page settles.
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    const entry = JSON.parse(
      String(
        host.evaluate(
          `JSON.stringify(window.__wxAppCode__[${JSON.stringify(`${PAGE}.json`)}])`,
        ),
      ),
    );
    return { defs: definitions(host), entry };
  } finally {
    host?.dispose();
    app.cleanup();
    if (serviceFile)
      fs.rmSync(path.dirname(serviceFile), { recursive: true, force: true });
  }
}

test("both service hosts ship the same app-level usingComponents seed", () => {
  assert.equal(normalize(android), normalize(swift));
});

/**
 * The reason this fix exists at all: an after-the-fact patch cannot repair the
 * bundle, because the base library reads `__wxAppCode__["<route>.json"]` while
 * `app-service.js` evaluates. Both hosts must inject the seed before it.
 */
test("both hosts seed the code JSON before app-service.js runs", () => {
  const androidSource = hostSource(
    "android/src/main/kotlin/com/qchat/miniapp/wechat/WechatServiceHost.kt",
  );
  const androidSeed = androidSource.indexOf("${appComponentsSeedScript()}");
  const androidApp = androidSource.indexOf('<script src="$appServiceUrl">');
  assert.ok(androidSeed >= 0, "Android injects the seed");
  assert.ok(androidApp >= 0, "Android loads app-service.js");
  assert.ok(androidSeed < androidApp, "Android seeds before app-service.js");

  const swiftSource = hostSource(
    "ios/Sources/qchat_miniapp_wechat_runtime/WechatServiceHost.swift",
  );
  const swiftSeed = swiftSource.indexOf("let seed = appComponentsSeedScript()");
  const swiftApp = swiftSource.indexOf("evaluate(appServiceSource");
  assert.ok(swiftSeed >= 0, "iOS injects the seed");
  assert.ok(swiftApp >= 0, "iOS evaluates app-service.js");
  assert.ok(swiftSeed < swiftApp, "iOS seeds before app-service.js");
});

/**
 * The base library reads `__wxAppCode__["<route>.json"]` while
 * `app-service.js` evaluates, so a repair that runs after it never reaches the
 * route: the published NOVAX bundle reports its entry page and no components.
 * The seed has to be in place first, and it has to survive the file's own
 * `__wxAppCode__[key] = {}` assignment.
 */
test(
  "the seed script repairs a bundle whose page JSON is empty",
  { skip },
  async () => {
    const legacy = await bootLegacy(null);
    assert.deepEqual([...legacy.defs], [PAGE]);
    assert.deepEqual(legacy.entry, {});

    for (const [host, script] of [
      ["android", android],
      ["ios", swift],
    ] as const) {
      const seeded = await bootLegacy(script);
      assert.ok(
        seeded.defs.has(COMPONENT),
        `${host} seed instantiates the app-level component`,
      );
      assert.ok(seeded.defs.has(PAGE));
      assert.deepEqual(
        (seeded.entry as { usingComponents?: unknown }).usingComponents,
        USING,
        `${host} merge is visible to the service`,
      );
    }
  },
);
