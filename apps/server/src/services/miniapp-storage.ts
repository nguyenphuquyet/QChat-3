import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/// Mini App packages are immutable objects. Production uses the private
/// S3-compatible bucket already configured for media; a filesystem adapter is
/// available for local development or a VPS without object storage.
const s3Configured = () =>
  Boolean(
    process.env.S3_ENDPOINT &&
      process.env.S3_ACCESS_KEY &&
      process.env.S3_SECRET_KEY,
  );

export const storageMode = () => (s3Configured() ? "s3" : "fs");

const bucket = () => process.env.S3_BUCKET ?? "qchat-private";
const s3 = () =>
  new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? "",
      secretAccessKey: process.env.S3_SECRET_KEY ?? "",
    },
  });

function root() {
  return resolve(process.env.MINIAPP_STORAGE_DIR ?? join(tmpdir(), "qchat-miniapps"));
}

/// A legacy compiled package: `miniapps/<appId>/<uuid>.japp`. Legacy uploads
/// are gone; the pattern only lets an account deletion remove objects that
/// earlier builds left behind.
const BUILD_KEY = /^miniapps\/mp_[a-z0-9]{12,24}\/[A-Za-z0-9._-]{1,80}$/;
/// A private source archive: `sources/<appId>/<projectId>/r<revision>-<nonce>.zip`.
const SOURCE_KEY =
  /^sources\/[a-z0-9][a-z0-9.-]{0,127}\/[0-9a-f-]{36}\/r[0-9]{1,9}-[0-9a-f]{8}\.zip$/;
/// A compiled artifact: `artifacts/<appId>/<buildId>/<sha256>.qxpkg`. The
/// digest is part of the key, so the object cannot be confused with another
/// build's bytes.
const ARTIFACT_KEY =
  /^artifacts\/[a-z][a-z0-9]*(?:[.-][a-z0-9]+){1,7}\/[0-9a-f-]{36}\/[a-f0-9]{64}\.qxpkg$/;
/// A WeChat-native bundle: `bundles/<appId>/<buildId>/<sha256>.zip`.
const BUNDLE_KEY =
  /^bundles\/[a-z][a-z0-9]*(?:[.-][a-z0-9]+){1,7}\/[0-9a-f-]{36}\/[a-f0-9]{64}\.zip$/;

function checkKey(key: string, pattern: RegExp) {
  if (!pattern.test(key)) throw new Error("INVALID_STORAGE_KEY");
}

function diskPath(key: string, pattern: RegExp) {
  checkKey(key, pattern);
  const path = resolve(root(), key);
  if (!path.startsWith(root() + sep)) throw new Error("INVALID_STORAGE_KEY");
  return path;
}

async function putObject(key: string, pattern: RegExp, bytes: Buffer) {
  checkKey(key, pattern);
  if (s3Configured()) {
    await s3().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: bytes,
        ContentType: "application/zip",
        CacheControl: "private, max-age=0",
      }),
    );
    return;
  }
  const path = diskPath(key, pattern);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { mode: 0o600 });
}

async function deleteObject(key: string, pattern: RegExp) {
  checkKey(key, pattern);
  if (s3Configured()) {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    return;
  }
  await rm(diskPath(key, pattern), { force: true });
}

async function readObject(key: string, pattern: RegExp, missing: string) {
  checkKey(key, pattern);
  if (s3Configured()) {
    const result = await s3().send(
      new GetObjectCommand({ Bucket: bucket(), Key: key }),
    );
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) throw new Error(missing);
    return Buffer.from(bytes);
  }
  return readFile(diskPath(key, pattern));
}

export const deleteBuild = (key: string) => deleteObject(key, BUILD_KEY);

/// Private project source. It shares the bucket and the adapter with builds,
/// but a different key prefix and a different validator, so a build key can
/// never be used to read or overwrite a source archive and vice versa.
export const putSource = (key: string, bytes: Buffer) =>
  putObject(key, SOURCE_KEY, bytes);

export const deleteSource = (key: string) => deleteObject(key, SOURCE_KEY);

export const readSource = (key: string) =>
  readObject(key, SOURCE_KEY, "SOURCE_NOT_FOUND");

/// Compiled packages produced by the build worker. Kept apart from the legacy
/// `miniapps/` prefix so an old upload can never overwrite a new artifact and
/// a worker can never read a published build.
export const putArtifact = (key: string, bytes: Buffer) =>
  putObject(key, ARTIFACT_KEY, bytes);

export const deleteArtifact = (key: string) =>
  deleteObject(key, ARTIFACT_KEY);

export const readArtifact = (key: string) =>
  readObject(key, ARTIFACT_KEY, "ARTIFACT_NOT_FOUND");

/// WeChat-native bundles (`qchat-miniapp-bundle`). A bundle is an immutable
/// object keyed by its own digest, just like a compiled package.
export const putBundle = (key: string, bytes: Buffer) =>
  putObject(key, BUNDLE_KEY, bytes);

export const deleteBundle = (key: string) => deleteObject(key, BUNDLE_KEY);

export const readBundle = (key: string) =>
  readObject(key, BUNDLE_KEY, "BUNDLE_NOT_FOUND");

/** Read a published object, accepting either the legacy `.qxpkg` prefix or the
 * WeChat bundle prefix. The blob route cannot tell which kind a signed link
 * points at, and the two key shapes are disjoint, so trying both is safe. */
export async function readPublishedObject(key: string): Promise<Buffer> {
  if (BUNDLE_KEY.test(key)) return readBundle(key);
  return readArtifact(key);
}

function sign(key: string, expiresAt: number) {
  const secret = process.env.MINIAPP_SIGNING_SECRET ?? process.env.JWT_SECRET;
  if (!secret) throw new Error("MINIAPP_SIGNING_SECRET is not configured");
  return createHmac("sha256", secret).update(`${key}|${expiresAt}`).digest("hex");
}

/// A short lived download location. S3 uses a presigned GET; the filesystem
/// adapter uses an HMAC signed URL served by `/api/v1/blob`, so internal paths
/// never reach a client.
async function signedLocation(key: string, origin: string, seconds: number) {
  if (s3Configured()) {
    const url = await getSignedUrl(
      s3(),
      new GetObjectCommand({ Bucket: bucket(), Key: key }),
      { expiresIn: seconds },
    );
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }
  const expiresAt = Math.floor(Date.now() / 1000) + seconds;
  const query = new URLSearchParams({
    key,
    exp: String(expiresAt),
    sig: sign(key, expiresAt),
  });
  return {
    url: `${origin.replace(/\/$/, "")}/api/v1/blob?${query.toString()}`,
    expiresAt: new Date(expiresAt * 1000).toISOString(),
  };
}

/// The signed download for a compiled package. The route reads only artifact
/// keys, and the signature covers the whole key, so the URL cannot be rewritten
/// into another object.
export const artifactLocation = (key: string, origin: string, seconds = 120) =>
  signedLocation(key, origin, seconds);

export function verifyBlobToken(key: string, exp: string, sig: string) {
  if (!/^\d{1,12}$/.test(exp)) return false;
  const expiresAt = Number(exp);
  if (expiresAt * 1000 < Date.now()) return false;
  const expected = Buffer.from(sign(key, expiresAt), "hex");
  const provided = Buffer.from(/^[a-f0-9]{64}$/.test(sig) ? sig : "", "hex");
  return (
    expected.length === provided.length && timingSafeEqual(expected, provided)
  );
}
