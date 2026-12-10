/// The two files that make https links open the app.
///
/// Android App Links need `/.well-known/assetlinks.json` listing the package and
/// the SHA-256 certificate of the signing key. iOS Universal Links need
/// `/.well-known/apple-app-site-association` listing the team id and the paths
/// the app claims. Both are generated from the environment instead of committed,
/// because the signing key lives outside the repository.
///
/// With neither variable set the files are still valid and simply claim nothing:
/// the app keeps answering `qchat://`, and the https pages stay ordinary web
/// pages. See `docs/DEPLOYMENT.md`.

export const androidPackageName = "com.nguyenphuquyet.chat";

/// A ten-character Apple team id (`ABCDE12345`).
const teamIdPattern = /^[A-Z0-9]{10}$/i;

/// `AA:BB:…` or 64 hex characters, as printed by `keytool`/Play Console.
const fingerprintPattern = /^[0-9A-F]{64}$/;

/// The paths both `deep_link.dart` and `deep-links.ts` understand. Universal
/// Links are case-sensitive, so `miniApps` is listed next to `miniapp`.
export const universalLinkPaths = [
  "/u/*",
  "/user/*",
  "/chat/*",
  "/group/*",
  "/g/*",
  "/miniapp/*",
  "/miniApps/*",
  "/pay/*",
  "/moments",
  "/moments/*",
  "/scan",
  "/settings",
  "/settings/*",
  "/profile",
  "/friends",
  "/stickers",
  "/stickers/*",
  "/media/*",
] as const;

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function normalizeFingerprint(value: string): string | null {
  const hex = value.replace(/:/g, "").toUpperCase();
  if (!fingerprintPattern.test(hex)) return null;
  return hex.match(/.{2}/g)!.join(":");
}

/// `ANDROID_APP_LINK_SHA256` accepts one fingerprint or several separated by
/// commas, semicolons or whitespace — a build may be signed by a CI key and a
/// local release key at once while the former is being retired.
export function androidCertFingerprints(): string[] {
  const raw = env("ANDROID_APP_LINK_SHA256");
  if (raw.length === 0) return [];
  return raw
    .split(/[\s,;]+/)
    .map(normalizeFingerprint)
    .filter((value): value is string => value !== null);
}

/// The `/.well-known/assetlinks.json` body.
export function androidAssetLinks() {
  const fingerprints = androidCertFingerprints();
  if (fingerprints.length === 0) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: androidPackageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

/// The `/.well-known/apple-app-site-association` body.
export function appleAppSiteAssociation() {
  const team = env("APPLE_TEAM_ID");
  const appId = teamIdPattern.test(team)
    ? `${team.toUpperCase()}.${androidPackageName}`
    : null;
  return {
    applinks: {
      details:
        appId === null
          ? []
          : [
              {
                appIDs: [appId],
                components: universalLinkPaths.map((path) => ({ "/": path })),
              },
            ],
    },
  };
}
