/**
 * Hardening tests for the shared ZIP reader (`src/services/zip.ts`).
 *
 * The reader is used by the `/api/v1` project source upload, so these are the
 * generic archive rules — traversal, duplicates, encryption, symlinks, file
 * types, CRC and size/inflate caps — without the retired `.japp` package
 * inspector. The limits mirror the source upload's.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";

import {
  crc32,
  readZip,
  ZipError,
  type ZipLimits,
} from "../apps/server/src/services/zip";

type Entry = {
  name: string;
  data: Buffer | string;
  method?: 0 | 8;
  flags?: number;
  crc?: number;
  declaredSize?: number;
  externalAttributes?: number;
  localOffset?: number;
  nameOverride?: string;
};

const limits: ZipLimits = {
  maxEntries: 4096,
  maxEntryBytes: 8 * 1024 * 1024,
  maxTotalBytes: 32 * 1024 * 1024,
  maxArchiveBytes: 8 * 1024 * 1024,
};

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++)
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value >>> 0;
  }
  return table;
})();

// Independent CRC implementation so the ZIP reader is not tested against
// itself.
function referenceCrc(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes)
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries: Entry[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const data = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data);
    const method = entry.method ?? 0;
    const body = method === 8 ? deflateRawSync(data) : data;
    const name = Buffer.from(entry.nameOverride ?? entry.name, "utf8");
    const checksum = entry.crc ?? referenceCrc(data);
    const declared = entry.declaredSize ?? data.length;
    const flags = entry.flags ?? 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(declared, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(declared, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(entry.externalAttributes ?? 0, 38);
    central.writeUInt32LE(entry.localOffset ?? offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, directory, end]);
}

test("ZIP reader accepts a stored and deflated entry", () => {
  const bytes = makeZip([
    { name: "app.json", data: '{"pages":["pages/home/home"]}' },
    { name: "pages/home/home.js", data: "Page({})", method: 8 },
  ]);
  const entries = readZip(bytes, limits);
  assert.equal(entries.length, 2);
  assert.equal(
    entries.find((entry) => entry.name === "pages/home/home.js")?.bytes.toString(),
    "Page({})",
  );
  assert.equal(crc32(Buffer.from("hello")), referenceCrc(Buffer.from("hello")));
});

test("ZIP reader rejects path traversal and absolute paths", () => {
  for (const name of [
    "../evil.js",
    "pages/../../evil.js",
    "/etc/passwd",
    "a\\b.js",
    "C:/windows/system32.js",
    "./app.js",
  ]) {
    assert.throws(
      () => readZip(makeZip([{ name, data: "x" }]), limits),
      (error: unknown) =>
        error instanceof ZipError && error.code === "ZIP_INVALID_NAME",
      name,
    );
  }
});

test("ZIP reader rejects duplicate names case-insensitively", () => {
  const bytes = makeZip([
    { name: "app.js", data: "a" },
    { name: "APP.js", data: "b" },
  ]);
  assert.throws(
    () => readZip(bytes, limits),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_DUPLICATE_FILE",
  );
});

test("ZIP reader rejects encrypted entries and symlinks", () => {
  assert.throws(
    () => readZip(makeZip([{ name: "a.js", data: "x", flags: 1 }]), limits),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_ENCRYPTED",
  );
  assert.throws(
    () =>
      readZip(
        makeZip([
          { name: "link.js", data: "x", externalAttributes: 0xa1ff0000 },
        ]),
        limits,
      ),
    (error: unknown) => error instanceof ZipError && error.code === "ZIP_SYMLINK",
  );
});

test("ZIP reader rejects executable file types", () => {
  assert.throws(
    () => readZip(makeZip([{ name: "payload.exe", data: "MZ" }]), limits),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_FILE_TYPE",
  );
});

test("ZIP reader rejects a corrupted archive", () => {
  const bytes = makeZip([
    { name: "app.json", data: '{"pages":["pages/home/home"]}' },
    { name: "app.js", data: "hello world" },
  ]);
  const corrupted = Buffer.from(bytes);
  const index = corrupted.indexOf(Buffer.from("hello world"));
  corrupted[index] ^= 0xff;
  assert.throws(
    () => readZip(corrupted, limits),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_CHECKSUM",
  );
});

test("ZIP reader enforces archive, entry and total limits", () => {
  assert.throws(
    () =>
      readZip(makeZip([{ name: "a.js", data: "x" }]), {
        ...limits,
        maxArchiveBytes: 10,
      }),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_TOO_LARGE",
  );
  assert.throws(
    () =>
      readZip(makeZip([{ name: "a.js", data: "x".repeat(500) }]), {
        ...limits,
        maxEntryBytes: 100,
      }),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_ENTRY_TOO_LARGE",
  );
  assert.throws(
    () =>
      readZip(
        makeZip([
          { name: "a.js", data: "x".repeat(400) },
          { name: "b.js", data: "y".repeat(400) },
        ]),
        { ...limits, maxTotalBytes: 500, maxEntryBytes: 500 },
      ),
    (error: unknown) =>
      error instanceof ZipError && error.code === "ZIP_TOO_LARGE",
  );
});

test("ZIP reader stops inflating before an archive bomb can exhaust memory", () => {
  const bomb = Buffer.alloc(4 * 1024 * 1024, 0);
  const bytes = makeZip([
    { name: "bomb.js", data: bomb, method: 8, declaredSize: 10 },
  ]);
  assert.ok(bytes.length < 100 * 1024);
  assert.throws(
    () =>
      readZip(bytes, {
        ...limits,
        maxEntryBytes: 1024 * 1024,
        maxTotalBytes: 1024 * 1024,
      }),
    (error: unknown) => error instanceof ZipError,
  );
});
