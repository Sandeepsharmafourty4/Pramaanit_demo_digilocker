/** Documented-shaped mock Decentro DigiLocker responses for unit tests only. */

export const mockInitiateSessionSuccess = {
  decentroTxnId: "DEC_MOCK_INIT_TXN_001",
  status: "SUCCESS",
  responseCode: "S00000",
  message: "Session created successfully.",
  data: {
    authorizationUrl: "https://example.test/mock-digilocker-authorize",
  },
  responseKey: "success_initiate_session",
};

export const mockAccessTokenSuccess = {
  decentroTxnId: "DEC_MOCK_TOKEN_TXN_001",
  status: "SUCCESS",
  responseCode: "S00000",
  message: "Access token generated successfully.",
  responseKey: "success_access_token",
};

export const mockIssuedFilesSuccess = {
  decentroTxnId: "DEC_MOCK_ISSUED_TXN_001",
  status: "SUCCESS",
  responseCode: "S00000",
  message: "Issued files received successfully from Digilocker",
  data: [
    {
      name: "Aadhaar Card",
      type: "file",
      size: "",
      date: "01-01-2024",
      parent: "",
      mime: ["application/pdf"],
      uri: "in.gov.uidai-MOCK-URI-0001",
      doctype: "ADHAR",
      description: "Aadhaar Card",
      issuerid: "in.gov.uidai",
      issuer: "Aadhaar, Unique Identification Authority of India",
    },
  ],
  responseKey: "success_issued_files",
};

/** Minimal PDF-like bytes as Base64 for decode tests (not a real document). */
export const mockFileBase64 = Buffer.from("%PDF-MOCK-BYTES%").toString("base64");

export const mockDownloadFileSuccess = {
  decentroTxnId: "DEC_MOCK_DOWNLOAD_TXN_001",
  status: "SUCCESS",
  responseCode: "S00000",
  message: "File fetched successfully from Digilocker",
  data: {
    file: mockFileBase64,
  },
  responseKey: "success_file_download",
};

export const mockConsentFailure = {
  decentroTxnId: "DEC_MOCK_FAIL_TXN_001",
  status: "FAILURE",
  responseCode: "E00009",
  message: "Cannot proceed further without user consent.",
  responseKey: "error_consent_false",
};
