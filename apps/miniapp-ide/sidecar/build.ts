/**
 * Local build sidecar for QChat Mini App Studio.
 *
 * Studio never compiles a Mini Program in the renderer. This script runs on the
 * Node runtime the installer ships and drives the same toolchain the server
 * uses: `wcc`/`wcsc` from the installed WeChat DevTools, the pinned official
 * Base Library, and `packageBundle()` from `@qchat/miniapp-wechat-runtime`. It
 * writes a bundle directory and the `<appId>-<version>.zip` the publish call
 * uploads.
 *
 * The process prints one JSON object on stdout and exits 0 (built), 1 (build
 * failure) or 2 (usage/internal error). Rust owns the timeout and the cancel
 * path, so this script never installs a signal handler.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isAppId } from "@qchat/miniapp-contracts";
import {
  findToolchain,
  packageBundle,
  resolveBaseLibrary,
  writeBundleArchive,
} from "@qchat/miniapp-wechat-runtime";

/** One diagnostic line printed for the Studio's Problems panel. */
export interface BuildDiagnostic {
  code: string;
  message: string;
  file: string;
  line: number;
  column: number;
}

export interface BuildInput {
  project: string;
  /** Defaults to `<project>/.qchat/build`. */
  out?: string;
  appId: string;
  /** Defaults to `0.0.0-local`. Must be semver to publish. */
  version?: string;
  /** Defaults to the `app.json` window title, then the app id. */
  name?: string;
  /** WeChat DevTools root; defaults to `QCHAT_WECHAT_DEVTOOLS`, then the usual install. */
  devToolsRoot?: string;
  /** Extracted Base Library directory; defaults to the repo-pinned runtime. */
  baseLibraryDir?: string;
}

export interface BuildOutputs {
  /** The bundle directory `packageBundle()` wrote. */
  bundle: string;
  manifest: string;
  /** The ZIP uploaded by `PUT /projects/:id/bundle`. */
  package: string;
}

export interface BuildResult {
  ok: boolean;
  project: string;
  out: string;
  appId: string;
  version: string;
  durationMs: number;
  diagnostics: BuildDiagnostic[];
  outputs?: BuildOutputs;
  error?: { code: string; message: string };
}

