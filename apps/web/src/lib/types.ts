/** User-facing DigiLocker journey modes. Classic DigiLocker is not offered in the UI. */
export type ApiMode = "mock" | "uistreams";

export type ScreenName =
  | "welcome"
  | "consent"
  | "auth-loading"
  | "redirect-pending"
  | "callback"
  | "gated"
  | "list"
  | "detail"
  | "download"
  | "success"
  | "error";

export type UiDocument = {
  id: string;
  name: string;
  doctype: string;
  issuer: string;
  uri?: string;
  fileUrn?: string;
  mime: string[];
  date: string;
  sourceLabel: string;
};

export type ApiError = Error & {
  status?: number;
  code?: string;
};

export type FlowState = {
  screen: ScreenName;
  apiMode: ApiMode;
  sessionId: string | null;
  referenceId: string | null;
  initialDecentroTransactionId: string | null;
  pocSessionId: string | null;
  ownershipToken: string | null;
  authorizationUrl: string | null;
  consentGranted: boolean;
  consentPurpose: string;
  documents: UiDocument[];
  selectedId: string | null;
  callbackKeys: string[];
  callbackNote: string;
  accessPath: "abstract" | "explicit_token" | null;
  digilockerCodeExtracted: boolean;
  callbackCodeMappingConfigured: boolean;
  accessTokenExchanged: boolean;
  /** When false, DigiLocker initiate uses explicit access-token path. */
  abstractAccessToken: boolean;
  liveApiCallsEnabled: boolean;
  integrationClaim: string;
  errorMessage: string;
  errorCode: string;
  errorReturnScreen: ScreenName;
  downloadProgress: number;
  downloadLabel: string;
  successMessage: string;
  successMetaHtml: string;
  gatedMessage: string;
  loading: boolean;
};
