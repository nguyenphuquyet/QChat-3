import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  classifyConformanceError,
  conformanceJson,
  runConformance,
  runConformanceCase,
  runRuntimeConformance,
} from "../src/index.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const fitting = `${here}fixtures/conformance`;
const broken = `${here}fixtures/broken`;
const runtime = `${here}fixtures/runtime`;

test("the build probe visits every page and keeps warnings out of the gate", () => {
  const report = runConformance(fitting, { runtimeVersion: "3.18.1-test" });

  assert.equal(report.format, "qchat-conformance");
  assert.equal(report.version, 1);
  assert.equal(report.build.ok, true);

  const build = new Map(report.results.filter((entry) => entry.kind === "build").map((entry) => [entry.id, entry]));
  assert.equal(build.get("build:app")?.status, "PASS");
  assert.equal(build.get("build:pages/ok/ok")?.status, "PASS");
  assert.equal(build.get("build:pages/warn/warn")?.status, "PASS");

  // A dynamic handler that resolves to nothing is a render warning, so it must
  // not turn the build result into a failure.
  assert.equal(build.get("build:pages/warn/warn")?.diagnostics?.length, 0);

  const launches = report.results.filter((entry) => entry.kind === "launch");
  assert.deepEqual(
    launches.map((entry) => [entry.id, entry.status]),
    [
      ["launch:pages/ok/ok", "PASS"],
      ["launch:pages/warn/warn", "PASS"],
    ],
  );
  assert.equal(report.summary.FAIL, 0);
  assert.equal(report.summary.SKIP, 0);
});

test("a failing page does not hide the diagnostics of the pages after it", () => {
  const report = runConformance(broken);
  const byId = new Map(report.results.map((entry) => [entry.id, entry]));

  assert.equal(report.build.ok, false);
  assert.equal(byId.get("build:pages/first/first")?.status, "PASS");
  assert.equal(byId.get("build:pages/second/second")?.status, "FAIL");
  assert.equal(byId.get("build:pages/third/third")?.status, "FAIL");

  const errors = report.build.diagnostics.filter((entry) => entry.severity === "error");
  assert.equal(errors.length >= 2, true, "both broken pages must be reported");
  assert.equal(
    errors.some((entry) => entry.file === "pages/second/second.wxml"),
    true,
  );
  assert.equal(
    errors.some((entry) => entry.file === "pages/third/third.wxml"),
    true,
  );

  for (const route of ["pages/first/first", "pages/second/second", "pages/third/third"]) {
    assert.equal(byId.get(`launch:${route}`)?.status, "SKIP");
  }
});

test("the runtime probe waits for a page and keeps its reported cases", async () => {
  const report = await runRuntimeConformance(runtime, { runtimeVersion: "3.18.1-test", timeoutMs: 2_000 });
  assert.equal(report.build.ok, true);
  assert.equal(report.summary.FAIL, 1, "the page's own FAIL stays a FAIL");
  assert.equal(report.summary.PASS, 5, "two build results, the launch, the passing case and the state");

  const byId = new Map(report.results.map((entry) => [entry.id, entry]));
  assert.equal(byId.get("launch:pages/report/report")?.status, "PASS");
  assert.equal(byId.get("case:pages/report/report:sync case")?.status, "PASS");
  assert.equal(byId.get("case:pages/report/report:async case")?.status, "FAIL");
  assert.equal(byId.get("state:pages/report/report:status")?.status, "PASS");
  assert.equal(byId.get("state:pages/report/report:status")?.message, "settled");
});

test("a case classifies a missing function, an unsupported API and a timeout", async () => {
  const missing = await runConformanceCase("missing", () => {
    const call = undefined as unknown as () => void;
    call();
  });
  assert.equal(missing.status, "MISSING");

  const failed = await runConformanceCase("failed", () => {
    throw new Error("the page threw");
  });
  assert.equal(failed.status, "FAIL");

  const unsupported = await runConformanceCase("unsupported", () => {
    throw { code: "API_UNSUPPORTED", message: "no audio surface" };
  });
  assert.equal(unsupported.status, "UNSUPPORTED");
  assert.equal(classifyConformanceError({ code: "API_UNSUPPORTED" }), "UNSUPPORTED");

  const timedOut = await runConformanceCase("timeout", () => new Promise(() => undefined), { timeoutMs: 10 });
  assert.equal(timedOut.status, "TIMEOUT");
});

test("a negative case reports EXPECTED_FAIL and an unexpected success reports FAIL", async () => {
  const expected = await runConformanceCase(
    "refused",
    () => {
      throw new Error("route is not declared");
    },
    { expect: "fail" },
  );
  assert.equal(expected.status, "EXPECTED_FAIL");

  const unexpected = await runConformanceCase("accepted", () => 1, { expect: "fail" });
  assert.equal(unexpected.status, "FAIL");
});

test("the report serializes as stable JSON with a consistent summary", () => {
  const report = runConformance(fitting, { runtimeVersion: "3.18.1-test" });
  const parsed = JSON.parse(conformanceJson(report)) as typeof report;

  assert.equal(parsed.runtimeVersion, "3.18.1-test");
  assert.equal(parsed.summary.PASS + parsed.summary.FAIL + parsed.summary.SKIP, report.results.length);
  assert.equal(parsed.results.length, report.results.length);
  assert.equal(parsed.generatedAt, report.generatedAt);
});