const DEFAULT_VERSION = "0.0.0-local";
const SEMVER =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function appTitle(project: string): string | undefined {
  try {
    const app = JSON.parse(
      readFileSync(join(project, "app.json"), "utf8"),
    ) as Record<string, unknown>;
    const window = app.window;
    if (typeof window !== "object" || window === null) return undefined;
    const title = (window as Record<string, unknown>).navigationBarTitleText;
    return typeof title === "string" && title.trim() !== ""
      ? title.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

function failure(
  base: BuildResult,
  started: number,
  code: string,
  message: string,
  file = "",
): BuildResult {
  return {
    ...base,
    durationMs: Date.now() - started,
    diagnostics: [
      { code, message, file, line: 1, column: 1 },
    ],
    error: { code, message },
  };
}

/** Run one build. Never throws: every failure becomes a result. */
export function runBuild(input: BuildInput): BuildResult {
  const started = Date.now();
  const project = resolve(input.project);
  const out = resolve(input.out ?? join(project, ".qchat", "build"));
  const version = input.version?.trim() || DEFAULT_VERSION;
  const appId = input.appId.trim();
  const base: BuildResult = {
    ok: false,
    project,
    out,
    appId,
    version,
    durationMs: 0,
    diagnostics: [],
  };

  if (!isAppId(appId)) {
    return failure(
      base,
      started,
      "MANIFEST_INVALID",
      "An app id starts with a letter and uses lowercase dot or dash segments.",
    );
  }
  if (!SEMVER.test(version)) {
    return failure(
      base,
      started,
      "VERSION_INVALID",
      `The version "${version}" is not semver (for example 1.0.0).`,
    );
  }

  const toolchain = findToolchain(input.devToolsRoot);
  if (!toolchain) {
    return failure(
      base,
      started,
      "WECHAT_TOOLCHAIN_MISSING",
      "WeChat DevTools is not installed. Set QCHAT_WECHAT_DEVTOOLS to its folder.",
    );
  }
  const baseLibrary = resolveBaseLibrary(input.baseLibraryDir);
  if (!baseLibrary) {
    return failure(
      base,
      started,
      "WECHAT_BASE_LIBRARY_MISSING",
      "The pinned WeChat Base Library is missing from packages/miniapp-wechat-runtime/runtime.",
    );
  }

  const bundleDir = join(out, "bundle");
  const packageFile = join(out, `${appId}-${version}.zip`);
  const manifestFile = join(bundleDir, "manifest.json");
  try {
    // A previous build may have compiled pages the project no longer has; the
    // ZIP must contain exactly what this build produced.
    rmSync(bundleDir, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });

    const result = packageBundle({
      toolchain,
      baseLibrary,
      appRoot: project,
      outDir: bundleDir,
      appId,
      version,
      name: input.name?.trim() || appTitle(project) || appId,
    });
    const archive = writeBundleArchive(result.outDir);
    writeFileSync(packageFile, archive.bytes);
    // The archive writer reads manifest.json; keep a copy next to the ZIP for
    // inspection even when the bundle directory is later cleaned.
    writeFileSync(manifestFile, JSON.stringify(archive.manifest, null, 2));

    return {
      ...base,
      ok: true,
      durationMs: Date.now() - started,
      outputs: { bundle: bundleDir, manifest: manifestFile, package: packageFile },
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (!existsSync(join(project, "app.json"))) {
      return failure(base, started, "APP_JSON_MISSING", "The project has no app.json.");
    }
    return failure(base, started, "COMPILE_FAILED", message);
  }
}

interface CliArgs {
  project?: string;
  out?: string;
  appId?: string;
  version?: string;
  name?: string;
  devToolsRoot?: string;
  baseLibraryDir?: string;
  help: boolean;
}

function parseArgs(argv: readonly string[]): CliArgs {
  const args: CliArgs = { help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${flag} needs a value.`);
      index += 1;
      return value;
    };
    switch (flag) {
      case "--project":
      case "--dir":
        args.project = next();
        break;
      case "--out":
        args.out = next();
        break;
      case "--app-id":
        args.appId = next();
        break;
      case "--version":
        args.version = next();
        break;
      case "--name":
        args.name = next();
        break;
      case "--devtools":
        args.devToolsRoot = next();
        break;
      case "--base-library":
        args.baseLibraryDir = next();
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${flag}`);
    }
  }
  return args;
}

const USAGE = `Usage: build.mjs --project <dir> --app-id <id> [options]

Options:
  --out <dir>           output directory (default: <project>/.qchat/build)
  --version <version>   bundle version, semver (default: ${DEFAULT_VERSION})
  --name <name>         display name (default: app.json window title)
  --devtools <dir>      WeChat DevTools root
  --base-library <dir>  extracted Base Library directory
  --help                show this text

Prints one JSON build result on stdout. Exit 0 built, 1 diagnostics, 2 usage.`;

function main(argv: readonly string[]): number {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`${message}\n`);
    process.stdout.write(
      `${JSON.stringify({ ok: false, error: { code: "USAGE", message } })}\n`,
    );
    return 2;
  }

  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!args.project || !args.appId) {
    const message = "Both --project and --app-id are required.";
    process.stderr.write(`${message}\n`);
    process.stdout.write(
      `${JSON.stringify({ ok: false, error: { code: "USAGE", message } })}\n`,
    );
    return 2;
  }

  try {
    const result = runBuild({
      project: args.project,
      appId: args.appId,
      ...(args.out ? { out: args.out } : {}),
      ...(args.version ? { version: args.version } : {}),
      ...(args.name ? { name: args.name } : {}),
      ...(args.devToolsRoot ? { devToolsRoot: args.devToolsRoot } : {}),
      ...(args.baseLibraryDir ? { baseLibraryDir: args.baseLibraryDir } : {}),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) {
      process.stderr.write(
        `${result.error?.code ?? "BUILD_FAILED"}: ${result.error?.message ?? "The build failed."}\n`,
      );
    }
    return result.ok ? 0 : 1;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`${message}\n`);
    process.stdout.write(
      `${JSON.stringify({ ok: false, error: { code: "SIDECAR_FAILED", message } })}\n`,
    );
    return 2;
  }
}

const invoked = process.argv[1];
if (invoked && import.meta.url === pathToFileURL(invoked).href) {
  process.exitCode = main(process.argv.slice(2));
}
