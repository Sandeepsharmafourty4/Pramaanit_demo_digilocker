/**
 * Classic DigiLocker paths recorded from Decentro public docs
 * (see docs/contracts/DIGILOCKER_POC_DECENTRO_PROVIDER_CONTRACT.md).
 * Do not add unverified paths here.
 */
export const DECENTRO_DIGILOCKER_ENDPOINTS = {
  initiateSession: "/v2/kyc/digilocker/initiate_session",
  accessTokenFromCode: "/v2/kyc/digilocker/access_token/code",
  issuedFiles: "/v2/kyc/digilocker/issued_files",
  downloadFile: "/v2/kyc/digilocker/file",
} as const;
