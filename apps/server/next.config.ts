import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /// App Links and Universal Links are fetched from fixed paths under
  /// `/.well-known/`. Next does not route dot-folders inside `app/`, so the two
  /// files are route handlers under `app/api/well-known/` and these rewrites
  /// keep the paths Android and iOS insist on.
  async rewrites() {
    return [
      {
        source: "/.well-known/assetlinks.json",
        destination: "/api/well-known/assetlinks",
      },
      {
        source: "/.well-known/apple-app-site-association",
        destination: "/api/well-known/apple-app-site-association",
      },
    ];
  },
};

export default nextConfig;
