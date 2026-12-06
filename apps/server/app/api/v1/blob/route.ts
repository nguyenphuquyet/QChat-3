import {
  readPublishedObject,
  verifyBlobToken,
} from "../../../../src/services/miniapp-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/// Published bundles (`bundles/<appId>/<buildId>/<sha256>.zip`) are served only
/// through the short-lived HMAC link returned by `/api/v1`; the signature covers
/// the storage key and its expiry, so the internal key cannot be rewritten and
/// the link stops working.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const key = url.searchParams.get("key") ?? "";
  const exp = url.searchParams.get("exp") ?? "";
  const sig = url.searchParams.get("sig") ?? "";
  if (!verifyBlobToken(key, exp, sig))
    return new Response(null, { status: 403 });
  try {
    const bytes = await readPublishedObject(key);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, max-age=60",
        "Content-Disposition": 'attachment; filename="miniapp.zip"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
