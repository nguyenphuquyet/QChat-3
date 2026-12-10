import type { NextConfig } from "next";

/// Keep `next build` and `next dev` on the security policy: they check the
/// installed version against published advisories and recommend a safe upgrade
/// instead of quietly staying on a vulnerable release.
const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
