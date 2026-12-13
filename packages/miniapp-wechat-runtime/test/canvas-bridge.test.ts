import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { buildAppServiceSource } from "../src/app-service.js";
import { CANVAS_BRIDGE_SOURCE } from "../src/canvas-bridge.js";

/**
 * A `type="2d"` canvas is a node the logic layer hands to the page. On a device
 * the base library builds it around a native canvas, and in the IDE around a
 * `<canvas>` in the service document. QChat runs the service and the page in
 * two WebViews, so neither path can put a pixel on screen. The bridge makes the
 * node speak the `canvasActionsChanged` stream the stock `wx-canvas` replays,
 * which is the only canvas protocol both realms share.
 */

function withTempApp(
  files: Record<string, string>,
  run: (root: string) => void,
): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-canvas-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(root, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("the assembled app-service installs the canvas bridge before user code", () => {
  withTempApp(
    {
      "app.json": JSON.stringify({ pages: ["pages/index/index"] }),
      "app.wxml.js": "// compiled WXML bundle\n",
      "pages/index/index.js": "Page({ onLoad: function () {} });\n",
    },
    (root) => {
      const source = buildAppServiceSource({
        appRoot: root,
        routes: ["pages/index/index"],
        components: [],
      });

      assert.ok(source.includes(CANVAS_BRIDGE_SOURCE), "bridge is inlined");
      const bridgeAt = source.indexOf("wx.__qchatCanvasBridge = true");
      assert.ok(bridgeAt > 0, "bridge installs its flag");
      // User modules are defined after the bridge is installed, so a page that
      // captures `wx.createSelectorQuery` while it loads is still covered.
      assert.ok(
        bridgeAt < source.indexOf('define("pages/index/index.js"'),
        "bridge runs before the page module is defined",
      );

      // The assembled script has to parse as one program.
      new vm.Script(source, { filename: "app-service.js" });
    },
  );
});

interface Action {
  method: string;
  data: unknown[];
}

/** The base library's legacy `dA` encoder, reduced to what the bridge uses. */
function createLegacyContext() {
  const actions: Action[] = [];
  const state: Record<string, unknown> = {};
  const context: Record<string, unknown> = {
    actions,
    state,
    getActions() {
      const copy = JSON.parse(JSON.stringify(actions)) as Action[];
      actions.length = 0;
      return copy;
    },
    measureText(text: string) {
      return { width: String(text).length * 5 };
    },
  };
  for (const name of [
    "save",
    "restore",
    "scale",
    "rotate",
    "translate",
    "transform",
    "setTransform",
    "beginPath",
    "closePath",
    "moveTo",
    "lineTo",
    "quadraticCurveTo",
    "bezierCurveTo",
    "arc",
    "arcTo",
    "rect",
    "fill",
    "stroke",
    "clip",
    "fillRect",
    "strokeRect",
    "clearRect",
    "fillText",
    "strokeText",
    "drawImage",
    "setLineDash",
    "getLineDash",
  ]) {
    context[name] = (...data: unknown[]) => {
      actions.push({ method: name, data });
    };
  }
  for (const name of [
    "createLinearGradient",
    "createCircularGradient",
    "createPattern",
  ]) {
    context[name] = (...data: unknown[]) => {
      actions.push({ method: name, data });
      return { addColorStop() {} };
    };
  }
  for (const name of [
    "fillStyle",
    "strokeStyle",
    "lineWidth",
    "lineCap",
    "lineJoin",
    "miterLimit",
    "font",
    "textAlign",
    "textBaseline",
    "globalAlpha",
    "globalCompositeOperation",
    "shadowBlur",
    "shadowColor",
    "shadowOffsetX",
    "shadowOffsetY",
    "lineDashOffset",
  ]) {
    Object.defineProperty(context, name, {
      enumerable: true,
      get: () => state[name],
      set: (value: unknown) => {
        state[name] = value;
        actions.push({
          method: `set${name[0]!.toUpperCase()}${name.slice(1)}`,
          data: [value],
        });
      },
    });
  }
  return context;
}

/**
 * A selector query with the base library's shape: every call returns a new
 * object from its own class and `exec` lives on the prototype, never on the
 * instance.
 */
function createQueryFactory(results: unknown[]) {
  class Root {
    select(): Chained {
      return new Chained();
    }
    selectAll(): Chained {
      return new Chained();
    }
    selectViewport(): Chained {
      return new Chained();
    }
    exec(callback: (value: unknown[]) => void): void {
      callback(results);
    }
  }
  class Chained {
    fields(): Chained {
      return new Chained();
    }
    boundingClientRect(): Chained {
      return new Chained();
    }
    exec(callback: (value: unknown[]) => void): void {
      callback(results);
    }
  }
  return () => new Root();
}

function createCanvasWorld(options: { withNode: boolean }) {
  const published: Array<{
    event: string;
    payload: { data: Record<string, unknown>; options: { timestamp: number } };
    ids: unknown;
  }> = [];
  const legacy = createLegacyContext();
  const canvasNode = {
    id: 42,
    width: 300,
    height: 150,
    getContext: () => null,
    createImage: () => ({ image: true }),
  };
  const results: unknown[] = [
    options.withNode
      ? { width: 390, height: 495, nodeCanvasType: "2d", node: canvasNode }
      : { width: 390, height: 495, nodeCanvasType: "2d" },
  ];

  const sandbox: Record<string, unknown> = {
    console,
    setTimeout,
    clearTimeout,
    Date,
    JSON,
    Math,
    Object,
    Array,
    Number,
    String,
    isFinite,
    isNaN,
    getCurrentPages: () => [{ __wxWebviewId__: 7 }],
    WeixinJSBridge: {
      publish(
        event: string,
        payload: {
          data: Record<string, unknown>;
          options: { timestamp: number };
        },
        ids: unknown,
      ): void {
        published.push({ event, payload, ids });
      },
    },
    wx: {
      createSelectorQuery: createQueryFactory(results),
      createCanvasContext: () => legacy,
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(CANVAS_BRIDGE_SOURCE, sandbox, {
    filename: "canvas-bridge.js",
  });

  return {
    legacy,
    published,
    canvasNode,
    query: (callback: (value: any[]) => void): void => {
      (
        sandbox.wx as {
          createSelectorQuery: () => {
            select: (selector: string) => {
              fields: (fields: unknown) => {
                exec: (cb: (value: any[]) => void) => void;
              };
            };
          };
        }
      )
        .createSelectorQuery()
        .select("#kline")
        .fields({ node: true, size: true })
        .exec(callback);
    },
  };
}

test("the bridge hands the page a drawable node and publishes its actions", async () => {
  const world = createCanvasWorld({ withNode: true });
  const resolved: any[] = [];
  world.query((value) => {
    resolved.push(value);
  });

  assert.equal(resolved.length, 1, "the query callback runs");
  const entry = resolved[0]![0] as { node: any; width: number };
  const node = entry.node;
  assert.equal(node.__qchatCanvasNode, true, "the node is the bridge's own");
  assert.equal(node.id, 42, "canvas number is preserved");
  assert.equal(entry.width, 390, "the layout size is preserved");

  // The page sizes the surface and then draws, exactly as the chart does.
  node.width = 390 * 2;
  node.height = 495 * 2;
  const context = node.getContext("2d");
  assert.ok(context, "getContext('2d') returns a context");
  assert.equal(context.canvas, node, "ctx.canvas is the canvas node");
  context.scale(2, 2);
  context.fillStyle = "#0ECB81";
  context.fillRect(0, 0, 10, 10);
  context.fillText("42,180.5", 4, 12);
  assert.equal(
    context.measureText("abcd").width,
    20,
    "text measures through the encoder",
  );

  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(world.published.length, 1, "one batch per task");
  const publish = world.published[0]!;
  // Values cross the VM realm boundary, so compare their JSON form.
  const json = (value: unknown) => JSON.parse(JSON.stringify(value));
  assert.equal(publish.event, "canvasActionsChanged");
  assert.deepEqual(json(publish.ids), [7], "addressed to the page's webview");
  // A view subscriber receives the inner `data` of this envelope.
  const data = publish.payload.data as unknown as {
    canvasNumber: number;
    cid: number;
    actions: Action[];
    reserve: boolean;
  };
  assert.equal(data.canvasNumber, 42);
  assert.equal(data.cid, 1);
  assert.equal(data.reserve, true, "the page owns clearing and transforms");
  assert.equal(typeof publish.payload.options.timestamp, "number");
  assert.deepEqual(json(data.actions.map((action) => action.method)), [
    "setWidth",
    "setHeight",
    "scale",
    "setFillStyle",
    "fillRect",
    "fillText",
  ]);
  assert.deepEqual(json(data.actions[0]), { method: "setWidth", data: [780] });
  assert.deepEqual(json(data.actions[1]), { method: "setHeight", data: [990] });
  assert.deepEqual(json(data.actions[5]), {
    method: "fillText",
    data: ["42,180.5", 4, 12],
  });

  assert.equal(node.getContext("2d"), context, "one recorder per canvas");
  context.fillRect(1, 1, 2, 2);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(
    world.published.length,
    2,
    "later draws publish their own batch",
  );
  assert.equal(
    (world.published[1]!.payload.data as unknown as { cid: number }).cid,
    2,
  );
});

test("a query without a node changes nothing and publishes nothing", async () => {
  const world = createCanvasWorld({ withNode: false });
  const resolved: any[] = [];
  world.query((value) => {
    resolved.push(value);
  });

  assert.equal(resolved.length, 1);
  const entry = resolved[0]![0] as { node?: unknown };
  assert.equal(entry.node, undefined, "no node is invented");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(world.published.length, 0);
});
