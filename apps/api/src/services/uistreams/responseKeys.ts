/**
 * Atomic DigiLocker UIStreams callback `responseKey` catalogue.
 * Source: https://docs.decentro.tech/docs/kyc-and-onboarding-workflows-uistreams-digilocker-uistreams
 * Initiate success key from Atomic API reference:
 * https://docs.decentro.tech/reference/kyc-and-onboarding-api-reference-workflows-uistreams-atomic-uistreams
 */

export const UISTREAMS_INITIATE_RESPONSE_KEYS = {
  successSessionGeneration: "success_uistream_session_generation",
} as const;

export const UISTREAMS_CALLBACK_RESPONSE_KEYS = {
  successDocumentsFetch: "success_uistream_documents_fetch",
  successPartialDocumentsFetch: "success_uistream_partial_documents_fetch",
  successPartialFetchWithPoller: "success_uistream_partial_fetch_with_poller",
  successPoller: "success_uistream_poller",
  errorPollerRetriesExhausted: "error_uistream_poller_retries_exhausted",
  eventSessionInitiated: "event_uistream_session_initiated",
  eventSessionTermination: "event_uistream_session_termination",
  eventSessionTimeout: "event_uistream_session_timeout",
  errorDigilockerDataFetch: "error_uistream_digilocker_data_fetch",
  errorDigilockerFileParams: "error_uistream_digilocker_file_params",
  errorApiError: "error_uistream_api_error",
  errorInitiateSession: "error_uistream_initiate_session",
  errorSessionError: "error_uistream_session_error",
  errorFullNameMismatch: "error_full_name_mismatch",
  errorPanDobMismatch: "error_pan_dob_mismatch",
  errorInvalidPan: "error_invalid_pan",
  errorAadhaarMobileUnlinked: "error_aadhaar_mobile_unlinked",
  errorDigilockerWalletEmpty: "error_digilocker_wallet_empty",
  errorAadhaarNotLinkedToDigilocker: "error_aadhaar_not_linked_to_digilocker",
  errorNoAadhaarLinked: "error_no_aadhaar_linked",
  errorNoDigilockerAccount: "error_no_digilocker_account",
  errorInvalidOtp: "error_invalid_otp",
  errorNoMobileWithAadhaar: "error_no_mobile_with_aadhaar",
  errorInvalidAadhaar: "error_invalid_aadhaar",
  errorOtpAlreadySent: "error_otp_already_sent",
  errorProviderError: "error_provider_error",
  errorUidaiError: "error_uidai_error",
  errorNoDataFound: "error_no_data_found",
  errorOtpExpired: "error_otp_expired",
  errorInvalidFileUrn: "error_invalid_file_urn",
  errorDigilockerLocked: "error_digilocker_locked",
  errorNoAadhaarAvailable: "error_no_aadhaar_available",
  errorInvalidUri: "error_invalid_uri",
  errorInsufficientPrivileges: "error_insufficient_privileges",
  errorMalformedRequest: "error_malformed_request",
  errorInvalidAdditionalData: "error_invalid_additional_data",
  errorInvalidUistream: "error_invalid_uistream",
} as const;

export type UistreamsCallbackOutcome =
  | "documents_ready"
  | "documents_partial"
  | "polling"
  | "failed"
  | "timed_out"
  | "terminated"
  | "session_event"
  | "unknown";

const CALLBACK_KEY_SET = new Set<string>(
  Object.values(UISTREAMS_CALLBACK_RESPONSE_KEYS),
);

export function isKnownUistreamsCallbackResponseKey(
  key: string | undefined,
): boolean {
  return typeof key === "string" && CALLBACK_KEY_SET.has(key);
}

export function classifyUistreamsCallbackResponseKey(
  key: string | undefined,
): UistreamsCallbackOutcome {
  switch (key) {
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.successDocumentsFetch:
      return "documents_ready";
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.successPartialDocumentsFetch:
      return "documents_partial";
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.successPartialFetchWithPoller:
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.successPoller:
      return "polling";
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.eventSessionTimeout:
      return "timed_out";
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.eventSessionTermination:
      return "terminated";
    case UISTREAMS_CALLBACK_RESPONSE_KEYS.eventSessionInitiated:
      return "session_event";
    case undefined:
      return "unknown";
    default:
      if (key.startsWith("error_")) {
        return "failed";
      }
      if (isKnownUistreamsCallbackResponseKey(key)) {
        return "failed";
      }
      return "unknown";
  }
}
