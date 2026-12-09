import { AppError } from "../../errors.js";

/**
 * DigiLocker Decentro APIs require customer consent.
 * Callers must pass consent=true explicitly — do not silently default false→true.
 */
export function requireExplicitConsent(consent: unknown): true {
  if (consent !== true) {
    throw new AppError(
      "Explicit user consent is required (consent must be true)",
      {
        statusCode: 400,
        code: "consent_required",
      },
    );
  }
  return true;
}
