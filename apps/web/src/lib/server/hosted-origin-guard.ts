/**
 * Build-time API origin for Next rewrites.
 * Hosted production (Render, or DIGILOCKER_HOSTED_PRODUCTION=true) still
 * rejects a missing or localhost DIGILOCKER_API_ORIGIN.
 * A local `next build` is not a hosted deploy: Next always sets NODE_ENV=production,
 * and local .env.local may point at 127.0.0.1. That compile is allowed.
 * Runtime DigiLocker proxy checks stay in readDigilockerProxyEnv.
 */

function isLocalhostApiOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return /localhost|127\.0\.0\.1/i.test(origin);
  }
}

export function isHostedProductionDeploy(env: NodeJS.ProcessEnv): boolean {
  return env.RENDER === "true" || env.DIGILOCKER_HOSTED_PRODUCTION === "true";
}

export function resolveNextBuildApiOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.DIGILOCKER_API_ORIGIN?.trim() ?? "";
  if (isHostedProductionDeploy(env)) {
    if (!configured) {
      throw new Error(
        "DIGILOCKER_API_ORIGIN is required in production (set to the Render API origin)",
      );
    }
    if (isLocalhostApiOrigin(configured)) {
      throw new Error(
        "DIGILOCKER_API_ORIGIN must not point at localhost in production",
      );
    }
    return configured;
  }
  if (configured) return configured;
  return "http://127.0.0.1:3010";
}
