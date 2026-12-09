import { env } from "../../config/env.js";

/**
 * Configurable DigiLocker callback → digilocker_code query-parameter mapping (Task 5a).
 *
 * Default: unset. Do not invent Decentro redirect parameter names.
 * Set DIGILOCKER_CALLBACK_CODE_QUERY_PARAM only after EXT-3/EXT-4 verification.
 * Tests may override with a fixture name such as `test_code_param` (not a Decentro claim).
 */

let testOverride: string | null | undefined;

export function getConfiguredCallbackCodeQueryParam(): string | null {
  if (testOverride !== undefined) {
    return testOverride;
  }
  const configured = env.DIGILOCKER_CALLBACK_CODE_QUERY_PARAM?.trim();
  return configured && configured.length > 0 ? configured : null;
}

export function isCallbackCodeMappingConfigured(): boolean {
  return getConfiguredCallbackCodeQueryParam() !== null;
}

/**
 * Extract digilocker_code from callback query using the configured key only.
 * Returns null when mapping is unset, key missing, or value empty.
 * Never logs or returns the code value to callers beyond this return.
 */
export function extractDigilockerCodeFromCallbackQuery(
  digilockerQuery: Record<string, unknown>,
): { extracted: boolean; digilockerCode: string | null; configuredParam: string | null } {
  const configuredParam = getConfiguredCallbackCodeQueryParam();
  if (!configuredParam) {
    return { extracted: false, digilockerCode: null, configuredParam: null };
  }

  const raw = digilockerQuery[configuredParam];
  if (typeof raw !== "string") {
    return { extracted: false, digilockerCode: null, configuredParam };
  }
  const digilockerCode = raw.trim();
  if (!digilockerCode) {
    return { extracted: false, digilockerCode: null, configuredParam };
  }

  return { extracted: true, digilockerCode, configuredParam };
}

/** Test-only: set fixture param name or null. Pass undefined via reset to restore env. */
export function setCallbackCodeQueryParamForTests(value: string | null): void {
  testOverride = value;
}

export function resetCallbackCodeQueryParamForTests(): void {
  testOverride = undefined;
}
