import type { DigilockerFlowSession } from "./sessionStore.js";

/**
 * DigiLocker access continuity after initiate/callback.
 *
 * `abstract` — Decentro docs default abstract_access_token=true; POC allows
 * issued/download after callback without calling access_token/code.
 * Staging behavior of this path remains UNKNOWN until Decentro confirms (EXT-5).
 *
 * `explicit_token` — abstract_access_token=false; access-token exchange is required
 * before issued/download. digilocker_code callback mapping remains UNKNOWN.
 */
export type DigilockerAccessPath = "abstract" | "explicit_token";

export function resolveAccessPath(
  session: Pick<DigilockerFlowSession, "abstractAccessToken">,
): DigilockerAccessPath {
  return session.abstractAccessToken ? "abstract" : "explicit_token";
}

export function abstractPathStagingClaim(): "UNKNOWN" {
  return "UNKNOWN";
}

export function nextStepForAccessPath(path: DigilockerAccessPath): string {
  if (path === "abstract") {
    return "Abstract access-token path (DERIVED from Decentro docs; staging behavior UNKNOWN until confirmed). Proceed to issued documents without calling access-token/code. Do not invent DigiLocker callback parameter names.";
  }
  return "Explicit access-token path: call POST /api/digilocker/access-token after callback (server uses sealed digilocker_code when DIGILOCKER_CALLBACK_CODE_QUERY_PARAM is configured). Do not invent callback parameter names; mapping stays unset until EXT-3/EXT-4.";
}
