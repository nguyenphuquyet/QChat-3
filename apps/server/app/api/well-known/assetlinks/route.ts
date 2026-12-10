import { androidAssetLinks } from "../../../../src/services/app-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/// Android fetches this exact path to verify the https App Link filter in
/// `AndroidManifest.xml`. `next.config.ts` rewrites it here because Next ignores
/// dot-folders under `app/`. An empty array is a valid answer and means "no app
/// verified yet"; it is what a build without `ANDROID_APP_LINK_SHA256` returns.
export async function GET() {
  return Response.json(androidAssetLinks(), {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Content-Type": "application/json",
    },
  });
}
