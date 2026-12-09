/**
 * Mock Atomic UIStreams initiate success envelope.
 * Uses only confirmed initiate response field names — no invented document/poller payloads.
 */
export const mockUistreamsInitiateSuccess = {
  decentroTxnId: "DEC_MOCK_UISTREAMS_TXN_001",
  status: "SUCCESS",
  responseCode: "S00000",
  message: "Transaction successful",
  response_key: "success_uistream_initiate_mock",
  data: {
    url: "https://example.invalid/decentro/uistreams/mock-authorize",
  },
} as const;

export const mockUistreamsInitiateFailure = {
  decentroTxnId: "DEC_MOCK_UISTREAMS_TXN_FAIL",
  status: "FAILURE",
  responseCode: "E00000",
  message: "Mock UIStreams failure",
  response_key: "error_uistream_initiate_mock",
  data: {},
} as const;
