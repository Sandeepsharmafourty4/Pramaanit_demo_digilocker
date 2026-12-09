import type { NextConfig } from "next";

const apiOrigin = process.env.DIGILOCKER_API_ORIGIN || "http://127.0.0.1:3010";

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
        source: "/api",
        destination: `${apiOrigin}/api`,
      },
    ];
  },
};

export default nextConfig;
