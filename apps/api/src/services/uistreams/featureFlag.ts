import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";

/**
 * Separate from Classic DECENTRO_LIVE_CALLS_ENABLED.
 * Default false — Atomic UIStreams stays off until explicitly enabled.
 */
let enabledOverrideForTests: boolean | undefined;

export function setUistreamsEnabledForTests(enabled: boolean): void {
  enabledOverrideForTests = enabled;
}

export function resetUistreamsEnabledForTests(): void {
  enabledOverrideForTests = undefined;
}

export function isUistreamsEnabled(): boolean {
  return enabledOverrideForTests ?? env.DECENTRO_UISTREAMS_ENABLED;
}

export function assertUistreamsEnabled(operation: string): void {
  if (!isUistreamsEnabled()) {
    throw new AppError(
      `Atomic UIStreams is disabled (${operation}). Set DECENTRO_UISTREAMS_ENABLED=true only after readiness; Classic DigiLocker and /api/mock remain available.`,
      {
        statusCode: 501,
        code: "uistreams_disabled",
      },
    );
  }
}

export function uistreamsIntegrationStatus() {
  return {
    provider: "decentro_uistreams" as const,
    uistreamsEnabled: isUistreamsEnabled(),
    liveApiCallsEnabled: env.DECENTRO_LIVE_CALLS_ENABLED,
    callbackUrlConfigured: Boolean(env.DIGILOCKER_UISTREAMS_CALLBACK_URL),
    redirectUrlConfigured: Boolean(
      env.DIGILOCKER_UISTREAMS_REDIRECT_URL || env.DIGILOCKER_REDIRECT_URL,
    ),
    uistreamConfigured: Boolean(env.DIGILOCKER_UISTREAMS_ID),
    purposeConfigured: Boolean(
      env.DIGILOCKER_UISTREAMS_PURPOSE || env.DEFAULT_CONSENT_PURPOSE,
    ),
    integrationClaim: "not_integrated" as const,
  };
}
