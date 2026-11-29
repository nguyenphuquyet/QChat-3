/**
 * Local build sidecar for QChat Mini App Studio.
 *
 * Studio never compiles a Mini App in the renderer. This script is bundled by
 * `scripts/prepare-sidecar.mjs`, runs on the Node runtime the installer ships,
 * and calls the same compiler the server and the qapp CLI use. It writes three
 * artifacts next to each other:
 *
 * - `view.json` — the compiled view bundle the simulator reads (task 5);
 * - `manifest.json` — the signable manifest, for inspection;
 * - `<appId>-<version>.unsigned.qxpkg` — the unsigned archive. The host
 *   verifier refuses it by design; device installation always goes through the
 *   signing service.
 *
 * The process prints one JSON object on stdout and exits 0 (built), 1 (build
 * diagnostics) or 2 (usage/internal error). Rust owns the timeout and the
 * cancel path, so this script never installs a signal handler.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isAppId, type Permission } from "@qchat/miniapp-contracts";
import {
  prepareAppPackageFromDirectory,
  writeUnsignedPackage,
  type Diagnostic,
} from "@qchat/miniapp-compiler";

export interface BuildInput {
  project: string;
  /** Defaults to `<project>/.qchat/build`. */
  out?: string;
  appId: string;
  /** Defaults to `0.0.0-local`. */
  version?: string;
  /** Defaults to the `app.json` window title, then the app id. */
  name?: string;
  /** Defaults to `1.0.0`, the runtime the Studio simulator implements. */
  minRuntimeVersion?: string;
  /** The permissions the package declares; defaults to none. */
  permissions?: readonly Permission[];
}

export interface BuildOutputs {
  view: string;
  manifest: string;
  package: string;
}

export interface BuildResult {
  ok: boolean;
  project: string;
  out: string;
  appId: string;
  version: string;
  durationMs: number;
  diagnostics: Diagnostic[];
  outputs?: BuildOutputs;
  error?: { code: string; message: string };
}

const DEFAULT_VERSION = "0.0.0-local";
const DEFAULT_MIN_RUNTIME = "1.0.0";

function appTitle(project: string): string | undefined {
  try {
    const app = JSON.parse(readFileSync(join(project, "app.json"), "utf8")) as Record<string, unknown>;
    const window = app.window;
    if (typeof window !== "object" || window === null) return undefined;
    const title = (window as Record<string, unknown>).navigationBarTitleText;
    return typeof title === "string" && title.trim() !== "" ? title.trim() : undefined;
  } catch {
    return undefined;
  }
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
    return {
      ...base,
      durationMs: Date.now() - started,
      error: {
        code: "MANIFEST_INVALID",
        message: "An app id starts with a letter and uses lowercase dot or dash segments.",
      },
    };
  }

  const prepared = prepareAppPackageFromDirectory(project, {
    appId,
    version,
    name: input.name?.trim() || appTitle(project) || appId,
    minRuntimeVersion: input.minRuntimeVersion?.trim() || DEFAULT_MIN_RUNTIME,
    permissions: input.permissions ?? [],
  });
  if (!prepared.ok || !prepared.prepared || !prepared.bundle) {
    return {
      ...base,
      durationMs: Date.now() - started,
      diagnostics: prepared.diagnostics,
      error: prepared.error ?? {
        code: "COMPILER_DIAGNOSTIC",
        message: "The build failed without a diagnostic.",
      },
    };
  }

  const unsigned = writeUnsignedPackage(prepared.prepared);
  if (!unsigned.ok) {
    return {
      ...base,
      durationMs: Date.now() - started,
      diagnostics: prepared.diagnostics,
      error: unsigned.error,
    };
  }

  const packageFile = join(out, `${appId}-${version}.unsigned.qxpkg`);
  const viewFile = join(out, "view.json");
  const manifestFile = join(out, "manifest.json");
  mkdirSync(out, { recursive: true });
  writeFileSync(viewFile, `${JSON.stringify(prepared.bundle, null, 2)}\n`, "utf8");
  writeFileSync(
    manifestFile,
    `${JSON.stringify(prepared.prepared.signable, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(packageFile, unsigned.value.bytes);

  return {
    ...base,
    ok: true,
    durationMs: Date.now() - started,
    diagnostics: prepared.diagnostics,
    outputs: { view: viewFile, manifest: manifestFile, package: packageFile },
  };
}

interface CliArgs {
  project?: string;
  out?: string;
  appId?: string;
  version?: string;
  name?: string;
  minRuntimeVersion?: string;
  permissions?: string[];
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
      case "--min-runtime":
        args.minRuntimeVersion = next();
        break;
      case "--permissions":
        args.permissions = next()
          .split(",")
          .map((entry) => entry.trim())
          .filter((entry) => entry !== "");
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
  --version <version>   package version (default: ${DEFAULT_VERSION})
  --name <name>         display name (default: app.json window title)
  --min-runtime <ver>   minimum runtime version (default: ${DEFAULT_MIN_RUNTIME})
  --permissions <list>  comma-separated permissions (default: none)
  --help                show this text

Prints one JSON build result on stdout. Exit 0 built, 1 diagnostics, 2 usage.`;

function main(argv: readonly string[]): number {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`${message}\n`);
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code: "USAGE", message } })}\n`);
    return 2;
  }

  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!args.project || !args.appId) {
    const message = "Both --project and --app-id are required.";
    process.stderr.write(`${message}\n`);
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code: "USAGE", message } })}\n`);
    return 2;
  }

  try {
    const result = runBuild({
      project: args.project,
      appId: args.appId,
      ...(args.out ? { out: args.out } : {}),
      ...(args.version ? { version: args.version } : {}),
      ...(args.name ? { name: args.name } : {}),
      ...(args.minRuntimeVersion ? { minRuntimeVersion: args.minRuntimeVersion } : {}),
      ...(args.permissions ? { permissions: args.permissions as Permission[] } : {}),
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
