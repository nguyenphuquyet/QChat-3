import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createSampleHost,
  loadSample,
  type ApiCallSample,
  type RenderSample,
} from "../src/index.js";

const ROOT = fileURLToPath(new URL("./fixtures/m10-inspectors", import.meta.url));

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test("inspectors read the tree, data and render stats of the real host", async () => {
  const apiCalls: ApiCallSample[] = [];
  const renders: RenderSample[] = [];
  const host = createSampleHost(loadSample(ROOT), {
    permission: () => "prompt",
    onApi: (sample) => apiCalls.push(sample),
    onRender: (sample) => renders.push(sample),
  });
  host.launch();

  const tree = host.tree();
  assert.ok(tree);
  assert.equal(tree.type, "element");
  const launched = host.renderStats();
  assert.equal(launched.renders, 1);
  assert.ok(launched.lastNodes > 0);
  assert.equal(renders.length, 1);
  assert.equal(renders[0]?.kind, "render");

  host.dispatch({
    handler: "onCopy",
    type: "tap",
    detail: {},
    dataset: {},
    catch: false,
    timeStamp: Date.now(),
  });

  await settle();

  const denied = apiCalls.find((call) => call.method === "wx.setClipboardData");
  assert.ok(denied);
  assert.equal(denied.ok, false);
  assert.equal(denied.errorCode, "API_PERMISSION_DENIED");
  assert.equal(denied.permission, "clipboardWrite");

  const patched = host.renderStats();
  assert.equal(patched.patches, 1);
  assert.ok(patched.lastOps > 0);
  assert.equal(renders.at(-1)?.kind, "patch");
  assert.equal(host.data().copied, "fail:API_PERMISSION_DENIED");
});

test("a host event is observed through the same API seam", () => {
  const apiCalls: ApiCallSample[] = [];
  const host = createSampleHost(loadSample(ROOT), { onApi: (sample) => apiCalls.push(sample) });
  host.launch();

  const result = host.hostEvent({ event: "host.modalResult", payload: { id: "m1", confirm: true } });
  assert.equal(result.ok, false);

  const logged = apiCalls.at(-1);
  assert.equal(logged?.method, "host.modalResult");
  assert.equal(logged?.ok, false);
});
