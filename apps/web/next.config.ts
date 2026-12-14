import type { NextConfig } from "next";

const configuredOrigin = process.env.DIGILOCKER_API_ORIGIN?.trim();
const isProd = process.env.NODE_ENV === "production";

function isLocalhostApiOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return /localhost|127\.0\.0\.1/i.test(origin);
  }
}

if (isProd && (!configuredOrigin || configuredOrigin.length === 0)) {
  throw new Error(
    "DIGILOCKER_API_ORIGIN is required in production (set to the Render API origin)",
  );
}

if (isProd && configuredOrigin && isLocalhostApiOrigin(configuredOrigin)) {
  throw new Error(
    "DIGILOCKER_API_ORIGIN must not point at localhost in production",
  );
}

const apiOrigin =
  configuredOrigin && configuredOrigin.length > 0
    ? configuredOrigin
    : "http://127.0.0.1:3010";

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
