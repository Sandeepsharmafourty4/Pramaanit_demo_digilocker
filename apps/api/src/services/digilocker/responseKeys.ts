/**
 * Documented Classic DigiLocker `responseKey` values from Decentro OpenAPI examples.
 * Do not invent keys. Unknown keys from live responses may still appear at runtime.
 *
 * Sources:
 * - Initiate Session / Issued Files / Download File reference pages
 * - DigiLocker Suite overview examples
 */

export const DIGILOCKER_RESPONSE_KEYS = {
  // Success
  successInitiateSession: "success_initiate_session",
  successIssuedFiles: "success_issued_files",
  successFileDownload: "success_file_download",

  // Shared / initiate / consent / reference
  errorConsentFalse: "error_consent_false",
  errorEmptyPurpose: "error_empty_purpose",
  errorEmptyReferenceId: "error_empty_reference_id",
  errorShortPurposeLength: "error_short_purpose_length",
  errorLongPurposeLength: "error_long_purpose_length",

  // Download / session continuity
  errorInvalidTransactionId: "error_invalid_transaction_id",
  errorInvalidFileUrn: "error_invalid_file_urn",
} as const;

export type DigilockerResponseKey =
  (typeof DIGILOCKER_RESPONSE_KEYS)[keyof typeof DIGILOCKER_RESPONSE_KEYS];

const KNOWN_RESPONSE_KEY_SET = new Set<string>(
  Object.values(DIGILOCKER_RESPONSE_KEYS),
);

export function isKnownDigilockerResponseKey(
  value: unknown,
): value is DigilockerResponseKey {
  return typeof value === "string" && KNOWN_RESPONSE_KEY_SET.has(value);
}

export const DIGILOCKER_RESPONSE_KEYS_BY_API = {
  initiateSession: [
    DIGILOCKER_RESPONSE_KEYS.successInitiateSession,
    DIGILOCKER_RESPONSE_KEYS.errorConsentFalse,
    DIGILOCKER_RESPONSE_KEYS.errorEmptyPurpose,
    DIGILOCKER_RESPONSE_KEYS.errorEmptyReferenceId,
  ],
  issuedFiles: [
    DIGILOCKER_RESPONSE_KEYS.successIssuedFiles,
    DIGILOCKER_RESPONSE_KEYS.errorConsentFalse,
    DIGILOCKER_RESPONSE_KEYS.errorEmptyReferenceId,
  ],
  downloadFile: [
    DIGILOCKER_RESPONSE_KEYS.successFileDownload,
    DIGILOCKER_RESPONSE_KEYS.errorConsentFalse,
    DIGILOCKER_RESPONSE_KEYS.errorEmptyReferenceId,
    DIGILOCKER_RESPONSE_KEYS.errorShortPurposeLength,
    DIGILOCKER_RESPONSE_KEYS.errorLongPurposeLength,
    DIGILOCKER_RESPONSE_KEYS.errorInvalidTransactionId,
    DIGILOCKER_RESPONSE_KEYS.errorInvalidFileUrn,
  ],
  /** Access-token success/error keys remain UNKNOWN without staging samples. */
  accessToken: [] as const,
} as const;
