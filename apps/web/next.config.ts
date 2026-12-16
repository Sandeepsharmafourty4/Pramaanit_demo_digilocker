import type { NextConfig } from "next";
import { resolveNextBuildApiOrigin } from "./src/lib/server/hosted-origin-guard";

const apiOrigin = resolveNextBuildApiOrigin(process.env);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    // Mock + catalogue routes proxy directly.
    // /api/digilocker/* is handled by app/api/digilocker/[...path] (injects Bearer server-side).
    return [
      {
        source: "/api/mock/:path*",
        destination: `${apiOrigin}/api/mock/:path*`,
      },
      {
        source: "/api/pramaanit/:path*",
        destination: `${apiOrigin}/api/pramaanit/:path*`,
      },
      {
        source: "/api",
        destination: `${apiOrigin}/api`,
      },
    ];
  },
};

export default nextConfig;
