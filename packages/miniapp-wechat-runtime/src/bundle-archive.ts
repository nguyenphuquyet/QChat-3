import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";

import {
  BUNDLE_FORMAT_VERSION,
  parseBundleManifest,
  type BundleManifest,
} from "./bundle-format.js";

/**
 * ZIP writer for a `qchat-miniapp-bundle` directory.
 *
 * The bundle is a plain directory on disk (`packageBundle` writes it) and a
 * ZIP on the wire. This is deliberately a small, dependency-free writer: the
 * server already has a hardened reader, and a bundle contains only text files,
 * so a deterministic stored/deflate archive is enough. Entries are sorted by
 * name and the file name in each header is UTF-8, which makes the archive
 * reproducible for a given directory.
 */

const SIG_LOCAL = 0x04034b50;
const SIG_CD = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const METHOD_DEFLATE = 8;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function isSafeRelative(name: string): boolean {
  if (!name || name.startsWith("/") || name.includes("\\") || name.includes("\0"))
    return false;
  return name
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== "..");
}

function listFiles(root: string, current = root): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(current, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) files.push(...listFiles(root, full));
    else if (entry.isFile())
      files.push(path.relative(root, full).split(path.sep).join("/"));
  }
  return files;
}

export interface BundleArchive {
  bytes: Buffer;
  sha256: string;
  files: number;
  manifest: BundleManifest;
}

/** Pack a bundle directory into an in-memory ZIP. */
export function writeBundleArchive(dir: string): BundleArchive {
  const root = path.resolve(dir);
  const manifestFile = path.join(root, "manifest.json");
  if (!fs.existsSync(manifestFile))
    throw new Error(`no manifest.json in ${root}`);
  const manifest = parseBundleManifest(
    JSON.parse(fs.readFileSync(manifestFile, "utf8")),
  );

  const names = listFiles(root).sort((left, right) =>
    left.localeCompare(right),
  );
  for (const name of names) {
    if (!isSafeRelative(name))
      throw new Error(`unsafe bundle path: ${name}`);
  }
  if (!names.includes("manifest.json"))
    throw new Error("the bundle directory has no manifest.json");

  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const nameBytes = Buffer.from(name, "utf8");
    const raw = fs.readFileSync(path.join(root, name));
    const compressed = deflateRawSync(raw);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(SIG_LOCAL, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(FLAG_UTF8, 6);
    header.writeUInt16LE(METHOD_DEFLATE, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0, 12);
    header.writeUInt32LE(crc32(raw), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28);
    const local = Buffer.concat([header, nameBytes, compressed]);
    locals.push(local);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CD, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(METHOD_DEFLATE, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc32(raw), 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBytes]));

    offset += local.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_EOCD, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  const bytes = Buffer.concat([...locals, directory, end]);
  return {
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    files: names.length,
    manifest,
  };
}

/** True when a bundle manifest declares the format this package writes. */
export function isBundleManifest(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { format?: unknown }).format === "qchat-miniapp-bundle" &&
    (value as { formatVersion?: unknown }).formatVersion === BUNDLE_FORMAT_VERSION
  );
}
