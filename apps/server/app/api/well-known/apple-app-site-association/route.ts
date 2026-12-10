import { appleAppSiteAssociation } from "../../../../src/services/app-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/// iOS fetches this extension-less path over HTTPS with no redirects. It must be
/// `application/json`, and `next.config.ts` maps it here because Next ignores
/// dot-folders under `app/`. Without `APPLE_TEAM_ID` it lists no app and iOS
/// keeps opening the https page in Safari.
export async function GET() {
  return Response.json(appleAppSiteAssociation(), {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Content-Type": "application/json",
    },
  });
}
