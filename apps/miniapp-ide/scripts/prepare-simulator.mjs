#!/usr/bin/env node
/**
 * Prepares the simulator document served by the Studio web frontend.
 *
 * The simulator iframe is a same-origin page that loads the real
 * `@qchat/miniapp-view-web` bundle, exactly like the host page the Android and
 * iOS containers serve. The bundle lives in `packages/miniapp-view-web/dist`;
 * this script copies it into `apps/miniapp-ide/public/simulator` and writes the
 * small document that owns the `qchatViewBridge` object.
 *
 * Usage:
 *   node scripts/prepare-simulator.mjs
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ideDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(ideDir, "..", "..");
const viewDist = path.join(repoRoot, "packages", "miniapp-view-web", "dist");
const publicDir = path.join(ideDir, "public");
const simulatorDir = path.join(publicDir, "simulator");

function fail(message) {
  console.error(`\nprepare-simulator: ${message}\n`);
  process.exit(1);
}

function formatSize(bytes) {
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${(bytes / 1024).toFixed(0)} KB`;
}

/** Build the view bundle once if the checkout has never built it. */
function ensureViewBundle() {
  const names = ["qchat-view.js", "qchat-components.js"];
  if (names.every((name) => existsSync(path.join(viewDist, name)))) return;

  const pnpmCli = process.env.npm_execpath;
  const command = pnpmCli
    ? process.execPath
    : process.platform === "win32"
      ? "pnpm.cmd"
      : "pnpm";
  const args = [
    ...(pnpmCli ? [pnpmCli] : []),
    "--filter",
    "@qchat/miniapp-view-web",
    "build",
  ];
  console.log(`prepare-simulator: building the view bundle with ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd: repoRoot, stdio: "inherit" });
  if (result.status !== 0) {
    fail("the view bundle is missing and `@qchat/miniapp-view-web` did not build.");
  }
  for (const name of names) {
    if (!existsSync(path.join(viewDist, name))) {
      fail(`the view bundle did not produce ${name}.`);
    }
  }
}

const DOCUMENT = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>QChat Simulator</title>
<style>
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background: var(--qchat-bg, #ffffff);
    color: var(--qchat-fg, #111111);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  #qchat-root { min-height: 100%; }
</style>
<script src="./qchat-components.js"></script>
<script src="./qchat-view.js"></script>
</head>
<body>
<div id="qchat-root"></div>
<script>
(function () {
  "use strict";
  var parentWindow = window.parent;
  window.qchatViewBridge = {
    postMessage: function (message) {
      parentWindow.postMessage({ type: "qchat:view", message: String(message) }, "*");
    }
  };

  function setPageStyle(css) {
    var style = document.getElementById("qchat-page-style");
    if (!style) {
      style = document.createElement("style");
      style.id = "qchat-page-style";
      document.head.appendChild(style);
    }
    style.textContent = typeof css === "string" ? css : "";
  }

  function setTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.style.setProperty("--qchat-bg", dark ? "#111318" : "#ffffff");
    document.documentElement.style.setProperty("--qchat-fg", dark ? "#f4f4f5" : "#111111");
  }

  function reply(message) {
    parentWindow.postMessage(message, "*");
  }

  window.addEventListener("message", function (event) {
    if (event.source !== parentWindow) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "qchat:start") {
      setTheme(data.theme);
      setPageStyle(data.css);
      try {
        var result = window.__qchatView.start(JSON.stringify(data.binding));
        reply({ type: "qchat:started", result: result });
      } catch (error) {
        reply({ type: "qchat:started", error: String(error) });
      }
      return;
    }

    if (data.type === "qchat:theme") {
      setTheme(data.theme);
      return;
    }

    if (data.type === "qchat:receive") {
      try {
        window.__qchatView.receive(data.message);
      } catch (error) {
        reply({ type: "qchat:error", error: String(error) });
      }
      return;
    }

    if (data.type === "qchat:destroy") {
      try {
        window.__qchatView.destroy();
      } catch (error) {
        reply({ type: "qchat:error", error: String(error) });
      }
    }
  });

  reply({ type: "qchat:iframe-ready" });
})();
</script>
</body>
</html>
`;

function main() {
  ensureViewBundle();
  rmSync(simulatorDir, { recursive: true, force: true });
  mkdirSync(simulatorDir, { recursive: true });

  const copied = [];
  for (const name of ["qchat-components.js", "qchat-view.js"]) {
    const source = path.join(viewDist, name);
    const target = path.join(simulatorDir, name);
    cpSync(source, target);
    copied.push({ name, bytes: statSync(target).size });
  }
  const documentFile = path.join(simulatorDir, "index.html");
  writeFileSync(documentFile, DOCUMENT, "utf8");

  const viewPackage = JSON.parse(
    readFileSync(path.join(repoRoot, "packages", "miniapp-view-web", "package.json"), "utf8"),
  );
  console.log("");
  for (const { name, bytes } of copied) {
    console.log(`  simulator asset ${name} ${formatSize(bytes)} · view ${viewPackage.version}`);
  }
  console.log(`  simulator page  ${documentFile}`);
  console.log("");
}

main();
