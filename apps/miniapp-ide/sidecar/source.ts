/**
 * Source archive sidecar for QChat Mini App Studio (M10 task 7).
 *
 * The IDE uploads a project by sending the deterministic archive this script
 * writes. It calls `createSourceArchive` from `@qchat/miniapp-compiler`, so the
 * walk rules, the ZIP writer and the SHA-256 are the same ones the compiler
 * owns; Studio does not re-implement any of it in Rust or in the renderer.
 *
 * Prints one JSON object on stdout. Exit 0 written, 1 refused (source problem),
 * 2 usage/internal error.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createSourceArchive } from "@qchat/miniapp-compiler";

export interface SourceArchiveInput {
  project: string;
  /** Defaults to `<project>/.qchat/source.zip`. */
  out?: string;
}

export interface SourceArchiveOutput {
  ok: boolean;
  project: string;
  out: string;
  bytes: number;
  sha256: string;
  files: { path: string; bytes: number }[];
  durationMs: number;
  error?: { code: string; message: string };
}

/** Archive one project. Never throws: every refusal becomes a result. */
export function runSourceArchive(input: SourceArchiveInput): SourceArchiveOutput {
  const started = Date.now();
  const project = resolve(input.project);
  const out = resolve(input.out ?? join(project, ".qchat", "source.zip"));
  const base: SourceArchiveOutput = {
    ok: false,
    project,
    out,
    bytes: 0,
    sha256: "",
    files: [],
    durationMs: 0,
  };

  const result = createSourceArchive(project);
  if (!result.ok) {
    return { ...base, durationMs: Date.now() - started, error: result.error };
  }

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, result.archive.bytes);
  return {
    ...base,
    ok: true,
    bytes: result.archive.size,
    sha256: result.archive.sha256,
    files: result.archive.files,
    durationMs: Date.now() - started,
  };
}

interface CliArgs {
  project?: string;
  out?: string;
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

const USAGE = `Usage: source.mjs --project <dir> [--out <zip>]

Options:
  --out <zip>   archive path (default: <project>/.qchat/source.zip)
  --help        show this text

Prints one JSON result on stdout. Exit 0 written, 1 refused, 2 usage.`;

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
  if (!args.project) {
    const message = "--project is required.";
    process.stderr.write(`${message}\n`);
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code: "USAGE", message } })}\n`);
    return 2;
  }

  try {
    const result = runSourceArchive({
      project: args.project,
      ...(args.out ? { out: args.out } : {}),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) {
      process.stderr.write(
        `${result.error?.code ?? "SOURCE_ARCHIVE_FAILED"}: ${result.error?.message ?? "The source archive failed."}\n`,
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
