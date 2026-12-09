import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";

/**
 * DigiLocker → Decentro live calls stay off until explicit enablement
 * and successful sandbox testing. Do not flip this for UI demos; use /api/mock.
 */
export function assertDecentroLiveCallsEnabled(operation: string): void {
  if (!env.DECENTRO_LIVE_CALLS_ENABLED) {
    throw new AppError(
      `Decentro live calls are disabled (${operation}). Use /api/mock for demos, or enable DECENTRO_LIVE_CALLS_ENABLED only after sandbox readiness.`,
      {
        statusCode: 501,
        code: "decentro_live_calls_disabled",
      },
    );
  }
}

export function decentroIntegrationStatus() {
  return {
    provider: "decentro_digilocker" as const,
    liveApiCallsEnabled: env.DECENTRO_LIVE_CALLS_ENABLED,
    baseUrlConfigured: Boolean(env.DECENTRO_BASE_URL),
    redirectUrlConfigured: Boolean(env.DIGILOCKER_REDIRECT_URL),
    /** Credentials present as env strings only — values never returned. */
    clientIdConfigured: Boolean(env.DECENTRO_CLIENT_ID),
    clientSecretConfigured: Boolean(env.DECENTRO_CLIENT_SECRET),
    integrationClaim: "not_integrated" as const,
  };
}
